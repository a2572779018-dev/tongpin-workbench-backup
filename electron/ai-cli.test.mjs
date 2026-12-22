import { describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { mkdtemp, writeFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

const require = createRequire(import.meta.url);
const { createCliHost, verifyCliAccess } = require("./ai-cli-host.cjs");
const cli = fileURLToPath(new URL("./tongpin-cli.cjs", import.meta.url));
const event = {};
const request = (command = "disk") => ({ id: randomUUID(), accountId: "member-A", mode: "deep", command });
function host(overrides = {}) {
  return createCliHost({
    assertSender: e => { if (e !== event) throw Error("sender"); },
    currentMember: async () => "member-A",
    authorize: async () => true, confirm: async () => true, pick: async () => null, ...overrides,
  });
}
describe("AI CLI", () => {
  it("invokes a real child and only returns aggregate data for a local selection", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tongpin-cli-"));
    try {
      const file = join(dir, "私密 $(test);.txt");
      const content = "私人数据\r\n字母\n第三行";
      await writeFile(file, content);
      const run = host({ pick: async type => type === "folder" ? dir : file });
      const count = await run.run(event, request("count"));
      expect(count.state).toBe("done");
      expect(count.summary).toContain("3 行");
      expect(count.summary).not.toMatch(/私密|私人|tmp|第三行/);
      expect((await run.run(event, request("sha256"))).summary).toContain(createHash("sha256").update(content).digest("hex"));
      expect((await run.run(event, request("folder"))).summary).toContain("1 个文件");
      expect((await run.run(event, request("disk"))).summary).toContain("可用");
      expect((await run.run(event, request("system"))).summary).toContain("内存");
      const link = join(dir, "link");
      // Windows runners may create junctions without a symlink privilege.
      if (process.platform === "win32") {
        const sub = await mkdtemp(join(dir,"empty-"));
        await symlink(sub,link,"junction");
        expect((await host({pick:async()=>link}).run(event,request("folder"))).state).toBe("error");
      } else await symlink(file, link);
      expect((await host({ pick: async () => link }).run(event, request("count"))).state).toBe("error");
      await writeFile(file, "");
      expect(JSON.parse(execFileSync(process.execPath, [cli, "count", file], {encoding: "utf8"}))).toEqual({bytes:0, lines:0});
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
  it("rejects arbitrary input, cross-account access, child frames and extra args before approval", async () => {
    const confirm = vi.fn();
    const run = host({confirm});
    await expect(run.run({}, request())).rejects.toThrow("sender");
    for (const input of [request("constructor"), request("__proto__"), request("disk; exit"), { ...request(), args: ["extra"] }, { ...request(), accountId: "member-B" }]) {
      expect((await run.run(event, input)).state).toBe("error");
    }
    expect(confirm).not.toHaveBeenCalled();
  });
  it("does not run on refusal, picker cancel, stale member or duplicate send", async () => {
    const execute = vi.fn();
    expect((await host({ execute, confirm: async () => false }).run(event, request())).state).toBe("cancelled");
    expect((await host({ execute }).run(event, request("count"))).state).toBe("cancelled");
    let member = "member-A";
    const change = host({ execute, currentMember: async () => member, confirm: async () => { member = "B"; return true; } });
    expect((await change.run(event, request())).state).not.toBe("done");
    let resolve;
    const pending = new Promise(r => { resolve = r; });
    const run = host({ execute, confirm: () => pending });
    const input = request();
    const first = run.run(event, input);
    expect((await run.run(event, input)).state).toBe("busy");
    run.cancel(input.id);
    resolve(true);
    expect((await first).state).toBe("cancelled");
    expect(execute).not.toHaveBeenCalled();
  });
});

it("checks live member and tier permissions after approval without sending a local target", async () => {
  const execute = vi.fn();
  const run = host({ execute, authorize: async () => false });
  expect((await run.run(event, request())).state).toBe("error");
  expect(execute).not.toHaveBeenCalled();
  const arg = { session: { user:{id:"A", role:"member"}, accessToken:"fixture-only" }, accountId:"A", mode:"deep",
    apiUrl:"https://test.invalid", signal: new AbortController().signal };
  for (const [tiers, granted, expected] of [[undefined,true,false], [["quick"],true,false], [["deep"],false,false], [["deep"],true,true]]) {
    const fetchImpl = vi.fn(async () => Response.json({computerTiers:tiers, configured:true, accessGranted:granted}));
    expect(await verifyCliAccess({...arg, fetchImpl})).toBe(expected);
    expect(fetchImpl).toHaveBeenCalledWith("https://test.invalid/api/ai/status", expect.objectContaining({redirect:"error",headers:{"X-Tongpin-Account":"A",Authorization:"Bearer fixture-only"}}));
  }
});

describe("one-time local terminal approval", () => {
  const script = process.platform === "win32"
    ? "Set-Content -LiteralPath result.txt -Value sample; Write-Output private-test"
    : "echo sample > result.txt && echo private-test";
  const custom = (line = script) => ({ ...request("run"), script:line });
  it("executes the approved command once in the selected directory and does not share output by default", async () => {
    const dir = await mkdtemp(join(tmpdir(),"tp consent "));
    try {
      const share = vi.fn(async () => false);
      const confirm = vi.fn(async () => true);
      const runner = host({ pick:async () => dir, confirm, share });
      const input = custom();
      const result = await runner.run(event,input);
      expect(result).toMatchObject({state:"done", summary:expect.stringContaining("退出码 0")});
      expect(confirm).toHaveBeenCalledWith("run",expect.any(String),dir,script);
      expect(share).toHaveBeenCalledWith(expect.stringContaining("退出码 0"),expect.stringContaining("private-test"));
      expect(JSON.stringify(result)).not.toMatch(/private-test|result.txt/);
      expect(require("node:fs").readFileSync(join(dir,"result.txt"),"utf8")).toContain("sample");
      expect((await runner.run(event,input)).state).toBe("error");
      expect(confirm).toHaveBeenCalledOnce();
      const failing = host({ pick:async () => dir, share:async () => true });
      const failed = await failing.run(event,custom("echo example; exit 7"));
      expect(failed.summary).toContain("退出码 7");
      expect(failed.summary).toContain("example");
      expect(failed.summary).not.toContain("已成功");
    } finally { await rm(dir,{recursive:true,force:true}); }
  },20000);
  it("never starts without a visible bounded command, a folder, member consent and live access", async () => {
    const invoke = vi.fn();
    const pick = vi.fn(async () => tmpdir());
    for (const object of [request("run"),custom(" "),custom("a\nb"),custom("a\u202eb"),custom("a".repeat(321)),{...custom(),cwd:"/"}]) {
      expect((await host({pick, invoke}).run(event,object)).state).toBe("error");
    }
    expect(pick).not.toHaveBeenCalled();
    for (const options of [{pick:async()=>null},{confirm:async()=>false},{authorize:async()=>false},{computerBusy:()=>true}]) {
      expect((await host({pick,invoke,...options}).run(event,custom())).state).not.toBe("done");
    }
    expect(invoke).not.toHaveBeenCalled();
  });
  it("stops a running child on timeout and keeps output bounded",async () => {
    const {invokeTerminal} = require("./ai-cli-terminal.cjs");
    const signal = new AbortController().signal;
    const isWin = process.platform === "win32";
    const long = await invokeTerminal(isWin ? "Start-Sleep -Seconds 20" : "sleep 20",tmpdir(),signal,350);
    expect(long.status).toContain("超时");
    const output = await invokeTerminal(isWin ? "Write-Output ('a' * 9000)" : "printf '%09000d' 1",tmpdir(),signal);
    expect(output.output.length).toBeLessThan(830);
    expect(output.output).toContain("截断");
  },15000);
  it("discards output after account change", async () => {
    let member="member-A";
    const share=vi.fn();
    const runner=host({pick:async()=>tmpdir(),share,currentMember:async()=>member,invoke:async()=>{
      member="member-B";return { status:"退出码 0", output:"secret" };
    }});
    expect((await runner.run(event,custom())).state).toBe("error");
    expect(share).not.toHaveBeenCalled();
  });
});

it("uses the same AI roles as the service, and still requires an enabled computer tier", async () => {
  const fetchImpl = vi.fn(async()=>Response.json({configured:true,accessGranted:true,computerTiers:["deep"]}));
  for (const role of ["boss","member","admin","other"]) {
    const allowed=await verifyCliAccess({session:{user:{id:"A",role},accessToken:"synthetic-only"},
      accountId:"A",mode:"deep",apiUrl:"https://fixture.invalid",fetchImpl,signal:new AbortController().signal});
    expect(allowed).toBe(role==="boss"||role==="member");
  }
  expect(fetchImpl).toHaveBeenCalledTimes(2);
});

it("keeps visible spaces intact, including indentation and filenames", async () => {
  const {invokeTerminal}=require("./ai-cli-terminal.cjs");
  const line=process.platform==="win32" ? "Write-Output '  中文  b.txt'" : "printf '  中文  b.txt'";
  expect((await invokeTerminal(line,tmpdir(),new AbortController().signal)).output).toBe("  中文  b.txt");
},15000);
it("returns the native program exit code", async () => {
  const {invokeTerminal}=require("./ai-cli-terminal.cjs");
  const line=process.platform==="win32" ? "cmd.exe /d /c exit 7" : "/bin/sh -c 'exit 7'";
  expect((await invokeTerminal(line,tmpdir(),new AbortController().signal)).status).toContain("退出码 7");
},15000);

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
      await symlink(file, link);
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

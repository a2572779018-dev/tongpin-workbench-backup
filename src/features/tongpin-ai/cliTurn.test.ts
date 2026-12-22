import { expect, it, vi } from "vitest";
import { executeCliTurn, type CliTurnOptions } from "./cliTurn";
import { draftsWithoutComputerRequests, mentionedToolIds, resolveToolIntent } from "./skillMentions";
import { needsComputation } from "../../../server/ai/autoRouting";
import { buildChatRequest } from "./chatRequests";

function setup() {
  const api = vi.fn(async (path: string, init?: RequestInit) => {
    const req = JSON.parse(String(init?.body));
    return path.endsWith("preflight") ? { canSend: true, quota: {} } : { requestId: req.requestId, content: '{"command":"disk"}', quota: {} };
  });
  const run = vi.fn(async () => ({ state: "done" as const, summary: "磁盘可用 12 GiB" }));
  const controller = new AbortController();
  const options: CliTurnOptions = {
    api: api as CliTurnOptions["api"], accountId:"member1", conversationId:"conversation-one", mode:"deep",
    bridge:{ run, cancel: vi.fn(async () => {}) }, signal:controller.signal, onQuota:vi.fn(), onProgress:vi.fn(),
  };
  return { api, run, options, controller };
}
it("routes only explicit mentions and excludes them from synced drafts", () => {
  expect(resolveToolIntent("@CLI 查看磁盘").requestedTool).toBe("cli");
  expect(mentionedToolIds("@video @cli disk")).toEqual(["video","cli"]);
  expect(mentionedToolIds("a@cli.com")).toEqual([]);
  expect(draftsWithoutComputerRequests({a:"@cli 敏感信息",b:"hello"})).toEqual({b:"hello"});
});
it("preflights once and applies only the approved schema, then gives the same conversation a usable summary", async () => {
  const { api, run, options } = setup();
  const result = await executeCliTurn("@cli 帮我看看还有多少磁盘空间", options);
  expect(api.mock.calls.map(c=>c[0])).toEqual(["/api/ai/preflight", "/api/ai/chat"]);
  expect(api.mock.calls[0][1]?.body).toBe(api.mock.calls[1][1]?.body);
  expect(api.mock.calls[1][1]?.headers).toEqual({"X-Tongpin-Account":"member1"});
  expect(JSON.parse(String(api.mock.calls[1][1]?.body))).toMatchObject({mode:"deep", conversationId:"conversation-one", outputFormat:"text"});
  expect(run).toHaveBeenCalledWith({command:"disk", accountId:"member1", mode:"deep", id:expect.any(String)});
  expect(result?.summary).toContain("12 GiB");
  const request = buildChatRequest("next","deep",[{role:"assistant",id:"test",content:result!.summary,time:"now"},{role:"user",id:"ask",content:"够吗",time:"now"}]);
  expect(request.messages[0].content).toContain("12 GiB");
});
it("direct commands never send model requests and unknown input never executes", async () => {
  const { options, api, run } = setup();
  await executeCliTurn("@cli sha256", options);
  expect(api).not.toHaveBeenCalled();
  expect(run).toHaveBeenCalledOnce();
  for (const bad of ["@cli disk && ls", "@cli cat /etc/file", "@cli --help; rm", "@cli api_key=private", "@cli", "@cli $(whoami)"]) {
    await expect(executeCliTurn(bad, options)).rejects.toThrow();
  }
  expect(api).not.toHaveBeenCalled();
  expect(run).toHaveBeenCalledOnce();
});
it("refuses extra model arguments, unsupported commands, partial results and stale request ids", async () => {
  for (const response of [{content:'{"command":"count","path":"bad"}'}, {content:'{"command":"shell"}'}, {content:'{"command":"disk"}', completion:{}}, {content:'{"command":"disk"}', requestId:"stale"}]) {
    const { options, run } = setup();
    options.api = (async (path: string, init: RequestInit) => path.endsWith("preflight") ? {canSend:true} : {requestId: JSON.parse(String(init.body)).requestId, ...response}) as CliTurnOptions["api"];
    await expect(executeCliTurn("@cli 请检查空间",options)).rejects.toThrow();
    expect(run).not.toHaveBeenCalled();
  }
});
it("does not execute after cancellation or quota refusal", async () => {
  const { options, run, controller } = setup();
  options.api = (async () => ({ canSend:false, quota:{remainingTokens:0,reservedTokens:0} })) as CliTurnOptions["api"];
  await expect(executeCliTurn("@cli 检查空间",options)).rejects.toThrow();
  controller.abort();
  await expect(executeCliTurn("@cli disk",options)).rejects.toThrow();
  expect(run).not.toHaveBeenCalled();
});

it("does not request cloud execution when planning a local checksum", async () => {
  const { api, options, run } = setup();
  api.mockResolvedValueOnce({ canSend:true, quota:{}, budget:{ codeExecInputReserve:500 } } as never);
  await expect(executeCliTurn("@cli 计算文件校验码", options)).rejects.toThrow("云端工具");
  const messages = JSON.parse(String(api.mock.calls[0][1]?.body)).messages;
  expect(needsComputation(messages.at(-1).content)).toBe(false);
  expect(api).toHaveBeenCalledOnce();
  expect(run).not.toHaveBeenCalled();
});
it("discards late output and cancels the actual request when its chat closes", async () => {
  const { options, controller } = setup();
  let finish!: (value:{state:"done";summary:string}) => void;
  const pending = new Promise<{state:"done";summary:string}>(resolve => { finish = resolve; });
  const run = vi.fn((_request: Parameters<typeof options.bridge.run>[0]) => pending);
  options.bridge.run = run;
  const turn = executeCliTurn("@cli disk", options);
  await Promise.resolve();
  controller.abort();
  expect(options.bridge.cancel).toHaveBeenCalledWith(run.mock.calls[0][0].id);
  finish({state:"done",summary:"late"});
  await expect(turn).rejects.toThrow();
});

it("keeps explicit terminal lines local, preserving quoting and rejecting malformed lines before any API call", async () => {
  const { api, run, options } = setup();
  const line = 'echo "Hello  CLI" > result.txt';
  await executeCliTurn("@cli run "+line, options);
  expect(run).toHaveBeenCalledWith(expect.objectContaining({command:"run", script:line}));
  for (const text of ["@cli run", "@cli run echo 1\necho 2", "@cli run echo \u202eevil", "@cli run "+"z".repeat(321)]) {
    await expect(executeCliTurn(text,options)).rejects.toThrow();
  }
  expect(api).not.toHaveBeenCalled();
  expect(run).toHaveBeenCalledOnce();
});
it("plans one native command without accepting cwd, approval flags, or a second step", async () => {
  for (const payload of [{command:"run",script:"mkdir demo"}, {command:"run",script:"echo test",approve:true}, {command:"run",script:"echo test",cwd:"."}]) {
    const { run,options }=setup();
    options.api = (async (path:string,init:RequestInit) => path.endsWith("preflight") ? {canSend:true} : {requestId:JSON.parse(String(init.body)).requestId, content:JSON.stringify(payload)}) as CliTurnOptions["api"];
    options.bridge = {...options.bridge, platform:"darwin"};
    const turn=executeCliTurn("@cli 新建一个 demo 文件夹",options);
    if ("approve" in payload || "cwd" in payload) {
      await expect(turn).rejects.toThrow();
      expect(run).not.toHaveBeenCalled();
    } else {
      await turn;
      expect(run).toHaveBeenCalledWith(expect.objectContaining({command:"run",script:"mkdir demo"}));
    }
  }
});

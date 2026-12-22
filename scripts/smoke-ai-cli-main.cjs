const { app, session, dialog, safeStorage } = require("electron");
const assert = require("node:assert/strict");
const path = require("node:path");
const os = require("node:os");
const profile = process.env.TONGPIN_PROBE_PROFILE;
const url = new URL(process.env.VITE_DEV_SERVER_URL);
assert.ok(path.dirname(path.resolve(profile)) === path.resolve(os.tmpdir()) && path.basename(profile).startsWith("tongpin-cli-test-"));
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/scripts/ai-conversation-acceptance.html");
app.setPath("userData", profile);
app.setPath("sessionData", profile);
safeStorage.isEncryptionAvailable = () => false;
let confirmations = 0;
const sample = path.join(profile, "synthetic-sample.txt");
require("node:fs").writeFileSync(sample, "first\nsecond\nthird");
dialog.showOpenDialog = async (_, options) => {
  if (options.properties[0] === "openDirectory") return { canceled:false,filePaths:[profile] };
  assert.deepEqual(options.properties, ["openFile"]);
  return { canceled:false, filePaths:[sample] };
};
dialog.showMessageBox = async (_window, options) => {
  assert.equal(options.defaultId, 0);
  if (confirmations === 3 || confirmations === 5) {
    assert.equal(options.type,"warning");
    assert.ok(options.detail.includes(profile));
    assert.ok(options.detail.endsWith(confirmations === 3 ? "echo private-result > marker.txt; echo private-result" : "echo share-result"));
  } else if (confirmations === 4 || confirmations === 6) {
    assert.ok(options.detail.includes(confirmations === 4 ? "private-result" : "share-result"));
    assert.equal(options.buttons[0],"仅返回状态");
  } else assert.ok(options.detail.startsWith(confirmations < 2 ? "tongpin-cli disk" : "tongpin-cli count"));
  confirmations++;
  return { response: confirmations === 1 || confirmations === 5 ? 0 : 1 };
};
app.whenReady().then(() => {
  session.defaultSession.webRequest.onBeforeRequest((details, done) => done({
    cancel: !details.url.startsWith(url.origin + "/") && !details.url.startsWith("data:") && !details.url.startsWith("blob:"),
  }));
});
async function checkChat() {
  const wait = async (condition, detail) => {
    const deadline = Date.now() + 12000;
    while (!condition()) {
      if (Date.now() > deadline) throw Error(detail + ": " + document.body.innerText.slice(-440));
      await new Promise(resolve => setTimeout(resolve, 60));
    }
  };
  const input = () => document.querySelector("#tp-ai-message-input");
  const setText = text => {
    const node = input();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(node, text);
    node.dispatchEvent(new Event("input", {bubbles:true}));
  };
  const send = async text => {
    setText(text);
    await wait(() => document.querySelector('button[aria-label="运行本机命令"]:not(:disabled)'), "cli submit");
    document.querySelector('button[aria-label="运行本机命令"]').click();
  };
  const snapshot = () => JSON.parse(localStorage.getItem("tongpin-conversation-acceptance:cli") || "null")?.state;
  await wait(input, "workspace");
  if (snapshot()?.conversations.some(c => c.title === "CLI验收")) {
    await wait(() => document.body.innerText.includes("磁盘可用"), "reload restored");
    setText("这些空间够用吗");
    await wait(() => document.querySelector('button[aria-label="发送消息"]:not(:disabled)'), "followup");
    document.querySelector('button[aria-label="发送消息"]').click();
    await wait(() => document.body.textContent.includes("cli-followup-context-ok"), "followup context");
    await wait(() => document.body.textContent.includes("stream:finished") &&
      snapshot()?.conversations.find(c=>c.id==="a")?.messages.at(-1)?.content.includes("第二段在稍后抵达"), "followup reply");
    return "reopened";
  }
  setText("@cli ");
  await wait(() => document.querySelectorAll(".tp-ai-cli-actions button").length >= 6, "command list");
  await send("@cli disk");
  await wait(() => input() && document.body.innerText.includes("已取消本机命令"), "cancel");
  if (input().value !== "@cli disk") throw Error("cancel lost draft");
  await send("@cli 帮我查磁盘空间");
  await wait(() => document.body.innerText.includes("磁盘可用") && snapshot()?.conversations.find(c => c.id === "a")?.messages.length === 2, "persisted reply");
  const state = snapshot();
  if (state.drafts.b !== "B 的草稿不能丢" || state.drafts.a || state.conversations.find(c => c.id === "b").messages.length) throw Error("scope changed");
  if (JSON.stringify(state).includes("帮我查磁盘空间")) throw Error("raw draft persisted");
  document.querySelector('button[title="新对话"]').click();
  const name = () => document.querySelector('[role="dialog"] input,dialog input');
  await wait(name,"new chat");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(name(),"CLI验收");
  name().dispatchEvent(new Event("input",{bubbles:true}));
  const create = () => [...document.querySelectorAll("button:not(:disabled)")].find(node=>node.textContent.trim()==="创建对话");
  await wait(create,"create button");
  create().click();
  await wait(() => input() && !name() && document.body.innerText.includes("CLI验收"),"created chat");
  await send("@cli count");
  await wait(() => document.body.innerText.includes("3 行") && snapshot()?.conversations.find(c=>c.title==="CLI验收")?.messages.length === 2, "file result");
  if (JSON.stringify(snapshot()).includes("synthetic-sample") || JSON.stringify(snapshot()).includes("first")) throw Error("leaked target");
  await wait(input,"custom input");
  await send("@cli run echo private-result > marker.txt; echo private-result");
  await wait(() => input() && document.body.innerText.includes("退出码 0") && snapshot()?.conversations.find(c=>c.title==="CLI验收")?.messages.length === 4, "terminal status");
  if (/private-result|marker\.txt/.test(JSON.stringify(snapshot()))) throw Error("private command shared");
  await send("@cli 请显示测试用的分享结果");
  await wait(() => input() && document.body.innerText.includes("share-result") && snapshot()?.conversations.find(c=>c.title==="CLI验收")?.messages.length === 6,"approved terminal output");
  if (JSON.stringify(snapshot()).includes("echo share-result")) throw Error("shared raw command");
  const oldChat = () => document.querySelector('button[title="A 异步任务"]');
  await wait(oldChat,"previous chat");
  oldChat().click();
  await wait(() => document.body.innerText.includes("磁盘可用") && snapshot()?.activeConversationId === "a","switch");
  await wait(() => window.dispatchEvent(new Event("beforeunload", {cancelable:true})), "workspace still saving");
  return "reload";
}
app.on("web-contents-created", (_, contents) => {
  contents.on("render-process-gone", (_, details) => console.error("Renderer exited:", details.reason));
  contents.on("will-prevent-unload", () => { console.error("Workspace not saved"); app.exit(1); });
  contents.on("did-fail-load", (_, code, reason) => console.error("Failed to load", code, reason));
  contents.on("did-finish-load", async () => {
    if (contents.getURL() !== url.href) return;
    try {
      const state = await contents.executeJavaScript("(" + checkChat.toString() + ")()", true);
      if (state === "reload") { console.log("CLI new chat and switch OK. Reloading."); contents.reload(); return; }
      assert.equal(state, "reopened");
      assert.equal(confirmations, 7);
      assert.equal(require("node:fs").readFileSync(path.join(profile,"marker.txt"),process.platform === "win32" ? "utf16le" : "utf8").trim(),"private-result");
      console.log("CLI Smoke OK: real renderer, isolated session, rejection, synthetic plan, real IPC + child, file selection, custom write, private output, approved output, new chat, switching, reload, followup context");
      app.exit(0);
    } catch (error) {
      console.error(error.message); app.exit(1);
    }
  });
});
require("../electron/main.cjs");

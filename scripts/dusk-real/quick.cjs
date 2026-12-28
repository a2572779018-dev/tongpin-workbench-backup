// Run with Electron after build:web. Exercise the shipped renderer and preload
// against an in-memory IPC peer. Never connect to the desktop app or account.
const { app, BrowserWindow, ipcMain, session } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const root = path.resolve(__dirname, "../..");
const out = path.join(root, "artifacts/quick-dusk");
fs.mkdirSync(out, { recursive: true });
const profile = fs.mkdtempSync(path.join(out, "smoke-"));
app.setPath("userData", profile);
app.setPath("sessionData", profile);
app.dock?.hide();
app.on("window-all-closed", () => {});
app.once("quit", () => fs.rmSync(profile, { recursive: true, force: true }));

const titles = [
  "确认首页交互稿", "汇总客户反馈", "整理本周拍摄计划", "复核发布清单",
  "归档会议纪要", "跨团队排期".repeat(18), "整理素材库", "更新项目进度",
];
let tasks = titles.map((title, i) => ({
  id: String(i), title, createdAt: new Date(Date.now() - 60000 * i).toISOString(),
  priority: "p" + Math.min(i, 4), status: i === 0 ? "doing" : i > 5 ? "done" : "todo",
}));
const errors = [], calls = [];
let failRead = false, failWrite = false;
for (const action of ["close-panel", "open-main", "open-panel"]) {
  ipcMain.handle("quick-task:" + action, () => { calls.push(action); });
}
ipcMain.handle("quick-task:request", async ({ sender }, command) => {
  await wait(90);
  if (command.type === "list-today") return failRead ? {} : { tasks };
  if (failWrite) throw Error("offline test");
  if (command.type === "create") {
    const task = { ...command, id: "new", createdAt: new Date().toISOString(), status: "todo" };
    tasks.push(task);
    sender.send("quick-task:changed");
    return { task, tasks };
  }
  assert.equal(command.type, "update-status");
  const task = tasks.find((t) => t.id === command.taskId);
  task.status = command.status;
  sender.send("quick-task:changed");
  return { task };
});

async function open(surface, width, height, query = {}) {
  const win = new BrowserWindow({
    width, height, frame: false, show: false, transparent: true,
    webPreferences: {
      sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
      preload: path.join(root, "electron/quick-task-preload.cjs"),
    },
  });
  const wc = win.webContents;
  wc.on("console-message", (detail) => {
    if (detail.level === "error") errors.push(detail.message);
  });
  await win.loadFile(path.join(root, "dist/renderer/index.html"), { query: { surface, ...query } });
  const js = (expression) => wc.executeJavaScript(expression);
  const until = async (condition) => {
    for (let i = 0; i < 80; i++) {
      if (await js("Boolean(" + condition + ")")) return;
      await wait(40);
    }
    throw Error(condition + " failed: " + await js("document.body.innerText.slice(0,200)"));
  };
  const shot = async (name) => {
    await wait(310);
    fs.writeFileSync(path.join(out, name + ".png"), (await wc.capturePage()).toPNG());
  };
  return { win, wc, js, until, shot };
}

async function checkPanel() {
  const { win, wc, js, until, shot } = await open("quick-panel", 380, 500);
  await until('document.querySelectorAll("article").length === 8');
  await js(`
    window.list = document.querySelector(".quick-task-list");
    window.input = document.querySelector("input");
    window.priority = document.querySelectorAll("fieldset button");
    window.setText = (value) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,value);
      input.dispatchEvent(new Event("input", { bubbles:true }));
    };
    window.key = (target,key,isComposing=false) =>
      target.dispatchEvent(new KeyboardEvent("keydown",{bubbles:true,cancelable:true,key,isComposing}));
    window.firstTask = () => list.querySelector('[data-task-id="0"]');
    window.layoutOK = () => list.scrollWidth <= list.clientWidth &&
      list.clientHeight >= 50 && list.scrollHeight > list.clientHeight &&
      document.querySelector("footer").getBoundingClientRect().bottom <= innerHeight &&
      document.documentElement.scrollWidth === innerWidth;
    true
  `);
  await until("document.activeElement === input");
  assert(await js("layoutOK()"));
  assert.equal(await js('new Set(Array.from(priority,b=>getComputedStyle(b).getPropertyValue("--priority"))).size'), 5);
  await shot("panel");
  const move = async (x, i) => {
    const y = await js("Math.round(list.children[" + i + "].getBoundingClientRect().top + 20)");
    wc.sendInputEvent({ type: "mouseMove", x, y });
    await wait(60);
    return js('["--pointer-x","--row-top"].map(p=>parseFloat(list.style.getPropertyValue(p)))');
  };
  const [left, top] = await move(80, 0), [right, lower] = await move(267, 1);
  assert(right - left > 150 && lower - top > 30);
  await shot("hover");
  await js('priority[2].focus(); key(priority[2], "ArrowLeft")');
  await until('priority[1].ariaPressed === "true" && document.activeElement === priority[1]');
  await js('key(priority[1], "End")');
  await until('priority[4].ariaPressed === "true"');
  await js('priority[0].click(); setText("  确认交付时间  ")');
  assert.equal(await js('key(input,"Enter",true)'), false);
  await until('!document.querySelector(".quick-task-add-button").disabled');
  await js("input.focus()");
  wc.sendInputEvent({ type: "keyDown", keyCode: "Enter" });
  wc.sendInputEvent({ type: "char", keyCode: "\r" });
  wc.sendInputEvent({ type: "keyUp", keyCode: "Enter" });
  await until('document.querySelector(".quick-task-add-button").disabled');
  await js('setText("下一条草稿")');
  await until('list.children.length === 9');
  assert.equal(tasks.at(-1).title, "确认交付时间");
  assert.equal(tasks.at(-1).priority, "p0");
  assert.equal(await js("input.value"), "下一条草稿");
  await js('firstTask().querySelector("button").click()');
  await until('firstTask().querySelector(".is-spinning")');
  await until('firstTask().classList.contains("is-done")');
  await until('list.children[6] === firstTask()');
  await js('firstTask().querySelector("button").click()');
  await until('list.children[1] === firstTask() && !firstTask().classList.contains("is-done")');
  await wait(350);
  assert.equal(tasks[0].status, "todo");
  await js("list.scrollTop = 95");
  wc.send("quick-task:changed");
  await until('list.ariaBusy === "true"');
  assert(await js("list.children.length === 9 && list.scrollTop === 95"));
  await until('list.ariaBusy === "false"');
  assert(await js("list.scrollTop === 95"));
  win.setContentSize(320, 380);
  await until("innerWidth === 320");
  assert(await js("layoutOK()"));
  await js("list.children[5].scrollIntoView({block:'center'})");
  await shot("compact");
  failRead = true;
  wc.send("quick-task:changed");
  await until('document.querySelector(".quick-task-error button")');
  assert(await js("layoutOK()"));
  failRead = false;
  await js('document.querySelector(".quick-task-error button").click()');
  await until('list.ariaBusy === "false" && !document.querySelector(".quick-task-error button")');
  failWrite = true;
  await js('document.querySelector("form").requestSubmit()');
  await until('document.body.innerText.includes("添加失败")');
  assert.equal(await js("input.value"), "下一条草稿");
  failWrite = false;
  wc.debugger.attach();
  await wc.debugger.sendCommand("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await until('matchMedia("(prefers-reduced-motion: reduce)").matches');
  wc.send("quick-task:panel-visibility", false);
  await js('input.blur()');
  wc.send("quick-task:panel-visibility", true);
  await until("document.activeElement === input");
  assert.equal(await js('document.querySelector(".quick-task-panel").getAnimations().length'), 0);
  wc.debugger.detach();
  await js('key(input,"Escape",true); key(input,"Escape"); document.querySelector("footer button").click(); document.querySelector("header button").click()');
  await wait(90);
  assert.deepEqual(calls, ["close-panel", "open-main", "close-panel"]);
  tasks = [];
  wc.send("quick-task:changed");
  await until('document.body.innerText.includes("今日暂无待办")');
  failRead = true;
  wc.send("quick-task:changed");
  await until('document.querySelector(".quick-task-error button")');
  assert.equal(await js('document.body.innerText.includes("今日暂无待办")'), false);
  win.destroy();
  console.log("PASS panel layout, hover XY, keyboard, IME, create, complete, restore, refresh, failure, retry, reopen, IPC");
}

app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] }, (d, cb) => {
    errors.push("external " + new URL(d.url).origin);
    cb({ cancel: true });
  });
  await checkPanel();
  for (const cornerSide of ["left", "right"]) {
    const { win, wc, js, until, shot } = await open("quick-corner", 54, 54, { cornerSide });
    await until('document.querySelector("button")');
    wc.send("quick-task:corner-visibility", true);
    await until('document.querySelector(".is-visible")');
    await shot("corner-" + cornerSide);
    await js('document.elementFromPoint(' + (cornerSide === "left" ? 1 : 52) + ',1).click()');
    await wait(50);
    wc.send("quick-task:corner-visibility", false);
    await until('!document.querySelector(".is-visible")');
    win.destroy();
  }
  assert.deepEqual(calls.slice(-2), ["open-panel", "open-panel"]);
  assert.deepEqual(errors, []);
  console.log("PASS left and right hot corners, no external requests");
  app.quit();
}).catch((error) => { console.error(error, errors); app.exit(1); });

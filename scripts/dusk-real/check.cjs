// Run via node_modules/.bin/electron scripts/dusk-real/check.cjs after vite build.
// Add --win-frame for a focused check of the Windows controls using offline IPC.
// Test-only HTML outside dist; never attach to a user's profile, preload or API.
const { app, BrowserWindow, session, ipcMain, nativeImage } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const root = path.resolve(__dirname, "../.."),
  appVersion = require("../../package.json").version,
  winFrame = process.argv.includes("--win-frame"),
  out = path.join(root, "artifacts/dusk", winFrame ? "win-frame" : "");
fs.mkdirSync(out, { recursive: true });
const tmp = fs.mkdtempSync(path.join(out, "smoke-"));
app.setPath("userData", tmp);
app.dock?.hide();
// Use an isolated bridge for the migration from a browser-only profile to desktop.
const {createWallpaperStore, tintIcon, encodeIco} = require("../../electron/appearance.cjs");
const testAccount = "11111111-1111-4111-8111-111111111111";
const wallpapers = createWallpaperStore(tmp, async () => testAccount, nativeImage);
const testPreload = path.join(tmp, "check-preload.cjs");
fs.writeFileSync(testPreload, `
  const {contextBridge, ipcRenderer} = require("electron");
  contextBridge.exposeInMainWorld("testAppearance", {
    load: (id) => ipcRenderer.invoke("test-wallpaper:load", id),
    save: (id, data, importOnly) => ipcRenderer.invoke("test-wallpaper:save", id, data, importOnly),
    color: (id, rgb) => ipcRenderer.invoke("test-wallpaper:color", id, rgb),
  });`);
ipcMain.handle("test-wallpaper:load", (_, id) => wallpapers.load(id));
ipcMain.handle("test-wallpaper:save", (_, id, data, importOnly) => wallpapers.save(id, data, importOnly));
let lastColor;
ipcMain.handle("test-wallpaper:color", (_, id, rgb) => {
  assert.equal(id, testAccount);
  lastColor = rgb;
});
const wait = (n) => new Promise((r) => setTimeout(r, n));
function fixture(role, dashboard, version, platform) {
  console.error = (...a) =>
    console.warn("ERR", ...a.map((e) => (e instanceof Error ? e.message : String(e))));
  if (role === "boss") {
    // Exercise full hourly series only inside this offline BrowserWindow.
    const sample = [
      8, 11, 12, 9, 6, 5, 13, 16, 21, 28, 20, 17, 10, 18, 22, 29, 23, 18, 11, 14, 19, 22, 24, 0,
    ];
    dashboard.dataUpdatedAt =
      dashboard.generatedAt =
      dashboard.lastSuccessfulSyncAt =
        "2026-08-14T14:43:00.000Z";
    const hourly = (values) => values.map((n, i) => ({ hour: String(i).padStart(2, "0"), count: String(n) }));
    dashboard.transactions.hourly = hourly(sample);
    dashboard.transactions.todayTotal = String(sample.reduce((a, b) => a + b, 0)) + "+";
    dashboard.transactions.yesterdayTotal = "123456+";
    dashboard.transactions.successRateLabel = "≈99.99%";
    dashboard.price.priceUsdt = "0.01234567";
    const nodes = [0, 0, 1, 0, 1, 0, 1, 2, 1, 2, 3, 4, 0, 1, 5, 3, 4, 3, 2, 1, 4, 5, 2, 0];
    dashboard.nodes.hourly = hourly(nodes);
    dashboard.nodes.todayCount = String(nodes.reduce((a, b) => a + b, 0));
  }
  const now = new Date(),
    iso = now.toISOString(),
    date = new Date(+now + 8 * 3600000).toISOString().slice(0, 10);
  localStorage.setItem("tongpin:last-announced-release", version);
  const user = {
    id: "11111111-1111-4111-8111-111111111111",
    email: role + "@test.invalid",
    name: "小秋",
    role,
    status: "active",
    jobTitle: "产品经理",
    avatarSeed: 1,
    avatarVersion: 0,
    hasCustomAvatar: false,
    emailVerifiedAt: iso,
    lastLoginAt: iso,
    createdAt: iso,
    updatedAt: iso,
  };
  const member = {
    ...user,
    id: "22222222-2222-4222-8222-222222222222",
    name: "林舟",
    role: "member",
    email: "member@test.invalid",
  };
  const second = { ...member, name: "周岚", id: "33333333-3333-4333-8333-333333333333", jobTitle: "设计师" };
  const login = { user, accessToken: "offline-only", refreshToken: "offline-only" };
  const tasks = ["doing", "todo", "done"].map((status, i) => ({
    id: "task-" + i,
    userId: user.id,
    date,
    status,
    title: ["核对本周工作计划", "确认客户回访时间", "整理发布清单"][i],
    details: [
      "与各组确认本周目标和交付节点。",
      "约在周四下午，提前整理客户反馈。",
      "已核对发布范围，归档最终版本。",
    ][i],
    priority: "p" + i,
    origin: "self",
    assignedBy: null,
    assignmentId: null,
    sourceTaskId: null,
    assignmentDeliveredAt: null,
    assignmentViewedAt: null,
    completedAt: i === 2 ? iso : null,
    createdAt: iso,
    updatedAt: iso,
  }));
  tasks[1].assignedBy = member.id;
  const subscribe = () => () => {},
    yes = async () => true;
  window.tongpin = {
    apiUrl: "http://127.0.0.1:4318",
    platform,
    versions: { app: version, electron: "43.2.0" },
    relationshipGraph: {
      open: async () => ({ scopeToken: "offline", content: null, revision: 0 }),
      release: yes,
      flushCurrent: async () => !window.blockLeave,
      onFlushRequest: subscribe,
      save: async (p) => ({ revision: p.revision + 1 }),
    },
    session: {
      load: async () => {
        if (role === "member" && !sessionStorage.signedIn) {
          await new Promise((resolve) => {
            window.restoreFixture = resolve;
          });
          return null;
        }
        return JSON.stringify(login);
      },
      save: yes,
      clear: yes,
    },
    credentials: { list: async () => [], load: async () => null, save: yes, remove: yes },
    notify: yes,
    dismissNotification: yes,
    onSystemResume: subscribe,
    openLoraExplorer: yes,
    onDesktopNoticeAcknowledge: subscribe,
    onDesktopNoticeAction: (fn) => {
      window.notice = fn;
      return () => {
        delete window.notice;
      };
    },
    onDesktopNoticeDismiss: subscribe,
    onUpdaterStatus: subscribe,
  };
  if (sessionStorage.withAppearance) window.tongpin.appearance = window.testAppearance;
  if (platform === "win32") {
    let maximized = false;
    const listeners = new Set();
    window.frameCalls = [];
    window.tongpin.windowControls = {
      isMaximized: async () => maximized,
      onMaximizedChange: (fn) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      minimize: async () => window.frameCalls.push("minimize"),
      toggleMaximize: async () => {
        maximized = !maximized;
        window.frameCalls.push(maximized ? "maximize" : "restore");
        listeners.forEach((fn) => fn(maximized));
      },
      close: async () => window.frameCalls.push("close"),
    };
  }
  window.WebSocket = class extends EventTarget {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSED = 3;
    readyState = 0;
    constructor() {
      super();
      setTimeout(() => {
        this.readyState = 1;
        this.dispatchEvent(new Event("open"));
      }, 20);
    }
    send(s) {
      const data = JSON.stringify(
        JSON.parse(s).type === "ping"
          ? { type: "pong" }
          : { type: "realtime:ready", data: { connected: true, heartbeat: true } },
      );
      setTimeout(() => this.dispatchEvent(new MessageEvent("message", { data })), 0);
    }
    close() {
      this.readyState = 3;
      this.dispatchEvent(new CloseEvent("close", { code: 1000 }));
    }
  };
  const quota = {
    limitTokens: 100000,
    remainingTokens: 99900,
    usedTokens: 100,
    reservedTokens: 0,
    inputTokens: 50,
    outputTokens: 50,
  };
  const status = {
    configured: true,
    accessGranted: true,
    quota,
    defaultMode: "quick",
    imageEnabled: false,
    visionEnabled: true,
    webSearchEnabled: false,
  };
  const yesterday = new Date(Date.parse(date) - 86400000).toISOString().slice(0, 10);
  const history = tasks.map((task, i) => ({ ...task, id: "past-" + i, date: yesterday }));
  const pending = history.filter((t) => t.status !== "done");
  if (role === "member") {
    [
      "完善需求说明",
      "整理会议纪要",
      "跟进合作计划",
      "检查上线清单",
      "确认排期",
      "核对交付时间",
      "更新项目进展",
      "确认物料清单",
      "归档反馈记录",
    ].forEach((title, index) => {
      tasks.push({
        ...tasks[0],
        title,
        id: "more-" + index,
        priority: ["p2", "p3", "p4", "p0", "p2", "p3", "p3", "p1", "p4"][index],
        details: [
          "补充边界条件和验收标准。",
          "标记每项决定对应的负责人。",
          "",
          "联调、回归和备份检查",
          "等待设计确认",
          "确认下周二前可交付的最终内容",
          "已发周报",
          "与供应商核对数量和费用",
          "   ",
        ][index],
        status: index === 0 ? "doing" : index < 6 ? "todo" : "done",
        updatedAt: new Date(now - index * 900000 - 1800000).toISOString(),
      });
    });
  }
  if (role === "member" && sessionStorage.longBoard) {
    for (let i = 0; i < 30; i++) {
      tasks.push({
        ...tasks[0],
        title: i === 0 ? "测试超长任务标题".repeat(12) : "回归任务 " + (i + 1),
        id: "stress-" + i,
        details: "longtext".repeat(60),
      });
      pending.push({ ...history[0], title: "待结转 " + (i + 1), id: "pending-" + i });
    }
  }
  const summary = {
    done: tasks.filter((t) => t.status === "done").length,
    doing: tasks.filter((t) => t.status === "doing").length,
    total: tasks.length,
  };
  // Keep simulated working hours inside this isolated renderer.
  const RealDate = Date;
  window.shiftTime = (time) => {
    window.Date = time ? class extends RealDate {
      constructor(...args) {
        if (args.length) super(...args);
        else super(date + "T" + time + "+08:00");
      }
    } : RealDate;
    window.dispatchEvent(new Event("focus"));
  };
  const dayReport = {
    period: { startDate: yesterday, endDate: yesterday },
    summary: { people: 2, activePeople: 1, selfCreated: 2, assigned: 1, completed: 2, doing: 1,
      scheduledDone: 2, planned: 5, completionRate: 40 },
    members: [member, second].map((person, index) => ({
      user: person, planned: index ? 0 : 5, scheduledDone: index ? 0 : 2, doing: index ? 0 : 1,
      selfCreated: index ? 0 : 2, completed: index ? 0 : 2, assigned: index ? 0 : 1,
    })),
  };
  const routes = {
    "/relationship-graphs/me": { snapshot: null },
    "/auth/me": { user },
    "/auth/login": login,
    "/notifications": { notifications: [] },
    "/contacts": { unread: 0, contacts: [] },
    "/tasks/task-1/assignment-viewed": { ok: true },
    "/tasks": { tasks },
    "/tasks/search": {tasks:[history[2]],next:null},
    "/tasks/report": {done:[tasks[2].title],doing:[tasks[0].title],todo:[tasks[1].title]},
    "/tasks/plan": {tasks: tasks.map((t,i)=>({...t,plan:i===0?{start:600,minutes:60}:null}))},
    "/tasks/summary": {
      summary: Object.fromEntries(
        Array.from({ length: 7 }, (_, i) => {
          const d = new Date(date);
          d.setUTCDate(d.getUTCDate() + i - ((d.getUTCDay() + 6) % 7));
          return [
            d.toISOString().slice(0, 10),
            d.toISOString().startsWith(date)
              ? summary
              : {
                  total: [8, 7, 6, 9, 7, 0, 0][i],
                  done: [2, 5, 3, 4, 1, 0, 0][i],
                  doing: [1, 1, 2, 3, 1, 0, 0][i],
                },
          ];
        }),
      ),
    },
    "/tasks/assignments/pending": { assignments: [] },
    "/tasks/backlog": { tasks: pending, targetDate: date, total: pending.length, nextCursor: null },
    "/tasks/sync-to-today": { tasks: history, syncedTaskIds: [] },
    "/boss/team": {
      members: [
        { user: member, ...summary, completionRate: 33 },
        { user: second, total: 1, done: 1, doing: 0, completionRate: 100 },
        { user, total: 0, done: 0, doing: 0, completionRate: 0 },
      ],
    },
    "/boss/notification-dispatches": {
      dispatches: [
        {
          id: "test-dispatch",
          title: "周会调整",
          body: "本周例会改至下午三点。",
          createdAt: iso,
          counts: { acknowledged: 1, total: 2, pending: 1, delivered: 2 },
          dingCount: 0,
          recipients: [
            { user: member, notificationId: "d-1", deliveredAt: iso, acknowledgedAt: iso },
            { user: second, notificationId: "d-2", deliveredAt: iso },
          ],
        },
      ],
    },
    ["/boss/members/" + member.id + "/tasks"]: { tasks },
    ["/boss/members/" + second.id + "/tasks"]: {
      tasks: [{ ...tasks[2], title: "确认发布会主视觉", details: "" }],
    },
    ["/boss/members/" + user.id + "/tasks"]: { tasks: [] },
    ["/boss/members/" + member.id + "/tasks/task-0/history"]: {
      task: tasks[0],
      user: member,
      history: [],
      auditCoverage: "tracked",
    },
    "/boss/relationship-graphs": { members: [{ user: member, snapshot: null }] },
    "/boss/lora-chain/daily-popup/claim": { shouldOpen: false },
    "/boss/work-reports/claim": { shouldOpen: false, report: {
      reportDate: date, generatedAt: iso, status: {readAt: iso}, daily: dayReport, weekly: dayReport, monthly: dayReport,
    } },
    "/boss/lora-chain/dashboard": dashboard,
    "/admin/users": {
      users: [
        { ...member, taskCount: 3 },
        { ...user, taskCount: 0 },
      ],
    },
    "/admin/ai/harness": { harness: null },
    "/admin/ai/members": { members: [{ ...member, quota }] },
    "/admin/ai/observability": {
      generatedAt: iso,
      totals: { requests: 0, successRate: 0, averageLatencyMs: 0 },
      slices: [],
      alerts: [],
      alertHistory: [],
    },
    "/admin/ai/provider": { provider: null },
    "/admin/ai/video": { settings: null, pending: [] },
    "/ai/workspace-v2/bootstrap": { schemaVersion: 1 },
    "/ai/workspace": { schemaVersion: 1, revision: 0, updatedAt: null, state: null },
    "/ai/status": status,
    "/ai/availability": { status, check: { state: "reachable", checkedAt: iso } },
    "/ai/persona": { revision: 1, profile: { name: "立夏", onboardingComplete: true, expression: "none" } },
  };
  window.offlineCalls = [];
  window.fetch = async (input, init) => {
    const u = new URL(input.url || String(input), location.href),
      k = u.pathname.replace(/^\/api/, "");
    window.offlineCalls.push(k);
    if (k==="/tasks/plan" && (!init?.method || init.method==="GET")) {
      const start=u.searchParams.get("from"),stop=u.searchParams.get("to");
      const scheduled=routes[k].tasks.filter(t=>t.date>=start && t.date<=stop);
      const extra=["设计评审","客户回访","整理需求","项目周会","周报归档"];
      const samples=extra.map((title,i)=>({...tasks[0],id:"fixture-"+i,title,
        date:new Date(Date.parse(start)+(i+1)*86400000).toISOString().slice(0,10),
        plan:{start:[660,810,600,840,900][i],minutes:[60,90,75,45,45][i]},priority:"p"+i})).filter(t=>t.date!==date);
      return Response.json({tasks:[...scheduled,...samples]});
    }
    if (k.startsWith("/tasks/") && k.endsWith("/history")) return Response.json({days:3,incomplete:false,history:[
      {id:"history",createdAt:iso,action:"completed",title:history[2].title,date:yesterday,changes:[]}
    ]});
    if(k==="/contacts"&&window.reportTest) return Response.json({contacts:[{user:{...member,role:"boss"}}]});
    if(k==="/contacts/"+member.id+"/report"&&window.reportTest) return Response.json({message:{id:"test",recipientId:member.id}});
    if (init?.method === "PATCH" && k.startsWith("/tasks/")) {
      const task = tasks.find((t) => k === "/tasks/" + t.id);
      if (task) {
        if (window.rejectMove) {
          window.rejectMove = false;
          return Response.json({ error: { message: "任务已更新" } }, { status: 409 });
        }
        if(window.trackSlot){
          const slot=routes["/tasks/plan"].tasks.find(item=>item.id===task.id);
          window.dropped=JSON.parse(init.body);
          Object.assign(slot,window.dropped);
          return Response.json({task:slot});
        }
        Object.assign(task, JSON.parse(init.body));
        return Response.json({ task });
      }
    }
    if (window.pauseRoute === k) {
      window.pauseRoute = null;
      await new Promise((resolve) => {
        window.resumeRoute = resolve;
      });
      if (k === "/boss/team") return Response.json({ members: [] });
    }
    if (k === "/auth/login") sessionStorage.signedIn = "yes";
    if (window.mixedReasons && k === "/tasks/sync-to-today") {
      return Response.json({ tasks: history, syncedTaskIds: ["past-0"], unavailableTaskIds: ["past-1"] });
    }
    if (k === "/tasks" && u.searchParams.get("date") === yesterday) return Response.json({ tasks: history });
    if (k === "/ai/workspace" && init?.method === "PUT") {
      const b = JSON.parse(init.body);
      routes[k] = { ...routes[k], revision: b.expectedRevision + 1, state: b.state, updatedAt: iso };
    }
    if (!(k in routes)) return Response.json({ error: { message: "未模拟该请求" } }, { status: 404 });
    return Response.json(routes[k]);
  };
}
async function run(role, views) {
  const dist = path.resolve(root, process.env.DUSK_DIST || "dist/renderer"),
    file = path.join(tmp, role + ".html");
  const dashboard = JSON.parse(fs.readFileSync(path.join(root, "scripts/fixtures/lora-dashboard.json")));
  const init =
    '<base href="' +
    pathToFileURL(dist + "/").href +
    '"><script>(' +
    fixture.toString() +
    ")(" +
    [role, dashboard, appVersion, winFrame ? "win32" : "darwin"].map((arg) => JSON.stringify(arg)).join(",") +
    ")</script>";
  fs.writeFileSync(
    file,
    fs.readFileSync(path.join(dist, "index.html"), "utf8").replace("<head>", () => "<head>" + init),
  );
  const partition = "dusk-test-" + role,
    errors = [];
  session
    .fromPartition(partition)
    .webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] }, (d, cb) => {
      errors.push("external " + new URL(d.url).origin);
      cb({ cancel: true });
    });
  const w = new BrowserWindow({
    width: 1160,
    height: 900,
    frame: false,
    show: false,
    webPreferences: {
      partition,
      preload: testPreload,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  const wc = w.webContents;
  wc.on("console-message", (event) => {
    if (event.level === "error" || event.message.startsWith("ERR"))
      console.warn(role, event.message.slice(0, 360));
  });
  const js = (s) => wc.executeJavaScript(s),
    q = (s) => "document.querySelector(" + JSON.stringify(s) + ")";
  const until = async (condition) => {
    for (let i = 0; i < 80; i++) {
      if (await js("!!(" + condition + ")")) return;
      await wait(75);
    }
    throw Error(role + " timeout " + condition);
  };
  const find = (s) => until(q(s)),
    click = async (s) => {
      await find(s);
      await js(q(s) + ".click()");
      await wait(150);
    };
  const shot = async (n) => {
    await wait(380);
    const img = await wc.capturePage();
    assert(!img.isEmpty());
    fs.writeFileSync(
      path.join(out, role + "-" + n + ".png"),
      img.resize({ width: w.getContentSize()[0] }).toPNG(),
    );
  };
  async function checkRows(selector = ".lane-task") {
    const rows = await js(`[...document.querySelectorAll(".status-lane__tasks")].map(lane=>
      [...lane.querySelectorAll("${selector}")].map(card=>{
        const {width,height,top}=card.getBoundingClientRect();
        const footer=card.querySelector(".priority-badge");
        const copy=card.querySelector(".lane-task__copy");
        return {width,height,top,footer:footer?.getBoundingClientRect().bottom, fits:
          card.scrollWidth<=card.clientWidth+1 && card.scrollHeight<=card.clientHeight+1 &&
          (!copy||copy.getBoundingClientRect().bottom <= footer.getBoundingClientRect().top) &&
          [...card.querySelectorAll(".lane-task__meta span")].every(el=>el.scrollWidth<=el.clientWidth+1)};
      }))`);
    assert.equal(rows.length, 3);
    assert(rows.every((row) => row.length > 0));
    const all = rows.flat();
    console.log(
      role,
      selector,
      w.getContentSize(),
      [...new Set(all.map((x) => x.height))],
      all.find((x) => !x.fits) || "fit",
    );
    assert(
      all.every(
        (x) => Math.abs(x.width - all[0].width) < 1 && Math.abs(x.height - all[0].height) < 0.01 && x.fits,
      ),
    );
    rows.forEach((row) =>
      row.forEach((x, i) => {
        const other = rows.find((r) => r[i])[i];
        assert(Math.abs(other.top - x.top) < 1 && (!x.footer || Math.abs(other.footer - x.footer) < 1));
      }),
    );
    return all[0].height;
  }
  async function holdRequest(route, button, skeleton, capture = "loading") {
    await js("window.pauseRoute=" + JSON.stringify(route));
    await click(button);
    await find(skeleton);
    await shot(capture);
    const bg = await js(
      `(()=>{ const s=getComputedStyle(${q(skeleton)}); return [s.backgroundColor,s.backgroundImage] })()`,
    );
    console.log("loading", role, bg);
    assert.equal(bg[1], "none");
    assert(
      bg[0]
        .match(/\d+/g)
        .slice(0, 3)
        .every((c) => Number(c) < 55),
    );
    return () => js("window.pauseRoute=null; window.resumeRoute(); window.resumeRoute=null");
  }
  async function escape() {
    await js(
      'document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}))',
    );
    await wait(150);
    await js('document.querySelector("dialog.dusk-dialog[open]")?.requestClose()');
    await until('!document.querySelector("dialog.dusk-dialog[open]")');
  }
  async function hover(selector) {
    const point = await js(`(() => {
      const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: Math.round(r.left+r.width/2), y: Math.round(r.top+r.height/2) };
    })()`);
    wc.sendInputEvent({ type: "mouseMove", ...point });
    await wait(55);
    return point;
  }
  async function checkWindowControls() {
    await find(".desktop-titlebar__controls");
    const checkBounds = async () => {
      assert.deepEqual(await js(`(() => {
        const failures = [];
        const buttons = document.querySelectorAll(".desktop-titlebar__controls button");
        const drag = document.querySelector(".dusk-drag");
        const box = drag?.getBoundingClientRect();
        if (document.documentElement.hasAttribute("data-app-view") &&
            (!drag || getComputedStyle(drag).webkitAppRegion !== "drag" || box.width < innerWidth / 2))
          failures.push("missing drag handle");
        for (const button of buttons) {
          const { left, right, top, bottom } = button.getBoundingClientRect();
          if (box && box.right > left + 0.01) failures.push(button.title + " overlaps native drag");
          if (getComputedStyle(button).webkitAppRegion !== "no-drag" || !button.closest("[data-native-cursor]"))
            failures.push(button.title + " cursor or drag");
          for (const x of [left + 2, (left + right) / 2, right - 2]) {
            for (const y of [top + 2, (top + bottom) / 2, bottom - 2]) {
              if (document.elementFromPoint(x, y) !== button) failures.push(button.title + " target");
            }
          }
        }
        return failures;
      })()`), [], role + " caption hit regions");
    };
    await checkBounds();
    await js("window.frameCalls.length = 0");
    const actions = [
      ["最小化窗口", "minimize"],
      ["最大化窗口", "maximize"],
      ["还原窗口", "restore"],
      ["关闭窗口", "close"],
    ];
    for (const [index, [label, action]] of actions.entries()) {
      const selector = `.desktop-titlebar__controls button[aria-label="${label}"]`;
      await find(selector);
      if (action === "restore") await checkBounds();
      const point = await hover(selector);
      assert(
        await js(`(() => {
          const button = ${q(selector)};
          return !button.disabled && button.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
            button.contains(document.elementFromPoint(${point.x}, ${point.y}));
        })()`),
        role + " cannot hit " + label,
      );
      wc.sendInputEvent({ type: "mouseDown", button: "left", clickCount: 1, ...point });
      wc.sendInputEvent({ type: "mouseUp", button: "left", clickCount: 1, ...point });
      await until(`window.frameCalls[${index}] === "${action}"`);
    }
    assert.deepEqual(await js("window.frameCalls"), actions.map(([, name]) => name));
  }
  async function checkGlow() {
    await hover(".dusk-metrics button");
    await find(".dusk-button-glow");
    const point = await hover(".dusk-metrics button:nth-child(2)");
    assert(
      await js(
        `document.querySelector(".dusk-button-glow").getAnimations().some(a=>a.effect.getKeyframes()[0].transform.includes("translate"))`,
      ),
    );
    await wait(330);
    assert(
      await js(`(() => {
      const glow = document.querySelector(".dusk-button-glow");
      const r = glow.getBoundingClientRect();
      return getComputedStyle(glow).pointerEvents==="none" &&
        Math.abs(r.left+r.width/2-${point.x})<2 &&
        document.elementFromPoint(${point.x},${point.y}).closest("button")===document.querySelector(".dusk-metrics button:nth-child(2)");
    })()`),
    );
    await hover(".dusk-strip .dusk-bell");
    await find(".dusk-button-glow");
    await hover(".dusk-pages button");
    await until("!document.querySelector('.dusk-button-glow')");
    await hover("#dusk-header .new");
    await find(".dusk-button-glow");
    await js("document.querySelector('.app-content').scrollTop=5");
    await until("!document.querySelector('.dusk-button-glow')");
    await js("document.querySelector('.app-content').scrollTop=0");
    wc.sendInputEvent({ type: "mouseMove", x: 8, y: 8 });
  }
  async function checkBacklog(view) {
    await find(".task-backlog-entry>button");
    const samples = await js(`(async () => {
      const page = document.querySelector(".app-content");
      const button = document.querySelector(".task-backlog-entry>button");
      page.scrollTop = 94;
      button.focus({preventScroll:true});
      const frame = () => new Promise(requestAnimationFrame);
      await frame();
      const start = page.scrollTop, width = page.clientWidth;
      button.click();
      const samples = [];
      for (let n = 0; n < 20; n++) {
        await frame();
        const rect = document.querySelector(".task-backlog-overlay")?.getBoundingClientRect();
        if (rect) samples.push([page.scrollTop - start, scrollY, rect.left, rect.top, rect.width - innerWidth, rect.height - innerHeight, page.clientWidth - width].map(Math.round));
      }
      return {samples,start};
    })()`);
    console.log(
      "backlog",
      view,
      "start",
      samples.start,
      "first",
      samples.samples[0],
      "last",
      samples.samples.at(-1),
    );
    if (view === "compact") {
      await click(".task-backlog-day>button");
      assert.equal(await js("document.querySelectorAll('.task-backlog-list input:checked').length"), 32);
      await click(".task-backlog-day>button");
      await js("document.querySelector('.task-backlog-list').scrollTop=260");
      assert.equal(await js("document.querySelector('.task-backlog-list').scrollTop"), 260);
      assert.equal(await js("document.querySelector('.app-content').scrollTop"), samples.start);
    }
    await shot(view === "overview" ? "backlog" : view + "-backlog");
    await escape();
    await until("!document.querySelector('.task-backlog-panel')");
    assert(
      samples.samples.length >= 15 && samples.samples.every((frame) => frame.every((x) => Math.abs(x) <= 1)),
      view + " modal must cover viewport without page scroll",
    );
    assert.equal(await js("document.querySelector('.app-content').scrollTop"), samples.start);
    assert(await js("document.activeElement.matches('.task-backlog-entry>button')"));
    await js("document.querySelector('.app-content').scrollTop=0");
  }
  try {
    await w.loadFile(file);
    if (role === "member") {
      await find(".dusk-boot .mark");
      await shot("boot");
      await js("window.restoreFixture()");
      await find(".auth-page input[type=email]");
      await wc.capturePage();
      await shot("login");
      if (winFrame) await checkWindowControls();
      await js(`for (const [type,val] of [["email","member@test.invalid"],["password","OfflineDemo12"]]){
        const el=document.querySelector('.auth-page input[type='+type+']');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,val);
        el.dispatchEvent(new Event('input',{bubbles:true}));
      }`);
      await wait(80);
      await click(".auth-page [type=submit]");
      await until("offlineCalls.includes('/auth/login')");
    }
    await find(".dusk-pages button[data-view]");
    assert.deepEqual(
      await js(
        "[...document.querySelectorAll('.dusk-pages button[data-view]')].map(x=>x.dataset.view).sort()",
      ),
      [...views, ...(role === "admin" ? [] : ["overview", "calendar", "planner"])].sort(),
    );
    await wc.capturePage();
    await shot("main");
    if (winFrame) {
      await checkWindowControls();
      assert.deepEqual(errors, []);
      console.log("PASS", role, "Windows frame controls (offline IPC)", appVersion, "DPR", await js("devicePixelRatio"));
      return;
    }
    if (role === "boss") {
      await click('[aria-label="工作汇报"]');
      await click('.work-report-pending button');
      await find('.work-report-dialog');
      await js("window.shiftTime('15:03:11')");
      await until("document.querySelector('#work-report-title').textContent==='BOSS，下午好'");
      assert.equal(await js("getComputedStyle(document.querySelector('.work-report-donut__value')).strokeLinecap"), "butt");
      await shot("report");
      await js("window.shiftTime('10:01:00')");
      await until("document.querySelector('#work-report-title').textContent==='BOSS，早上好'");
      for (const width of [930, 880, 1160]) {
        w.setContentSize(width, width === 1160 ? 900 : 610);
        await wait(280);
        assert(await js(`[...document.querySelectorAll(".work-report-member__nudge")].every(el =>
          el.getBoundingClientRect().right <= document.querySelector(".work-report-dialog").getBoundingClientRect().right)`));
        if (width === 880) await shot("report-small");
      }
      await js("window.shiftTime(null)");
      await click('.work-report-close');
      assert(await js("!window.offlineCalls.some(k=>/work-reports\\/(current|nudge)/.test(k))"));
    }
    if (role === "member") {
      assert(
        await js(
          "!document.querySelector('.dusk-sync,.dusk-user,.dusk-nav .user-avatar') && !document.body.innerText.includes('即时通知已连接')",
        ),
      );
      await find(".dusk-hours");
      await checkGlow();
      await click('[data-view="planner"]');
      await find(".tp-week .tp-block");
      assert.equal(await js('document.querySelectorAll(".tp-time-grid").length'),7);
      assert(await js('document.querySelector(".tp-scroll").scrollWidth<=document.querySelector(".tp-scroll").clientWidth+1'));
      await shot("week-plan");
      await js(`{
        window.trackSlot=true;
        const button=[...document.querySelectorAll(".tp-block button")].find(el=>el.textContent.includes("核对本周工作计划"));
        const cell=button.closest(".tp-time-grid");
        const dataTransfer=new DataTransfer();
        for(const type of ["dragstart","dragover","drop","dragend"]){
          const target=type==="dragstart"||type==="dragend"?button:cell;
          target.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer,clientY:cell.getBoundingClientRect().top+cell.clientHeight/9}));
        }
      }`);
      await until("window.dropped?.plan?.start===660");
      assert.equal(await js("window.dropped.plan.minutes"),60);
      await wait(300);
      const point=await js(`(()=>{
        const b=[...document.querySelectorAll(".tp-block button")].find(el=>el.textContent.includes("核对本周工作计划"));
        const rect=b.nextElementSibling.getBoundingClientRect();
        return {x:Math.round(rect.x+rect.width/2),y:Math.round(rect.y+rect.height/2),delta:Math.round(b.closest(".tp-time-grid").clientHeight/18)};
      })()`);
      wc.sendInputEvent({type:"mouseMove",x:point.x,y:point.y});
      wc.sendInputEvent({type:"mouseDown",button:"left",clickCount:1,x:point.x,y:point.y});
      await wait(60);
      wc.sendInputEvent({type:"mouseMove",modifiers:["leftButtonDown"],x:point.x,y:point.y+point.delta});
      await wait(80);
      wc.sendInputEvent({type:"mouseUp",button:"left",clickCount:1,x:point.x,y:point.y+point.delta});
      await until("window.dropped?.plan?.minutes===90");
      await js("window.trackSlot=false");
      const todayKey=await js('document.querySelector(".tp-week header [data-today=true]").ariaLabel.split(" ")[0]');
      await click('.tp-toolbar [aria-label="下一页"]');
      await click("#dusk-header .new");
      await find(".dusk-compose");
      assert.equal(await js('document.querySelector(".dusk-compose input[type=date]").value'),new Date(Date.parse(todayKey)+7*86400000).toISOString().slice(0,10));
      await js(`{const el=document.querySelector(".dusk-compose select");el.value="weekly";el.dispatchEvent(new Event("change",{bubbles:true}))}`);
      await until('document.querySelectorAll(".dusk-compose input[type=date]").length===2');
      await shot("recurring");
      await escape();
      await click('.tp-toolbar [aria-label="上一页"]');
      await click(".tp-switch button:last-child");
      await find(".tp-month .tp-chip");
      await shot("month-plan");
      await click(".tp-month [data-today=true]");
      await find(".tp-week .tp-block");
      await js('[...document.querySelectorAll(".tp-block button")].find(el=>el.textContent.includes("核对本周工作计划")).click()');
      await find(".task-editor");
      assert.equal(await js('document.querySelector(".tp-fields input").value'),"90");
      await click('.task-editor button[aria-label="关闭"]');
      await js("window.reportTest=true");
      await click(".tp-report-open");
      await until('document.querySelector(".tp-report textarea")?.value.includes("整理发布清单")');
      await click(".tp-report .tp-switch button:last-child");
      await until('!document.querySelector(".tp-report .tp-primary").disabled');
      await shot("report");
      await click(".tp-report .tp-primary");
      await until('document.querySelector(".tp-report .tp-primary").textContent==="已发送"');
      assert(await js('document.querySelector(".tp-report .tp-primary").disabled'));
      await escape();
      await js("window.reportTest=false");
      await click(".dusk-searchbar button");
      await js(`{const el=document.querySelector("dialog input");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,"整理");el.dispatchEvent(new Event("input",{bubbles:true}))}`);
      await click(".tp-search>button");
      await find(".tp-history summary span");
      assert(await js('!document.querySelector(".tp-history details").open'));
      await click(".tp-history summary");
      await find(".tp-history article");
      await shot("history-personal");
      await click('.task-editor button[aria-label="关闭"]');
      await click('[data-view="overview"]');
      await until("document.querySelector('.dusk-metrics button:not(:disabled)')");
      console.log("PASS planner, reports, task search and history");
      await checkBacklog("overview");
      await click("#dusk-header .new");
      await find(".dusk-compose");
      await shot("new");
      await escape();
      await click('[data-view="calendar"]');
      await find(".dusk-week");
      await shot("calendar");
      await click('[data-view="home"]');
      await shot("board");
      await checkRows();
      await click(".dusk-toggles button:first-child");
      await click(".dusk-toggles button:last-child");
      await wait(550);
      await checkRows();
      await shot("wide-board");
      const verifyShift = async (time, expected) => {
        await js("window.shiftTime('" + time + "')");
        await until("document.querySelector('.focus-widget')?.ariaLabel===" + JSON.stringify(expected));
        assert(await js("!document.querySelector('.focus-widget button')"));
      };
      await verifyShift("09:59:59", "距上班 00:00:01");
      await verifyShift("10:00:00", "距午休 02:00:00");
      await verifyShift("11:22:40", "距午休 00:37:20");
      await shot("shift");
      await verifyShift("12:00:00", "午休剩余 01:30:00");
      await verifyShift("13:00:00", "午休剩余 00:30:00");
      await verifyShift("12:30:00", "午休剩余 01:00:00");
      await shot("lunch");
      await verifyShift("13:30:00", "距下班 05:30:00");
      await click(".dusk-step");
      await find(".past-sync-bar");
      await until("!document.querySelector('.focus-widget')");
      await click(".dusk-step:last-of-type");
      await find(".focus-widget[data-running=true]");
      await verifyShift("19:00:00", "已下班");
      await js("window.shiftTime(null)");
      await click(".compact-calendar__trigger");
      await find(".pick-track");
      await shot("week");
      const pick = await js("document.querySelector('.pick-track [aria-current]').dataset.day");
      await js(
        "document.querySelector('.pick-track [aria-current]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))",
      );
      await find(".lane-task .past-task-check");
      assert.notEqual(await js("document.querySelector('.pick-track [aria-current]').dataset.day"), pick);
      await click(".pick-modes button:last-child");
      await until("document.querySelectorAll('.pick-track button').length===42");
      await click(".pick-nav button:first-child");
      assert(await js("!document.querySelector('.focus-widget')"));
      await shot("month");
      await click(".pick-nav button:nth-child(2)");
      await find(".focus-widget");
      await click(".compact-calendar__trigger");
      await click(".pick-footer button");
      await find(".dusk-compose");
      assert.equal(await js("document.querySelector('.dusk-compose input[type=date]').value"), pick);
      await escape();
      assert.equal(await js("document.querySelectorAll('.focus-widget').length"), 1);
      await find(".lane-task[data-task-id='task-0']");
      await js(`void (window.fireTask=(event,selector,clientY=0)=>{
         if(event==="dragstart")window.dragData=new DataTransfer();
         document.querySelector(selector).dispatchEvent(new DragEvent(event,{clientY,bubbles:true,cancelable:true,dataTransfer:window.dragData}));
      })`);
      const fromCard = '.lane-task[data-task-id="task-0"]',
        dest = '.status-lane[data-status="todo"]';
      const drag = async (event, selector, y = 0) => {
        await js("fireTask(" + JSON.stringify(event) + "," + JSON.stringify(selector) + "," + y + ")");
        await wait(65);
      };
      const baseline = await js("window.offlineCalls.filter(x=>x==='/tasks/task-0').length");
      assert.equal(baseline,2); // Planner drag and resize, before any board operations.
      const writeCount = async () => (await js("window.offlineCalls.filter(x=>x==='/tasks/task-0').length"))-baseline;
      await drag("dragstart", fromCard);
      await drag("dragover", dest);
      await find(".task-slot");
      assert(await js("document.getAnimations().some(a=>a.id==='lane-slide')"));
      await shot("drag");
      const expected = await js("document.querySelector('.task-slot').offsetTop");
      await drag("dragend", fromCard);
      await until("!document.querySelector('.task-slot,.is-vacated')");
      await drag("drop", dest);
      assert.equal(await writeCount(), 0);
      await drag("dragstart", fromCard);
      await drag("dragover", dest);
      await drag("drop", dest);
      await find(dest + " " + fromCard);
      assert.equal(await js("document.querySelector('" + dest + " " + fromCard + "').offsetTop"), expected);
      assert.equal(await writeCount(), 1);
      await drag("dragstart", fromCard);
      await drag("dragover", ".status-lane[data-status=doing]");
      await drag("drop", ".status-lane[data-status=doing]");
      await find(".status-lane[data-status=doing] " + fromCard);
      assert.equal(await writeCount(), 2);
      await js("window.rejectMove=true");
      await drag("dragstart", fromCard);
      await drag("dragover", ".status-lane[data-status=done]");
      await drag("drop", ".status-lane[data-status=done]");
      await find(".status-lane[data-status=doing] " + fromCard);
      assert.equal(await writeCount(), 3);
      await wait(360);
      await checkRows();
      const cardFor = id => '.lane-task[data-task-id="' + id + '"]';
      const ids = () => js(`[...document.querySelectorAll('${dest} .lane-task[data-task-id]')].map(el=>el.dataset.taskId)`);
      const initial = await ids();
      const reorder = async (id, reference, fraction, lane = dest) => {
        const source = cardFor(id);
        const y = await js(`(()=>{const r=${q(cardFor(reference))}.getBoundingClientRect();return Math.round(r.top+r.height*${fraction})})()`);
        await drag("dragstart", source);
        await drag("dragover", lane, y);
        const slot = await js("document.querySelector('.task-slot').offsetTop");
        await drag("drop", lane, y);
        await find(lane + " " + source);
        assert.equal(await js(q(source) + ".offsetTop"),slot);
      };
      const doingLane = '.status-lane[data-status="doing"]';
      await reorder("more-4", "more-0", .85, doingLane);
      await find(doingLane + " " + cardFor("more-0") + " + " + cardFor("more-4"));
      await reorder("more-4", "task-1", .85);
      assert.deepEqual(await ids(), initial);
      assert.equal(await js("window.offlineCalls.filter(x=>x==='/tasks/more-4').length"), 2);
      await reorder("more-5","more-1",.2);
      const swapped = await ids();
      assert.equal(swapped.indexOf("more-5")+1,swapped.indexOf("more-1"));
      await reorder("more-5","more-1",.8);
      assert.deepEqual(await ids(), initial);
      await reorder("more-5","more-3",.1);
      assert.deepEqual(await ids(), swapped);
      assert.equal(await js("window.offlineCalls.filter(x=>x==='/tasks/more-5').length"),0);
      await js("window.dispatchEvent(new Event('tongpin:task-sync'))");
      await wait(320);
      assert.deepEqual(await ids(), swapped);
      console.log("PASS timer, week/month, drag cancel/drop/restore/rollback, same-lane order, priority bounds and refresh");
      const resumeWide = await holdRequest("/tasks", ".dusk-step", ".lane-task-skeleton", "wide-loading");
      await checkRows(".lane-task-skeleton");
      await resumeWide();
      await find(".past-sync-bar");
      await find(".lane-task");
      await click(".dusk-step:last-of-type");
      await until(
        "!document.querySelector('.past-sync-bar') && document.querySelectorAll('.lane-task').length===12",
      );
      await click(".dusk-toggles button:first-child");
      await click(".dusk-toggles button:last-child");
      await wait(550);
      await hover(".lane-task__copy");
      await find(".dusk-button-glow.on-task");
      await wait(310);
      const toTodo = await hover(".status-lane[data-status=todo] .lane-task__copy");
      assert(await js(`document.querySelector(".dusk-button-glow.on-task").getAnimations().some(a=>a.effect.getKeyframes()[0].transform.includes("translate"))`));
      const pointer = () => js(`parseFloat(document.querySelector(".dusk-button-glow").style.getPropertyValue("--pointer-x"))`);
      const x0 = await pointer();
      wc.sendInputEvent({type:"mouseMove", x:toTodo.x+30, y:toTodo.y});
      await wait(80);
      assert(Math.abs((await pointer()) - x0 - 30) < 2);
      await js("document.querySelector('.app-content').dispatchEvent(new Event('scroll'))");
      await until("!document.querySelector('.dusk-button-glow')");
      wc.sendInputEvent({type:"mouseMove", x:toTodo.x+20, y:toTodo.y});
      await find(".dusk-button-glow.on-task");
      console.log("PASS horizontal glow across lanes, within a card and after scrolling");
      await hover(".compact-calendar__trigger");
      await wait(300);
      await shot("hover");
      wc.sendInputEvent({ type: "mouseMove", x: 8, y: 8 });
      await checkBacklog("board");
      assert(
        await js(
          "!document.querySelector('.layout-switcher,.lane-task .user-avatar,.dusk-filter,.dusk-board-tools button[aria-pressed]')",
        ),
      );
      await find(".lane-task");
      assert.equal(await js("document.querySelectorAll('.status-lane').length"), 3);
      const styles = await js(`Array.from({length:5},(_,i)=>{
        const card=document.querySelector(".lane-task--priority-p"+i);
        const badge=card.querySelector(".priority-badge");
        const accent=getComputedStyle(card,"::before").backgroundColor;
        return {color:getComputedStyle(badge).color,accent,text:badge.textContent};
      })`);
      assert.equal(new Set(styles.map((s) => s.color)).size, 5);
      styles.forEach((s, i) => {
        assert.equal(s.color, s.accent);
        assert.equal(s.text, "P" + i);
      });
      assert.equal(await js("document.querySelectorAll('.lane-task__copy small').length"), 10);
      const description = await js("document.querySelector('.lane-task__copy small').textContent");
      await click(".lane-task__copy");
      await find(".task-editor textarea");
      assert.equal(await js("document.querySelector('.task-editor textarea').value"), description);
      assert(
        await js(
          `['任务标题','任务说明','任务日期','优先级'].every(t=>document.querySelector('.task-editor').textContent.includes(t)) && !document.body.innerText.includes('参考素材')`,
        ),
      );
      await js("window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',metaKey:true,cancelable:true}))");
      assert(!(await js("document.querySelector('dialog[open]')!==null")));
      await shot("detail");
      await click('.task-editor button[aria-label="关闭"]');
      const resume = await holdRequest("/tasks", ".dusk-step", ".lane-task-skeleton");
      const rowHeight = await checkRows(".lane-task-skeleton");
      await resume();
      await find(".lane-task");
      await find(".past-sync-bar");
      await click(".past-sync-day-toggle");
      await shot("past");
      assert.equal(await checkRows(), rowHeight);
      assert(await js("document.querySelector('.status-lanes').ariaBusy==='false'"));
      assert.equal(
        await js("document.querySelectorAll('.lane-task .past-task-check.is-selected').length"),
        2,
      );
      await click(".past-sync-day-toggle");
      await js("window.mixedReasons=true; window.dispatchEvent(new Event('tongpin:task-sync'))");
      await until("document.querySelectorAll('.carryover-reason').length===2");
      assert(await js("!document.querySelector('.lane-task .past-task-check, .past-sync-day-toggle')"));
      assert(await js("document.querySelector('.past-sync-bar small').textContent.includes('今日已有 1 项')"));
      await shot("past-reasons");
      await js("window.mixedReasons=false; window.dispatchEvent(new Event('tongpin:task-sync'))");
      await find(".past-sync-day-toggle");
      const savedTitle = await js("document.querySelector('.lane-dashboard__summary h1').textContent");
      await click("#dusk-header .new");
      await find(".dusk-compose");
      await escape();
      assert.equal(await js("document.querySelector('.lane-dashboard__summary h1').textContent"), savedTitle);
      await click('[data-view="overview"]');
      await click(".dusk-metrics button");
      await find("dialog.dusk-dialog .dusk-results button");
      await shot("metrics");
      await js(
        `[...document.querySelectorAll("dialog.dusk-dialog .dusk-results button")].find(b=>b.textContent.includes("确认客户回访时间")).click()`,
      );
      await find(".task-editor input[readonly]");
      await find(".task-editor select:disabled");
      await click('.task-editor button[aria-label="关闭"]');
      const switches = () =>
        js(`[...document.querySelectorAll(".dusk-toggles button")].map(el=>{
        const r=el.getBoundingClientRect();
        return [r.left,r.top,r.width,r.height,el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))];
      })`);
      const originalSwitches = await switches();
      assert(originalSwitches.every((r) => r[4] && r[0] > 65));
      for (const i of [0, 1, 0, 1]) {
        const btn = "document.querySelectorAll('.dusk-toggles button')[" + i + "]";
        const old = await js(btn + ".ariaPressed");
        const [x, y, width, height] = originalSwitches[i];
        const center = { x: x + width / 2, y: y + height / 2 };
        wc.sendInputEvent({ type: "mouseMove", ...center });
        wc.sendInputEvent({ type: "mouseDown", button: "left", clickCount: 1, ...center });
        wc.sendInputEvent({ type: "mouseUp", button: "left", clickCount: 1, ...center });
        await wait(100);
        assert.deepEqual(await switches(), originalSwitches);
        await wait(425);
        assert.deepEqual(await switches(), originalSwitches);
        assert.equal(await js(btn + ".ariaPressed"), old === "true" ? "false" : "true");
        const mode = await js(
          "[...document.querySelectorAll('.dusk-toggles button')].map(b=>+!b.matches('[aria-pressed=false]')).join('')",
        );
        await shot("nav-" + mode);
        const below = mode[1] === "1" ? ".dusk-searchbar button" : ".app-content";
        assert(await js(q(below) + ".getBoundingClientRect().top>=28"), mode + " overlap");
      }
      await click(".dusk-gear");
      const slider = q("dialog.dusk-dialog input[type=range]");
      await until(slider);
      assert.deepEqual(await js("[@.min,@.max,@.value]".replaceAll("@", slider)), ["0", "90", "68"]);
      await js(
        `{const el=${slider};Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,"37");el.dispatchEvent(new Event('input',{bubbles:true}));}`,
      );
      await wait(120);
      assert.equal(await js(slider + ".value"), "37");
      await js(
        `(async()=>{const c=document.createElement('canvas');c.width=480;c.height=640;const ctx=c.getContext('2d'),g=ctx.createLinearGradient(0,0,0,640);g.addColorStop(0,'#86b7ac');g.addColorStop(1,'#1b1f44');ctx.fillStyle=g;ctx.fillRect(0,0,480,640);const b=await new Promise(r=>c.toBlob(r)),d=new DataTransfer();d.items.add(new File([b],'dusk.png',{type:'image/png'}));const el=document.querySelector('dialog.dusk-dialog input[type=file]');el.files=d.files;el.dispatchEvent(new Event('change',{bubbles:true}));})()`,
      );
      await until("document.documentElement.dataset.photo==='yes'");
      await find(".dusk-mark .mark linearGradient");
      await click("dialog.dusk-dialog .dusk-switch");
      await until("!document.querySelector('.dusk-mark .mark linearGradient')");
      await click("dialog.dusk-dialog .dusk-switch");
      await find(".dusk-mark .mark linearGradient");
      await wait(450);
      await shot("settings");
      await hover("dialog.dusk-dialog .dusk-switch");
      await find("dialog .dusk-button-glow");
      await click("dialog .dusk-switch:last-of-type");
      await until("document.documentElement.dataset.motion==='off'");
      await hover("dialog.dusk-dialog header button");
      assert(!(await js("!!document.querySelector('.dusk-button-glow')")));
      await click("dialog .dusk-switch:last-of-type");
      await until("document.documentElement.dataset.motion==='on'");
      await escape();
      await shot("custom");
      await js("sessionStorage.longBoard='yes';sessionStorage.withAppearance='yes'");
      await w.loadFile(file);
      await until("document.documentElement.dataset.photo==='yes'");
      await find(".dusk-mark .mark linearGradient");
      assert((await wallpapers.load(testAccount)).length > 100);
      assert.equal(lastColor.length,3);
      assert(lastColor[2]>lastColor[0]);
      const icon = nativeImage.createFromPath(path.join(root, "build", "icon.png"));
      const tinted = tintIcon(nativeImage, icon, lastColor);
      assert(!tinted.isEmpty());
      assert(!icon.toPNG().equals(tinted.toPNG()));
      fs.writeFileSync(path.join(out, "test-appearance.png"), tinted.resize({width:160}).toPNG());
      const ico = encodeIco(tinted);
      assert.equal(ico.readUInt16LE(4), 10);
      for (let i=0; i<10; i++) {
        const entry = 6 + i*16;
        const offset = ico.readUInt32LE(entry+12);
        const image = nativeImage.createFromBuffer(ico.subarray(offset,offset+ico.readUInt32LE(entry+8)));
        assert.equal(image.getSize().width,ico[entry]||256);
      }
      await w.loadFile(file);
      await find(".dusk-mark .mark linearGradient");
      await click(".dusk-gear");
      await until(slider);
      assert.equal(await js(slider + ".value"), "37");
      await escape();
      w.setContentSize(880, 610);
      await shot("compact");
      await click('[data-view="home"]');
      await shot("small-board");
      await checkRows();
      await checkBacklog("compact");
      assert((await js("document.querySelectorAll('.lane-task').length")) >= 42);
      assert.deepEqual(await ids(),swapped);
      console.log("PASS persisted order and adaptive mark after reload");
      assert(
        await js(
          `[...document.querySelectorAll(".lane-task__copy small")].every(el=>el.offsetHeight<=40 && el.offsetHeight>0)`,
        ),
      );
      assert(
        await js(
          "[...document.querySelectorAll('.dusk-scrollside,.app-content,.lane-dashboard')].every(el=>el.scrollWidth<=el.clientWidth+1)",
        ),
      );
      await click(".compact-calendar__trigger");
      await find(".compact-calendar__popover");
      await shot("small-date");
      await click(".pick-modes button:last-child");
      await shot("small-month");
      assert(
        await js("document.querySelector('.pick-footer').getBoundingClientRect().bottom <= innerHeight"),
      );
      await click(".compact-calendar__trigger");
      await click(".dusk-step");
      await find(".lane-task .past-task-check");
      await wait(220);
      await checkRows();
      await shot("small-past");
      w.setContentSize(1160, 900);
      await click(".dusk-gear");
      await click("dialog [aria-label='恢复默认背景']");
      await until("!document.documentElement.dataset.photo");
      await until("!document.querySelector('.dusk-mark .mark linearGradient')");
      assert.equal(await wallpapers.load(testAccount),null);
      await w.loadFile(file);
      await find(".dusk-gear");
      await click(".dusk-gear");
      await find("dialog .dusk-sample button:enabled");
      assert(!(await js("document.documentElement.dataset.photo")));
      assert.equal(lastColor, null);
      await escape();
      console.log("PASS wallpaper import, profile restore, reset, native image tint and ten ICO sizes");
    }
    const selectors = {
      home: ".lane-task",
      admin: ".admin-page",
      boss: ".boss-page",
      "member-graphs": ".member-graphs-page",
      "lora-chain": ".lora-dashboard-page",
      relations: ".relationship-map-page",
      ai: ".tp-ai-page",
      "admin-ai": ".tp-ai-admin-nav",
    };
    for (const name of views) {
      await click('.dusk-pages button[data-view="' + name + '"]');
      if (name === "relations" && (await js("!!document.querySelector('dialog .dusk-positive')")))
        await click("dialog .dusk-positive");
      await find(selectors[name]);
      await shot(name);
      if (name === "lora-chain") {
        await until("document.querySelectorAll('.dots-hour').length===48");
        assert.equal(await js("document.querySelectorAll('.dots-hour[data-kind=future]').length"), 2);
        assert.equal(await js("document.querySelectorAll('.lora-data-table').length"), 2);
        assert(await js(`[...document.querySelectorAll(".lora-kpi-grid :is(b,strong)")].every(el=>
          el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1)`));
        const rateLines = await js(`(() => {
          const note = [...document.querySelectorAll(".lora-kpi-grid b")].find(b => b.textContent.includes("成功率"));
          const node = [...note.childNodes].find(n => n.textContent.includes('成功率'));
          const start = node.textContent.indexOf("成功率");
          if (start < 0) return -1;
          const range = document.createRange();
          range.setStart(node, start);
          range.setEnd(note, note.childNodes.length);
          return new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size;
        })()`);
        assert.equal(rateLines, 1, "success rate should stay on one line with its value");
        await js("document.querySelector('.lora-chart-grid').scrollIntoView({block:'center'})");
        await wait(410);
        await shot("dot-charts");
        const r = await js("document.querySelector('.dots-plot').getBoundingClientRect().toJSON()");
        const send = (type, i) =>
          wc.sendInputEvent({
            type,
            x: Math.round(r.left + (r.width * (i + 0.5)) / 24),
            y: Math.round(r.top + r.height * 0.6),
            button: "left",
            clickCount: 1,
            modifiers: type === "mouseMove" ? ["leftButton"] : [],
          });
        send("mouseDown", 3);
        await wait(65);
        send("mouseMove", 8);
        await wait(90);
        await until("document.querySelectorAll('.dots-hour[data-lit=true]').length===6");
        await shot("dot-select");
        send("mouseUp", 8);
        await find(".hourly-dots[data-zoom=true]");
        await wait(500);
        assert.equal(await js("document.querySelector('.dots-summary strong').textContent"), "70+");
        await shot("dot-zoom");
        await click(".dots-summary button");
        await until("!document.querySelector('.hourly-dots[data-zoom=true]')");
        await wait(560);
        await click(".dots-hour[data-hour='8']");
        await find(".hourly-dots[data-zoom=true]");
        await click(".dots-summary button");
        await js("document.querySelector('.lora-table-grid').scrollIntoView({block:'start'})");
        await shot("dot-tables");
        await js("document.querySelector('.app-content').scrollTop=0");
        console.log("PASS hourly chart span, sum, zoom, reset, tables");
      }
      if (name === "home") await checkRows();
      if (name === "boss") {
        assert.equal(await js("document.querySelectorAll('.member-ledger').length"), 3);
        assert.equal(await js("document.querySelectorAll('.member-card[aria-expanded=false]').length"), 3);
        const resumeMember = await holdRequest(
          "/boss/members/22222222-2222-4222-8222-222222222222/tasks",
          ".member-card",
          ".inspector-skeleton",
          "member-loading",
        );
        await click(".member-ledger:nth-child(2) .member-card");
        await find(".inspector-task-card");
        await resumeMember();
        await wait(200);
        assert(
          await js("document.querySelector('.inspector-task-card').innerText.includes('确认发布会主视觉')"),
        );
        await click(".member-card");
        await find(".inspector-task-card");
        await shot("team");
        assert(await js("document.querySelector('.inspector-task-card').innerText.includes('与各组确认')"));
        assert(await js("document.querySelector('.inspector-task-list').innerText.includes('等待送达')"));
        assert(await js("document.querySelector('.member-card').offsetHeight<=92"));
        await click(".inspector-task-card");
        await find(".task-history-description");
        await shot("history");
        assert(
          await js(
            "document.querySelector('.task-history-owner__avatar').offsetWidth===38 && document.querySelector('.task-history-owner__avatar').offsetHeight===38",
          ),
        );
        assert(
          await js("Math.abs(document.querySelector('.task-history-layer').getBoundingClientRect().top)<1"),
        );
        await click(".task-history-drawer button[aria-label=关闭]");
        await click(".assign-task-trigger");
        await find(".assignment-composer input");
        await js("window.dispatchEvent(new Event('tongpin:task-sync'))");
        await wait(220);
        assert(await js("document.activeElement===document.querySelector('.assignment-composer input')"));
        w.setContentSize(880, 610);
        await js("document.querySelector('.assignment-composer').scrollIntoView({block:'center'})");
        await shot("form");
        assert(
          await js(
            `[...document.querySelectorAll('.member-ledger,.member-card,.team-audit,.team-stats,.boss-page,.assignment-composer,.push-composer,.receipt-board')].every(el=>el.scrollWidth<=el.clientWidth+1)`,
          ),
        );
        w.setContentSize(1160, 900);
        await js("document.querySelector('.receipt-board').scrollIntoView({block:'end'})");
        await shot("receipts");
        await click(".receipt-board__header button");
        await find(".receipt-person.is-delivered");
        await find(".receipt-person.is-acknowledged");
        await js("document.querySelector('.app-content').scrollTop=0");
        await click(".assign-task-trigger");
        await click(".team-registry .filter-row button:nth-child(3)");
        assert.equal(await js("document.querySelectorAll('.member-ledger').length"), 1);
        await click(".member-card");
        await until("document.querySelector('.inspector-task-list')?.innerText.includes('确认发布会主视觉')");
        await click(".team-registry .filter-row button:first-child");
        await click(".member-card");
        const resume = await holdRequest(
          "/boss/team",
          ".team-audit [aria-label=前一天]",
          ".member-card--skeleton",
        );
        assert.equal(await js("document.querySelector('.team-audit__score strong').innerText"), "–");
        await click(".team-audit [aria-label=后一天]");
        await find(".inspector-task-card");
        await resume();
        await wait(220);
        assert.equal(await js("document.querySelectorAll('.member-ledger').length"), 3);
        assert(await js("!window.offlineCalls.includes('/boss/notifications')"));
      }
      if (name === "relations") {
        await until(
          "!!document.querySelector('.relationship-map-host')?.shadowRoot?.querySelector('.privacy-button')",
        );
        assert(
          await js(
            "!document.querySelector('.relationship-map-host').shadowRoot.querySelector('.style-button')",
          ),
        );
        await js("window.blockLeave=true");
        const openAssignment =
          "window.notice({type:'open-task',taskId:'task-1',date:" +
          JSON.stringify(
            await js("new Date(Date.now()+8*3600000).toISOString().slice(0,10)"),
          ) +
          "})";
        await js(openAssignment);
        await wait(250);
        assert(
          await js(
            "!window.offlineCalls.includes('/tasks/task-1/assignment-viewed')&&!!document.querySelector('.relationship-map-host')",
          ),
        );
        await js("window.blockLeave=false");
        await js(openAssignment);
        await until("window.offlineCalls.includes('/tasks/task-1/assignment-viewed')");
        await find(".lane-task.is-highlighted");
        await shot("assigned");
      }
    }
    assert.deepEqual(errors, []);
    console.log("PASS", role, views.join(","));
  } catch (e) {
    await shot("failure");
    console.error(await js("document.body.innerText.slice(0,420)"), errors);
    throw e;
  } finally {
    w.destroy();
  }
}
app.on("window-all-closed", () => {});
app
  .whenReady()
  .then(async () => {
    if (process.argv.includes("--boss-only")) {
      await run("boss", ["home", "boss", "member-graphs", "lora-chain", "ai"]);
      app.exit(0);
      return;
    }
    await run("member", ["home", "relations", "ai"]);
    await run("boss", ["home", "boss", "member-graphs", "lora-chain", "ai"]);
    await run("admin", ["admin", "admin-ai"]);
    app.exit(0);
  })
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });

"use strict";
const { execFile } = require("node:child_process");
const path = require("node:path");
const catalog = require("./ai-cli-catalog.json");

const { visibleLine, invokeTerminal } = require("./ai-cli-terminal.cjs");

// The five built-ins never use a shell, inherited Node flags,
// model-authored argv, renderer paths, raw stdout, stderr or file contents.
function executeCli(command, target, signal) {
  const env = { ELECTRON_RUN_AS_NODE: "1" };
  for (const key of ["HOME", "USERPROFILE", "SystemRoot", "TEMP", "TMP", "TMPDIR"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const args = [path.join(__dirname, "tongpin-cli.cjs"), command];
  if (target) args.push("--selection-stdin");
  return new Promise((resolve, reject) => {
    const child = execFile(process.execPath, args, {
      shell: false, windowsHide: true, env, signal, timeout: 30000,
      killSignal: "SIGKILL", maxBuffer: 4096, encoding: "utf8",
    }, (error, stdout) => {
      if (error) return reject(Error(error.killed ? "timeout" : "unreadable"));
      try { resolve(JSON.parse(stdout)); } catch { reject(Error("invalid")); }
    });
    child.stdin.on("error", () => reject(Error("unreadable")));
    child.stdin.end(target ? JSON.stringify(target) : undefined);
  });
}

function formatSummary(command, data) {
  const n = value => {
    if (!Number.isSafeInteger(value) || value < 0) throw Error();
    return value;
  };
  const gib = bytes => (n(bytes) / 1073741824).toFixed(2) + " GiB";
  switch (command) {
    case "disk": return "主目录所在磁盘可用 " + gib(data.available) + "，共 " + gib(data.total);
    case "system": {
      const name = { darwin: "macOS · Darwin", win32: "Windows", linux: "Linux" }[data.platform];
      if (typeof name !== "string" || !/^[\d.]{1,32}$/.test(data.release) || !["x64","arm64","ia32"].includes(data.arch)) throw Error();
      return name + " " + data.release + " · " + data.arch + " · " + n(data.cores) + " 个逻辑处理器 · 内存 " + gib(data.memory);
    }
    case "count": return n(data.lines) + " 行，" + n(data.bytes) + " 字节";
    case "folder": return "第一层共 " + n(data.files) + " 个文件，" + n(data.folders) + " 个文件夹，其他 " + n(data.other) + " 项";
    case "sha256":
      if (typeof data.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(data.sha256)) throw Error();
      return "SHA-256 校验值\n\n`" + data.sha256 + "`";
    default: throw Error();
  }
}

async function verifyCliAccess({ session, accountId, mode, apiUrl, fetchImpl, signal }) {
  if (!session?.user || session.user.id !== accountId || !["member","boss"].includes(session.user.role) || !session.accessToken) return false;
  const url = new URL("/api/ai/status", apiUrl);
  if (url.protocol !== "https:" && url.hostname !== "127.0.0.1") return false;
  const response = await fetchImpl(url.href, {
    headers: { Authorization: "Bearer " + session.accessToken, "X-Tongpin-Account": accountId },
    redirect: "error", cache: "no-store", credentials: "omit",
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  if (!response.ok) return false;
  const status = await response.json();
  return status?.accessGranted === true && status.configured === true &&
    Array.isArray(status.computerTiers) && status.computerTiers.includes(mode);
}

function createCliHost({ assertSender, currentMember, authorize, pick, confirm, share, computerBusy = () => false, invoke = invokeTerminal, execute = executeCli }) {
  let active;
  const attempts = new Set();
  const cancelled = { state: "cancelled" };
  return {
    isActive: () => Boolean(active),
    cancel(id) {
      if (active && (id === undefined || id === active.id)) active.controller.abort();
    },
    async run(event, input) {
      assertSender(event);
      if (active || computerBusy()) return { state: "busy" };
      const custom = input?.command === "run";
      const fields = custom ? "accountId,command,id,mode,script" : "accountId,command,id,mode";
      if (!input || typeof input !== "object" || Object.keys(input).sort().join() !== fields ||
        (custom && !visibleLine(input.script)) ||
        !["quick", "standard", "deep", "pro"].includes(input.mode) ||
        typeof input.id !== "string" || !/^[0-9a-f-]{36}$/i.test(input.id) ||
        typeof input.accountId !== "string" || !input.accountId || input.accountId.length > 160 ||
        typeof input.command !== "string" || !Object.hasOwn(catalog, input.command)) {
        return { state: "error", message: "命令不受支持" };
      }
      const { id, accountId, command, mode, script } = input;
      if (attempts.has(id)) return {state:"error",message:"该命令已经处理，请先核实结果"};
      if (custom) attempts.add(id);
      let launched = false;
      const { target, label } = catalog[command];
      const controller = new AbortController();
      active = { id, controller };
      const { signal } = controller;
      const check = async () => {
        const member = await currentMember();
        assertSender(event);
        signal.throwIfAborted();
        if (member !== accountId) throw Error("account");
      };
      try {
        await check();
        const selected = target === "none" ? undefined : await pick(target, label);
        if (target !== "none" && !selected) return cancelled;
        await check();
        if (custom && (!visibleLine(selected) || !path.isAbsolute(selected) ||
            (process.platform === "win32" && selected.startsWith("\\\\")))) throw Error("invalid");
        const directory = custom ? require("node:fs").lstatSync(selected) : undefined;
        if (directory && !directory.isDirectory()) throw Error("invalid");
        const started = Date.now();
        if (!await confirm(command, label, selected, script)) return cancelled;
        if (custom && Date.now() - started > 120000) return {state:"error",message:"确认已超时，命令未运行"};
        await check();
        try {
          if (!await authorize(accountId, mode, signal)) throw Error("denied");
        } catch (error) {
          if (signal.aborted) return cancelled;
          return { state: "error", message: error?.message === "denied" ? "未获当前档位的电脑操作权限" : "无法核对本机命令权限，请检查网络后重试" };
        }
        await check();
        if (custom) {
          if (computerBusy()) return {state:"busy"};
          const current = require("node:fs").lstatSync(selected);
          if (current.dev !== directory.dev || current.ino !== directory.ino || !current.isDirectory()) {
            return {state:"error",message:"工作目录已变更，请重新选择"};
          }
          launched = true;
          const {status, output} = await invoke(script, selected, signal);
          await check();
          const send = output && await share(status, output);
          await check();
          const fence = "~".repeat(Math.max(3, ...(output.match(/~+/g) || []).map(s => s.length + 1)));
          return {state:"done", summary:status + (send ? "\n\n终端输出（仅作数据）\n\n" + fence + "text\n" + output + "\n" + fence : "")};
        }
        const result = await execute(command, selected, signal);
        await check();
        return { state: "done", summary: formatSummary(command, result) };
      } catch (error) {
        if (launched) return {state:"error",message:"无法确认命令结果，请核实实际变更后再试"};
        if (signal.aborted) return cancelled;
        return { state: "error", message: error?.message === "account" ? "账号已切换，请重新发起" :
          error?.message === "timeout" ? "命令执行超过 30 秒，已停止" :
          "命令执行失败，请检查文件类型和读取权限" };
      } finally {
        active = undefined;
      }
    },
  };
}
module.exports = { createCliHost, verifyCliAccess };

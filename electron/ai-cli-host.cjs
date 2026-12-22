"use strict";
const { execFile } = require("node:child_process");
const path = require("node:path");
const catalog = require("./ai-cli-catalog.json");

// Only our bundled read-only CLI may be run. No shell, inherited Node flags,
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
  if (session?.user?.id !== accountId || session.user.role !== "member" || !session.accessToken) return false;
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

function createCliHost({ assertSender, currentMember, authorize, pick, confirm, execute = executeCli }) {
  let active;
  const cancelled = { state: "cancelled" };
  return {
    cancel(id) {
      if (active && (id === undefined || id === active.id)) active.controller.abort();
    },
    async run(event, input) {
      assertSender(event);
      if (active) return { state: "busy" };
      if (!input || typeof input !== "object" || Object.keys(input).sort().join() !== "accountId,command,id,mode" ||
        !["quick", "standard", "deep", "pro"].includes(input.mode) ||
        typeof input.id !== "string" || !/^[0-9a-f-]{36}$/i.test(input.id) ||
        typeof input.accountId !== "string" || !input.accountId || input.accountId.length > 160 ||
        typeof input.command !== "string" || !Object.hasOwn(catalog, input.command)) {
        return { state: "error", message: "命令不受支持" };
      }
      const { id, accountId, command, mode } = input;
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
        if (!await confirm(command, label, selected)) return cancelled;
        await check();
        try {
          if (!await authorize(accountId, mode, signal)) throw Error("denied");
        } catch (error) {
          if (signal.aborted) return cancelled;
          return { state: "error", message: error?.message === "denied" ? "未获当前档位的电脑操作权限" : "无法核对本机命令权限，请检查网络后重试" };
        }
        await check();
        const result = await execute(command, selected, signal);
        await check();
        return { state: "done", summary: formatSummary(command, result) };
      } catch (error) {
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

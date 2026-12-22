"use strict";
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");

// The exact single line displayed by the native confirmation is passed to
// the platform shell. No PATH resolution of the shell itself or login profile.
function visibleLine(line) {
  return typeof line === "string" && line.length <= 320 && Boolean(line.trim()) &&
    !/[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u.test(line);
}

function shellSpec(line) {
  const env = {};
  for (const key of ["HOME", "USER", "USERPROFILE", "SystemRoot", "TEMP", "TMP", "TMPDIR", "APPDATA", "LOCALAPPDATA", "ProgramFiles", "ProgramFiles(x86)", "ProgramData"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  if (process.platform === "win32") {
    const system = path.join(env.SystemRoot, "System32");
    const powershell = path.join(system, "WindowsPowerShell", "v1.0", "powershell.exe");
    // Keep the Windows runtime environment (not credentials or CI variables).
    for (const key of ["PATH", "PATHEXT", "ComSpec", "SystemDrive", "windir", "USERNAME", "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS"]) {
      if (process.env[key]) env[key] = process.env[key];
    }
    // Windows PowerShell amends PSModulePath at startup even if provided by
    // the parent. Resolve built-ins from its own modules, after startup.
    return { file:powershell, args:["-NoLogo","-NoProfile","-NonInteractive","-Command",
      "$env:PSModulePath = $PSHOME + '\\Modules'; " +
      "[Console]::OutputEncoding=[Text.UTF8Encoding]::new(); $ErrorActionPreference='Stop'; " + line +
      "\r\n$ok = $?; if ($LASTEXITCODE) { exit $LASTEXITCODE }; if (!$ok) { exit 1 }; exit 0"], env };
  }
  env.PATH = "/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin";
  env.LANG = "en_US.UTF-8";
  return process.platform === "darwin"
    ? {file:"/bin/zsh", args:["-f", "-c", line], env}
    : {file:"/bin/sh", args:["-c", line], env};
}

function invokeTerminal(line, cwd, signal, timeout = 300000) {
  if (!visibleLine(line) || !path.isAbsolute(cwd) || !fs.lstatSync(cwd).isDirectory()) throw Error("invalid");
  signal.throwIfAborted();
  const win = process.platform === "win32";
  const {file,args,env} = shellSpec(line);
  return new Promise((resolve,reject) => {
    const child = spawn(file,args,{ cwd,env,stdio:["pipe","pipe","pipe"],shell:false,windowsHide:true,detached:!win });
    // Give non-interactive shells a valid input handle followed by EOF.
    child.stdin.on("error", () => {});
    child.stdin.end();
    let captured = Buffer.alloc(0);
    let truncated = false, stopped = "";
    const collect = chunk => {
      const remaining = 4096 - captured.length;
      if (chunk.length > remaining) truncated = true;
      if (remaining) captured = Buffer.concat([captured,chunk.subarray(0,remaining)]);
    };
    child.stdout.on("data",collect);
    child.stderr.on("data",collect);
    const stop = reason => {
      if (stopped || !child.pid) return;
      stopped = reason;
      if (win) {
        if (child.exitCode === null) {
          const kill = spawn(path.join(env.SystemRoot,"System32","taskkill.exe"),
            ["/PID",String(child.pid),"/T","/F"],{windowsHide:true,stdio:"ignore",env,timeout:1500});
          kill.on("error",()=>child.kill());
          kill.on("exit",()=>{ if (child.exitCode === null) child.kill(); });
        }
      } else {
        try { process.kill(-child.pid,"SIGKILL"); } catch { child.kill(); }
      }
      child.stdout.destroy();
      child.stderr.destroy();
    };
    const cancel = () => stop("已请求停止");
    const timer = setTimeout(()=>stop("执行超时"),timeout);
    signal.addEventListener("abort",cancel,{once:true});
    // A descendant can keep the output pipes open after PowerShell exits.
    // Drain available output, then stop waiting on inherited handles.
    let drain;
    if (win) child.once("exit", () => {
      drain = setTimeout(() => {
        truncated = true;
        child.stdout.destroy();
        child.stderr.destroy();
      }, 1500);
    });
    const cleanup = () => {
      clearTimeout(timer);
      clearTimeout(drain);
      signal.removeEventListener("abort",cancel);
    };
    child.once("error",()=>{ cleanup(); reject(Error("start")); });
    child.once("close", code => {
      cleanup();
      const status = stopped || !Number.isInteger(code)
        ? (stopped || "命令中断") + "，请核实实际变更后再试"
        : "退出码 " + code + (code ? "，可能已有部分变更" : "");
      const text = captured.toString("utf8").replace(/\r\n/g,"\n")
        .replace(/[^\n\t]+/gu, row => row.replace(/[\p{C}\p{Default_Ignorable_Code_Point}]/gu,"�")).replace(/\n+$/u,"");
      const output = text.slice(0,800) + (truncated || text.length > 800 ? "\n…（已截断）" : "");
      resolve({status,output});
    });
  });
}

module.exports = { visibleLine, invokeTerminal };

#!/usr/bin/env node
"use strict";
// Standalone and Electron both call this entry. stdout is a single JSON record.
// Local names, paths and file contents never go to stdout or stderr.
const fs = require("node:fs/promises");
const { constants } = require("node:fs");
const os = require("node:os");
const { createHash } = require("node:crypto");
const catalog = require("./ai-cli-catalog.json");

async function inspect(command, target) {
  if (command === "run" || !Object.hasOwn(catalog, command) || (catalog[command].target !== "none") !== Boolean(target)) throw Error();
  if (command === "disk") {
    const { bavail, bsize, blocks } = await fs.statfs(os.homedir());
    return { available: bavail * bsize, total: blocks * bsize };
  }
  if (command === "system") {
    return { platform: process.platform, release: os.release().split("-")[0], arch: process.arch, cores: os.cpus().length, memory: os.totalmem() };
  }
  if (process.platform === "win32" && /^\\\\/.test(target)) throw Error();
  const stat = await fs.lstat(target);
  if (command === "folder") {
    if (!stat.isDirectory()) throw Error();
    let files = 0, folders = 0, other = 0;
    for await (const entry of await fs.opendir(target)) {
      if (entry.isDirectory()) folders++;
      else if (entry.isFile()) files++;
      else other++;
    }
    return { files, folders, other };
  }
  if (!stat.isFile()) throw Error();
  const handle = await fs.open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.dev !== stat.dev || opened.ino !== stat.ino) throw Error();
    const hash = command === "sha256" ? createHash("sha256") : null;
    let lines = 0, bytes = 0, last;
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      bytes += chunk.length;
      if (hash) hash.update(chunk);
      else {
        if (chunk.includes(0)) throw Error();
        for (const byte of chunk) {
          if (byte === 13 || (byte === 10 && last !== 13)) lines++;
          last = byte;
        }
      }
    }
    const end = await handle.stat();
    if (bytes !== opened.size || opened.mtimeMs !== end.mtimeMs || bytes !== end.size) throw Error();
    if (hash) return { sha256: hash.digest("hex") };
    return { lines: lines + Number(bytes > 0 && last !== 10 && last !== 13), bytes };
  } finally { await handle.close(); }
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "--help" && !args.length) {
    console.log("tongpin-cli <command> [path]\n" + Object.entries(catalog).filter(([id]) => id !== "run").map(([id, item]) => id + "  " + item.label).join("\n"));
    return;
  }
  if (args.length > 1) throw Error();
  let target = args[0];
  if (target === "--selection-stdin") {
    let input = "";
    process.stdin.setEncoding("utf8");
    for await (const chunk of process.stdin) {
      input += chunk;
      if (input.length > 32768) throw Error();
    }
    target = JSON.parse(input);
    if (typeof target !== "string" || !target) throw Error();
  }
  console.log(JSON.stringify(await inspect(command, target)));
}
main().catch(() => {
  process.stderr.write("无法读取目标或命令不受支持，请检查文件和参数\n");
  process.exitCode = 1;
});

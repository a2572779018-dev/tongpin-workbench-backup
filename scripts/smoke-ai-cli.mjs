// Local synthetic account + planner. Actual Tongpin renderer, Electron IPC and CLI process.
import { createServer } from "vite";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
const profile = await mkdtemp(path.join(tmpdir(), "tongpin-cli-test-"));
const server = await createServer({ server: { host: "127.0.0.1", port: 0, open: false, hmr: false }, logLevel:"error",
  plugins: [{ name: "cli-fixture", configureServer(server) {
  server.middlewares.use("/api/ai/status", (req, res) => {
    if (req.headers["x-tongpin-account"] !== "conversation-acceptance-synthetic" || req.headers.authorization !== "Bearer synthetic-only") {
      res.writeHead(403).end(); return;
    }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ configured:true, accessGranted:true, computerTiers:["deep"] }));
  });
  } }],
});
try {
  await server.listen();
  const origin = "http://127.0.0.1:" + server.httpServer.address().port;
  const child = spawn(createRequire(import.meta.url)("electron"), ["scripts/smoke-ai-cli-main.cjs"], {
    env: { ...process.env, TONGPIN_PROBE_PROFILE: profile, TONGPIN_API_URL: origin, VITE_DEV_SERVER_URL: origin + "/scripts/ai-conversation-acceptance.html?cli=1&run=cli&fast=1" },
    stdio: ["ignore", "pipe", "inherit"], timeout: 60000, killSignal: "SIGKILL",
  });
  let evidence = "";
  child.stdout.on("data", chunk => {
    process.stdout.write(chunk);
    evidence += chunk.toString();
  });
  const exitCode = await new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code, signal) => resolve(code ?? signal));
  });
  if (exitCode !== 0 || !evidence.includes("CLI Smoke OK:")) {
    throw Error("Electron CLI check incomplete (exit " + exitCode + ")");
  }
} finally {
  await server.close();
  await rm(profile, { recursive: true, force: true });
}

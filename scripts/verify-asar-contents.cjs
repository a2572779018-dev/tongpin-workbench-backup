"use strict";

const fs = require("node:fs");
const path = require("node:path");
const asar = require("@electron/asar");
const { verifyPackagedComputerUseRuntime } = require("./verify-computer-use-runtime.cjs");
const { verifyPackagedOpenSquillaRouter } = require("./opensquilla-router/verify-packaged.cjs");

const archivePath = process.argv[2];
const targetIndex = process.argv.indexOf("--target");
const target = targetIndex >= 0 ? process.argv[targetIndex + 1] : null;
if (!archivePath || !path.isAbsolute(path.resolve(archivePath))) {
  throw new Error(
    "Usage: node scripts/verify-asar-contents.cjs <app.asar> [--target win32-x64|darwin-universal]",
  );
}
if (
  targetIndex >= 0 &&
  target !== "win32-x64" &&
  target !== "darwin-universal"
) {
  throw new Error("Unsupported packaged runtime target");
}
const resolvedArchive = path.resolve(archivePath);
if (!fs.statSync(resolvedArchive).isFile()) {
  throw new Error("Packaged app.asar was not found");
}

const entries = new Set(
  asar.listPackage(resolvedArchive).map((entry) => entry.replaceAll("\\", "/")),
);
const required = [
  "/electron/main.cjs",
  "/electron/preload.cjs",
  "/electron/ai-cli-catalog.json",
  "/electron/ai-cli-host.cjs",
  "/electron/ai-cli-terminal.cjs",
  "/electron/tongpin-cli.cjs",
  "/electron/app-config.json",
  "/electron/credential-vault.cjs",
  "/electron/safe-storage-adapter.cjs",
  "/electron/secure-session-binding-store.cjs",
  "/electron/relationship-member-verifier.cjs",
  "/electron/relationship-graph-vault.cjs",
  "/electron/ai-source-policy.cjs",
  "/electron/media-permission-policy.cjs",
  "/THIRD_PARTY_NOTICES.md",
  "/AI_DOCUMENT_LIBRARY_NOTICES.md",
  "/package.json",
];
for (const entry of required) {
  if (!entries.has(entry)) {
    throw new Error(`Packaged app.asar is missing ${entry}`);
  }
}

// PDF/PPT/DOCX code is browser-bundled by Vite. A Node-only native canvas
// dependency must not enter a desktop archive or break universal architecture
// merging; it is neither needed nor loaded in the sandboxed renderer.
if ([...entries].some(entry => entry.startsWith("/node_modules/@napi-rs/canvas"))) {
  throw new Error("Packaged app unexpectedly includes Node-only canvas binaries");
}
if (![...entries].some(entry => /^\/dist\/renderer\/assets\/pdf\.worker[^/]*\.mjs$/.test(entry))) {
  throw new Error("Packaged app is missing the bundled PDF text worker");
}

const packagedConfig = JSON.parse(
  asar
    .extractFile(resolvedArchive, "electron/app-config.json")
    .toString("utf8"),
);
if (
  packagedConfig.apiUrl !== "https://notify.samhubs.com" ||
  packagedConfig.updateUrl !== "https://notify.samhubs.com/releases"
) {
  throw new Error(
    "Packaged app API or update URL is not the production endpoint",
  );
}

const appUpdatePath = path.join(
  path.dirname(resolvedArchive),
  "app-update.yml",
);
const appUpdateConfig = fs.readFileSync(appUpdatePath, "utf8");
if (
  !/^url:\s*https:\/\/notify\.samhubs\.com\/releases\s*$/m.test(
    appUpdateConfig,
  )
) {
  throw new Error(
    "Packaged updater feed is not the production release endpoint",
  );
}

const packagedPackage = JSON.parse(
  asar.extractFile(resolvedArchive, "package.json").toString("utf8"),
);
const expectedVersion = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8"),
).version;
if (packagedPackage.version !== expectedVersion) {
  throw new Error(
    `Packaged app version ${packagedPackage.version} does not match ${expectedVersion}`,
  );
}

if (target) {
  verifyPackagedComputerUseRuntime({
    archivePath: resolvedArchive,
    archiveEntries: entries,
    target,
  });
}

const openSquilla = verifyPackagedOpenSquillaRouter({ archivePath: resolvedArchive, archiveEntries: entries });
process.stdout.write(`Verified OpenSquilla router (onnxruntime-web ${openSquilla.onnxruntimeWeb}, ${(openSquilla.bundleBytes / 1048576).toFixed(1)} MiB model, ${(openSquilla.runtimeBytes / 1048576).toFixed(1)} MiB runtime).\n`);
process.stdout.write(`Verified ${required.length} required app.asar entries.\n`);

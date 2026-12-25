"use strict";

// macOS-only, local candidate. Run from the checkout after building dist/renderer.
// Never writes to /Applications, starts the app, uses credentials or publishes.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { createRequire } = require("node:module");
const root = fs.realpathSync(process.cwd());
const local = createRequire(path.join(root, "package.json"));
const asar = local("@electron/asar");
const name = "同频暮色";
const slug = "tongpin-dusk-real-preview";
const identifier = "com.tongpin.preview.workspace";
const source = "/Applications/同频.app";
const sourceAsar = path.join(source, "Contents/Resources/app.asar");
const renderer = path.join(root, "dist/renderer");
const license = path.join(root, "src/dusk/assets/OFL-Geist.txt");
const out = path.join(root, "artifacts/dusk");
const appFile = name + ".app";
const run = (exe, args) => execFileSync(exe, args, { stdio: "inherit" });
const read = (p) => fs.readFileSync(p, "utf8");
const headerHash = (file) =>
  crypto.createHash("sha256").update(asar.getRawHeader(file).headerString).digest("hex");
const sign = (file, id) =>
  run("/usr/bin/codesign", ["--force", "--sign", "-", "--timestamp=none", "--identifier", id, file]);
const verify = (file) => run("/usr/bin/codesign", ["--verify", "--strict", "--deep", file]);

function patchOnce(source, original, replacement) {
  assert.equal(source.split(original).length, 2, "Unexpected 0.1.55 marker: " + original);
  return source.replace(original, () => replacement);
}

function previewMain(code) {
  // Reuse the existing packaged-preview profile. Keep all IPC and permissions.
  code = patchOnce(code, '"tongpin-ai-cli-preview"', JSON.stringify(slug));
  code = patchOnce(code, '"同频 CLI 预览"', JSON.stringify(name));
  code = patchOnce(code, "  configureUpdater();", "  if (!isCliPreview) configureUpdater();");
  code = patchOnce(
    code,
    '  app.setPath("sessionData", profile);',
    '  app.setPath("sessionData", profile);\n  autoUpdater.autoDownload = false;\n  autoUpdater.autoInstallOnAppQuit = false;',
  );
  assert(code.includes('app.setPath("userData", profile);'));
  assert(code.includes('path.join(app.getPath("appData"), cliPreviewName)'));
  assert(code.includes("if (isDevelopment || !app.isPackaged || isCliPreview) return;"));
  assert(code.includes("if (!isDevelopment && app.isPackaged && !isCliPreview)"));
  code = patchOnce(
    code,
    "width: 1440,",
    "width: Math.min(1160, screen.getPrimaryDisplay().workAreaSize.width - 32),",
  );
  code = patchOnce(
    code,
    "height: 920,",
    "height: Math.min(900, screen.getPrimaryDisplay().workAreaSize.height - 32),",
  );
  code = patchOnce(code, "minWidth: 1050,", "minWidth: 880,");
  code = patchOnce(code, "minHeight: 680,", "minHeight: 610,");
  code = patchOnce(code, "trafficLightPosition: { x: 16, y: 15 }", "trafficLightPosition: { x: 9, y: 6 }");
  code = patchOnce(code, 'backgroundColor: "#f4efe4"', 'backgroundColor: "#0e0e10"');
  return code;
}

function relabel(bundle, digest, previous) {
  // Match electron-builder's helper naming, keeping each helper's existing role.
  run("/usr/bin/python3", [
    "-c",
    String.raw`
from pathlib import Path
import plistlib, sys
bundle, name, prefix, digest, previous = sys.argv[1:]
base = Path(bundle) / "Contents"
def change(folder, old, new, suffix):
    info = folder / "Info.plist"
    p = plistlib.loads(info.read_bytes())
    if p["CFBundleIdentifier"] != "com.tongpin.workbench" + suffix or p["CFBundleExecutable"] != old:
        raise ValueError("Unexpected installed app or helper identifier")
    p["CFBundleIdentifier"] = prefix + suffix
    p["CFBundleExecutable"] = new
    p["CFBundleDisplayName"] = new
    if not suffix:
        integrity = p["ElectronAsarIntegrity"]["Resources/app.asar"]
        if integrity["algorithm"] != "SHA256" or integrity["hash"] != previous:
            raise ValueError("Source archive integrity mismatch")
        p["CFBundleName"] = name
        integrity["hash"] = digest
    (folder / "MacOS" / old).rename(folder / "MacOS" / new)
    info.write_bytes(plistlib.dumps(p, sort_keys=False))
for kind in ["", "GPU", "Plugin", "Renderer"]:
    role = " Helper" + (" (" + kind + ")" if kind else "")
    src = base / "Frameworks" / ("同频" + role + ".app")
    change(src / "Contents", "同频" + role, name + role, ".helper" + ("." + kind if kind else ""))
    src.rename(base / "Frameworks" / (name + role + ".app"))
change(base, "同频", name, "")
`,
    bundle,
    name,
    identifier,
    digest,
    previous,
  ]);
  for (const kind of ["", "GPU", "Plugin", "Renderer"]) {
    const file = name + " Helper" + (kind ? " (" + kind + ")" : "") + ".app";
    sign(path.join(bundle, "Contents/Frameworks", file), identifier + ".helper" + (kind ? "." + kind : ""));
  }
}

async function main() {
  assert.equal(process.platform, "darwin");
  assert.equal(local("./package.json").version, "0.1.55");
  assert(fs.statSync(path.join(renderer, "index.html")).size > 0);
  assert(read(license).includes("SIL OPEN FONT LICENSE"));
  const srcMeta = JSON.parse(asar.extractFile(sourceAsar, "package.json").toString());
  assert.equal(srcMeta.version, "0.1.55");
  assert.equal(srcMeta.name, "tongpin-workbench");
  assert.equal(srcMeta.main, "electron/main.cjs");
  const sourceHash = headerHash(sourceAsar);
  verify(source);
  fs.mkdirSync(out, { recursive: true });
  assert.equal(fs.realpathSync(out), out, "Use a local, non-symlinked output directory.");
  const stage = fs.mkdtempSync(path.join(out, ".dusk-local-"));
  try {
    const bundle = path.join(stage, appFile);
    const payload = path.join(stage, "payload");
    const resources = path.join(bundle, "Contents/Resources");
    const archive = path.join(resources, "app.asar");
    run("/bin/cp", ["-cRP", source, bundle]);
    assert.equal(fs.realpathSync(resources), resources);
    asar.extractAll(sourceAsar, payload);
    const dist = path.join(payload, "dist/renderer");
    // Move only files from our private copy aside, never merge stale chunks.
    fs.renameSync(dist, path.join(stage, "old-renderer"));
    fs.cpSync(renderer, dist, { recursive: true, errorOnExist: true, force: false });
    fs.copyFileSync(license, path.join(payload, "OFL-Geist.txt"));
    const meta = { ...srcMeta, name: slug, productName: name };
    fs.writeFileSync(path.join(payload, "package.json"), JSON.stringify(meta, null, 2) + "\n");
    const entry = path.join(payload, srcMeta.main);
    const expectedMain = previewMain(read(entry));
    fs.writeFileSync(entry, expectedMain);
    run(process.execPath, ["--check", entry]);

    // Repack independently. Retain signed native files as provided by the installed app.
    const built = path.join(stage, "app.asar");
    await asar.createPackageWithOptions(payload, built, {
      unpackDir: "{electron/opensquilla-router,node_modules/@trycua,node_modules/@ubjs}",
    });
    for (const item of asar.listPackage(built)) {
      const file = item.slice(1);
      const stat = asar.statFile(built, file);
      if (!stat.unpacked || stat.files || stat.link) continue;
      const actual = fs.readFileSync(path.join(archive + ".unpacked", file));
      assert.equal(crypto.createHash("sha256").update(actual).digest("hex"), stat.integrity.hash, file);
    }
    fs.renameSync(built, archive);
    const updateConfig = path.join(resources, "app-update.yml");
    const config = read(updateConfig).replace(
      /^updaterCacheDirName:.+$/m,
      "updaterCacheDirName: " + slug + "-updater",
    );
    assert(config.includes("updaterCacheDirName: " + slug + "-updater"));
    fs.writeFileSync(updateConfig, config);
    const icon = path.join(root, "src/dusk/assets/Dusk.icns");
    assert(fs.existsSync(icon), "Use the original Dusk icon");
    {
      assert.equal(fs.readFileSync(icon).subarray(0, 4).toString(), "icns");
      fs.copyFileSync(icon, path.join(resources, "icon.icns"));
    }
    relabel(bundle, headerHash(archive), sourceHash);
    sign(bundle, identifier);
    verify(bundle);
    assert.equal(asar.extractFile(archive, srcMeta.main).toString(), expectedMain);
    assert.equal(JSON.parse(asar.extractFile(archive, "package.json").toString()).name, slug);
    assert(
      asar
        .extractFile(archive, "dist/renderer/index.html")
        .equals(fs.readFileSync(path.join(renderer, "index.html"))),
    );
    assert(asar.extractFile(archive, "OFL-Geist.txt").equals(fs.readFileSync(license)));
    run(process.execPath, [
      path.join(root, "scripts/verify-asar-contents.cjs"),
      archive,
      "--target",
      "darwin-universal",
    ]);
    assert.equal(headerHash(sourceAsar), sourceHash);
    verify(source);

    const parent = fs.existsSync(path.join(out, appFile))
      ? fs.mkdtempSync(path.join(out, "candidate-"))
      : out;
    const destination = path.join(parent, appFile);
    assert(!fs.lstatSync(destination, { throwIfNoEntry: false }), "Refusing to replace an existing file");
    fs.renameSync(bundle, destination);
    console.log("Verified local preview:", destination);
  } finally {
    // stage is a private mkdtemp result, never a user-supplied or shared directory.
    if (path.dirname(stage) === out && path.basename(stage).startsWith(".dusk-local-")) {
      fs.rmSync(stage, { recursive: true, force: true });
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

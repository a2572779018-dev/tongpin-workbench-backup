const path = require("node:path");
const fs = require("node:fs/promises");
const { createHash } = require("node:crypto");
const { atomicWritePrivateFile } = require("./relationship-graph-vault.cjs");

const hash = data => createHash("sha256").update(data).digest("hex");
const MAX_BYTES = 20 * 1024 * 1024;

function checkImage(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4 || bytes.length > MAX_BYTES ||
      bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) {
    throw new Error("背景图片无效");
  }
}

// Missing file means the old IndexedDB profile may still need migration.
// An empty file explicitly records a reset, even if the old image still exists.
function createWallpaperStore(directory, currentAccount, nativeImage) {
  async function file(account) {
    if (!account || typeof account !== "string" || account !== await currentAccount()) {
      throw new Error("账号已切换");
    }
    return path.join(directory, "wallpapers", hash(account) + ".jpg");
  }
  let writing = Promise.resolve();
  return {
    async load(account) {
      await writing;
      const target = await file(account);
      try {
        const data = await fs.readFile(target);
        if (target !== await file(account)) throw new Error("账号已切换");
        if (!data.length) return null;
        checkImage(data);
        return data;
      } catch (error) {
        if (error.code === "ENOENT") return undefined;
        throw error;
      }
    },
    save(account, bytes, importOnly = false) {
      const saveImage = async () => {
        const target = await file(account);
        if (importOnly) {
          try {
            await fs.access(target);
            return false; // A later selection or reset takes precedence over the old database.
          } catch (error) {
            if (error.code !== "ENOENT") throw error;
          }
        }
        if (bytes !== null) {
          checkImage(bytes);
          const image = nativeImage.createFromBuffer(Buffer.from(bytes));
          const {width, height} = image.getSize();
          if (image.isEmpty() || !width || !height || Math.max(width, height) > 2560) {
            throw new Error("背景图片无效");
          }
        }
        await atomicWritePrivateFile(target, bytes ?? Buffer.alloc(0));
        return true;
      };
      const result = writing.then(saveImage);
      writing = result.catch(() => {});
      return result;
    },
  };
}

// Use the signed app's own artwork. Only its pigment changes, never the glyph
// or the alpha mask. Electron bitmaps on macOS and Windows are premultiplied BGRA.
function tintIcon(nativeImage, original, rgb) {
  if (!rgb) return original;
  const size = original.getSize();
  const data = original.toBitmap();
  for (let i = 0; i < data.length; i += 4) {
    const b = data[i], g = data[i+1], r = data[i+2];
    const chroma = Math.max(r,g,b) - Math.min(r,g,b);
    if (data[i+3] === 0 || chroma < 9) continue;
    const brightness = (r * .30 + g * .59 + b * .11) / 255;
    for (let channel = 0; channel < 3; channel++) {
      const tint = rgb[2-channel];
      const value = brightness < .55 ? tint * brightness / .55
        : tint + (data[i+3] - tint) * (brightness - .55) / .45;
      data[i+channel] = Math.max(0, Math.min(data[i+3], Math.round(value)));
    }
  }
  return nativeImage.createFromBitmap(data, size);
}

function encodeIco(image) {
  const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
  const header = Buffer.alloc(6 + sizes.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  const bodies = sizes.map((width, index) => {
    const png = image.resize({width, height: width, quality: "best"}).toPNG();
    const pos = 6 + index * 16;
    header[pos] = header[pos+1] = width % 256;
    header.writeUInt16LE(1, pos + 4);
    header.writeUInt16LE(32, pos + 6);
    header.writeUInt32LE(png.length, pos + 8);
    header.writeUInt32LE(offset, pos + 12);
    offset += png.length;
    return png;
  });
  return Buffer.concat([header, ...bodies]);
}

async function updateShortcuts(shell, exe, links, directory, ico) {
  const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
  const owned = icon => same(path.dirname(icon), directory) && /^tongpin-[0-9a-f]{24}\.ico$/.test(path.basename(icon));
  const file = path.join(directory, "tongpin-" + hash(ico).slice(0, 24) + ".ico");
  // Pinned or renamed copies may still use an earlier icon file.
  let prepared = false;
  for (const link of links) {
    try {
      const details = shell.readShortcutLink(link);
      const icon = details.icon;
      if (!same(details.target, exe) || (icon && !same(icon, exe) && !owned(icon))) continue;
      if (!prepared) {
        const existing = await fs.readFile(file).catch(() => null);
        if (!existing?.equals(ico)) await atomicWritePrivateFile(file, ico);
        prepared = true;
      }
      if (icon && same(icon, file)) continue;
      // Update only this existing link. Keep the user's arguments, working directory and AUMID.
      const latest = shell.readShortcutLink(link);
      if (latest.target !== details.target || latest.icon !== icon) continue;
      shell.writeShortcutLink(link, "update", {...latest, icon: file, iconIndex: 0});
    } catch {
      // A shortcut may be deleted, renamed, or managed by the OS.
    }
  }

}

function createIconSync({app, nativeImage, shell, currentWindow, currentTray}) {
  let queue = Promise.resolve();
  let last;
  return (rgb) => {
    if (rgb !== null && (!Array.isArray(rgb) || rgb.length !== 3 ||
        !rgb.every(v => Number.isInteger(v) && v >= 0 && v <= 255))) throw new Error("图标颜色无效");
    const key = JSON.stringify(rgb);
    const update = async () => {
      if (key === last || !app.isPackaged || !["win32", "darwin"].includes(process.platform)) return;
      const original = nativeImage.createFromPath(path.join(__dirname, "..", "build", "icon.png"));
      if (original.isEmpty()) return;
      const image = tintIcon(nativeImage, original, rgb);
      if (process.platform === "darwin") {
        app.dock?.setIcon(image);
      } else {
        const win = currentWindow();
        if (win && !win.isDestroyed()) win.setIcon(image);
        currentTray()?.setImage(image.resize({width: 32, height: 32}));
        const links = [path.join(app.getPath("desktop"), "同频.lnk"),
          path.join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs", "同频.lnk")];
        const ico = rgb ? encodeIco(image) : await fs.readFile(path.join(__dirname, "..", "build", "icon.ico"));
        await updateShortcuts(shell, process.execPath, links, path.join(app.getPath("userData"), "icons"), ico);
      }
      last = key;
    };
    queue = queue.catch(() => {}).then(update);
    return queue;
  };
}

module.exports = { createWallpaperStore, createIconSync, updateShortcuts, tintIcon, encodeIco };

import { mkdtemp, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import appearance from "./appearance.cjs";

const { updateShortcuts, createIconSync } = appearance;
const createWallpaperStore = (directory, account) => appearance.createWallpaperStore(directory, account, {
  createFromBuffer: bytes => ({
    isEmpty: () => !bytes.equals(Buffer.from(jpeg)),
    getSize: () => ({width:100, height:80}),
  }),
});
const jpeg = Uint8Array.from([255,216,1,2,3,255,217]);
let root;
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), "tp-theme-test-")); });
afterEach(async () => { await rm(root, {recursive:true, force:true}); });

describe("wallpaper storage outside the application bundle", () => {
  it("restores on restart and distinguishes reset from a profile awaiting import", async () => {
    const open = () => createWallpaperStore(root, async () => "a");
    expect(await open().load("a")).toBeUndefined();
    await open().save("a", jpeg);
    expect(await open().load("a")).toEqual(Buffer.from(jpeg));
    await open().save("a", null);
    expect(await open().load("a")).toBeNull();
  });

  it("does not let a delayed import override a selection or an explicit reset", async () => {
    const store = createWallpaperStore(root, async () => "a");
    expect(await store.save("a", jpeg, true)).toBe(true);
    expect(await store.save("a", jpeg, true)).toBe(false);
    const reset = store.save("a", null);
    const stale = store.save("a", jpeg, true);
    expect(await Promise.all([reset, stale])).toEqual([true, false]);
    expect(await store.load("a")).toBeNull();
  });

  it("rejects stale operations after switching accounts, including an in-flight load", async () => {
    let active = "a";
    const store = createWallpaperStore(root, async () => active);
    await store.save("a", jpeg);
    active = "b";
    await expect(store.load("a")).rejects.toThrow();
    await expect(store.save("a", null)).rejects.toThrow();
    expect(await store.load("b")).toBeUndefined();
    const check = vi.fn().mockResolvedValueOnce("a").mockResolvedValueOnce("b");
    await expect(createWallpaperStore(root, check).load("a")).rejects.toThrow();
    active = null;
    await expect(store.load("a")).rejects.toThrow();
  });

  it("keeps the selected image after failed saves", async () => {
    const store = createWallpaperStore(root, async () => "a");
    await store.save("a", jpeg);
    for (const data of ["path.jpg", Uint8Array.from([255,216,255,217]), new Uint8Array(4), new Uint8Array(21*1024*1024)]) {
      await expect(store.save("a", data)).rejects.toThrow();
    }
    expect(await store.load("a")).toEqual(Buffer.from(jpeg));
  });
});

describe("desktop icon updates", () => {
  it("only changes this app's existing links and retains the user's options", async () => {
    const exe = join(root, "同频.exe");
    const original = {target:exe, icon:exe, args:"--work", appUserModelId:"com.tongpin.workbench", cwd:root};
    const custom = {...original, icon:join(root, "my-icon.ico")};
    const other = {...original, target:join(root, "other.exe")};
    const shortcuts = { desktop:original, custom, other, start:{...original,icon:""} };
    const shell = {
      readShortcutLink: name => {
        if (!(name in shortcuts)) throw Error("missing");
        return shortcuts[name];
      },
      writeShortcutLink: vi.fn((name, mode, value) => {
        expect(mode).toBe("update");
        shortcuts[name] = value;
        return true;
      }),
    };
    const refresh = data => updateShortcuts(shell, exe, ["desktop","start","custom","other","missing"], join(root,"icons"), Buffer.from(data));
    await refresh("first");
    const first = shortcuts.desktop.icon;
    expect(await readFile(first, "utf8")).toBe("first");
    expect(shortcuts.desktop).toEqual({...original, icon:first, iconIndex:0});
    expect(shortcuts.start.icon).toBe(first);
    await refresh("first");
    expect(shell.writeShortcutLink).toHaveBeenCalledTimes(2);
    await refresh("second");
    expect(shortcuts.desktop.icon).not.toBe(first);
    expect(await readFile(first, "utf8")).toBe("first");
    expect(shell.writeShortcutLink).toHaveBeenCalledTimes(4);
    expect(shortcuts.custom).toBe(custom);
    expect(shortcuts.other).toBe(other);
    expect(shortcuts.missing).toBeUndefined();
  });
  it("never accepts arbitrary paths or bitmap data as a color", () => {
    const sync = createIconSync({app:{isPackaged:false}});
    for (const invalid of ["image.png",[1,2,3,4],[-1,3,0],[0,0,256],[1,2,NaN]]) {
      expect(() => sync(invalid)).toThrow();
    }
  });
});

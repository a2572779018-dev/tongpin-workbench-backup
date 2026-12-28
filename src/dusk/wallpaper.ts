// The browser store is the legacy desktop source and remains the web fallback.
function storeImage(account: string, change?: Blob | null) {
  return new Promise<Blob | undefined>((resolve, reject) => {
    const open = indexedDB.open("tongpin-dusk", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("wallpapers");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction("wallpapers", change === undefined ? "readonly" : "readwrite");
        const store = tx.objectStore("wallpapers");
        const request =
          change === undefined
            ? store.get(account)
            : change
              ? store.put(change, account)
              : store.delete(account);
        tx.oncomplete = () => {
          db.close();
          resolve(change === undefined ? (request.result as Blob | undefined) : (change ?? undefined));
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error);
        };
      } catch (error) {
        db.close();
        reject(error);
      }
    };
  });
}
async function persist(id: string, photo: Blob | null) {
  const bridge = window.tongpin?.appearance;
  if (!bridge) return storeImage(id, photo);
  await bridge.save(id, photo ? new Uint8Array(await photo.arrayBuffer()) : null);
  return photo ?? undefined;
}

export async function getWallpaper(id: string) {
  const bridge = window.tongpin?.appearance;
  if (!bridge) return storeImage(id);
  const saved = await bridge.load(id);
  if (saved === null) return undefined;
  if (saved !== undefined) return new Blob([new Uint8Array(saved)], { type: "image/jpeg" });
  const old = await storeImage(id);
  // A failed migration must not make a previously selected image disappear.
  if (old) {
    const imported = await bridge.save(id, new Uint8Array(await old.arrayBuffer()), true).catch(() => undefined);
    if (imported === false) {
      const latest = await bridge.load(id);
      return latest ? new Blob([new Uint8Array(latest)], { type: "image/jpeg" }) : undefined;
    }
  }
  return old;
}

export async function setWallpaper(id: string, file: File | null) {
  if (!file) return persist(id, null);
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 20 * 1024 * 1024)
    throw Error("请选择 20 MB 以内的 JPG、PNG 或 WebP 图片");
  const bitmap = await createImageBitmap(file).catch(() => {
    throw Error("无法读取这张图片，请更换文件");
  });
  try {
    const canvas = document.createElement("canvas"),
      scale = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((x) => (x ? resolve(x) : reject(new Error("图片处理失败"))), "image/jpeg", 0.9),
    );
    return await persist(id, blob);
  } finally {
    bitmap.close();
  }
}

// Sample locally. Give saturated pixels more weight than grey borders and
// lift very dark photos so the mark stays legible beside a translucent rail.
export function accentFromPixels(pixels: Uint8ClampedArray) {
  const sum = [0, 0, 0];
  let total = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i+1], b = pixels[i+2];
    const weight = 1 + (Math.max(r,g,b) - Math.min(r,g,b)) / 32;
    total += weight;
    for (let c = 0; c < 3; c++) sum[c] += pixels[i+c] * weight;
  }
  const mean = sum.map(n => n / Math.max(1, total));
  const middle = (Math.min(...mean) + Math.max(...mean)) / 2;
  return mean.map(n => Math.round(Math.max(34, Math.min(222, 112 + (n - middle) * 1.35 + middle * .15))));
}

export async function wallpaperAccent(photo: Blob) {
  const bitmap = await createImageBitmap(photo, { resizeWidth: 24, resizeHeight: 24 });
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 24;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0, 24, 24);
    return accentFromPixels(ctx.getImageData(0, 0, 24, 24).data);
  } finally {
    bitmap.close();
  }
}

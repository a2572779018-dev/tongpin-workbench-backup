// Keep wallpapers in the preview profile, separate from business data and uploads.
function storeImage(account: string, change?: Blob | null) {
  return new Promise<Blob | undefined>((resolve, reject) => {
    const open = indexedDB.open("tongpin-dusk", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("wallpapers");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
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
    };
  });
}
export const getWallpaper = (id: string) => storeImage(id);
export async function setWallpaper(id: string, file: File | null) {
  if (!file) return storeImage(id, null);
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
    return await storeImage(id, blob);
  } finally {
    bitmap.close();
  }
}

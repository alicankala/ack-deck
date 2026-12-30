import type { Mutation } from "./phone";

export const jpegUrl = (photo: string) => "data:image/jpeg;base64," + photo;
export function jpegBlobUrl(photo: string): string {
  try {
    const raw = atob(photo);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
  } catch {
    return jpegUrl(photo);
  }
}
const preview = new Map<string, string>();

// Only the message metadata goes through localStorage and the regular sync feed.
export function localPhoto(id: string, memory: boolean, value?: string | null): Promise<string | undefined> {
  if (memory) {
    if (value === null) preview.delete(id);
    else if (value) preview.set(id, value);
    return Promise.resolve(preview.get(id));
  }
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error("Fotoğraf deposuna erişilemedi. Boş alanı kontrol et."));
    const open = indexedDB.open("ack-deck-scratch-photos", 1);
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains("photos")) open.result.createObjectStore("photos");
    };
    open.onerror = fail;
    open.onblocked = fail;
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction("photos", value === undefined ? "readonly" : "readwrite");
        const store = tx.objectStore("photos");
        const get = value === undefined ? store.get(id) : undefined;
        if (value === null) store.delete(id);
        else if (value) store.put(value, id);
        tx.oncomplete = () => { db.close(); resolve(get?.result ?? value ?? undefined); };
        tx.onabort = () => { db.close(); fail(); };
        tx.onerror = () => { db.close(); fail(); };
      } catch {
        try { db.close(); } catch {}
        fail();
      }
    };
  });
}

export async function photoPayload(mutation: Mutation) {
  if (mutation.kind !== "scratches" || mutation.baseVersion !== 0 ||
      !mutation.data || !("photo" in mutation.data) || !mutation.data.photo) return;
  const photo = await localPhoto(mutation.id, false);
  // A restored metadata-only backup can lack the original file. Keep it as
  // a conflict for reconciliation rather than blocking unrelated writes.
  return photo ?? null;
}

export async function preparePhoto(file: File) {
  if (!/^image\/(jpeg|png|webp|heic|heif|avif)$/i.test(file.type) || file.size > 25 * 1024 * 1024)
    throw new Error("En fazla 25 MB boyutunda bir fotoğraf seç.");
  const src = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error();
    for (const limit of [2048, 1600, 1280, 960]) {
      const scale = Math.min(1, limit / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const jpeg = canvas.toDataURL("image/jpeg", 0.88).split(",")[1];
      if (jpeg && jpeg.length <= 1_400_000) return jpeg;
    }
    throw new Error();
  } catch {
    throw new Error("Fotoğraf açılamadı. JPEG veya PNG olarak tekrar dene.");
  } finally { URL.revokeObjectURL(src); }
}

// Only discard a cached copy after the server confirms deletion.
export function discardDeletedPhoto(record: {kind: string; id: string; deleted: boolean}) {
  if (record.kind === "scratches" && record.deleted && typeof indexedDB !== "undefined") {
    void localPhoto(record.id, false, null).catch(() => {});
  }
}

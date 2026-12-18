import { emitAppEvent } from "./events";
import { invoke, isTauri } from "@tauri-apps/api/core";

const IDB_NAME = "ack-deck.unlimited-kv.v1";
const IDB_STORE = "kv";
// Monotonic write revision shared by localStorage, IndexedDB and the native disk file.
// The layer with the newest revision wins at startup so a stale disk file cannot
// overwrite fresher browser data (or resurrect deleted keys).
export const STORAGE_REV_KEY = "ack-deck.storage-rev.v1";

export function parseStorageRev(value: unknown): number {
  const n = typeof value === "string" ? Number(value) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

/** Picks startup entries: local (localStorage over IndexedDB) vs native disk file by revision. */
export function resolveStartupEntries(
  localEntries: Record<string, string>,
  localRev: number,
  diskEntries: Record<string, string> | null,
  diskRev: number,
): { entries: Record<string, string>; useDisk: boolean } {
  if (diskEntries !== null && diskRev >= localRev) {
    // Legacy files (no revision on either side) keep the old union behaviour.
    return { entries: diskRev ? { ...diskEntries } : { ...localEntries, ...diskEntries }, useDisk: true };
  }
  return { entries: { ...localEntries }, useDisk: false };
}

export function isManagedStorageKey(key: string): boolean {
  return key.startsWith("ack-deck.") || key.startsWith("kontrol-merkezi.");
}

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(new Error("Yerel kayıtlar açılamadı."));
    } catch (error) {
      reject(error);
    }
  });
}

async function readAllIdb(db: IDBDatabase | null): Promise<Record<string, string>> {
  if (!db) return {};
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const store = tx.objectStore(IDB_STORE);
      const out: Record<string, string> = {};
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          if (typeof cursor.key === "string" && typeof cursor.value === "string" && isManagedStorageKey(cursor.key)) {
            out[cursor.key] = cursor.value;
          }
          cursor.continue();
        }
      };
      tx.oncomplete = () => resolve(out);
      tx.onabort = cursorReq.onerror = () => reject(new Error("Yerel kayıtlar okunamadı."));
    } catch (error) {
      reject(error);
    }
  });
}

type Entries = Record<string, string>;

// Changes and their revision must commit together, including removed keys.
function persistIdb(db: IDBDatabase, before: Entries, next: Entries): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(new Error("Yerel kayıtlar yazılamadı."));
    try {
      const store = tx.objectStore(IDB_STORE);
      for (const key of Object.keys(before)) if (!(key in next)) store.delete(key);
      for (const [key, value] of Object.entries(next)) {
        if (before[key] !== value) store.put(value, key);
      }
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}

const flushers = new WeakMap<object, () => Promise<void>>();
export async function flushStorage(storage: object): Promise<void> {
  await flushers.get(storage)?.();
}

let warning = "";
export function storageWarning() { return warning; }
function reportWarning(message: string) {
  if (warning === message) return;
  warning = message;
  emitAppEvent("ack-storage-status");
}

export function createUnlimitedStorageProxy(
  rawStorage: Pick<Storage, "getItem" | "setItem" | "removeItem"> & Partial<Pick<Storage, "clear" | "key" | "length">>,
  initialEntries: Record<string, string> = {},
  onChange?: (key: string | null, value: string | null, snapshot: Record<string, string>) => void,
): Storage {
  const map = new Map<string, string>();
  for (const [k, v] of Object.entries(initialEntries)) {
    if (isManagedStorageKey(k) && k !== STORAGE_REV_KEY && typeof v === "string") {
      map.set(k, v);
    }
  }

  // Local disk mirror of the same data already held in IndexedDB; never drop whole keys.
  const snapshotObj = (): Record<string, string> => Object.fromEntries(map.entries());

  const proxy: Storage = {
    get length(): number {
      return map.size;
    },
    key(index: number): string | null {
      if (index < 0 || index >= map.size) return null;
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(key: string): string | null {
      const k = String(key);
      if (isManagedStorageKey(k)) {
        return map.get(k) ?? null;
      }
      return rawStorage.getItem(k);
    },
    setItem(key: string, value: string): void {
      const k = String(key);
      const str = String(value);
      if (!isManagedStorageKey(k)) {
        try {
          rawStorage.setItem(k, str);
        } catch {}
        return;
      }
      map.set(k, str);
      // Best-effort mirror for compact keys; never fail or throw on browser localStorage 5MB quota.
      if (str.length < 512_000) {
        try {
          rawStorage.setItem(k, str);
        } catch {
          try {
            rawStorage.removeItem(k);
          } catch {}
        }
      } else {
        try {
          rawStorage.removeItem(k);
        } catch {}
      }
      onChange?.(k, str, snapshotObj());
    },
    removeItem(key: string): void {
      const k = String(key);
      if (isManagedStorageKey(k)) {
        map.delete(k);
        try {
          rawStorage.removeItem(k);
        } catch {}
        onChange?.(k, null, snapshotObj());
        return;
      }
      try {
        rawStorage.removeItem(k);
      } catch {}
    },
    clear(): void {
      map.clear();
      try {
        rawStorage.clear?.();
      } catch {}
      onChange?.(null, null, {});
    },
  };

  return proxy;
}

let initialized = false;

// Only replay changes that have not reached a complete snapshot. In particular,
// a missing compact mirror key can also mean quota exhaustion or a large value.
const PENDING_KEY = "ackdeck-pending-writes.v1";
type Pending = { rev: number; changes: Record<string, string | null> };

export async function initUnlimitedStorage(): Promise<Storage | undefined> {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  const raw = window.localStorage;
  const tauri = isTauri();
  const db = await openIdb();
  if (!db && !tauri) throw new Error("Kalıcı depolama açılamadı.");
  let idb = await readAllIdb(db);
  const idbRev = parseStorageRev(idb[STORAGE_REV_KEY]);
  const local = { ...idb };
  delete local[STORAGE_REV_KEY];
  const mirrorRev = parseStorageRev(raw.getItem(STORAGE_REV_KEY));
  if (!idbRev || mirrorRev > idbRev) {
    for (let i = 0; i < raw.length; i++) {
      const key = raw.key(i);
      if (!key || key === STORAGE_REV_KEY || !isManagedStorageKey(key)) continue;
      const value = raw.getItem(key);
      if (value !== null && (mirrorRev > idbRev || !(key in local))) local[key] = value;
    }
  }

  // Never replace an unreadable native file with a partial browser mirror.
  const diskText = tauri ? await invoke<string | null>("load_unlimited_store") : null;
  const disk: Entries | null = diskText === null ? null : JSON.parse(diskText);
  if (diskText !== null && (!disk || typeof disk !== "object" || Array.isArray(disk) ||
    Object.entries(disk).some(([key, value]) => !isManagedStorageKey(key) || typeof value !== "string"))) {
    throw new Error("Disk kayıtları doğrulanamadı.");
  }
  const diskRev = parseStorageRev(disk?.[STORAGE_REV_KEY]);
  if (disk) delete disk[STORAGE_REV_KEY];
  const localRev = Math.max(idbRev, mirrorRev);
  const { entries: initial } = resolveStartupEntries(local, localRev, disk, diskRev);
  let rev = Math.max(localRev, diskRev);
  const pendingText = raw.getItem(PENDING_KEY);
  const pending: Pending = pendingText ? JSON.parse(pendingText) : { rev: 0, changes: {} };
  if (pending.rev > rev) {
    if (!Number.isSafeInteger(pending.rev)) throw new Error("Kayıt sürümü geçersiz.");
    for (const [key, value] of Object.entries(pending.changes)) {
      if (!isManagedStorageKey(key) || key === STORAGE_REV_KEY || (value !== null && typeof value !== "string")) {
        throw new Error("Bekleyen değişiklikler doğrulanamadı.");
      }
      if (value === null) delete initial[key];
      else initial[key] = value;
    }
    rev = pending.rev;
  } else {
    pending.changes = {};
    if (pendingText) raw.removeItem(PENDING_KEY);
  }

  let latest: Entries | null = null;
  let running: Promise<void> | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let delay = 1000;

  async function drain() {
    while (latest) {
      const snapshot: Entries = latest;
      const writes: Promise<void>[] = [];
      if (db) writes.push(persistIdb(db, idb, snapshot).then(() => { idb = snapshot; }));
      if (tauri) writes.push(invoke<void>("save_unlimited_store", { content: JSON.stringify(snapshot) }));
      const results = await Promise.allSettled(writes);
      if (results.some(result => result.status === "rejected")) {
        throw new Error("Kayıt kalıcı depolamaya yazılamadı.");
      }
      if (latest === snapshot) {
        latest = null;
        pending.changes = {};
        try { raw.removeItem(PENDING_KEY); } catch { /* Revision prevents replay. */ }
      }
    }
    delay = 1000;
    reportWarning("");
  }

  function flush(): Promise<void> {
    if (running) return running;
    if (!latest) return Promise.resolve();
    clearTimeout(retry);
    retry = undefined;
    running = Promise.resolve().then(drain).catch(error => {
      reportWarning("Değişiklikler kalıcı depolamaya yazılamadı. ACKDeck’i kapatmayın, kayıt yeniden denenecek.");
      retry = setTimeout(backgroundFlush, delay);
      delay = Math.min(delay * 2, 30000);
      throw error;
    }).finally(() => {
      running = null;
      if (latest && !retry) backgroundFlush();
    });
    return running;
  }
  function backgroundFlush() { void flush().catch(() => { /* Retry scheduled above. */ }); }

  const proxy = createUnlimitedStorageProxy(raw, initial, (key, value, snapshot) => {
    rev = Math.max(Date.now(), rev + 1);
    snapshot[STORAGE_REV_KEY] = String(rev);
    latest = snapshot;
    pending.rev = rev;
    if (key !== null) pending.changes[key] = value;
    else pending.changes = {};
    try { raw.setItem(PENDING_KEY, JSON.stringify(pending)); } catch { /* Full snapshot follows immediately. */ }
    if (!retry) backgroundFlush();
  });
  flushers.set(proxy, async () => {
    while (latest || running) await flush();
  });
  Object.defineProperty(window, "localStorage", { value: proxy, configurable: true, enumerable: true });
  if ((rev || Object.keys(initial).length) && (!rev || idbRev !== rev || (tauri && diskRev !== rev))) {
    rev = rev || Date.now();
    latest = { ...initial, [STORAGE_REV_KEY]: String(rev) };
    backgroundFlush();
  }
  window.addEventListener("pagehide", backgroundFlush);
  window.addEventListener("beforeunload", backgroundFlush);
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => {
    if (document.hidden) backgroundFlush();
  });
  return proxy;
}

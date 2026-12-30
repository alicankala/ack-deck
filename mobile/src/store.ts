import { discardDeletedPhoto, photoPayload } from "../../shared/scratchPhotos";
import { diagnostic } from "./mobileDiagnostics";
import { scrubSync } from "../../shared/privacy";
import { tryMergeNoteRecords } from "../../shared/textMerge";
import { mergePomodoroLogDay, type PomodoroLogDay } from "../../shared/pomodoroHistory";
import { validCloudRecord, validMutation, type CloudRecord, type Mutation, type PhoneNote } from "../../shared/phone";
export type MobileState = { sessionClosed?: boolean; pullIncomplete?: boolean; taskOrder?: string[]; noteOrder?: string[]; noteOrderUpdatedAt?: number; noteOrderPending?: boolean; baseNotes?: Record<string, PhoneNote>; syncSchema?: 2 | 3 | 4 | 5 | 6 | 7 | 8; token: string | null; name: string; cursor: number; records: CloudRecord[]; queue: Mutation[]; conflicts: { mutation: Mutation; server: CloudRecord | null }[] };
export const emptyState = (): MobileState => ({token:null,name:"iPhone",cursor:0,records:[],queue:[],conflicts:[]});
const SESSION_BACKUP_KEY = "ack-deck.mobile-session-backup.v1";
let startupNotice = "";
export function sessionStartupNotice() { return startupNotice; }

let persistRequested = false;
function requestPersistentStorage(): void {
  if (persistRequested) return;
  persistRequested = true;
  try {
    if (typeof navigator !== "undefined" && navigator.storage && typeof navigator.storage.persist === "function") {
      void navigator.storage.persist().then(granted => {
        if (!granted) diagnostic("denied");
      }).catch(() => diagnostic("storageError"));
    }
  } catch {}
}
function readSessionBackup(): { token: string; name: string } | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(SESSION_BACKUP_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") throw Error();
    const token = (parsed as { token?: unknown }).token;
    const name = (parsed as { name?: unknown }).name;
    if (typeof token !== "string" || !token.trim()) throw Error();
    return { token, name: typeof name === "string" && name.trim() ? name : "iPhone" };
  } catch {
    throw new Error("Oturum yedeği okunamadı.");
  }
}
function writeSessionBackup(token: string | null, name: string): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (token) {
      localStorage.setItem(SESSION_BACKUP_KEY, JSON.stringify({ token, name: name.trim() || "iPhone" }));
      localStorage.setItem("ack-deck.was-paired.v1", "1");
    } else {
      localStorage.removeItem(SESSION_BACKUP_KEY);
      localStorage.removeItem("ack-deck.was-paired.v1");
    }
  } catch { diagnostic("backupError"); }
}
// Bu kayıt ve ana veri aynı işlemde yazılır. Kapatılmış oturum eski yedekten dönmez.
type Session = {token:string; name:string} | {closed:true};
function putState(store: IDBObjectStore, state: MobileState) {
  store.put(state, "current");
  if (state.sessionClosed) store.put({closed:true}, "session");
  else if (state.token) store.put({token:state.token, name:state.name}, "session");
}
function open(): Promise<IDBDatabase> { return new Promise((resolve,reject) => { const request = indexedDB.open("ack-deck-mobile-v1",1); request.onupgradeneeded = () => request.result.createObjectStore("state"); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(new Error("Telefon kayıtlarına erişilemedi.")); }); }
// Doğrulama sırasında başka bir açılış kayıt yaptıysa güncel veriyi ezme.
async function saveRecoveredState(previous: MobileState | undefined, next: MobileState) {
  const db = await open();
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction("state", "readwrite");
      const store = tx.objectStore("state");
      const request = store.get("current");
      let saved = false;
      request.onsuccess = () => {
        if (JSON.stringify(request.result) !== JSON.stringify(previous)) return;
        putState(store, next);
        saved = true;
      };
      tx.oncomplete = () => resolve(saved);
      tx.onabort = tx.onerror = () => reject(new Error("Kurtarılan oturum kaydedilemedi."));
    });
  } finally {
    db.close();
  }
}
export async function readState(): Promise<MobileState> {
  const db = await open();
  let missing = false;
  const session: { value?: Session } = {};
  let result: MobileState;
  try {
    result = await new Promise<MobileState>((resolve,reject) => {
      const tx = db.transaction("state","readonly");
      const store = tx.objectStore("state");
      const backupRequest = store.get("session");
      const request = store.get("current");
      tx.onabort = () => reject(new Error("Telefon kayıtları okunamadı."));
      request.onsuccess = () => {
        session.value = backupRequest.result;
        missing = request.result == null;
        const value = request.result ?? emptyState();
        if(!value||!Array.isArray(value.records)||!value.records.every(validCloudRecord)||!Array.isArray(value.queue)||!value.queue.every(validMutation)||!Array.isArray(value.conflicts)||!value.conflicts.every((row:MobileState["conflicts"][number])=>row&&validMutation(row.mutation)&&(row.server===null||validCloudRecord(row.server)))||typeof value.name!=="string"||!Number.isSafeInteger(value.cursor)||value.cursor<0||(value.token!==null&&typeof value.token!=="string")||(value.baseNotes!==undefined&&(typeof value.baseNotes!=="object"||value.baseNotes===null||Array.isArray(value.baseNotes)))){
          reject(new Error("Telefon kayıtları okunamadı. Mevcut veriler korunuyor."));
          return;
        }
        resolve(value);
      };
      request.onerror = () => reject(new Error("Telefon kayıtları okunamadı."));
    });
  } finally {
    db.close();
  }
  const stored = session.value;
  if (!result.token && stored && "closed" in stored && stored.closed) result.sessionClosed = true;
  if (!result.token && !result.sessionClosed) {
    const backup = stored && "token" in stored && typeof stored.token === "string" && stored.token.trim() && typeof stored.name === "string"
      ? stored : readSessionBackup();
    if (backup && (missing || (result.cursor === 0 && !result.records.length && !result.queue.length && !result.conflicts.length))) {
      const restored = { ...result, ...backup };
      if (!missing) {
        // Eski boş kaydı yalnızca sunucu cihazı doğrularsa kullan.
        try {
          const device = await api<{id:string}>(restored, "me", {}, 5000);
          if (!device?.id) throw Error();
        } catch (err) {
          if (!isAuthRevokedError(err) || !await confirmRevocation(restored)) {
            throw new Error("Oturum yedeği doğrulanamadı. Bağlantını kontrol et.");
          }
          const closed = revokedState(result);
          if (!await saveRecoveredState(result, closed)) return readState();
          writeSessionBackup(null, closed.name);
          lastCachedState = closed;
          return closed;
        }
      }
      if (!await saveRecoveredState(missing ? undefined : result, restored)) return readState();
      diagnostic("recovered");
      result = restored;
    }
  }
  if (result.token) {
    writeSessionBackup(result.token, result.name);
    requestPersistentStorage();
  }

  lastCachedState = result;
  return result;
}
let prefetchedStatePromise: Promise<MobileState> | null = null;
let lastCachedState: MobileState | null = null;
export function peekCachedState(): MobileState | null {
  return lastCachedState?.token ? lastCachedState : null;
}
async function readAtStartup(): Promise<MobileState> {
  startupNotice = "";
  for (const delay of [0, 250, 750]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    try {
      const value = await readState();
      if (value.token || value.sessionClosed) return value;
      if (delay === 750) {
        try {
          if (localStorage.getItem("ack-deck.was-paired.v1") === "1") {
            diagnostic("missing");
            startupNotice = "Önceki oturum ve yedeği bulunamadı. Yeniden eşleştirmeden önce uygulamayı kapatıp tekrar açmayı dene.";
          }
        } catch { /* İlk kurulumda önceki oturum bilgisi olmayabilir. */ }
        return value;
      }
    } catch (err) {
      if (delay === 750) {
        diagnostic("readError");
        throw err;
      }
    }
  }
  throw new Error("Telefon kayıtları okunamadı.");
}
export function prefetchState(): Promise<MobileState> {
  if (!prefetchedStatePromise) {
    prefetchedStatePromise = readAtStartup().catch(err => {
      prefetchedStatePromise = null;
      throw err;
    });
  }
  return prefetchedStatePromise;
}
export function consumePrefetchedState(): Promise<MobileState> {
  if (prefetchedStatePromise) {
    const pending = prefetchedStatePromise;
    prefetchedStatePromise = null;
    return pending;
  }
  return readAtStartup();
}
export async function saveState(state: MobileState): Promise<void> {
  prefetchedStatePromise = null;
  const db = await open();
  try {
    await new Promise<void>((resolve,reject) => {
      const tx = db.transaction("state","readwrite");
      putState(tx.objectStore("state"), state);
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(new Error("Kaydedilemedi. Telefon depolaması dolu olabilir."));
    });
    writeSessionBackup(state.token, state.name);
    if (state.token) requestPersistentStorage();
    lastCachedState = state;
  } finally {
    db.close();
  }
}
export function upsertRecord(records: CloudRecord[], next: CloudRecord): CloudRecord[] {
  const index = records.findIndex(row => row.kind === next.kind && row.id === next.id);
  if (index < 0) return [...records, next];
  const result = [...records];
  result[index] = next;
  return result;
}
export function enqueue(state: MobileState, mutation: Mutation): MobileState {
  if (!validMutation(mutation)) throw new Error("Kayıt bilgileri geçersiz.");
  const existing = state.records.find(row => row.kind === mutation.kind && row.id === mutation.id);
  // Serialize edits to a single record; subsequent edits build on the queued version.
  const previous = state.queue.filter(row => row.kind === mutation.kind && row.id === mutation.id).at(-1);
  const version = previous ? previous.baseVersion + 1 : existing?.version ?? 0;
  const next = {...mutation,baseVersion:version};
  const nextBaseNotes =
    mutation.kind === "notes" && !previous && existing && !existing.deleted && existing.data
      ? { ...(state.baseNotes ?? {}), [mutation.id]: existing.data as PhoneNote }
      : state.baseNotes;
  return {...state,...(nextBaseNotes ? { baseNotes: nextBaseNotes } : {}),queue:[...state.queue,next],records:upsertRecord(state.records,{kind:next.kind,id:next.id,version:version+1,data:next.data,deleted:next.deleted,updatedAt:Date.now()})};
}
export function isAuthRevokedError(err: unknown): boolean {
  return Boolean(err && typeof err === "object" && "status" in err && (err as { status?: unknown }).status === 401);
}
// Drop the session and synced cache. Retain only unsent work for re-pairing.
export function revokedState(state: MobileState): MobileState {
  const pending = [...state.queue, ...state.conflicts.map(row => row.mutation)];
  const keys = new Set(pending.map(row => row.kind + ":" + row.id));
  const records = state.records.filter(row => keys.has(row.kind + ":" + row.id));
  const baseNotes = Object.fromEntries(Object.entries(state.baseNotes ?? {})
    .filter(([id]) => keys.has("notes:" + id)));
  return {
    ...emptyState(), sessionClosed: true, name: state.name, records, queue: state.queue, baseNotes,
    conflicts: state.conflicts.map(({ mutation }) => ({ mutation, server: null })),
  };
}
export async function api<T>(state: MobileState, path: string, options: RequestInit = {}, timeoutMs = 20000): Promise<T> {
  const headers = new Headers(options.headers); if (state.token) headers.set("Authorization",`Bearer ${state.token}`);
  headers.set("X-ACKDeck-Schema","8");
  let response:Response;try{response=await fetch(`/api/${path}`,{...options,headers,cache:"no-store",signal:AbortSignal.timeout(timeoutMs)});}catch{throw new Error("Sunucuya ulaşılamadı. İnternet bağlantısını kontrol edin.");}
  let result:T & {error?:string};try{result=await response.json();}catch{throw new Error("Sunucu yanıtı alınamadı. Daha sonra tekrar deneyin.");}
  if (!response.ok) {
    const err = new Error(result.error || "Sunucuya ulaşılamadı.") as Error & { status?: number };
    err.status = response.status;
    throw err;
  }
  return result;
}
export const json = (body: unknown): RequestInit => ({method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
export async function confirmRevocation(state: MobileState): Promise<boolean> {
  try {
    await api(state, "me", {}, 5000);
    return false;
  } catch (err) {
    const revoked = isAuthRevokedError(err);
    diagnostic(revoked ? "revoked" : "authError");
    return revoked;
  }
}
export async function synchronize(initial: MobileState, request = api, persist = saveState): Promise<MobileState> {
  let state = structuredClone(initial);
  if (!state.token) return state;
  // Re-read previously skipped 1.1 kinds on upgrade, retaining queued edits and
  // their versions. This does not clear or replace the paired device token.
  if(state.syncSchema!==8){state.cursor=0;state.syncSchema=8;}
  // Legacy project records remain on the device. Their retired endpoint must not block other edits.
  state.queue = state.queue.filter(row => row.kind !== "projects");
  let attempts = 0;
  const mergedKeys = new Set<string>();
  while (state.queue.length && attempts++ < 80) {
    const mutation = state.queue[0];
    const photo = await photoPayload(mutation);
    const clean = {...mutation, data: scrubSync(mutation.data)};
    const result = photo === null ? { conflict: true, record: null } : await request<{record:CloudRecord|null;conflict?:boolean}>(
      state, photo ? "scratch-photos" : "mutations", json(photo ? {mutation: clean, photo} : clean)
    );
    if ((result.record !== null && (!validCloudRecord(result.record) ||
      result.record.kind !== mutation.kind || result.record.id !== mutation.id)) ||
      (!result.conflict && !result.record)) throw new Error("Sunucu kayıtları doğrulanamadı.");
    if (result.conflict) {
      const key = mutation.kind + ":" + mutation.id;
      const related = state.queue.filter(row => row.kind === mutation.kind && row.id === mutation.id);
      const latestLocal = related.at(-1)!;
      const baseNote = mutation.kind === "notes" ? state.baseNotes?.[mutation.id] : undefined;
      if (
        !mergedKeys.has(key) && mutation.kind === "pomodoroLogs" &&
        !latestLocal.deleted &&
        latestLocal.data &&
        result.record &&
        !result.record.deleted &&
        result.record.data
      ) {
        const merged = mergePomodoroLogDay(latestLocal.data as PomodoroLogDay, result.record.data as PomodoroLogDay);
        mergedKeys.add(key);
        const mergedMutation: Mutation = {
          mutationId: crypto.randomUUID(),
          kind: "pomodoroLogs",
          id: mutation.id,
          baseVersion: result.record.version,
          data: merged,
          deleted: false,
        };
        state.records = upsertRecord(state.records, {
          kind: "pomodoroLogs",
          id: mutation.id,
          version: result.record.version + 1,
          data: merged,
          deleted: false,
          updatedAt: Date.now(),
        });
        state.queue = [mergedMutation, ...state.queue.filter(row => row.kind !== mutation.kind || row.id !== mutation.id)];
        await persist(state);
        continue;
      }
      if (
        !mergedKeys.has(key) && mutation.kind === "notes" &&
        !latestLocal.deleted &&
        latestLocal.data &&
        result.record &&
        !result.record.deleted &&
        result.record.data &&
        baseNote
      ) {
        const merged = tryMergeNoteRecords(baseNote, latestLocal.data as PhoneNote, result.record.data as PhoneNote);
        if (merged) {
          mergedKeys.add(key);
          const mergedMutation: Mutation = {
            mutationId: crypto.randomUUID(),
            kind: "notes",
            id: mutation.id,
            baseVersion: result.record.version,
            data: merged,
            deleted: false,
          };
          state.baseNotes = { ...(state.baseNotes ?? {}), [mutation.id]: result.record.data as PhoneNote };
          state.records = upsertRecord(state.records, {
            kind: "notes",
            id: mutation.id,
            version: result.record.version + 1,
            data: merged,
            deleted: false,
            updatedAt: Date.now(),
          });
          state.queue = [mergedMutation, ...state.queue.filter(row => row.kind !== mutation.kind || row.id !== mutation.id)];
          await persist(state);
          continue;
        }
      }
      if (state.baseNotes && mutation.id in state.baseNotes) {
        const { [mutation.id]: _removed, ...rest } = state.baseNotes;
        state.baseNotes = rest;
      }
      state.conflicts.push({mutation:latestLocal,server:result.record});
      state.queue = state.queue.filter(row => row.kind !== mutation.kind || row.id !== mutation.id);
    } else {
      state.queue.shift();
      if (mutation.kind === "notes" && state.baseNotes && mutation.id in state.baseNotes && !state.queue.some(r => r.kind === "notes" && r.id === mutation.id)) {
        const { [mutation.id]: _removed, ...rest } = state.baseNotes;
        state.baseNotes = rest;
      }
    }
    await persist(state);
  }
  // A pull would replace optimistic local records that have not been sent yet.
  if (state.queue.length) return state;
  let more = true, pages = 0;
  while (more && pages++ < 50) {
    const result = await request<{records:CloudRecord[];cursor:number;more:boolean}>(state,`sync?cursor=${state.cursor}`);
    if(!Array.isArray(result.records)||result.records.length>40||!Number.isSafeInteger(result.cursor)||result.cursor<state.cursor||typeof result.more!=="boolean")throw new Error("Sunucu kayıtları doğrulanamadı.");
    for (const record of result.records) {
      if(!validCloudRecord(record))throw new Error("Sunucu kayıtları doğrulanamadı.");
      const conflict=state.conflicts.find(row => row.mutation.kind === record.kind && row.mutation.id === record.id);
      if(conflict){conflict.server=record;continue;}
      state.records = upsertRecord(state.records, record);
      discardDeletedPhoto(record);
    }
    state.cursor = result.cursor; more = result.more;
    if (more) state.pullIncomplete = true; else delete state.pullIncomplete;
    await persist(state);
  }
  if (more) throw new Error("Eşitleme henüz bitmedi. Kalan kayıtlar tekrar alınacak.");
  return state;
}

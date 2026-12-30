import {chatSources, type ChatLink, type ChatSource} from "./aiChatSources";
export type SharedAiModel = "fast" | "powerful";

export type SharedAiMessage = {
  role: "user" | "model";
  text: string;
  attachmentName?: string;
  sources?:ChatSource[];
  references?:ChatLink[];
};

export type SharedAiThread = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  model?: SharedAiModel;
  messages: SharedAiMessage[];
  deleted?: boolean;
};

export const MAX_AI_THREADS = 50;
export const MAX_AI_THREAD_MESSAGES = 120;
export const MAX_AI_MESSAGE_TEXT = 12_000;
export const AI_THREAD_TOMBSTONE_MS = 30 * 24 * 60 * 60 * 1000;
const SAFE_THREAD_ID_RE = /^[a-zA-Z0-9_.-]{1,128}$/;
const API_KEY_RE = /AIza[\w-]{20,}/g;

export function scrubAiThreadText(text: string): string {
  return text.replace(API_KEY_RE, "[GİZLİ]");
}

export function isValidAiThreadId(value: unknown): value is string {
  return typeof value === "string" && SAFE_THREAD_ID_RE.test(value);
}

export function isValidAiThreadTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function computeAiThreadDeleteAt(
  now: number,
  knownUpdatedAt = 0,
  previousDeletedAt = 0,
): number {
  const safeNow = isValidAiThreadTimestamp(now) ? now : Date.now();
  const safeKnown = isValidAiThreadTimestamp(knownUpdatedAt) ? knownUpdatedAt : 0;
  const safePrev = isValidAiThreadTimestamp(previousDeletedAt) ? previousDeletedAt : 0;
  return Math.max(safeNow, safeKnown, safePrev);
}

export function pruneAiThreadDeletedMap(
  raw: unknown,
  now = Date.now(),
): Record<string, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const cutoff = now - AI_THREAD_TOMBSTONE_MS;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (isValidAiThreadId(k) && isValidAiThreadTimestamp(v) && v >= cutoff) {
      out[k] = v;
    }
  }
  return out;
}

export type RemoteAiThreadDelete = {
  id: string;
  deletedAt: number;
};

export type AiThreadDeleteResult = {
  ok?: boolean;
  deleted?: boolean;
  conflict?: boolean;
  thread?: SharedAiThread | null;
};

export function isAiThreadDeleteConflict(
  result: unknown,
): result is AiThreadDeleteResult & { conflict: true } {
  return Boolean(
    result &&
      typeof result === "object" &&
      (result as Record<string, unknown>).conflict === true,
  );
}

export function buildAiThreadDeletePath(id: string, deletedAt: number): string {
  const base = `ai/threads/${encodeURIComponent(id)}`;
  return isValidAiThreadTimestamp(deletedAt) ? `${base}?deletedAt=${deletedAt}` : base;
}

export function deriveAiThreadTitle(messages: SharedAiMessage[]): string {
  const firstUser = messages.find((m) => m.role === "user" && m.text.trim());
  if (!firstUser) return "Yeni sohbet";
  return scrubAiThreadText(firstUser.text.trim().replace(/\s+/g, " ")).slice(0, 65) || "Yeni sohbet";
}

export function sanitizeSharedAiMessages(input: unknown): SharedAiMessage[] {
  if (!Array.isArray(input)) return [];
  const out: SharedAiMessage[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    if (item.role !== "user" && item.role !== "model") continue;
    if (typeof item.text !== "string") continue;
    const cleanText = scrubAiThreadText(item.text).slice(0, MAX_AI_MESSAGE_TEXT);
    const attachmentName =
      typeof item.attachmentName === "string" && item.attachmentName.trim()
        ? scrubAiThreadText(item.attachmentName.trim()).slice(0, 180)
        : undefined;
    const sources = item.role==="model" && Array.isArray(item.sources)
      ? item.sources.filter((k):k is ChatSource=>typeof k==="string" && Object.prototype.hasOwnProperty.call(chatSources,k)).slice(0,16) : [];
    const references = item.role==="model" && Array.isArray(item.references)
      ? item.references.filter((r):r is ChatLink=>r && ["media","tasks","notes","subscriptions"].includes(r.source)
        && isValidAiThreadId(r.id) && typeof r.label==="string").slice(0,5)
        .map(r=>({source:r.source,id:r.id,label:scrubAiThreadText(r.label).slice(0,90)})) : [];
    out.push({
      ...(sources.length ? {sources} : {}),
      ...(references.length ? {references} : {}),
      role: item.role,
      text: cleanText,
      ...(attachmentName ? { attachmentName } : {}),
    });
  }
  return out.slice(-MAX_AI_THREAD_MESSAGES);
}

export function sanitizeSharedAiThread(input: unknown): SharedAiThread | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  if (!isValidAiThreadId(raw.id)) return null;

  const deleted = raw.deleted === true;
  const now = Date.now();
  const createdAt =
    typeof raw.createdAt === "number" && Number.isSafeInteger(raw.createdAt) && raw.createdAt >= 0
      ? raw.createdAt
      : now;
  const updatedAt =
    typeof raw.updatedAt === "number" && Number.isSafeInteger(raw.updatedAt) && raw.updatedAt >= 0
      ? raw.updatedAt
      : createdAt;
  const model: SharedAiModel | undefined =
    raw.model === "fast" || raw.model === "powerful" ? raw.model : undefined;
  const messages = deleted ? [] : sanitizeSharedAiMessages(raw.messages);
  const rawTitle =
    typeof raw.title === "string" && raw.title.trim()
      ? scrubAiThreadText(raw.title.trim()).slice(0, 200)
      : deriveAiThreadTitle(messages);

  return {
    id: raw.id,
    title: rawTitle || "Yeni sohbet",
    createdAt,
    updatedAt,
    ...(model ? { model } : {}),
    messages,
    ...(deleted ? { deleted: true } : {}),
  };
}

export type ThreadMergeResult = {
  merged: SharedAiThread[];
  saveLocal: SharedAiThread[];
  deleteLocalIds: string[];
  deleteRemoteIds: string[];
  deleteRemote: RemoteAiThreadDelete[];
  clearDeletedIds: string[];
  pushToRemote: SharedAiThread[];
};

/**
 * Last-Write-Wins + tombstone merge between local and remote AI chat threads.
 * Empty local drafts (0 messages) are never pushed to remote so unused "Yeni sohbet"
 * placeholders don't pollute the other device.
 */
export function mergeAiThreads(
  localThreads: SharedAiThread[],
  remoteThreads: SharedAiThread[],
  localDeletedMap: Record<string, number> = {},
): ThreadMergeResult {
  const localById = new Map<string, SharedAiThread>();
  for (const t of localThreads) {
    if (isValidAiThreadId(t.id) && !t.deleted) {
      localById.set(t.id, t);
    }
  }

  const remoteById = new Map<string, SharedAiThread>();
  for (const t of remoteThreads) {
    if (isValidAiThreadId(t.id)) {
      remoteById.set(t.id, t);
    }
  }

  const allIds = new Set<string>([...localById.keys(), ...remoteById.keys()]);
  const merged: SharedAiThread[] = [];
  const saveLocal: SharedAiThread[] = [];
  const deleteLocalIds: string[] = [];
  const deleteRemoteIds: string[] = [];
  const deleteRemote: RemoteAiThreadDelete[] = [];
  const clearDeletedIds: string[] = [];
  const pushToRemote: SharedAiThread[] = [];

  for (const id of allIds) {
    const local = localById.get(id);
    const remote = remoteById.get(id);
    const rawDeletedAt = localDeletedMap[id];
    const localDeletedAt = isValidAiThreadTimestamp(rawDeletedAt) ? rawDeletedAt : 0;

    if (remote?.deleted) {
      if (local && remote.updatedAt >= local.updatedAt) {
        deleteLocalIds.push(id);
      } else if (local && local.messages.length > 0 && local.updatedAt > remote.updatedAt) {
        merged.push(local);
        pushToRemote.push(local);
        if (localDeletedAt > 0 && local.updatedAt > localDeletedAt) {
          clearDeletedIds.push(id);
        }
      }
      continue;
    }

    if (local && remote) {
      if (localDeletedAt > 0 && Math.max(local.updatedAt, remote.updatedAt) > localDeletedAt) {
        clearDeletedIds.push(id);
      }
      if (remote.updatedAt > local.updatedAt) {
        merged.push(remote);
        saveLocal.push(remote);
      } else if (local.updatedAt > remote.updatedAt) {
        merged.push(local);
        if (local.messages.length > 0) pushToRemote.push(local);
      } else if (remote.messages.length > local.messages.length) {
        merged.push(remote);
        saveLocal.push(remote);
      } else {
        merged.push(local);
        if (local.messages.length > remote.messages.length) {
          pushToRemote.push(local);
        }
      }
      continue;
    }

    if (remote && !local) {
      if (localDeletedAt > 0 && localDeletedAt >= remote.updatedAt) {
        // Locally deleted more recently than remote update; retry conditional remote DELETE.
        deleteRemoteIds.push(id);
        deleteRemote.push({ id, deletedAt: localDeletedAt });
        continue;
      }
      if (localDeletedAt > 0 && remote.updatedAt > localDeletedAt) {
        clearDeletedIds.push(id);
      }
      if (remote.messages.length > 0) {
        merged.push(remote);
        saveLocal.push(remote);
      }
      continue;
    }

    if (local && !remote) {
      if (localDeletedAt > 0 && local.updatedAt > localDeletedAt) {
        clearDeletedIds.push(id);
      }
      merged.push(local);
      if (local.messages.length > 0) {
        pushToRemote.push(local);
      }
    }
  }

  merged.sort((a, b) => b.updatedAt - a.updatedAt);

  return {
    merged: merged.slice(0, MAX_AI_THREADS),
    saveLocal,
    deleteLocalIds,
    deleteRemoteIds,
    deleteRemote,
    clearDeletedIds,
    pushToRemote: pushToRemote.slice(0, MAX_AI_THREADS),
  };
}

export type AiThreadDateGroupKey = "today" | "yesterday" | "week" | "older";

export type AiThreadDateGroup<T extends { updatedAt: number }> = {
  key: AiThreadDateGroupKey;
  label: string;
  items: T[];
};

const GROUP_LABELS: Record<AiThreadDateGroupKey, string> = {
  today: "Bugün",
  yesterday: "Dün",
  week: "Son 7 Gün",
  older: "Daha Eski",
};

const GROUP_ORDER: AiThreadDateGroupKey[] = ["today", "yesterday", "week", "older"];

function startOfLocalDay(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function classifyThreadDateGroup(timestamp: number, now = Date.now()): AiThreadDateGroupKey {
  const diffDays = Math.round((startOfLocalDay(now) - startOfLocalDay(timestamp)) / 86_400_000);
  if (diffDays <= 0) return "today";
  if (diffDays === 1) return "yesterday";
  if (diffDays <= 7) return "week";
  return "older";
}

export function groupThreadsByDate<T extends { updatedAt: number }>(
  threads: T[],
  now = Date.now(),
): AiThreadDateGroup<T>[] {
  const buckets: Record<AiThreadDateGroupKey, T[]> = { today: [], yesterday: [], week: [], older: [] };
  for (const thread of threads) {
    buckets[classifyThreadDateGroup(thread.updatedAt, now)].push(thread);
  }
  return GROUP_ORDER.filter((key) => buckets[key].length > 0).map((key) => ({
    key,
    label: GROUP_LABELS[key],
    items: buckets[key],
  }));
}

export function formatThreadTimeLabel(timestamp: number, group: AiThreadDateGroupKey, now = Date.now()): string {
  const d = new Date(timestamp);
  if (!Number.isFinite(d.getTime())) return "";
  const time = d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  if (group === "today" || group === "yesterday") return time;
  if (group === "week") {
    const weekday = d.toLocaleDateString("tr-TR", { weekday: "short" });
    return `${weekday} · ${time}`;
  }
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString("tr-TR", sameYear ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
}

export function formatThreadFullDate(timestamp: number): string {
  const d = new Date(timestamp);
  if (!Number.isFinite(d.getTime())) return "";
  return d.toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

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
  const pushToRemote: SharedAiThread[] = [];

  for (const id of allIds) {
    const local = localById.get(id);
    const remote = remoteById.get(id);
    const localDeletedAt = localDeletedMap[id] ?? 0;

    if (remote?.deleted) {
      if (local && remote.updatedAt >= local.updatedAt) {
        deleteLocalIds.push(id);
      } else if (local && local.messages.length > 0 && local.updatedAt > remote.updatedAt) {
        merged.push(local);
        pushToRemote.push(local);
      }
      continue;
    }

    if (local && remote) {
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
        // Locally deleted more recently than remote update; retry remote DELETE.
        deleteRemoteIds.push(id);
        continue;
      }
      if (remote.messages.length > 0) {
        merged.push(remote);
        saveLocal.push(remote);
      }
      continue;
    }

    if (local && !remote) {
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
    pushToRemote: pushToRemote.slice(0, MAX_AI_THREADS),
  };
}

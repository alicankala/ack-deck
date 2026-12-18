import { getSavedAiModel, saveAiModel } from "../../shared/aiModelPreference";
import { boundedConversation } from "../../shared/conversationContext";
import { syncCloudAiUsage } from "../../shared/aiQuotaStore";
import type { ChatLink, ChatSource } from "../../shared/aiChatSources";
import { api, json, type MobileState } from "./store";
import {
  buildAiThreadDeletePath,
  computeAiThreadDeleteAt,
  isAiThreadDeleteConflict,
  mergeAiThreads,
  pruneAiThreadDeletedMap,
  sanitizeSharedAiThread,
  type AiThreadDeleteResult,
  type SharedAiThread,
} from "../../shared/aiThreads";

export type MobileAiAttachment = {
  name: string;
  mime: "image/png" | "image/jpeg" | "image/webp" | "application/pdf" | "text/plain";
  dataBase64: string;
  size: number;
  previewUrl?: string;
};

export type ChatMsg = {
  role: "user" | "model";
  text: string;
  attachmentName?: string;
  sources?:ChatSource[];
  references?:ChatLink[];
};

export type MobileAiModel = "fast" | "powerful";

export type MobileAiThread = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMsg[];
  model?: MobileAiModel;
};

export type MobileAiStatus = {
  configured: boolean;
};

export type MobileAiPromptResult = {
  mode: "cloud";
  reply: string;
  sources?: ChatSource[];
  references?: ChatLink[];
};

export const MOBILE_AI_TIMEOUT_MS: Record<MobileAiModel, number> = {
  fast: 55_000,
  powerful: 135_000,
};

const THREADS_STORAGE_KEY = "ack-deck.mobile-ai-threads.v1";
const THREADS_DELETED_KEY = "ack-deck.mobile-ai-threads-deleted.v1";
const MAX_THREADS = 50;
const MAX_MESSAGES_PER_THREAD = 120;
const API_HISTORY_LIMIT = 19;

function readDeletedThreadMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(THREADS_DELETED_KEY);
    if (!raw) return {};
    return pruneAiThreadDeletedMap(JSON.parse(raw));
  } catch {
    return {};
  }
}

function recordLocalThreadDelete(id: string, knownUpdatedAt = 0): number {
  const map = readDeletedThreadMap();
  const deletedAt = computeAiThreadDeleteAt(Date.now(), knownUpdatedAt, map[id]);
  try {
    map[id] = deletedAt;
    localStorage.setItem(THREADS_DELETED_KEY, JSON.stringify(map));
  } catch {}
  return deletedAt;
}

function clearLocalThreadDelete(id: string): void {
  try {
    const map = readDeletedThreadMap();
    if (!(id in map)) return;
    delete map[id];
    localStorage.setItem(THREADS_DELETED_KEY, JSON.stringify(map));
  } catch {}
}

function toMobileThread(t: SharedAiThread): MobileAiThread {
  return {
    id: t.id,
    title: t.title,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    messages: t.messages,
    ...(t.model ? { model: t.model } : {}),
  };
}

function restoreConflictThread(thread: SharedAiThread): void {
  const restored = toMobileThread(thread);
  const nextThreads = [restored, ...session.threads.filter((t) => t.id !== restored.id)]
    .sort((a, b) => b.updatedAt - a.updatedAt);
  saveMobileThreads(nextThreads);
  updateSession({ threads: nextThreads });
}

async function pushThreadToCloud(
  state: MobileState | null | undefined,
  thread: MobileAiThread,
): Promise<void> {
  clearLocalThreadDelete(thread.id);
  if (!state?.token || !thread.messages.length) return;
  const clean = sanitizeSharedAiThread(thread);
  if (!clean) return;
  try {
    await api(state, `ai/threads/${encodeURIComponent(clean.id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(clean),
    });
  } catch {}
}

async function deleteThreadOnCloud(
  state: MobileState | null | undefined,
  id: string,
  deletedAt: number,
  request: ApiRequestFn = api,
): Promise<void> {
  if (!state?.token) return;
  try {
    const res = await request<AiThreadDeleteResult>(
      state,
      buildAiThreadDeletePath(id, deletedAt),
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deletedAt }),
      },
    );
    if (isAiThreadDeleteConflict(res)) {
      clearLocalThreadDelete(id);
      const newer = sanitizeSharedAiThread(res.thread);
      if (newer && !newer.deleted) restoreConflictThread(newer);
      void syncMobileAiThreads(state, request);
    }
  } catch {}
}

let threadSyncInFlight: Promise<void> | null = null;

async function runMobileThreadSync(
  state: MobileState,
  request: ApiRequestFn,
  isRetryPass: boolean,
): Promise<void> {
  const res = await request<{ threads?: unknown[] }>(state, "ai/threads");
  const remoteRaw = Array.isArray(res?.threads) ? res.threads : [];
  const remoteThreads: SharedAiThread[] = [];
  for (const item of remoteRaw) {
    const clean = sanitizeSharedAiThread(item);
    if (clean) remoteThreads.push(clean);
  }

  const localShared: SharedAiThread[] = [];
  for (const t of session.threads) {
    const clean = sanitizeSharedAiThread(t);
    if (clean) localShared.push(clean);
  }

  const { merged, saveLocal, deleteLocalIds, deleteRemote, clearDeletedIds, pushToRemote } =
    mergeAiThreads(localShared, remoteThreads, readDeletedThreadMap());

  for (const clearedId of clearDeletedIds) {
    clearLocalThreadDelete(clearedId);
  }

  if (saveLocal.length > 0 || deleteLocalIds.length > 0) {
    const nextThreads = merged.map(toMobileThread);
    saveMobileThreads(nextThreads);
    const activeDeleted = session.activeThreadId
      ? deleteLocalIds.includes(session.activeThreadId)
      : false;
    updateSession({
      threads: nextThreads,
      ...(activeDeleted ? { activeThreadId: null } : {}),
    });
  }

  let needsResync = false;
  for (const item of deleteRemote) {
    try {
      const delRes = await request<AiThreadDeleteResult>(
        state,
        buildAiThreadDeletePath(item.id, item.deletedAt),
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deletedAt: item.deletedAt }),
        },
      );
      if (isAiThreadDeleteConflict(delRes)) {
        clearLocalThreadDelete(item.id);
        const newer = sanitizeSharedAiThread(delRes.thread);
        if (newer && !newer.deleted) restoreConflictThread(newer);
        needsResync = true;
      }
    } catch {}
  }

  for (const outgoing of pushToRemote) {
    try {
      await request(state, `ai/threads/${encodeURIComponent(outgoing.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(outgoing),
      });
    } catch {}
  }

  if (needsResync && !isRetryPass) {
    await runMobileThreadSync(state, request, true);
  }
}

export function syncMobileAiThreads(
  state: MobileState,
  request: ApiRequestFn = api,
): Promise<void> {
  if (!state.token) return Promise.resolve();
  if (threadSyncInFlight) return threadSyncInFlight;
  threadSyncInFlight = (async () => {
    try {
      await runMobileThreadSync(state, request, false);
    } catch {}
  })().finally(() => {
    threadSyncInFlight = null;
  });
  return threadSyncInFlight;
}

export function loadMobileThreads(): MobileAiThread[] {
  try {
    const raw = localStorage.getItem(THREADS_STORAGE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    if (Array.isArray(list)) {
      return list.filter(
        (t): t is MobileAiThread =>
          !!t && typeof t.id === "string" && Array.isArray(t.messages),
      );
    }
    return [];
  } catch {
    return [];
  }
}

export function saveMobileThreads(threads: MobileAiThread[]): void {
  try {
    localStorage.setItem(
      THREADS_STORAGE_KEY,
      JSON.stringify(threads.slice(0, MAX_THREADS)),
    );
  } catch {}
}

type ApiRequestFn = typeof api;

export async function fetchMobileAiStatus(
  state: MobileState,
  request: ApiRequestFn = api,
): Promise<MobileAiStatus> {
  const res = await request<{ configured?: boolean; usage?: {date:string;fast:number;powerful:number} }>(
    state,
    "ai/status",
  );
  if (res.usage) syncCloudAiUsage(res.usage);
  return {
    configured: Boolean(res.configured),
  };
}

export async function sendMobileAiPrompt(
  state: MobileState,
  options: {
    prompt: string;
    history?: ChatMsg[];
    model?: MobileAiModel;
    attachment?: MobileAiAttachment | null;
    request?: ApiRequestFn;
  },
): Promise<MobileAiPromptResult> {
  const request = options.request ?? api;
  const model: MobileAiModel = options.model === "powerful" ? "powerful" : "fast";
  const prompt = options.prompt.trim();
  const history = (options.history ?? []).slice(-API_HISTORY_LIMIT);

  const res = await request<{
    ok?: boolean;
    mode: "cloud";
    reply?: string;
    sources?: ChatSource[];
    references?: ChatLink[];
    usage?: { date: string; fast: number; powerful: number };
  }>(
    state,
    "ai/chat",
    json({
      prompt,
      messages: boundedConversation([...history, { role: "user", text: prompt }]),
      model,
      ...(options.attachment
        ? {
            attachment: {
              name: options.attachment.name,
              mime: options.attachment.mime,
              dataBase64: options.attachment.dataBase64,
            },
          }
        : {}),
    }),
    MOBILE_AI_TIMEOUT_MS[model],
  );

  if (res.mode === "cloud" && typeof res.reply === "string" && res.reply.trim().length > 0) {
    if (res.usage) syncCloudAiUsage(res.usage);
    return {
      mode: "cloud",
      reply: res.reply,
      ...(Array.isArray(res.sources) && res.sources.length ? { sources: res.sources } : {}),
      ...(Array.isArray(res.references) && res.references.length ? { references: res.references } : {}),
    };
  }

  throw new Error("ACK AI yanıt üretemedi.");
}

export type MobileAiSessionSnapshot = {
  threads: MobileAiThread[];
  activeThreadId: string | null;
  draft: string;
  model: MobileAiModel;
  sending: boolean;
  pendingThreadId: string | null;
  cloudKeyConfigured: boolean | null;
  failedRequest: { threadId: string; prompt: string; error: string } | null;
};

let session: MobileAiSessionSnapshot = {
  threads: loadMobileThreads(),
  activeThreadId: null,
  draft: "",
  model: getSavedAiModel(),
  sending: false,
  pendingThreadId: null,
  cloudKeyConfigured: null,
  failedRequest: null,
};

const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function updateSession(patch: Partial<MobileAiSessionSnapshot>): void {
  session = { ...session, ...patch };
  emit();
}

export function getMobileAiSnapshot(): MobileAiSessionSnapshot {
  return session;
}

export function subscribeMobileAi(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setMobileAiDraft(draft: string): void {
  updateSession({ draft });
}

export function renameMobileAiThread(
  id: string,
  title: string,
  state?: MobileState | null,
): void {
  const cleanTitle = title.trim().slice(0, 200);
  if (!cleanTitle) return;
  const existing = session.threads.find((t) => t.id === id);
  if (!existing) return;
  const updated: MobileAiThread = {
    ...existing,
    title: cleanTitle,
    updatedAt: Date.now(),
  };
  const nextThreads = [updated, ...session.threads.filter((t) => t.id !== id)];
  saveMobileThreads(nextThreads);
  updateSession({ threads: nextThreads });
  void pushThreadToCloud(state, updated);
}

export function setMobileAiModel(model: MobileAiModel): void {
  saveAiModel(model);
  updateSession({ model });
}

export function startNewMobileAiChat(): void {
  updateSession({
    activeThreadId: null,
    draft: "",
    failedRequest: null,
  });
}

export function selectMobileAiThread(id: string): void {
  const thread = session.threads.find((t) => t.id === id);
  if (!thread) return;
  updateSession({
    activeThreadId: thread.id,
    model: thread.model ?? session.model,
    failedRequest:
      session.failedRequest?.threadId === thread.id
        ? session.failedRequest
        : null,
  });
}

export function deleteMobileAiThread(
  id: string,
  state?: MobileState | null,
  request: ApiRequestFn = api,
): void {
  const existing = session.threads.find((t) => t.id === id);
  const deletedAt = recordLocalThreadDelete(id, existing?.updatedAt ?? 0);
  const nextThreads = session.threads.filter((t) => t.id !== id);
  saveMobileThreads(nextThreads);
  updateSession({
    threads: nextThreads,
    activeThreadId: session.activeThreadId === id ? null : session.activeThreadId,
    failedRequest:
      session.failedRequest?.threadId === id ? null : session.failedRequest,
  });
  void deleteThreadOnCloud(state, id, deletedAt, request);
}

export async function refreshMobileAiStatus(
  state: MobileState,
): Promise<boolean> {
  if (!state.token) {
    updateSession({ cloudKeyConfigured: false });
    return false;
  }
  try {
    const status = await fetchMobileAiStatus(state);
    updateSession({ cloudKeyConfigured: status.configured });
    return status.configured;
  } catch {
    // A network failure does not imply that the cloud key is missing.
    return Boolean(session.cloudKeyConfigured);
  }
}

export async function sendMobileAiChatMessage(
  state: MobileState,
  textToSend: string,
  callbacks: {
    onError: (msg: string) => void;
    isRetry?: boolean;
    attachment?: MobileAiAttachment | null;
  },
): Promise<void> {
  const clean = textToSend.trim() || (callbacks.attachment ? "Bu ekteki içeriği incele." : "");
  if (!clean || session.sending) return;
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    callbacks.onError("ACK AI sohbeti için internet bağlantısı gerekir.");
    return;
  }

  callbacks.onError("");
  const currentThread = session.activeThreadId
    ? session.threads.find((t) => t.id === session.activeThreadId) ?? null
    : null;
  const existingMessages = currentThread?.messages ?? [];

  let curThreadId = currentThread?.id ?? null;
  let historyForApi: ChatMsg[];
  let messagesAfterUser: ChatMsg[];

  if (
    callbacks.isRetry &&
    curThreadId &&
    existingMessages.length > 0 &&
    existingMessages[existingMessages.length - 1]?.role === "user" &&
    existingMessages[existingMessages.length - 1]?.text === clean
  ) {
    historyForApi = existingMessages.slice(0, -1).slice(-API_HISTORY_LIMIT);
    messagesAfterUser = existingMessages;
  } else {
    historyForApi = existingMessages.slice(-API_HISTORY_LIMIT);
    const userMsg: ChatMsg = {
      role: "user",
      text: clean,
      ...(callbacks.attachment ? { attachmentName: callbacks.attachment.name } : {}),
    };
    messagesAfterUser = [...existingMessages, userMsg].slice(
      -MAX_MESSAGES_PER_THREAD,
    );
  }

  const now = Date.now();
  const model = session.model;

  if (!curThreadId) {
    curThreadId = crypto.randomUUID();
    const newThread: MobileAiThread = {
      id: curThreadId,
      title: clean.slice(0, 45).replace(/\s+/g, " "),
      createdAt: now,
      updatedAt: now,
      messages: messagesAfterUser,
      model,
    };
    const nextThreads = [
      newThread,
      ...session.threads.filter((t) => t.id !== curThreadId),
    ];
    saveMobileThreads(nextThreads);
    updateSession({
      threads: nextThreads,
      activeThreadId: curThreadId,
      draft: "",
      sending: true,
      pendingThreadId: curThreadId,
      failedRequest: null,
    });
  } else {
    const updatedThread: MobileAiThread = {
      ...currentThread!,
      updatedAt: now,
      messages: messagesAfterUser,
      model,
    };
    const nextThreads = [
      updatedThread,
      ...session.threads.filter((t) => t.id !== curThreadId),
    ];
    saveMobileThreads(nextThreads);
    updateSession({
      threads: nextThreads,
      draft: "",
      sending: true,
      pendingThreadId: curThreadId,
      failedRequest: null,
    });
  }

  try {
    const res = await sendMobileAiPrompt(state, {
      prompt: clean,
      history: historyForApi,
      model,
      attachment: callbacks.attachment ?? null,
    });
    const trimmedReply = res.reply.trim();
    const finalMessages: ChatMsg[] = trimmedReply
      ? [
          ...messagesAfterUser,
          {
            role: "model" as const,
            text: trimmedReply,
            ...(res.sources?.length ? { sources: res.sources } : {}),
            ...(res.references?.length ? { references: res.references } : {}),
          },
        ].slice(-MAX_MESSAGES_PER_THREAD)
      : messagesAfterUser;
    const existing = session.threads.find((t) => t.id === curThreadId);
    if (existing) {
      const updated: MobileAiThread = {
        ...existing,
        updatedAt: Date.now(),
        messages: finalMessages,
      };
      const nextThreads = [
        updated,
        ...session.threads.filter((t) => t.id !== curThreadId),
      ];
      saveMobileThreads(nextThreads);
      updateSession({
        threads: nextThreads,
        sending: false,
        pendingThreadId: null,
        failedRequest: null,
      });
      void pushThreadToCloud(state, updated);
    } else {
      updateSession({
        sending: false,
        pendingThreadId: null,
        failedRequest: null,
      });
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "ACK AI yanıt veremedi.";
    updateSession({
      sending: false,
      pendingThreadId: null,
      failedRequest: { threadId: curThreadId, prompt: clean, error: errMsg },
    });
    callbacks.onError(errMsg);
  }
}

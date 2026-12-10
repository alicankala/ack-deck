import { api, json, type MobileState } from "./store";
import {
  decodeRelayEnvelope,
  formatSharedActionQuestion,
  type SharedAiAction,
} from "../../shared/aiActions";
import {
  AI_THREAD_TOMBSTONE_MS,
  mergeAiThreads,
  sanitizeSharedAiThread,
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
  desktopOnline: boolean;
};

export type MobileAiPromptResult = {
  mode: "cloud" | "relay";
  reply: string;
  action?: SharedAiAction;
  question?: string;
};

export const MOBILE_AI_TIMEOUT_MS: Record<MobileAiModel, number> = {
  fast: 55_000,
  powerful: 135_000,
};

const THREADS_STORAGE_KEY = "ack-deck.mobile-ai-threads.v1";
const THREADS_DELETED_KEY = "ack-deck.mobile-ai-threads-deleted.v1";
const MAX_THREADS = 50;
const MAX_MESSAGES_PER_THREAD = 120;
const API_HISTORY_LIMIT = 10;

function readDeletedThreadMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(THREADS_DELETED_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const cutoff = Date.now() - AI_THREAD_TOMBSTONE_MS;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "number" && v >= cutoff) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function recordLocalThreadDelete(id: string): void {
  try {
    const map = readDeletedThreadMap();
    map[id] = Date.now();
    localStorage.setItem(THREADS_DELETED_KEY, JSON.stringify(map));
  } catch {}
}

async function pushThreadToCloud(
  state: MobileState | null | undefined,
  thread: MobileAiThread,
): Promise<void> {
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
): Promise<void> {
  if (!state?.token) return;
  try {
    await api(state, `ai/threads/${encodeURIComponent(id)}`, { method: "DELETE" });
  } catch {}
}

let threadSyncInFlight: Promise<void> | null = null;

export function syncMobileAiThreads(
  state: MobileState,
  request: ApiRequestFn = api,
): Promise<void> {
  if (!state.token) return Promise.resolve();
  if (threadSyncInFlight) return threadSyncInFlight;
  threadSyncInFlight = (async () => {
    try {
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

      const { merged, saveLocal, deleteLocalIds, pushToRemote } = mergeAiThreads(
        localShared,
        remoteThreads,
        readDeletedThreadMap(),
      );

      if (saveLocal.length > 0 || deleteLocalIds.length > 0) {
        const nextThreads: MobileAiThread[] = merged.map((t) => ({
          id: t.id,
          title: t.title,
          createdAt: t.createdAt,
          updatedAt: t.updatedAt,
          messages: t.messages,
          ...(t.model ? { model: t.model } : {}),
        }));
        saveMobileThreads(nextThreads);
        const activeDeleted = session.activeThreadId
          ? deleteLocalIds.includes(session.activeThreadId)
          : false;
        updateSession({
          threads: nextThreads,
          ...(activeDeleted ? { activeThreadId: null } : {}),
        });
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
  const res = await request<{ configured?: boolean; desktopOnline?: boolean }>(
    state,
    "ai/status",
  );
  return {
    configured: Boolean(res.configured),
    desktopOnline: Boolean(res.desktopOnline),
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
    pollIntervalMs?: number;
  },
): Promise<MobileAiPromptResult> {
  const request = options.request ?? api;
  const model: MobileAiModel = options.model === "powerful" ? "powerful" : "fast";
  const prompt = options.prompt.trim();
  const history = (options.history ?? []).slice(-API_HISTORY_LIMIT);
  const pollIntervalMs = options.pollIntervalMs ?? 1200;

  const res = await request<{
    ok?: boolean;
    mode: "cloud" | "relay";
    reply?: string;
    action?: SharedAiAction;
    question?: string;
    queryId?: string;
  }>(
    state,
    "ai/chat",
    json({
      prompt,
      history,
      messages: [...history, { role: "user" as const, text: prompt }],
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

  if (res.mode === "cloud" && ((typeof res.reply === "string" && res.reply.trim().length > 0) || res.action)) {
    return {
      mode: "cloud",
      reply: typeof res.reply === "string" ? res.reply : "",
      ...(res.action
        ? {
            action: res.action,
            question: res.question || formatSharedActionQuestion(res.action),
          }
        : {}),
    };
  }

  if (res.mode === "relay" && res.queryId) {
    const deadline = Date.now() + (model === "powerful" ? 140_000 : 55_000);
    while (Date.now() < deadline) {
      if (pollIntervalMs > 0 && typeof setTimeout === "function") {
        await new Promise((r) => setTimeout(r, pollIntervalMs));
      } else {
        await Promise.resolve();
      }
      const poll = await request<{
        state: "pending" | "done" | "failed";
        reply?: string | null;
      }>(state, "ai/query/" + encodeURIComponent(res.queryId));
      if (poll.state === "done") {
        if (typeof poll.reply === "string" && poll.reply.trim().length > 0) {
          const decoded = decodeRelayEnvelope(poll.reply);
          if (decoded.reply.trim().length > 0 || decoded.action) {
            return {
              mode: "relay",
              reply: decoded.reply,
              ...(decoded.action
                ? {
                    action: decoded.action,
                    question: decoded.question || formatSharedActionQuestion(decoded.action),
                  }
                : {}),
            };
          }
        }
        throw new Error("Masaüstü ACK AI yanıt üretemedi.");
      }
      if (poll.state === "failed") {
        throw new Error(
          poll.reply?.trim() || "Masaüstü ACK AI yanıt üretemedi.",
        );
      }
    }
    throw new Error(
      "Masaüstü zamanında yanıt vermedi. 7/24 kullanım için bilgisayarında ACKDeck Masaüstü › Ayarlar › Bağlantılar › Telefon Eşitleme bölümünden 7/24 Mobil ACK AI'yı etkinleştirebilirsin.",
    );
  }

  throw new Error("ACK AI yanıt üretemedi.");
}

export type MobileAiPendingAction = {
  threadId: string;
  action: SharedAiAction;
  question: string;
};

export type MobileAiSessionSnapshot = {
  threads: MobileAiThread[];
  activeThreadId: string | null;
  draft: string;
  model: MobileAiModel;
  sending: boolean;
  pendingThreadId: string | null;
  pendingAction: MobileAiPendingAction | null;
  cloudKeyConfigured: boolean | null;
  failedRequest: { threadId: string; prompt: string; error: string } | null;
};

let session: MobileAiSessionSnapshot = {
  threads: loadMobileThreads(),
  activeThreadId: null,
  draft: "",
  model: "fast",
  sending: false,
  pendingThreadId: null,
  pendingAction: null,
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

export function clearPendingMobileAiAction(): void {
  updateSession({ pendingAction: null });
}

export function appendMobileAiModelMessage(
  threadId: string,
  text: string,
  state?: MobileState | null,
): void {
  const clean = text.trim();
  if (!clean) return;
  const existing = session.threads.find((t) => t.id === threadId);
  if (!existing) return;
  const updated: MobileAiThread = {
    ...existing,
    updatedAt: Date.now(),
    messages: [...existing.messages, { role: "model" as const, text: clean }].slice(-MAX_MESSAGES_PER_THREAD),
  };
  const nextThreads = [updated, ...session.threads.filter((t) => t.id !== threadId)];
  saveMobileThreads(nextThreads);
  updateSession({ threads: nextThreads, pendingAction: null });
  void pushThreadToCloud(state, updated);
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

export function deleteMobileAiThread(id: string, state?: MobileState | null): void {
  recordLocalThreadDelete(id);
  const nextThreads = session.threads.filter((t) => t.id !== id);
  saveMobileThreads(nextThreads);
  updateSession({
    threads: nextThreads,
    activeThreadId: session.activeThreadId === id ? null : session.activeThreadId,
    failedRequest:
      session.failedRequest?.threadId === id ? null : session.failedRequest,
  });
  void deleteThreadOnCloud(state, id);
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
    if (session.cloudKeyConfigured === null) {
      updateSession({ cloudKeyConfigured: false });
    }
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
      ? [...messagesAfterUser, { role: "model" as const, text: trimmedReply }].slice(-MAX_MESSAGES_PER_THREAD)
      : messagesAfterUser;
    const nextPendingAction: MobileAiPendingAction | null = res.action
      ? {
          threadId: curThreadId,
          action: res.action,
          question: res.question || formatSharedActionQuestion(res.action),
        }
      : null;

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
        pendingAction: nextPendingAction,
        failedRequest: null,
      });
      void pushThreadToCloud(state, updated);
    } else {
      updateSession({
        sending: false,
        pendingThreadId: null,
        pendingAction: nextPendingAction,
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

import { emitAppEvent } from "./events";
import {
  computeAiThreadDeleteAt,
  isAiThreadDeleteConflict,
  mergeAiThreads,
  pruneAiThreadDeletedMap,
  sanitizeSharedAiMessages,
  sanitizeSharedAiThread,
  type AiThreadDeleteResult,
  type SharedAiMessage,
  type SharedAiThread,
} from "../shared/aiThreads";
import {
  deleteConversation,
  loadConversations,
  saveConversation,
  type Conversation,
} from "./conversationStore";
import type { AiMessage } from "./geminiClient";
import { phoneRequest, phoneStatus } from "./phoneClient";

const DELETED_MAP_KEY = "ack-deck.ai-threads-deleted.v1";

function readDeletedMap(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(DELETED_MAP_KEY);
    if (!raw) return {};
    return pruneAiThreadDeletedMap(JSON.parse(raw));
  } catch {
    return {};
  }
}

function recordLocalDelete(id: string, knownUpdatedAt = 0): number {
  const map = readDeletedMap();
  const deletedAt = computeAiThreadDeleteAt(Date.now(), knownUpdatedAt, map[id]);
  try {
    map[id] = deletedAt;
    window.localStorage.setItem(DELETED_MAP_KEY, JSON.stringify(map));
  } catch {}
  return deletedAt;
}

export function clearLocalAiThreadDelete(id: string): void {
  try {
    const map = readDeletedMap();
    if (!(id in map)) return;
    delete map[id];
    window.localStorage.setItem(DELETED_MAP_KEY, JSON.stringify(map));
  } catch {}
}

export function desktopToSharedThread(conv: Conversation): SharedAiThread | null {
  const messages: SharedAiMessage[] = conv.messages.map((m) => ({
    ...sanitizeSharedAiMessages([m])[0],
    role: m.role,
    text: m.text,
    ...(m.attachments?.[0]?.name ? { attachmentName: m.attachments[0].name } : {}),
  }));
  return sanitizeSharedAiThread({
    id: conv.id,
    title: conv.title,
    createdAt: conv.createdAt,
    updatedAt: conv.updatedAt,
    model: conv.model,
    messages,
  });
}

export function sharedToDesktopThread(
  shared: SharedAiThread,
  existing?: Conversation,
): Conversation {
  const existingMsgs = existing?.messages ?? [];
  const messages: AiMessage[] = shared.messages.map((msg, idx) => {
    const prev = existingMsgs[idx];
    if (prev && prev.role === msg.role && prev.text === msg.text) {
      return prev;
    }
    return {
      role: msg.role,
      text: msg.text,
      sources:msg.sources, references:msg.references,
    };
  });
  return {
    id: shared.id,
    title: shared.title,
    createdAt: shared.createdAt,
    updatedAt: shared.updatedAt,
    ...(shared.model ? { model: shared.model } : {}),
    messages,
  };
}

async function isPhoneEnabled(): Promise<boolean> {
  try {
    const status = await phoneStatus();
    return Boolean(status.enabled && status.configured);
  } catch {
    return false;
  }
}

export async function pushDesktopAiThread(conv: Conversation): Promise<void> {
  if (!conv.messages.length) return;
  clearLocalAiThreadDelete(conv.id);
  if (!(await isPhoneEnabled())) return;
  const payload = desktopToSharedThread(conv);
  if (!payload) return;
  try {
    await phoneRequest("ai_thread_upsert", payload);
  } catch {}
}

export async function deleteDesktopAiThreadRemote(
  id: string,
  knownUpdatedAt = 0,
): Promise<void> {
  const deletedAt = recordLocalDelete(id, knownUpdatedAt);
  if (!(await isPhoneEnabled())) return;
  try {
    const res = await phoneRequest<AiThreadDeleteResult>("ai_thread_delete", {
      id,
      deletedAt,
    });
    if (isAiThreadDeleteConflict(res)) {
      clearLocalAiThreadDelete(id);
      const newer = sanitizeSharedAiThread(res.thread);
      if (newer && !newer.deleted) {
        try {
          await saveConversation(sharedToDesktopThread(newer));
          emitAppEvent("ack-conversations-changed");
        } catch {}
      }
      void syncDesktopAiThreads();
    }
  } catch {}
}

let inFlight: Promise<boolean> | null = null;

export function syncDesktopAiThreads(): Promise<boolean> {
  if (inFlight) return inFlight;
  inFlight = runSync(false).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function runSync(isRetryPass: boolean): Promise<boolean> {
  if (!(await isPhoneEnabled())) return false;
  try {
    const res = await phoneRequest<{ threads?: unknown[] }>("ai_threads_list");
    const remoteRaw = Array.isArray(res?.threads) ? res.threads : [];
    const remoteThreads: SharedAiThread[] = [];
    for (const item of remoteRaw) {
      const clean = sanitizeSharedAiThread(item);
      if (clean) remoteThreads.push(clean);
    }

    const localConvs = await loadConversations();
    const localById = new Map(localConvs.map((c) => [c.id, c]));
    const localShared: SharedAiThread[] = [];
    for (const conv of localConvs) {
      const clean = desktopToSharedThread(conv);
      if (clean) localShared.push(clean);
    }

    const { saveLocal, deleteLocalIds, deleteRemote, clearDeletedIds, pushToRemote } =
      mergeAiThreads(localShared, remoteThreads, readDeletedMap());

    for (const clearedId of clearDeletedIds) {
      clearLocalAiThreadDelete(clearedId);
    }

    let localChanged = false;
    for (const incoming of saveLocal) {
      try {
        await saveConversation(sharedToDesktopThread(incoming, localById.get(incoming.id)));
        localChanged = true;
      } catch {}
    }
    for (const delId of deleteLocalIds) {
      try {
        await deleteConversation(delId);
        localChanged = true;
      } catch {}
    }
    let needsResync = false;
    for (const item of deleteRemote) {
      try {
        const delRes = await phoneRequest<AiThreadDeleteResult>("ai_thread_delete", {
          id: item.id,
          deletedAt: item.deletedAt,
        });
        if (isAiThreadDeleteConflict(delRes)) {
          clearLocalAiThreadDelete(item.id);
          const newer = sanitizeSharedAiThread(delRes.thread);
          if (newer && !newer.deleted) {
            try {
              await saveConversation(sharedToDesktopThread(newer, localById.get(newer.id)));
              localChanged = true;
            } catch {}
          }
          needsResync = true;
        }
      } catch {}
    }
    for (const outgoing of pushToRemote) {
      try {
        await phoneRequest("ai_thread_upsert", outgoing);
      } catch {}
    }

    if (needsResync && !isRetryPass) {
      const retryChanged = await runSync(true);
      localChanged = localChanged || retryChanged;
    }

    if (!isRetryPass && localChanged) {
      emitAppEvent("ack-conversations-changed");
    }
    return localChanged;
  } catch {
    return false;
  }
}

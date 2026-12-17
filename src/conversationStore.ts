import { chatSources } from "../shared/aiChatSources";
import { validReference } from "../shared/productivity";
import type { AiMessage, AiModel } from "./geminiClient";
import { redactSecrets } from "./privacy";
export type Conversation = { id: string; title: string; createdAt: number; updatedAt: number; messages: AiMessage[]; model?: AiModel };
export type ConversationTrashItem = { id: string; deletedAt: number; conversation: Conversation };
export const CONVERSATION_TRASH_RETENTION = 30 * 86400000;
const DB_NAME = "ack-deck.conversations.v1";
const DB_VERSION = 2;
const SOURCES = new Set([...Object.keys(chatSources),"tasks", "projects", "notes", "archive", "files", "speed", "pc", "ip", "settings", "workspaces", "shortcuts", "recent", "pinned", "inbox", "subscriptions", "activity"]);
export function visibleMessages(messages: AiMessage[]): AiMessage[] {
  return messages.map(message => ({ role: message.role, text: redactSecrets(message.text), ...(message.references ? {references:message.references.filter(ref=>validReference(ref.id)&&["media","tasks","projects","notes","inbox","workspaces","subscriptions","settings","archive","files"].includes(ref.source)).slice(0,20).map(ref=>({...ref,label:redactSecrets(ref.label).slice(0,200)}))} : {}), ...(message.sources ? { sources: message.sources.filter(source => SOURCES.has(source)) } : {}), ...(message.attachments ? { attachments: message.attachments.map(file => ({ name: redactSecrets(file.name), mime: file.mime, size: file.size })) } : {}) }));
}
export function isConversation(value: unknown): value is Conversation {
  if (!value || typeof value !== "object") return false;
  const item = value as Conversation;
  return Object.keys(item).every(key => ["id", "title", "createdAt", "updatedAt", "messages", "model"].includes(key)) && typeof item.id === "string" && !!item.id && item.id.length <= 512 && typeof item.title === "string" && item.title.length <= 200 && Number.isFinite(item.createdAt) && Number.isFinite(item.updatedAt) && [undefined, "fast", "powerful"].includes(item.model) && Array.isArray(item.messages) && item.messages.every(message => message && Object.keys(message).every(key => ["role", "text", "sources", "attachments", "references"].includes(key)) && ["user", "model"].includes(message.role) && typeof message.text === "string" && !/AIza[\w-]{20,}/.test(message.text) && (message.references===undefined||Array.isArray(message.references)&&message.references.length<=20&&message.references.every(ref=>ref&&Object.keys(ref).every(k=>["source","id","label"].includes(k))&&validReference(ref.id)&&["media","tasks","projects","notes","inbox","workspaces","subscriptions","settings","archive","files"].includes(ref.source)&&typeof ref.label==="string"&&ref.label.length<=200&&!/AIza[\w-]{20,}/.test(ref.label))) && (message.sources === undefined || Array.isArray(message.sources) && message.sources.every(source => SOURCES.has(source))) && (message.attachments === undefined || Array.isArray(message.attachments) && message.attachments.every(file => file && Object.keys(file).every(key => ["name", "mime", "size"].includes(key)) && typeof file.name === "string" && file.name.length <= 200 && !/AIza[\w-]{20,}/.test(file.name) && ["image/png", "image/jpeg", "image/webp", "application/pdf", "text/plain", "audio/mpeg", "audio/ogg", "audio/webm", "audio/wav", "audio/mp4"].includes(file.mime) && Number.isSafeInteger(file.size) && file.size >= 0 && file.size <= (file.mime.startsWith("audio/")?10:8) * 1024 * 1024)));
}
export function conversationTitle(messages: AiMessage[]): string { return messages.find(message => message.role === "user" && message.text.trim())?.text.trim().replace(/\s+/g, " ").slice(0, 65) || "Yeni sohbet"; }
export function searchConversations(threads: Conversation[], query: string): Conversation[] {
  const term = query.trim().toLocaleLowerCase("tr-TR");
  return threads.filter(thread => !term || [thread.title, ...thread.messages.map(message => message.text)].some(text => text.toLocaleLowerCase("tr-TR").includes(term))).sort((a, b) => b.updatedAt - a.updatedAt);
}
export function isConversationTrashItem(value: unknown): value is ConversationTrashItem {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Partial<ConversationTrashItem>;
  return typeof item.id === "string" && !!item.id && typeof item.deletedAt === "number" && Number.isSafeInteger(item.deletedAt) && item.deletedAt >= 0 && item.deletedAt <= 8.64e15 && isConversation(item.conversation);
}
function notifyTrashChanged(): void {
  if (typeof window !== "undefined" && typeof Event !== "undefined") window.dispatchEvent(new Event("ack-trash-changed"));
}
async function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("threads")) db.createObjectStore("threads", { keyPath: "id" });
      if (!db.objectStoreNames.contains("recovery")) db.createObjectStore("recovery", { keyPath: "id" });
      if (!db.objectStoreNames.contains("trash")) db.createObjectStore("trash", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("Sohbet depolamasına erişilemedi."));
    request.onblocked = () => reject(new Error("Sohbet depolaması başka bir pencerede kullanılıyor."));
  });
}
async function transact<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  try { return await new Promise<T>((resolve, reject) => { const transaction = db.transaction("threads", mode); const request = operation(transaction.objectStore("threads")); transaction.oncomplete = () => resolve(request.result); transaction.onabort = transaction.onerror = () => reject(new Error("Sohbet kaydedilemedi. Yerel depolamayı kontrol edin.")); }); } finally { db.close(); }
}
export async function loadConversations(): Promise<Conversation[]> { const all = await transact("readonly", store => store.getAll()); if (!all.every(isConversation)) throw new Error("Bazı sohbet kayıtları okunamadı. Kayıtlar korunuyor; depolama değiştirilmedi."); return all.sort((a, b) => b.updatedAt - a.updatedAt); }
export async function saveConversation(thread: Conversation): Promise<void> { const safe = { ...thread, title: redactSecrets(thread.title), messages: visibleMessages(thread.messages) }; if (!isConversation(safe)) throw new Error("Sohbet kaydı geçersiz. Önceki kayıt korunuyor."); await transact("readwrite", store => store.put(safe)); }
export async function deleteConversation(id: string, now = Date.now()): Promise<void> {
  const db = await database();
  let archived = false;
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(["threads", "trash"], "readwrite");
      const threads = tx.objectStore("threads");
      const trash = tx.objectStore("trash");
      const req = threads.get(id);
      req.onsuccess = () => {
        const existing = req.result;
        if (isConversation(existing) && existing.messages.length > 0) {
          trash.put({ id: existing.id, deletedAt: now, conversation: existing } satisfies ConversationTrashItem);
          archived = true;
        }
        threads.delete(id);
      };
      const pruneReq = trash.getAll();
      pruneReq.onsuccess = () => {
        const cutoff = now - CONVERSATION_TRASH_RETENTION;
        for (const item of pruneReq.result ?? []) {
          if (isConversationTrashItem(item) && item.deletedAt <= cutoff) {
            trash.delete(item.id);
          }
        }
      };
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(new Error("Sohbet silinemedi. Yerel depolamayı kontrol edin."));
    });
  } finally {
    db.close();
  }
  if (archived) notifyTrashChanged();
}
export async function loadConversationTrash(now = Date.now()): Promise<ConversationTrashItem[]> {
  const db = await database();
  try {
    return await new Promise<ConversationTrashItem[]>((resolve, reject) => {
      const tx = db.transaction(["threads", "trash"], "readonly");
      const activeKeysReq = tx.objectStore("threads").getAllKeys();
      const trashReq = tx.objectStore("trash").getAll();
      tx.oncomplete = () => {
        const activeIds = new Set((activeKeysReq.result ?? []).map(String));
        const cutoff = now - CONVERSATION_TRASH_RETENTION;
        const rows = (trashReq.result ?? [])
          .filter((item): item is ConversationTrashItem => isConversationTrashItem(item) && item.deletedAt > cutoff && !activeIds.has(item.conversation.id))
          .sort((a, b) => b.deletedAt - a.deletedAt);
        resolve(rows);
      };
      tx.onabort = tx.onerror = () => reject(new Error("Silinen sohbetler okunamadı."));
    });
  } finally {
    db.close();
  }
}
export async function restoreConversationTrash(id: string, now = Date.now()): Promise<Conversation | null> {
  if (typeof window !== "undefined" && window.localStorage.getItem("ack-deck.restore-journal.v1") !== null) return null;
  const db = await database();
  let restored: Conversation | null = null;
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(["threads", "trash"], "readwrite");
      const threads = tx.objectStore("threads");
      const trash = tx.objectStore("trash");
      const req = trash.get(id);
      req.onsuccess = () => {
        const item = req.result;
        if (!isConversationTrashItem(item) || item.deletedAt <= now - CONVERSATION_TRASH_RETENTION) return;
        const existingReq = threads.get(item.conversation.id);
        existingReq.onsuccess = () => {
          if (existingReq.result) return;
          const next: Conversation = { ...item.conversation, updatedAt: now };
          threads.put(next);
          trash.delete(id);
          restored = next;
        };
      };
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(new Error("Sohbet geri getirilemedi."));
    });
  } finally {
    db.close();
  }
  if (restored) {
    if (typeof window !== "undefined" && typeof Event !== "undefined") {
      window.dispatchEvent(new Event("ack-conversations-changed"));
      window.dispatchEvent(new Event("ack-data-changed"));
    }
    notifyTrashChanged();
  }
  return restored;
}
export async function removeConversationTrash(id: string): Promise<void> {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("trash", "readwrite");
      tx.objectStore("trash").delete(id);
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(new Error("Silinen sohbet kaldırılamadı."));
    });
  } finally {
    db.close();
  }
  notifyTrashChanged();
}
export async function clearConversationTrash(): Promise<void> {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("trash", "readwrite");
      tx.objectStore("trash").clear();
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(new Error("Silinen sohbetler temizlenemedi."));
    });
  } finally {
    db.close();
  }
  notifyTrashChanged();
}
let writes = Promise.resolve();
const pendingWrites = new Map<string, Conversation>();
export function queueConversationSave(thread: Conversation): Promise<void> { pendingWrites.set(thread.id, thread); const result = writes.catch(() => {}).then(() => saveConversation(thread)).then(() => { if (pendingWrites.get(thread.id) === thread) pendingWrites.delete(thread.id); }); writes = result; return result; }
export function discardConversationWrite(id: string): void { pendingWrites.delete(id); }
export async function flushConversationWrites(): Promise<void> { await writes.catch(() => {}); if (pendingWrites.size) throw new Error("Kaydedilemeyen sohbetler var. Yedeklemeden önce ACK AI ekranından kaydetmeyi tekrar deneyin."); }
export async function beginConversationRestore(threads: Conversation[]): Promise<void> {
  if (!threads.every(isConversation) || new Set(threads.map(thread => thread.id)).size !== threads.length) throw new Error("Sohbet yedeği geçersiz.");
  await flushConversationWrites(); const db = await database();
  try { await new Promise<void>((resolve, reject) => { const tx = db.transaction(["threads", "recovery"], "readwrite"), store = tx.objectStore("threads"), request = store.getAll(); request.onsuccess = () => { if (!request.result.every(isConversation)) { tx.abort(); return; } tx.objectStore("recovery").put({ id: "restore", threads: request.result }); store.clear(); threads.forEach(thread => store.put(thread)); }; tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(new Error("Sohbet kurtarma kaydı oluşturulamadı. Mevcut sohbetler korunuyor.")); }); } finally { db.close(); }
}
export async function recoverConversationRestore(restore: boolean): Promise<void> {
  const db = await database(); try { await new Promise<void>((resolve, reject) => { const tx = db.transaction(["threads", "recovery"], "readwrite"), recovery = tx.objectStore("recovery"), request = recovery.get("restore"); request.onsuccess = () => { const record = request.result; if (restore && record) { if (!Array.isArray(record.threads) || !record.threads.every(isConversation)) { tx.abort(); return; } const store = tx.objectStore("threads"); store.clear(); record.threads.forEach((thread: Conversation) => store.put(thread)); } recovery.delete("restore"); }; tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(new Error("Sohbet kurtarma kaydı okunamadı. Kayıtlar korunuyor.")); }); } finally { db.close(); }
}

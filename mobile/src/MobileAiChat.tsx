import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AiActionCard } from "../../shared/AiActionCard";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import type { Mutation } from "../../shared/phone";
import type { MobileState } from "./store";
import {
  appendMobileAiModelMessage,
  clearPendingMobileAiAction,
  deleteMobileAiThread,
  getMobileAiSnapshot,
  refreshMobileAiStatus,
  renameMobileAiThread,
  selectMobileAiThread,
  sendMobileAiChatMessage,
  setMobileAiDraft,
  setMobileAiModel,
  startNewMobileAiChat,
  subscribeMobileAi,
  syncMobileAiThreads,
  type ChatMsg,
  type MobileAiAttachment,
  type MobileAiModel,
  type MobileAiThread,
} from "./mobileAiClient";
import { executeMobileAiAction } from "./mobileAiExecutor";
import { MobileAiHistoryDrawer } from "./MobileAiHistoryDrawer";
import { MobileMarkdown } from "./MobileMarkdown";

export type { MobileAiThread };

type Props = {
  state: MobileState;
  online: boolean;
  onSaveMutation?: (mutation: Mutation) => Promise<void>;
  onToggleStudyBlock?: (blockId: string, desiredStatus?: "attended" | "skipped") => void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  previewMessages?: ChatMsg[];
};

const QUICK_STARTERS = [
  "Bugün ne yapmam gerekiyor?",
  "Bu hafta hangi derslere çalışmadım?",
  "Koleksiyonuma göre öneri yap",
  "Yaklaşan abonelik ödemelerim neler?",
];

const MAX_ATTACHMENT_BYTES = 6 * 1024 * 1024;
const ALLOWED_MIMES = new Set<MobileAiAttachment["mime"]>([
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
  "text/plain",
]);

function readFileAsBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = typeof reader.result === "string" ? reader.result : "";
      const idx = str.indexOf(",");
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.onerror = () => reject(new Error("Dosya okunamadı."));
    reader.readAsDataURL(blob);
  });
}

async function prepareMobileAttachment(file: File): Promise<MobileAiAttachment> {
  let mime = file.type as MobileAiAttachment["mime"];
  if (!mime && /\.txt$/i.test(file.name)) mime = "text/plain";
  if (!ALLOWED_MIMES.has(mime)) {
    throw new Error("Yalnızca PNG, JPEG, WebP, PDF veya TXT eklenebilir.");
  }

  let blob: Blob = file;
  let finalMime = mime;
  if (mime.startsWith("image/") && file.size > 1_200_000 && typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const compressed = await new Promise<Blob | null>((res) =>
          canvas.toBlob((b) => res(b), "image/jpeg", 0.84),
        );
        if (compressed && compressed.size < file.size) {
          blob = compressed;
          finalMime = "image/jpeg";
        }
      }
      bitmap.close();
    } catch {
      // Sıkıştırma başarısız olursa orijinal dosya ile devam edilir.
    }
  }

  if (blob.size > MAX_ATTACHMENT_BYTES) {
    throw new Error("Ek dosya en fazla 6 MB olabilir.");
  }

  const dataBase64 = await readFileAsBase64(blob);
  const previewUrl = finalMime.startsWith("image/") ? URL.createObjectURL(blob) : undefined;
  return {
    name: file.name || "ek-dosya",
    mime: finalMime,
    dataBase64,
    size: blob.size,
    previewUrl,
  };
}

export function MobileAiChat({ state, online, onSaveMutation, onToggleStudyBlock, onNotice, onError, previewMessages }: Props) {
  const isPreview = Boolean(previewMessages && previewMessages.length > 0);
  const session = useSyncExternalStore(subscribeMobileAi, getMobileAiSnapshot);

  const [previewThreads] = useState<MobileAiThread[]>(() => {
    if (!isPreview || !previewMessages) return [];
    const now = Date.now();
    return [{
      id: "preview-mobile-thread-1",
      title: previewMessages[0]?.text ?? "Önizleme sohbeti",
      createdAt: now - 600_000,
      updatedAt: now,
      messages: previewMessages,
      model: "fast",
    }];
  });
  const [previewDraft, setPreviewDraft] = useState("");
  const [previewModel, setPreviewModel] = useState<MobileAiModel>("fast");

  const [showHistory, setShowHistory] = useState(false);
  const [deleteThreadId, setDeleteThreadId] = useState<string | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [attachment, setAttachment] = useState<MobileAiAttachment | null>(null);
  const [attaching, setAttaching] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const threads = isPreview ? previewThreads : session.threads;
  const activeThreadId = isPreview ? "preview-mobile-thread-1" : session.activeThreadId;
  const activeThread = activeThreadId ? threads.find((t) => t.id === activeThreadId) ?? null : null;
  const messages: ChatMsg[] = isPreview && previewMessages ? previewMessages : (activeThread?.messages ?? []);
  const draft = isPreview ? previewDraft : session.draft;
  const model = isPreview ? previewModel : session.model;
  const sending = isPreview ? false : session.sending;
  const isSendingInActiveThread =
    !isPreview && session.sending && session.pendingThreadId === activeThreadId;
  const cloudKeyConfigured = isPreview ? true : session.cloudKeyConfigured;
  const failedForActive =
    !isPreview &&
    session.failedRequest &&
    session.failedRequest.threadId === activeThreadId
      ? session.failedRequest
      : null;
  const pendingActionForActive =
    !isPreview &&
    session.pendingAction &&
    session.pendingAction.threadId === activeThreadId
      ? session.pendingAction
      : null;

  useEffect(() => {
    if (isPreview) return;
    void refreshMobileAiStatus(state);
    void syncMobileAiThreads(state);
    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshMobileAiStatus(state);
        void syncMobileAiThreads(state);
      }
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, [isPreview, state.token]);

  useEffect(() => {
    if (messages.length > 0 || isSendingInActiveThread || pendingActionForActive) {
      if (bottomRef.current?.parentElement) {
        bottomRef.current.parentElement.scrollTop = bottomRef.current.parentElement.scrollHeight;
      }
    }
  }, [messages.length, isSendingInActiveThread, pendingActionForActive]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [draft]);

  function handleStartNewChat() {
    if (isPreview) return;
    startNewMobileAiChat();
    setShowHistory(false);
  }

  function handleSelectThread(id: string) {
    if (isPreview) {
      setShowHistory(false);
      return;
    }
    selectMobileAiThread(id);
    setShowHistory(false);
  }

  function handleRenameThread(id: string, title: string) {
    if (isPreview) return;
    renameMobileAiThread(id, title, state);
    onNotice("Sohbet yeniden adlandırıldı.");
  }

  function handleDeleteThread(id: string) {
    if (isPreview) return;
    setDeleteThreadId(id);
  }

  function executeDeleteThread(id: string) {
    setDeleteThreadId(null);
    if (isPreview) return;
    deleteMobileAiThread(id, state);
    onNotice("Sohbet silindi.");
  }

  function clearAttachment() {
    if (attachment?.previewUrl) URL.revokeObjectURL(attachment.previewUrl);
    setAttachment(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handlePickFile(file: File | null | undefined) {
    if (!file || isPreview) return;
    setAttaching(true);
    onError("");
    try {
      const prepared = await prepareMobileAttachment(file);
      if (attachment?.previewUrl) URL.revokeObjectURL(attachment.previewUrl);
      setAttachment(prepared);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Dosya eklenemedi.");
    } finally {
      setAttaching(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleSend(textToSend: string, isRetry = false) {
    if (isPreview) return;
    const currentAtt = isRetry ? null : attachment;
    if (currentAtt) clearAttachment();
    await sendMobileAiChatMessage(state, textToSend, {
      onError,
      isRetry,
      attachment: currentAtt,
    });
  }

  async function handleConfirmPendingAction() {
    if (!pendingActionForActive || actionBusy || !onSaveMutation) return;
    setActionBusy(true);
    onError("");
    try {
      const result = await executeMobileAiAction(pendingActionForActive.action, {
        records: state.records,
        saveMutation: onSaveMutation,
        toggleStudyBlock: onToggleStudyBlock,
      });
      appendMobileAiModelMessage(pendingActionForActive.threadId, result, state);
      onNotice(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "İşlem tamamlanamadı.";
      onError(msg);
      clearPendingMobileAiAction();
    } finally {
      setActionBusy(false);
    }
  }

  function handleCancelPendingAction() {
    if (!pendingActionForActive || actionBusy) return;
    appendMobileAiModelMessage(pendingActionForActive.threadId, "İşlem iptal edildi. Değişiklik yapılmadı.", state);
  }

  function handleCopy(text: string, idx: number) {
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopiedIdx(idx);
        onNotice("Yanıt kopyalandı.");
        setTimeout(() => setCopiedIdx((cur) => (cur === idx ? null : cur)), 1600);
      })
      .catch(() => onError("Kopyalanamadı."));
  }

  return (
    <section className="mobile-ai-chat-card mobile-ai-modern-shell" aria-label="Mobil ACK AI Sohbeti">
      <div className="mobile-ai-topbar">
        <button
          type="button"
          className={`mobile-ai-history-btn ${showHistory ? "is-active" : ""}`}
          onClick={() => {
            setShowHistory((v) => {
              const next = !v;
              if (next && !isPreview) void syncMobileAiThreads(state);
              return next;
            });
          }}
          aria-label="Sohbet geçmişini aç"
          title={`Sohbetler (${threads.length})`}
        >
          <span aria-hidden="true">☰</span>
          {threads.length > 0 && <span className="mobile-ai-history-badge">{threads.length}</span>}
        </button>

        <select
          aria-label="ACK AI Modeli"
          value={model}
          disabled={sending}
          onChange={(e) => {
            const next = e.target.value as MobileAiModel;
            if (isPreview) setPreviewModel(next);
            else setMobileAiModel(next);
          }}
          className="mobile-ai-model-select"
        >
          <option value="fast">⚡ Hızlı</option>
          <option value="powerful">🧠 Güçlü</option>
        </select>

        <div className="mobile-ai-controls">
          <button
            type="button"
            className="mobile-ai-clear-btn"
            disabled={sending || (messages.length === 0 && !activeThreadId)}
            onClick={handleStartNewChat}
            aria-label="Yeni sohbet başlat"
            title="Yeni sohbet"
          >
            ✎
          </button>
        </div>
      </div>

      {cloudKeyConfigured === false && !online && (
        <p className="mobile-ai-setup-hint" role="status">
          ACK AI için bilgisayarında <strong>Ayarlar › Bağlantılar › ACK AI</strong> bölümünden Gemini anahtarını ekle.
        </p>
      )}

      <MobileAiHistoryDrawer
        open={showHistory}
        threads={threads}
        activeThreadId={activeThreadId}
        sending={sending}
        onClose={() => setShowHistory(false)}
        onNewChat={handleStartNewChat}
        onSelect={handleSelectThread}
        onRename={handleRenameThread}
        onDelete={handleDeleteThread}
      />

      <div className="mobile-ai-messages" aria-live="polite">
        {messages.length === 0 ? (
          <div className="mobile-ai-empty">
            <span className="mobile-ai-hero-spark" aria-hidden="true">✦</span>
            <strong>Nereden başlayalım?</strong>
            <p>Görev, not, ders programı, koleksiyon veya aboneliklerini sorabilir, onaylı işlem yaptırabilirsin.</p>
            <div className="mobile-ai-starters">
              {QUICK_STARTERS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={sending}
                  className="mobile-ai-starter-chip"
                  onClick={() => void handleSend(q)}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m, idx) => (
            <div key={idx} className={`mobile-ai-bubble-row is-${m.role}`}>
              {m.role === "model" && (
                <span className="mobile-ai-model-mark" aria-hidden="true">✦</span>
              )}
              <div className={`mobile-ai-bubble is-${m.role}`}>
                {m.role === "model" ? (
                  <>
                    <MobileMarkdown text={m.text} />
                    <div className="mobile-ai-bubble-actions">
                      <button
                        type="button"
                        className="mobile-ai-copy-btn"
                        onClick={() => handleCopy(m.text, idx)}
                        aria-label="Yanıtı kopyala"
                      >
                        {copiedIdx === idx ? "✓ Kopyalandı" : "Kopyala"}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    {m.text.split("\n").map((line, i) => <p key={i}>{line || "\u00A0"}</p>)}
                    {m.attachmentName && (
                      <span className="mobile-ai-msg-attachment">📎 {m.attachmentName}</span>
                    )}
                  </>
                )}
              </div>
            </div>
          ))
        )}
        {isSendingInActiveThread && (
          <div className="mobile-ai-bubble-row is-model">
            <div className="mobile-ai-bubble is-model is-loading">
              {model === "powerful" ? "ACK AI derin düşünüyor…" : "ACK AI düşünüyor…"}
            </div>
          </div>
        )}
        {pendingActionForActive && !isSendingInActiveThread && (
          <AiActionCard
            actionType={pendingActionForActive.action.type}
            question={pendingActionForActive.question}
            busy={actionBusy}
            onConfirm={() => void handleConfirmPendingAction()}
            onCancel={handleCancelPendingAction}
          />
        )}
        {failedForActive && !isSendingInActiveThread && (
          <div className="mobile-ai-retry-bar" role="alert">
            <span>{failedForActive.error}</span>
            <button
              type="button"
              className="mobile-ai-retry-btn"
              disabled={sending}
              onClick={() => void handleSend(failedForActive.prompt, true)}
            >
              ↻ Tekrar Dene
            </button>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {attachment && (
        <div className="mobile-ai-attach-chip" role="status">
          {attachment.previewUrl ? (
            <img className="mobile-ai-attach-thumb" src={attachment.previewUrl} alt="" />
          ) : (
            <span className="mobile-ai-attach-icon" aria-hidden="true">📎</span>
          )}
          <span className="mobile-ai-attach-name">
            {attachment.name} · {Math.max(1, Math.ceil(attachment.size / 1024))} KB
          </span>
          <button
            type="button"
            className="mobile-ai-attach-remove"
            disabled={sending}
            onClick={clearAttachment}
            aria-label="Dosyayı kaldır"
          >
            ✕
          </button>
        </div>
      )}

      <form
        className="mobile-ai-composer mobile-ai-capsule"
        onSubmit={(e) => {
          e.preventDefault();
          void handleSend(draft);
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,application/pdf,text/plain"
          style={{ display: "none" }}
          onChange={(e) => void handlePickFile(e.target.files?.[0])}
        />
        <button
          type="button"
          className="mobile-ai-attach-btn"
          disabled={sending || actionBusy || attaching || Boolean(pendingActionForActive)}
          onClick={() => fileInputRef.current?.click()}
          aria-label="Görsel veya dosya ekle"
          title="Görsel, PDF veya TXT ekle"
        >
          {attaching ? "…" : "+"}
        </button>
        <textarea
          ref={textareaRef}
          rows={1}
          value={draft}
          disabled={sending || actionBusy || Boolean(pendingActionForActive)}
          maxLength={4000}
          placeholder={pendingActionForActive ? "Önce işlemi onayla veya iptal et" : "ACK AI'a sor..."}
          onChange={(e) => {
            if (isPreview) setPreviewDraft(e.target.value);
            else setMobileAiDraft(e.target.value);
          }}
          onPaste={(e) => {
            const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/"));
            if (file) {
              e.preventDefault();
              void handlePickFile(file);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              if (window.matchMedia("(pointer: fine)").matches) {
                e.preventDefault();
                void handleSend(draft);
              }
            }
          }}
        />
        <button
          type="submit"
          className="mobile-ai-send-circle"
          disabled={sending || actionBusy || attaching || Boolean(pendingActionForActive) || (!draft.trim() && !attachment)}
          aria-label="Gönder"
        >
          ↑
        </button>
      </form>
      {(() => {
        const pendingThread = deleteThreadId
          ? session.threads.find((t) => t.id === deleteThreadId)
          : null;
        return (
          <ConfirmDialog
            open={Boolean(deleteThreadId)}
            title="Sohbeti sil"
            itemName={pendingThread?.title}
            description="sohbeti kalıcı olarak silinecek."
            onConfirm={() => {
              if (deleteThreadId) executeDeleteThread(deleteThreadId);
            }}
            onCancel={() => setDeleteThreadId(null)}
          />
        );
      })()}
    </section>
  );
}

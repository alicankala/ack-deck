import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { MobileState } from "./store";
import {
  deleteMobileAiThread,
  getMobileAiSnapshot,
  refreshMobileAiStatus,
  selectMobileAiThread,
  sendMobileAiChatMessage,
  setMobileAiDraft,
  setMobileAiModel,
  startNewMobileAiChat,
  subscribeMobileAi,
  type ChatMsg,
  type MobileAiModel,
  type MobileAiThread,
} from "./mobileAiClient";
import { MobileMarkdown } from "./MobileMarkdown";

export type { MobileAiThread };

type Props = {
  state: MobileState;
  online: boolean;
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

export function MobileAiChat({ state, online, onNotice, onError, previewMessages }: Props) {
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
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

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

  useEffect(() => {
    if (isPreview) return;
    void refreshMobileAiStatus(state);
    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshMobileAiStatus(state);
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
    if (messages.length > 0 || isSendingInActiveThread) {
      if (bottomRef.current?.parentElement) {
        bottomRef.current.parentElement.scrollTop = bottomRef.current.parentElement.scrollHeight;
      }
    }
  }, [messages.length, isSendingInActiveThread]);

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

  function handleDeleteThread(id: string) {
    if (isPreview) return;
    if (!window.confirm("Bu sohbet silinsin mi?")) return;
    deleteMobileAiThread(id);
    onNotice("Sohbet silindi.");
  }

  async function handleSend(textToSend: string, isRetry = false) {
    if (isPreview) return;
    await sendMobileAiChatMessage(state, textToSend, { onError, isRetry });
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
    <section className="mobile-ai-chat-card" aria-label="Mobil ACK AI Sohbeti">
      <div className="mobile-ai-topbar">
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
            className={`mobile-ai-history-btn ${showHistory ? "is-active" : ""}`}
            onClick={() => setShowHistory((v) => !v)}
            title={`Geçmiş Sohbetler (${threads.length})`}
          >
            📜 Geçmiş{threads.length > 0 ? ` (${threads.length})` : ""}
          </button>
          {(messages.length > 0 || activeThreadId) && (
            <button
              type="button"
              className="mobile-ai-clear-btn"
              disabled={sending}
              onClick={handleStartNewChat}
              title="Yeni sohbet başlat"
            >
              + Yeni
            </button>
          )}
        </div>
      </div>

      {cloudKeyConfigured === false && !online && (
        <p className="mobile-ai-setup-hint" role="status">
          ACK AI için bilgisayarında <strong>Ayarlar › Bağlantılar › ACK AI</strong> bölümünden Gemini anahtarını ekle.
        </p>
      )}

      {showHistory && (
        <div className="mobile-ai-history-drawer">
          <div className="mobile-ai-history-header">
            <strong>Geçmiş Sohbetler ({threads.length})</strong>
            <button
              type="button"
              className="mobile-ai-new-thread-btn"
              onClick={handleStartNewChat}
            >
              + Yeni Sohbet
            </button>
          </div>
          {threads.length === 0 ? (
            <p className="mobile-ai-history-empty">Henüz kaydedilmiş sohbet yok.</p>
          ) : (
            <div className="mobile-ai-history-list">
              {threads.map((t) => (
                <div
                  key={t.id}
                  className={`mobile-ai-history-item ${t.id === activeThreadId ? "is-active" : ""}`}
                >
                  <button
                    type="button"
                    className="mobile-ai-history-item-main"
                    onClick={() => handleSelectThread(t.id)}
                  >
                    <span className="mobile-ai-history-item-title">{t.title || "İsimsiz Sohbet"}</span>
                    <span className="mobile-ai-history-item-meta">
                      {new Date(t.updatedAt).toLocaleDateString("tr-TR", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}{" "}
                      · {t.messages.length} mesaj
                    </span>
                  </button>
                  <button
                    type="button"
                    className="mobile-ai-history-item-del"
                    aria-label="Sohbeti sil"
                    onClick={() => handleDeleteThread(t.id)}
                  >
                    🗑️
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="mobile-ai-messages" aria-live="polite">
        {messages.length === 0 ? (
          <div className="mobile-ai-empty">
            <strong>Nereden başlayalım?</strong>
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
                  m.text.split("\n").map((line, i) => <p key={i}>{line || "\u00A0"}</p>)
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

      <form
        className="mobile-ai-composer mobile-ai-capsule"
        onSubmit={(e) => {
          e.preventDefault();
          void handleSend(draft);
        }}
      >
        <textarea
          ref={textareaRef}
          rows={1}
          value={draft}
          disabled={sending}
          maxLength={4000}
          placeholder="ACK AI'a sor..."
          onChange={(e) => {
            if (isPreview) setPreviewDraft(e.target.value);
            else setMobileAiDraft(e.target.value);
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
          disabled={sending || !draft.trim()}
          aria-label="Gönder"
        >
          ↑
        </button>
      </form>
    </section>
  );
}

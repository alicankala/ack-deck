import { useState, type Dispatch, type SetStateAction } from "react";
import { MobileAiChat } from "./MobileAiChat";
import { MobileDeckView } from "./MobileDeckView";
import { getMobileDevPreviewAiMessages, isDevPreviewEnabled } from "./devPreview";
import { SendCard } from "./SendCard";
import { api, type MobileState } from "./store";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import type { Mutation } from "../../shared/phone";

export type MobileInboxItem = {
  id: string;
  kind: string;
  title: string;
  content: string;
  mime: string | null;
  expiresAt: number | null;
  size?: number | null;
  handled: number;
};

export type SendTabId = "send" | "deck" | "ai";

interface MobileSendViewProps {
  sendTab: SendTabId;
  setSendTab: (tab: SendTabId) => void;
  state: MobileState;
  online: boolean;
  busy: boolean;
  sending: boolean;
  recording: boolean;
  audio: Blob | null;
  sendFeedback: string;
  selectedFile: File | null;
  inboxLoaded: boolean;
  inbox: MobileInboxItem[];
  setInbox: Dispatch<SetStateAction<MobileInboxItem[]>>;
  onOpenSettings?: () => void;
  onSelectFile: (file: File | null) => void;
  onOpenForm?: (kind: "text" | "link" | "ai_prompt") => void;
  onSendText?: (kind: "text" | "link" | "ai_prompt", text: string) => Promise<boolean>;
  onUploadFile: (file: File | Blob, filename: string) => Promise<boolean>;
  onToggleRecord: () => void;
  onCancelAudio: () => void;
  onSaveMutation?: (mutation: Mutation) => Promise<void>;
  onToggleStudyBlock?: (blockId: string, desiredStatus?: "attended" | "skipped") => void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function MobileSendView({
  sendTab,
  setSendTab,
  state,
  online,
  busy,
  sending,
  recording,
  audio,
  sendFeedback,
  selectedFile,
  inboxLoaded,
  inbox,
  setInbox,
  onSelectFile,
  onOpenForm,
  onSendText,
  onUploadFile,
  onToggleRecord,
  onCancelAudio,
  onSaveMutation,
  onToggleStudyBlock,
  onNotice,
  onError,
}: MobileSendViewProps) {
  const [editingInboxId, setEditingInboxId] = useState<string | null>(null);
  const [editingInboxText, setEditingInboxText] = useState("");
  const [deleteInboxTarget, setDeleteInboxTarget] = useState<MobileInboxItem | null>(null);

  async function internalSendText(kind: "text" | "link" | "ai_prompt", text: string): Promise<boolean> {
    if (onSendText) {
      return onSendText(kind, text);
    }
    const trimmed = text.trim();
    if (!trimmed) return false;
    if (!navigator.onLine) {
      onError("Bu gönderi için internet gerekir. Metniniz burada korunuyor.");
      return false;
    }
    try {
      const id = crypto.randomUUID();
      const firstLine = trimmed.split("\n")[0].slice(0, 100);
      const title =
        kind === "link"
          ? trimmed.slice(0, 100)
          : firstLine || (kind === "ai_prompt" ? "ACK AI İstemi" : "Metin Notu");
      await api(state, "inbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, kind, title, content: trimmed }),
      });
      onNotice("Gönderildi.");
      setInbox((cur) => [
        {
          id,
          kind,
          title,
          content: trimmed,
          mime: null,
          expiresAt: null,
          handled: 0,
        },
        ...cur,
      ]);
      return true;
    } catch (e) {
      onError(e instanceof Error ? e.message : "Gönderilemedi.");
      return false;
    }
  }

  return (
    <section
      className={`phone-send-view${sendTab === "ai" ? " is-ai-tab" : ""}`}
      aria-label={sendTab === "deck" ? "Deck" : sendTab === "ai" ? "ACK AI" : "PC'ye Gönder"}
    >
      <div className="mobile-segmented-bar plan-toggle-bar">
        <button
          type="button"
          className={`segment-btn ${sendTab === "send" ? "is-active" : ""}`}
          onClick={() => setSendTab("send")}
        >
          Gönder
        </button>
        <button
          type="button"
          className={`segment-btn ${sendTab === "deck" ? "is-active" : ""}`}
          onClick={() => setSendTab("deck")}
        >
          Deck
        </button>
        <button
          type="button"
          className={`segment-btn ${sendTab === "ai" ? "is-active" : ""}`}
          onClick={() => setSendTab("ai")}
        >
          ACK AI
        </button>
      </div>

      {sendTab !== "ai" && (
        <header className="notebook-heading">
          <div>
            <h1>{sendTab === "deck" ? "Deck" : "PC'ye Gönder"}</h1>
            <p>
              {sendTab === "deck"
                ? online
                  ? "PC kumandası · Medya & Güç"
                  : "PC çevrimdışı · Açılınca aktif olur"
                : online
                ? "PC bağlı · Anında iletilir"
                : "PC çevrimdışı · Açılınca iletilir"}
            </p>
          </div>
        </header>
      )}

      {sendTab === "deck" ? (
        <MobileDeckView
          state={state}
          online={online}
          onNotice={onNotice}
          onError={onError}
        />
      ) : sendTab === "ai" ? (
        <MobileAiChat
          state={state}
          online={online}
          onSaveMutation={onSaveMutation}
          onToggleStudyBlock={onToggleStudyBlock}
          onNotice={onNotice}
          onError={onError}
          previewMessages={isDevPreviewEnabled() ? getMobileDevPreviewAiMessages() : undefined}
        />
      ) : (
        <div className="send-content-panel">
          <SendCard
            busy={busy || sending}
            recording={recording}
            audio={audio}
            feedback={sendFeedback}
            file={selectedFile}
            onSelectFile={onSelectFile}
            onSendText={internalSendText}
            onFile={file => onUploadFile(file, file.name)}
            onRecord={onToggleRecord}
            onAudioSend={() => {
              if (audio) {
                void onUploadFile(
                  audio,
                  `Sesli-not.${audio.type.includes("mp4") ? "m4a" : audio.type.includes("ogg") ? "ogg" : "webm"}`
                );
              }
            }}
            onAudioCancel={onCancelAudio}
          />
          {inboxLoaded && inbox.length > 0 && (
            <details className="mobile-completed-accordion" style={{ marginTop: "0.75rem" }}>
              <summary>Gönderilenler ({inbox.length})</summary>
              <div className="sent-history-list" style={{ marginTop: "0.5rem" }}>
                {inbox.slice(0, 8).map(item => (
                  <article key={item.id} className="mobile-sent-card">
                    <div className="mobile-sent-header">
                      <h3>{item.title}</h3>
                      <span className={`sent-status-chip ${item.handled ? "is-handled" : "is-pending"}`}>
                        {item.handled ? "İşlendi" : "Bekliyor"}
                      </span>
                    </div>
                    {editingInboxId === item.id ? (
                      <div style={{ marginTop: "0.5rem" }}>
                        <textarea
                          value={editingInboxText}
                          onChange={e => setEditingInboxText(e.target.value)}
                          className="mobile-textarea"
                          rows={3}
                          style={{ width: "100%", borderRadius: "8px", padding: "8px", fontSize: "16px", boxSizing: "border-box" }}
                        />
                        <div style={{ display: "flex", gap: "6px", justifyContent: "flex-end", marginTop: "6px" }}>
                          <button
                            type="button"
                            className="mobile-button-secondary"
                            style={{ padding: "0.3rem 0.65rem", fontSize: "0.78rem" }}
                            onClick={() => setEditingInboxId(null)}
                          >
                            Vazgeç
                          </button>
                          <button
                            type="button"
                            className="mobile-button-primary"
                            style={{ padding: "0.3rem 0.65rem", fontSize: "0.78rem" }}
                            onClick={async () => {
                              const trimmed = editingInboxText.trim();
                              if (!trimmed) {
                                onError("İçerik boş olamaz.");
                                return;
                              }
                              const nextTitle = trimmed.split("\n")[0].slice(0, 100);
                              try {
                                await api(state, "inbox/" + item.id, {
                                  method: "PUT",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ title: nextTitle, content: trimmed }),
                                });
                                setInbox(cur =>
                                  cur.map(row => (row.id === item.id ? { ...row, title: nextTitle, content: trimmed } : row))
                                );
                                setEditingInboxId(null);
                                onNotice("Gönderi güncellendi.");
                              } catch (err) {
                                onError(err instanceof Error ? err.message : "Güncellenemedi.");
                              }
                            }}
                          >
                            Kaydet
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mobile-sent-actions" style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem", justifyContent: "flex-end", alignItems: "center" }}>
                        {item.content && (
                          <button
                            type="button"
                            className="mobile-button-secondary"
                            style={{ padding: "0.3rem 0.65rem", fontSize: "0.78rem" }}
                            onClick={() => {
                              void navigator.clipboard.writeText(item.content);
                              onNotice("Metin kopyalandı.");
                            }}
                          >
                            Kopyala
                          </button>
                        )}
                        <button
                          type="button"
                          className="mobile-button-secondary"
                          style={{ padding: "0.3rem 0.65rem", fontSize: "0.78rem" }}
                          onClick={() => {
                            setEditingInboxId(item.id);
                            setEditingInboxText(item.content || item.title);
                          }}
                        >
                          Düzenle
                        </button>
                        <button
                          type="button"
                          className="mobile-button-secondary"
                          style={{ padding: "0.3rem 0.65rem", fontSize: "0.78rem", color: "var(--app-danger)", borderColor: "rgba(222, 85, 85, 0.34)" }}
                          onClick={() => setDeleteInboxTarget(item)}
                        >
                          Sil
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </details>
          )}
        </div>
      )}
      <ConfirmDialog
        open={Boolean(deleteInboxTarget)}
        title="Gönderiyi sil"
        itemName={
          deleteInboxTarget
            ? (deleteInboxTarget.title || deleteInboxTarget.content || "Gönderi").slice(0, 80)
            : undefined
        }
        description="buluttan kalıcı olarak silinecek."
        busy={busy}
        onConfirm={() => {
          const target = deleteInboxTarget;
          setDeleteInboxTarget(null);
          if (!target) return;
          void api(state, "inbox/" + target.id, { method: "DELETE" })
            .then(() => {
              setInbox(cur => cur.filter(row => row.id !== target.id));
              onNotice("Gönderi silindi.");
            })
            .catch(e => onError(e instanceof Error ? e.message : "Silinemedi."));
        }}
        onCancel={() => setDeleteInboxTarget(null)}
      />
    </section>
  );
}

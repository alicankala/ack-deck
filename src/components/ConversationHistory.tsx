import { EditorDialog } from "./EditorDialog";
import { ActionMenu } from "../../shared/ActionMenu";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import { useState } from "react";
import { formatThreadFullDate, formatThreadTimeLabel, groupThreadsByDate } from "../../shared/aiThreads";
import { searchConversations } from "../conversationStore";
import type { useConversations } from "../useConversations";

export function ConversationHistory({ history, disabled }: { history: ReturnType<typeof useConversations>; disabled: boolean }) {
  disabled = disabled || history.mutating;
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState("");
  const [title, setTitle] = useState("");
  const [deleting, setDeleting] = useState("");
  const visible = searchConversations(history.threads, query);
  const grouped = groupThreadsByDate(visible);
  const hasSearch = query.trim().length > 0;

  return (
    <aside className="conversation-history surface" aria-label="Sohbet geçmişi">
      <div className="ai-sidebar-top">
        <button
          type="button"
          className="ai-sidebar-new-btn"
          disabled={disabled || !history.ready}
          onClick={() => history.newChat()}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
          </svg>
          <span>Yeni sohbet</span>
        </button>
        <div className="ai-search-wrap">
          <span className="ai-search-icon" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </span>
          <label className="sr-only" htmlFor="conversation-search">Sohbetlerde ara</label>
          <input
            id="conversation-search"
            className="ai-search-input"
            value={query}
            placeholder="Sohbetlerde ara..."
            onChange={(event) => setQuery(event.target.value)}
          />
          {query && (
            <button
              type="button"
              className="ai-search-clear"
              onClick={() => setQuery("")}
              aria-label="Aramayı temizle"
            >
              ×
            </button>
          )}
        </div>

        {hasSearch && (
          <div className="ai-sidebar-meta">
            <span>{visible.length} / {history.threads.length} eşleşme</span>
          </div>
        )}
      </div>

      <div className="ai-conversation-list">
        {grouped.length > 0 ? (
          grouped.map((group) => (
            <div className="ai-conversation-group" key={group.key}>
              <div className="ai-conversation-group-label">{group.label}</div>
              {group.items.map((thread) => {
                const isActive = history.activeId === thread.id;
                const timeLabel = formatThreadTimeLabel(thread.updatedAt, group.key);
                const fullDate = formatThreadFullDate(thread.updatedAt);

                return (
                  <div
                    className={`conversation-item ${isActive ? "is-active" : ""}`}
                    key={thread.id}
                  >
                    <button
                      type="button"
                      disabled={disabled}
                      aria-current={isActive ? "true" : undefined}
                      className={`conversation-card ${isActive ? "selected" : ""}`}
                      onClick={() => {
                        setDeleting("");
                        setEditing("");
                        history.select(thread.id);
                      }}
                      title={fullDate ? `${thread.title} — ${fullDate}` : thread.title}
                    >
                      <span className="conversation-card-title">{thread.title}</span>
                      {timeLabel && <span className="conversation-card-time">{timeLabel}</span>}
                    </button>

                    <div className="conversation-card-menu">
                      <ActionMenu label={thread.title + " işlemleri"} compact>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => {
                            setDeleting("");
                            setEditing(thread.id);
                            setTitle(thread.title);
                          }}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M12 20h9" />
                            <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                          </svg>
                          <span>Adlandır</span>
                        </button>
                        <button
                          type="button"
                          className="danger-action"
                          disabled={disabled}
                          onClick={() => {
                            setEditing("");
                            setDeleting(thread.id);
                          }}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M4 7h16" />
                            <path d="M9 7V4h6v3" />
                            <path d="M6 7l1 13h10l1-13" />
                          </svg>
                          <span>Sil</span>
                        </button>
                      </ActionMenu>
                    </div>

                    {editing === thread.id && (
                      <EditorDialog
                        title={thread.title}
                        onClose={() => setEditing("")}
                        busy={disabled}
                        error={history.error}
                      >
                        <form
                          onSubmit={(event) => {
                            event.preventDefault();
                            void history.rename(thread.id, title);
                            setEditing("");
                          }}
                        >
                          <label className="sr-only" htmlFor="conversation-title">Sohbet başlığı</label>
                          <input
                            id="conversation-title"
                            value={title}
                            maxLength={200}
                            onChange={(event) => setTitle(event.target.value)}
                            autoFocus
                          />
                          <div className="settings-actions">
                            <button type="submit" className="button button-primary" disabled={disabled}>Kaydet</button>
                            <button type="button" className="button button-secondary" onClick={() => setEditing("")}>İptal</button>
                          </div>
                        </form>
                      </EditorDialog>
                    )}
                  </div>
                );
              })}
            </div>
          ))
        ) : (
          <div className="ai-empty-list-box">
            <p>{hasSearch ? "Aramayla eşleşen sohbet yok." : history.ready ? "Henüz kayıtlı sohbet yok." : "Sohbetler yükleniyor..."}</p>
            {hasSearch && (
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setQuery("")}
              >
                Aramayı temizle
              </button>
            )}
          </div>
        )}

        {history.error && (
          <div className="ai-sidebar-error" role="alert">
            <p>{history.error}</p>
            <div className="conversation-delete-actions">
              <button type="button" className="button button-secondary" onClick={history.retry}>
                Kaydetmeyi tekrar dene
              </button>
            </div>
          </div>
        )}
      </div>
      {(() => {
        const pendingThread = deleting ? history.threads.find((t) => t.id === deleting) : null;
        return (
          <ConfirmDialog
            open={Boolean(pendingThread)}
            title="Sohbeti sil"
            itemName={pendingThread?.title}
            description={
              pendingThread?.messages.length
                ? "sohbeti silinecek. İstediğinde Son Silinenler'den geri alabilirsin."
                : "boş sohbeti silinecek."
            }
            busy={disabled}
            onConfirm={() => {
              if (!pendingThread) return;
              void history.remove(pendingThread.id);
              setDeleting("");
            }}
            onCancel={() => setDeleting("")}
          />
        );
      })()}
    </aside>
  );
}

import { useMemo, useState } from "react";
import { formatThreadTimeLabel, groupThreadsByDate } from "../../shared/aiThreads";
import type { MobileAiThread } from "./mobileAiClient";

type Props = {
  open: boolean;
  threads: MobileAiThread[];
  activeThreadId: string | null;
  sending: boolean;
  onClose: () => void;
  onNewChat: () => void;
  onSelect: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
};

export function MobileAiHistoryDrawer({
  open,
  threads,
  activeThreadId,
  sending,
  onClose,
  onNewChat,
  onSelect,
  onRename,
  onDelete,
}: Props) {
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");

  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("tr-TR");
    if (!term) return threads;
    return threads.filter(
      (t) =>
        t.title.toLocaleLowerCase("tr-TR").includes(term) ||
        t.messages.some((m) => m.text.toLocaleLowerCase("tr-TR").includes(term)),
    );
  }, [threads, query]);

  const grouped = useMemo(() => groupThreadsByDate(filtered), [filtered]);

  if (!open) return null;

  function startEdit(thread: MobileAiThread) {
    setEditingId(thread.id);
    setEditTitle(thread.title || "");
  }

  function commitEdit(id: string) {
    const clean = editTitle.trim();
    if (clean) onRename(id, clean);
    setEditingId(null);
    setEditTitle("");
  }

  return (
    <div
      className="mobile-ai-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Sohbet geçmişi"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="mobile-ai-history-drawer">
        <div className="mobile-ai-history-header">
          <div className="mobile-ai-history-title-wrap">
            <strong>Sohbetler</strong>
            <span className="mobile-ai-history-count">{threads.length}</span>
          </div>
          <button
            type="button"
            className="mobile-ai-drawer-close"
            onClick={onClose}
            aria-label="Geçmişi kapat"
          >
            ✕
          </button>
        </div>

        <button
          type="button"
          className="mobile-ai-new-thread-btn"
          disabled={sending}
          onClick={() => {
            setEditingId(null);
            onNewChat();
          }}
        >
          <span>✎</span>
          <span>Yeni Sohbet</span>
        </button>

        {threads.length > 0 && (
          <div className="mobile-ai-history-search-wrap">
            <input
              type="search"
              className="mobile-ai-history-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Sohbetlerde ara..."
              aria-label="Sohbetlerde ara"
            />
          </div>
        )}

        {filtered.length === 0 ? (
          <p className="mobile-ai-history-empty">
            {threads.length === 0
              ? "Henüz kaydedilmiş sohbet yok. Masaüstü ve mobil sohbetlerin burada eşitlenir."
              : "Aramayla eşleşen sohbet bulunamadı."}
          </p>
        ) : (
          <div className="mobile-ai-history-list">
            {grouped.map((group) => (
              <div className="mobile-ai-history-group" key={group.key}>
                <div className="mobile-ai-history-group-label">{group.label}</div>
                {group.items.map((t) => {
                  const isEditing = editingId === t.id;
                  const timeLabel = formatThreadTimeLabel(t.updatedAt, group.key);
                  return (
                    <div
                      key={t.id}
                      className={`mobile-ai-history-item ${t.id === activeThreadId ? "is-active" : ""}`}
                    >
                      {isEditing ? (
                        <form
                          className="mobile-ai-history-rename-form"
                          onSubmit={(e) => {
                            e.preventDefault();
                            commitEdit(t.id);
                          }}
                        >
                          <input
                            type="text"
                            className="mobile-ai-history-rename-input"
                            value={editTitle}
                            maxLength={200}
                            onChange={(e) => setEditTitle(e.target.value)}
                            aria-label="Yeni sohbet başlığı"
                          />
                          <button type="submit" className="mobile-ai-history-rename-ok" aria-label="Kaydet">
                            ✓
                          </button>
                          <button
                            type="button"
                            className="mobile-ai-history-rename-cancel"
                            onClick={() => setEditingId(null)}
                            aria-label="İptal"
                          >
                            ✕
                          </button>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="mobile-ai-history-item-main"
                            onClick={() => onSelect(t.id)}
                          >
                            <span className="mobile-ai-history-item-title">
                              {t.title || "İsimsiz Sohbet"}
                            </span>
                            <span className="mobile-ai-history-item-meta">
                              {timeLabel ? `${timeLabel} · ` : ""}{t.messages.length} mesaj
                            </span>
                          </button>
                          <button
                            type="button"
                            className="mobile-ai-history-item-edit"
                            aria-label="Sohbeti yeniden adlandır"
                            onClick={() => startEdit(t)}
                          >
                            ✎
                          </button>
                          <button
                            type="button"
                            className="mobile-ai-history-item-del"
                            aria-label="Sohbeti sil"
                            onClick={() => onDelete(t.id)}
                          >
                            🗑️
                          </button>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}

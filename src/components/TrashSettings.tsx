import { useEffect, useState } from "react";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import {
  clearTrash,
  loadTrash,
  restoreTrash,
  removeTrash,
  trashRecordExists,
  TRASH_RETENTION,
  type TrashItem,
  type TrashSource,
} from "../trashRestore";
import {
  clearConversationTrash,
  CONVERSATION_TRASH_RETENTION,
  loadConversationTrash,
  removeConversationTrash,
  restoreConversationTrash,
  type ConversationTrashItem,
} from "../conversationStore";
import { clearLocalAiThreadDelete, pushDesktopAiThread } from "../aiThreadSync";

const labels: Record<TrashSource | "conversation", string> = {
  tasks: "Görev",
  notes: "Not",
  archive: "Arşiv",
  workspaces: "Çalışma alanı",
  shortcuts: "Kısayol",
  subscriptions: "Abonelik",
  mediaItems: "Koleksiyon",
  studyPrograms: "Ders programı",
  projects: "Proje",
  conversation: "ACK AI Sohbeti",
};

type UnifiedTrashRow =
  | { kind: "local"; key: string; id: string; source: TrashSource; title: string; deletedAt: number; retention: number }
  | { kind: "conversation"; key: string; id: string; source: "conversation"; title: string; deletedAt: number; retention: number };

function localTrashTitle(t: TrashItem): string {
  const raw =
    "text" in t.record
      ? t.record.text
      : "title" in t.record
        ? t.record.title
        : t.record.name;
  const trimmed = raw.trim();
  if (trimmed) return trimmed;
  if (t.source === "notes") return "Başlıksız not";
  if (t.source === "tasks") return "Başlıksız görev";
  if (t.source === "studyPrograms") return "Adsız ders programı";
  return "Başlıksız kayıt";
}

export function TrashSettings() {
  const [loaded, setLoaded] = useState(loadTrash);
  const [convTrash, setConvTrash] = useState<ConversationTrashItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmRow, setConfirmRow] = useState<UnifiedTrashRow | null>(null);
  const [confirmEmptyAll, setConfirmEmptyAll] = useState(false);

  useEffect(() => {
    let alive = true;
    const refreshConversations = () => {
      void loadConversationTrash()
        .then((items) => {
          if (alive) setConvTrash(items);
        })
        .catch(() => {});
    };
    const refresh = () => {
      setLoaded(loadTrash());
      refreshConversations();
    };
    refreshConversations();
    window.addEventListener("ack-trash-changed", refresh);
    window.addEventListener("ack-data-changed", refresh);
    window.addEventListener("ack-conversations-changed", refreshConversations);
    return () => {
      alive = false;
      window.removeEventListener("ack-trash-changed", refresh);
      window.removeEventListener("ack-data-changed", refresh);
      window.removeEventListener("ack-conversations-changed", refreshConversations);
    };
  }, []);

  const now = Date.now();
  const localRows: UnifiedTrashRow[] = loaded.entries
    .filter((t) => t.deletedAt > now - TRASH_RETENTION && !trashRecordExists(t))
    .map((t) => ({
      kind: "local",
      key: `local:${t.id}`,
      id: t.id,
      source: t.source,
      title: localTrashTitle(t),
      deletedAt: t.deletedAt,
      retention: TRASH_RETENTION,
    }));

  const convRows: UnifiedTrashRow[] = convTrash
    .filter((c) => c.deletedAt > now - CONVERSATION_TRASH_RETENTION)
    .map((c) => ({
      kind: "conversation",
      key: `conv:${c.id}`,
      id: c.id,
      source: "conversation",
      title: c.conversation.title.trim() || "Başlıksız sohbet",
      deletedAt: c.deletedAt,
      retention: CONVERSATION_TRASH_RETENTION,
    }));

  const rows = [...localRows, ...convRows].sort((a, b) => b.deletedAt - a.deletedAt);

  async function handleRestore(row: UnifiedTrashRow) {
    if (busy) return;
    setError("");
    if (row.kind === "local") {
      setError(restoreTrash(row.id) ? "" : "Kayıt geri getirilemedi.");
      return;
    }
    setBusy(true);
    try {
      const restored = await restoreConversationTrash(row.id);
      if (!restored) {
        setError("Sohbet geri getirilemedi.");
      } else {
        clearLocalAiThreadDelete(restored.id);
        void pushDesktopAiThread(restored);
      }
    } catch {
      setError("Sohbet geri getirilemedi.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePermanentDelete(row: UnifiedTrashRow) {
    if (busy) return;
    setError("");
    if (row.kind === "local") {
      if (!removeTrash(row.id)) setError("Kayıt silinemedi.");
      setConfirmRow(null);
      return;
    }
    setBusy(true);
    try {
      await removeConversationTrash(row.id);
      setConfirmRow(null);
    } catch {
      setError("Sohbet silinemedi.");
    } finally {
      setBusy(false);
    }
  }

  async function handleEmptyAll() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const localOk = loaded.entries.length === 0 || clearTrash();
      if (convTrash.length > 0) {
        await clearConversationTrash();
      }
      if (!localOk) {
        setError("Bazı kayıtlar temizlenemedi.");
      }
      setConfirmEmptyAll(false);
    } catch {
      setError("Çöp kutusu boşaltılamadı.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings-card surface local-settings" aria-labelledby="trash-title">
      <div className="settings-card-heading" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem", flexWrap: "wrap" }}>
        <div>
          <h2 id="trash-title">Son Silinenler</h2>
          <p className="task-hint">
            Silinen kayıtlar 30 gün boyunca bu bilgisayarda saklanır ve istendiğinde tek tıkla geri getirilebilir.
          </p>
        </div>
        {rows.length > 0 && (
          <button
            type="button"
            className="button button-secondary"
            disabled={busy}
            style={{ fontSize: "0.78rem", padding: "0.35rem 0.7rem", color: "var(--app-danger, #f87171)", flexShrink: 0 }}
            onClick={() => setConfirmEmptyAll(true)}
          >
            Tümünü Boşalt
          </button>
        )}
      </div>

      {loaded.locked && <p role="alert" className="feedback error">Silinen kayıtlar okunamadı.</p>}
      {error && <p role="alert" className="feedback error">{error}</p>}

      {rows.length > 0 ? (
        <div className="trash-list" style={{ display: "grid", gap: "0.5rem" }}>
          {rows.map((t) => {
            const daysLeft = Math.max(1, Math.ceil((t.deletedAt + t.retention - now) / 86400000));

            return (
              <div
                className="trash-row"
                key={t.key}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "stretch",
                  padding: "0.75rem 1rem",
                  borderRadius: "8px",
                  background: "var(--app-surface-elevated, rgba(255, 255, 255, 0.02))",
                  border: "1px solid var(--app-border, rgba(255, 255, 255, 0.08))",
                  gap: "0.35rem",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "1rem",
                    width: "100%",
                    minWidth: 0,
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <strong style={{ display: "block", fontSize: "0.9rem", color: "var(--app-text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {t.title}
                    </strong>
                    <small style={{ color: "var(--app-text-muted, var(--app-muted, #94a3b8))", fontSize: "0.75rem" }}>
                      {labels[t.source]} · Silinme: {new Date(t.deletedAt).toLocaleDateString("tr-TR")} · {daysLeft} gün kaldı
                    </small>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexShrink: 0 }}>
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={busy}
                      style={{ fontSize: "0.78rem", padding: "0.35rem 0.65rem" }}
                      onClick={() => void handleRestore(t)}
                    >
                      Geri Getir
                    </button>

                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={busy}
                      style={{ fontSize: "0.78rem", padding: "0.35rem 0.65rem", color: "var(--app-danger, #f87171)" }}
                      onClick={() => setConfirmRow(t)}
                    >
                      Kalıcı Sil
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        !loaded.locked && (
          <p className="task-hint" style={{ fontSize: "0.85rem" }}>
            Çöp kutusu boş. Silinen herhangi bir kayıt yok.
          </p>
        )
      )}

      <ConfirmDialog
        open={Boolean(confirmRow)}
        title="Kalıcı olarak sil"
        itemName={confirmRow?.title}
        description="kalıcı olarak silinecek. Bu işlem geri alınamaz."
        confirmLabel="Kalıcı Sil"
        busy={busy}
        onConfirm={() => {
          if (confirmRow) void handlePermanentDelete(confirmRow);
        }}
        onCancel={() => setConfirmRow(null)}
      />

      <ConfirmDialog
        open={confirmEmptyAll}
        title="Çöp kutusunu boşalt"
        description={`Son Silinenler'deki ${rows.length} kayıt kalıcı olarak silinecek. Bu işlem geri alınamaz.`}
        confirmLabel="Tümünü Sil"
        busy={busy}
        onConfirm={() => void handleEmptyAll()}
        onCancel={() => setConfirmEmptyAll(false)}
      />
    </section>
  );
}

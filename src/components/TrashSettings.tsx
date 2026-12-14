import { useEffect, useState } from "react";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import {
  loadTrash,
  restoreTrash,
  removeTrash,
  trashRecordExists,
  TRASH_RETENTION,
  type TrashSource,
} from "../trashStore";

const labels: Record<TrashSource, string> = {
  tasks: "Görev",
  notes: "Not",
  archive: "Arşiv",
  workspaces: "Çalışma alanı",
  shortcuts: "Kısayol",
  subscriptions: "Abonelik",
};

export function TrashSettings() {
  const [loaded, setLoaded] = useState(loadTrash);
  const [error, setError] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => setLoaded(loadTrash());
    window.addEventListener("ack-trash-changed", refresh);
    window.addEventListener("ack-data-changed", refresh);
    return () => {
      window.removeEventListener("ack-trash-changed", refresh);
      window.removeEventListener("ack-data-changed", refresh);
    };
  }, []);

  const rows = loaded.entries.filter(
    (t) => t.deletedAt > Date.now() - TRASH_RETENTION && !trashRecordExists(t)
  );

  return (
    <section className="settings-card surface local-settings" aria-labelledby="trash-title">
      <div className="settings-card-heading">
        <div>
          <h2 id="trash-title">Son Silinenler</h2>
          <p className="task-hint">
            Silinen kayıtlar 30 gün boyunca bu bilgisayarda saklanır ve istendiğinde tek tıkla geri getirilebilir.
          </p>
        </div>
      </div>

      {loaded.locked && <p role="alert" className="feedback error">Silinen kayıtlar okunamadı.</p>}
      {error && <p role="alert" className="feedback error">{error}</p>}

      {rows.length > 0 ? (
        <div className="trash-list" style={{ display: "grid", gap: "0.5rem" }}>
        {rows.map((t) => {
          const title = "text" in t.record ? t.record.text : "title" in t.record ? t.record.title : t.record.name;
          const daysLeft = Math.max(1, Math.ceil((t.deletedAt + TRASH_RETENTION - Date.now()) / 86400000));

          return (
            <div
              className="trash-row"
              key={t.id}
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
                    {title}
                  </strong>
                  <small style={{ color: "var(--app-text-muted, var(--app-muted, #94a3b8))", fontSize: "0.75rem" }}>
                    {labels[t.source]} · Silinme: {new Date(t.deletedAt).toLocaleDateString("tr-TR")} · {daysLeft} gün kaldı
                  </small>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexShrink: 0 }}>
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ fontSize: "0.78rem", padding: "0.35rem 0.65rem" }}
                    onClick={() => {
                      setError(restoreTrash(t.id) ? "" : "Kayıt geri getirilemedi.");
                    }}
                  >
                    Geri Getir
                  </button>

                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ fontSize: "0.78rem", padding: "0.35rem 0.65rem", color: "var(--app-danger, #f87171)" }}
                    onClick={() => setConfirmId(t.id)}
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
      {(() => {
        const pendingItem = confirmId ? loaded.entries.find((t) => t.id === confirmId) : null;
        const pendingTitle = pendingItem
          ? "text" in pendingItem.record
            ? pendingItem.record.text
            : "title" in pendingItem.record
              ? pendingItem.record.title
              : pendingItem.record.name
          : undefined;
        return (
          <ConfirmDialog
            open={Boolean(pendingItem)}
            title="Kalıcı olarak sil"
            itemName={pendingTitle}
            description="kalıcı olarak silinecek. Bu işlem geri alınamaz."
            confirmLabel="Kalıcı Sil"
            onConfirm={() => {
              if (!pendingItem) return;
              if (!removeTrash(pendingItem.id)) setError("Kayıt silinemedi.");
              setConfirmId(null);
            }}
            onCancel={() => setConfirmId(null)}
          />
        );
      })()}
    </section>
  );
}

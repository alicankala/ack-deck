import { emitAppEvent } from "../events";
import { useId, useRef, useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { createFullBackup, parseBackup, restoreBackup, type Backup } from "../backupStore";
import { getDesktopStatus, type DesktopStatus } from "../desktopClient";
import { formatMediaExport, type MediaExportFormat } from "../mediaExport";
import { loadMedia } from "../mediaStore";
import { getAutoBackupInfo } from "../useAutoBackup";

const EXPORT_OPTIONS: Array<{
  format: MediaExportFormat;
  title: string;
  description: string;
}> = [
  {
    format: "csv",
    title: "CSV (Excel)",
    description: "Tablo ve AI analizi için (.csv)",
  },
  {
    format: "markdown",
    title: "Markdown (AI için)",
    description: "Doğrudan sohbete yapıştırmak için (.md)",
  },
  {
    format: "json",
    title: "JSON (Tam Veri)",
    description: "Tüm alanlar eksiksiz (.json)",
  },
];

export function BackupSettings({ desktop }: { desktop: DesktopStatus | null }) {
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Backup | null>(null);
  const busyRef = useRef(false);
  const [token, setToken] = useState<string | null>(null);
  const [autoBackup, setAutoBackup] = useState(getAutoBackupInfo);
  const [mediaCount, setMediaCount] = useState(() => loadMedia().entries.length);
  const exportMenuId = useId();
  const exportTriggerRef = useRef<HTMLButtonElement>(null);
  const exportPanelRef = useRef<HTMLDivElement>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const info = getAutoBackupInfo();
    if (info.lastFile) {
      invoke<boolean>("auto_backup_exists", { fileName: info.lastFile })
        .then((exists) => {
          if (!cancelled && exists === false) {
            setAutoBackup({ lastTime: null, lastFile: null });
            emitAppEvent("ack-auto-backup-recheck");
          }
        })
        .catch(() => {});
    }
    const onBackupDone = () => setAutoBackup(getAutoBackupInfo());
    const refreshMediaCount = () => setMediaCount(loadMedia().entries.length);
    window.addEventListener("ack-auto-backup-completed", onBackupDone);
    window.addEventListener("ack-media-changed", refreshMediaCount);
    window.addEventListener("ack-data-changed", refreshMediaCount);
    window.addEventListener("ack-data-restored", refreshMediaCount);
    return () => {
      cancelled = true;
      window.removeEventListener("ack-auto-backup-completed", onBackupDone);
      window.removeEventListener("ack-media-changed", refreshMediaCount);
      window.removeEventListener("ack-data-changed", refreshMediaCount);
      window.removeEventListener("ack-data-restored", refreshMediaCount);
    };
  }, []);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const dismiss = () => exportPanelRef.current?.hidePopover();
    const onScroll = (event: Event) => {
      if (!(event.target instanceof Node) || !exportPanelRef.current?.contains(event.target)) {
        dismiss();
      }
    };
    window.addEventListener("resize", dismiss);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("ack-restore-active", dismiss);
    return () => {
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("ack-restore-active", dismiss);
    };
  }, [exportMenuOpen]);

  function positionExportMenu() {
    const button = exportTriggerRef.current;
    const menu = exportPanelRef.current;
    if (!button || !menu) return;
    const rect = button.getBoundingClientRect();
    const gap = 6;
    const width = Math.min(Math.max(256, Math.round(rect.width)), window.innerWidth - gap * 2);
    menu.style.width = `${width}px`;
    const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    const vt = window.visualViewport ? window.visualViewport.offsetTop : 0;
    menu.style.maxHeight = `${Math.max(140, vh - gap * 2)}px`;
    const height = Math.min(menu.scrollHeight, vh - gap * 2);
    const preferredLeft = rect.right - width >= gap ? rect.right - width : rect.left;
    menu.style.left = `${Math.max(gap, Math.min(preferredLeft, window.innerWidth - width - gap))}px`;
    const targetTop =
      rect.bottom + gap + height > vt + vh - gap ? rect.top - height - gap : rect.bottom + gap;
    menu.style.top = `${Math.max(vt + gap, Math.min(targetTop, vt + vh - height - gap))}px`;
  }

  async function exportCollection(format: MediaExportFormat) {
    if (busyRef.current) return;
    exportPanelRef.current?.hidePopover();
    const loaded = loadMedia();
    if (loaded.locked) {
      notify("Koleksiyon verileri şu an okunamıyor.");
      return;
    }
    if (loaded.entries.length === 0) {
      notify("Dışa aktarılacak koleksiyon kaydı yok.");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const exported = formatMediaExport(loaded.entries, format);
      const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
      if (isTauri) {
        const savedName = await invoke<string | null>("save_media_export", {
          content: exported.content,
          fileName: exported.fileName,
          format: exported.format,
        });
        if (savedName) {
          notify(`Koleksiyon dışa aktarıldı: ${savedName} (${exported.count} kayıt)`);
        }
      } else {
        const blob = new Blob([exported.content], { type: exported.mimeType });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = exported.fileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        notify(`Koleksiyon indirildi: ${exported.fileName} (${exported.count} kayıt)`);
      }
    } catch (error) {
      notify(
        typeof error === "string" && error.trim()
          ? error
          : error instanceof Error
            ? error.message
            : "Koleksiyon dışa aktarılamadı.",
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function notify(msg: string) {
    emitAppEvent("ack-settings-toast", msg);
  }

  async function exportBackup() {
    if (!desktop || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const backup = await createFullBackup({ ...desktop.preferences, autoStart: desktop.autoStart }, desktop.version);
      const res = await invoke<{ fileName: string; fileCount: number }>("save_portable_backup", {
        content: JSON.stringify(backup),
      });
      notify(
        Array.isArray(backup.data.recoveryRows) && backup.data.recoveryRows.length
          ? `Yedek oluşturuldu. Okunamayan ${backup.data.recoveryRows.length} kayıt kurtarma bölümünde saklandı.`
          : res.fileCount > 0
          ? `Yedek başarıyla oluşturuldu: ${res.fileName} (${res.fileCount} ek dosya dahil)`
          : `Yedek başarıyla oluşturuldu: ${res.fileName}`
      );
    } catch {
      notify("Yedek oluşturulamadı.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function selectBackup() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const result = await invoke<{ content: string; token: string | null; fileCount: number } | null>("choose_portable_backup");
      if (result) {
        try {
          setPending(parseBackup(result.content));
          setToken(result.token);
        } catch (error) {
          if (result.token) await invoke("finish_portable_restore", { token: result.token, keep: false });
          throw error;
        }
      }
    } catch {
      notify("Yedek okunamadı veya biçimi geçersiz.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function openBackupFolder() {
    try {
      await invoke("open_auto_backup_dir");
    } catch {
      notify("Yedek klasörü açılamadı.");
    }
  }

  async function confirm() {
    if (!pending || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    let restoring = false;
    try {
      const current = await getDesktopStatus();
      const backup = token ? parseBackup(await invoke<string>("prepare_portable_restore", { token })) : pending;
      restoring = true;
      await restoreBackup(backup, true, { ...current.preferences, autoStart: current.autoStart });
      if (token) await invoke("finish_portable_restore", { token, keep: true });
      setPending(null);
      setToken(null);
      notify(Array.isArray(backup.data.recoveryRows) && backup.data.recoveryRows.length
        ? "Yedek geri yüklendi. Okunamayan kayıtlar ayrı tutuldu ve listelere eklenmedi."
        : token ? "Yedek başarıyla geri yüklendi." : "JSON yedeği geri yüklendi.");
    } catch (error) {
      if (token) await invoke("finish_portable_restore", { token, keep: restoring }).catch(() => {});
      setPending(null);
      setToken(null);
      notify(error instanceof Error ? error.message : "Geri yükleme tamamlanamadı.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="settings-card surface local-settings" aria-labelledby="backup-title">
      <div className="settings-card-heading">
        <div>
          <h2 id="backup-title">Yedekleme</h2>
          <p className="task-hint">
            Kayıtlarını, sohbetlerini, not eklerini ve arşiv dosyalarını güvenle tam ZIP arşivi olarak sakla.
          </p>
        </div>
      </div>

      <div className="settings-actions" style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
        <button type="button" className="button button-primary" onClick={exportBackup} disabled={busy || !desktop || !!pending}>
          Yedek Oluştur
        </button>
        <button type="button" className="button button-secondary" onClick={openBackupFolder} disabled={busy}>
          📂 Yedek Klasörünü Aç
        </button>
        <button type="button" className="button button-secondary" onClick={selectBackup} disabled={busy || !desktop || !!pending}>
          Yedekten Geri Yükle
        </button>
      </div>

      {autoBackup.lastTime && (
        <div
          className="auto-backup-status-badge"
          style={{
            marginTop: "1.25rem",
            padding: "0.65rem 0.85rem",
            background: "rgba(var(--app-accent-rgb), 0.08)",
            border: "1px solid rgba(var(--app-accent-rgb), 0.2)",
            borderRadius: "0.6rem",
            fontSize: "0.82rem",
            display: "flex",
            alignItems: "center",
            gap: "0.6rem",
          }}
        >
          <span style={{ fontSize: "1.2rem" }}>🛡️</span>
          <div>
            <strong>Son otomatik yedek:</strong> {new Date(autoBackup.lastTime).toLocaleString("tr-TR")} ({autoBackup.lastFile})
          </div>
        </div>
      )}

      <div className="backup-collection-export">
        <div className="backup-collection-export-copy">
          <h3>Koleksiyonu Dışa Aktar</h3>
          <p className="task-hint">
            Film, dizi, kitap ve oyun kayıtlarını Excel veya yapay zekâ araçlarına aktarmak için dışa aktar ({mediaCount} kayıt).
          </p>
        </div>
        <div className="backup-export-menu">
          <button
            ref={exportTriggerRef}
            type="button"
            className="button button-secondary backup-export-trigger"
            aria-haspopup="menu"
            aria-expanded={exportMenuOpen}
            popoverTarget={exportMenuId}
            disabled={busy || !!pending || mediaCount === 0}
            onClick={positionExportMenu}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            <span>Dışa Aktar</span>
            <svg className={`backup-export-chevron${exportMenuOpen ? " is-open" : ""}`} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>
          <div
            id={exportMenuId}
            ref={exportPanelRef}
            popover="auto"
            role="menu"
            aria-label="Koleksiyon dışa aktarım biçimi"
            className="record-menu-panel backup-export-panel"
            onToggle={(event) => {
              const isOpen = event.newState === "open";
              setExportMenuOpen(isOpen);
              if (isOpen) {
                positionExportMenu();
                exportPanelRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
              }
            }}
          >
            {EXPORT_OPTIONS.map((option) => (
              <button
                key={option.format}
                type="button"
                role="menuitem"
                className="backup-export-option"
                disabled={busy}
                onClick={() => void exportCollection(option.format)}
              >
                <span className="backup-export-option-title">{option.title}</span>
                <span className="backup-export-option-desc">{option.description}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {pending && (
        <div className="backup-confirm" role="group" aria-label="Yedekten geri yükleme onayı" style={{ marginTop: "1rem" }}>
          <h3>Mevcut ACKDeck kayıtları değiştirilsin mi?</h3>
          <p>
            Görevler, projeler, notlar, arşiv ve tercihler yedektekilerle eşitlenir.
          </p>
          <p>Yedek tarihi: {new Date(pending.createdAt).toLocaleString("tr-TR")}</p>
          <div style={{ display: "flex", gap: "0.6rem", marginTop: "0.75rem" }}>
            <button type="button" className="button button-primary" disabled={busy} onClick={confirm}>
              Onayla ve Geri Yükle
            </button>
            <button
              type="button"
              className="button button-secondary"
              disabled={busy}
              onClick={() => {
                if (token) void invoke("finish_portable_restore", { token, keep: false }).catch(() => {});
                setPending(null);
                setToken(null);
              }}
            >
              İptal
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { installUpdate, startUpdates, subscribeUpdates, updateSnapshot } from "../updateClient";

export function UpdateNotice({ blocked, hidden = false }: { blocked: boolean; hidden?: boolean }) {
  const status = useSyncExternalStore(subscribeUpdates, updateSnapshot);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  useEffect(startUpdates, []);

  const cleanVersion = status.version?.replace(/^v/i, "") ?? "";
  const isInstalling = status.phase === "installing";
  const isReady = status.phase === "ready";

  if (
    hidden ||
    status.phase === "idle" ||
    status.phase === "checking" ||
    status.phase === "downloading" ||
    status.phase === "verifying" ||
    status.phase === "error" ||
    (isReady && dismissedVersion !== null && dismissedVersion === cleanVersion)
  ) {
    return null;
  }

  const popup = (
    <aside className="update-notice-popup" aria-label="ACKDeck güncellemesi" aria-live="polite">
      <div className="update-notice-head">
        <span className="update-notice-badge" aria-hidden="true" />
        <strong className="update-notice-title">
          {isInstalling ? "Güncelleme hazırlanıyor" : `ACKDeck v${cleanVersion} hazır`}
        </strong>
        {isReady && (
          <button
            type="button"
            className="update-notice-close"
            onClick={() => setDismissedVersion(cleanVersion)}
            aria-label="Bildirimi kapat"
            title="Sonra hatırlat"
          >
            ×
          </button>
        )}
      </div>
      <p className="update-notice-body">
        {isInstalling
          ? "Güncelleme öncesi yedek alınıyor ve kurulum hazırlanıyor…"
          : "Yeni sürüm indirildi. Yeniden başlatarak hemen kurabilirsiniz."}
      </p>
      {isReady && status.message && (
        <p role="alert" className="update-notice-error">{status.message}</p>
      )}
      {isReady && (
        <div className="update-notice-actions">
          <button
            type="button"
            className="button button-primary"
            disabled={blocked}
            onClick={() => void installUpdate()}
          >
            Şimdi Yeniden Başlat
          </button>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => setDismissedVersion(cleanVersion)}
          >
            Sonra
          </button>
        </div>
      )}
    </aside>
  );

  return typeof document !== "undefined" ? createPortal(popup, document.body) : popup;
}

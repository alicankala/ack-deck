import { emitAppEvent } from "../events";
import { useState } from "react";
import { getDesktopStatus, saveDesktopPreferences, type DesktopStatus } from "../desktopClient";

export function DesktopSettings({ status, onChange }: { status: DesktopStatus | null; onChange: (status: DesktopStatus) => void }) {
  const [busy, setBusy] = useState(false);

  function notify(msg: string) {
    emitAppEvent("ack-settings-toast", msg);
  }

  async function change(closeToTray: boolean, autoStart: boolean, startInTray: boolean) {
    setBusy(true);
    try {
      await saveDesktopPreferences({ closeToTray, startInTray }, autoStart);
      onChange(await getDesktopStatus());
      notify("Windows tercihleri kaydedildi.");
    } catch (error) {
      const msg = typeof error === "string" && error.startsWith("Otomatik başlatma kurulu") ? error : "Windows tercihleri kaydedilemedi.";
      notify(msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings-card surface local-settings" aria-labelledby="desktop-settings-title">
      <div className="settings-card-heading">
        <h2 id="desktop-settings-title">Windows Davranışı</h2>
      </div>
      <p className="desktop-pref-subtitle">
        Kapatma, sistem tepsisi ve Windows başlangıç tercihlerini yönet.
      </p>
      {!status ? (
        <p role="status" className="task-hint">Windows tercihleri alınamadı.</p>
      ) : (
        <div className="desktop-pref-list">
          <label className={`desktop-pref-row ${busy ? "is-disabled" : ""}`}>
            <span className="desktop-pref-copy">
              <span className="desktop-pref-title">Pencereyi kapatınca sistem tepsisine küçült</span>
              <span className="desktop-pref-desc">× ile kapatıldığında uygulama arka planda çalışmaya devam eder.</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="ack-switch"
              checked={status.preferences.closeToTray}
              disabled={busy}
              onChange={(event) => void change(event.target.checked, status.autoStart, status.preferences.startInTray)}
            />
          </label>
          <label className={`desktop-pref-row ${busy ? "is-disabled" : ""}`}>
            <span className="desktop-pref-copy">
              <span className="desktop-pref-title">Windows açıldığında ACKDeck&apos;i başlat</span>
              <span className="desktop-pref-desc">Bilgisayar açıldığında uygulama otomatik olarak başlar.</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="ack-switch"
              checked={status.autoStart}
              disabled={busy}
              onChange={(event) => void change(status.preferences.closeToTray, event.target.checked, status.preferences.startInTray)}
            />
          </label>
          <label className={`desktop-pref-row ${busy || !status.autoStart ? "is-disabled" : ""}`}>
            <span className="desktop-pref-copy">
              <span className="desktop-pref-title">Başlangıçta sistem tepsisinde başlat</span>
              <span className="desktop-pref-desc">Otomatik başlatmada pencere açılmadan doğrudan sistem tepsisine yerleşir.</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="ack-switch"
              checked={status.preferences.startInTray}
              disabled={busy || !status.autoStart}
              onChange={(event) => void change(status.preferences.closeToTray, status.autoStart, event.target.checked)}
            />
          </label>
        </div>
      )}
    </section>
  );
}

import { readDiagnostics, messages } from "./mobileDiagnostics";
import { isDevPreviewEnabled } from "./devPreview";
import { useEffect, useState, type FormEvent } from "react";
import { Icon } from "./Icon";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import { MobilePinModal } from "./MobilePinModal";
import {
  loadPrayerConfig,
  savePrayerConfig,
  TURKEY_CITIES,
  type PrayerTimesConfig,
} from "../../shared/prayerTimes";
import { api, emptyState, json, type MobileState } from "./store";
import { disablePush, enablePush } from "./push";
import {
  loadSecurityConfig,
  saveSecurityConfig,
  setSecurityPasscode,
  disableSecurity,
  resetFailedAttempts,
  isBiometricsAvailable,
  registerBiometrics,
  type MobileSecurityConfig,
} from "./mobileSecurity";

export function MobileSettings({
  state,
  commit,
  busy,
  push,
  setPush,
  onNotice,
  onError,
  onBack,
}: {
  state: MobileState;
  commit: (next: MobileState) => Promise<void>;
  busy: boolean;
  name?: string;
  setName?: (val: string) => void;
  push: boolean;
  setPush: (val: boolean) => void;
  online?: boolean;
  tasksCount?: number;
  notesCount?: number;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  onBack: () => void;
  onSync?: () => Promise<void>;
}) {
  const [prayerConfig, setPrayerConfig] = useState<PrayerTimesConfig>(loadPrayerConfig);
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    return (localStorage.getItem("ack-deck.mobile-theme") as "dark" | "light") || "dark";
  });
  const [securityConfig, setSecurityConfig] = useState<MobileSecurityConfig>(loadSecurityConfig);
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinDraft1, setPinDraft1] = useState("");
  const [pinDraft2, setPinDraft2] = useState("");
  const [pinError, setPinError] = useState("");
  const [isSavingPin, setIsSavingPin] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [bioSupported, setBioSupported] = useState(false);
  const [settingsConfirm, setSettingsConfirm] = useState<"disable-lock" | "disconnect" | null>(null);

  useEffect(() => {
    void isBiometricsAvailable().then(setBioSupported);
    const handleSec = (e: Event) => {
      setSecurityConfig((e as CustomEvent<MobileSecurityConfig>).detail ?? loadSecurityConfig());
    };
    window.addEventListener("ack-mobile-security-changed", handleSec);
    return () => window.removeEventListener("ack-mobile-security-changed", handleSec);
  }, []);

  async function handleSaveNewPin(e: FormEvent) {
    e.preventDefault();
    if (isSavingPin) return;
    setPinError("");
    if (pinDraft1.length < 4) {
      setPinError("Şifre en az 4 basamaklı olmalıdır.");
      return;
    }
    if (pinDraft1 !== pinDraft2) {
      setPinError("Girdiğiniz şifreler birbiriyle eşleşmiyor.");
      return;
    }
    setIsSavingPin(true);
    try {
      const wasEnabled = securityConfig.enabled;
      if (wasEnabled) {
        await setSecurityPasscode(pinDraft1);
      } else {
        await setSecurityPasscode(pinDraft1, bioSupported);
      }
      setShowPinModal(false);
      setPinDraft1("");
      setPinDraft2("");
      onNotice(
        wasEnabled
          ? "Uygulama şifresi başarıyla güncellendi."
          : "Uygulama kilidi ve şifre başarıyla kaydedildi."
      );
    } catch (err) {
      setPinError(err instanceof Error ? err.message : "Şifre kaydedilemedi.");
    } finally {
      setIsSavingPin(false);
    }
  }

  async function handleToggleFaceId() {
    if (!securityConfig.enabled) {
      onError("Önce bir şifre belirleyerek uygulama kilidini açmalısınız.");
      return;
    }
    if (securityConfig.biometricsEnabled) {
      saveSecurityConfig({ ...securityConfig, biometricsEnabled: false });
      onNotice("Face ID kapatıldı (Şifre koruması devam ediyor).");
    } else {
      try {
        const credId = await registerBiometrics();
        saveSecurityConfig({
          ...securityConfig,
          biometricsEnabled: true,
          biometricsCredentialId: credId,
        });
        onNotice("Face ID başarıyla etkinleştirildi.");
      } catch (err) {
        onError(err instanceof Error ? err.message : "Face ID doğrulanamadı.");
      }
    }
  }

  function handleDisableSecurity() {
    setSettingsConfirm("disable-lock");
  }

  function executeDisableSecurity() {
    setSettingsConfirm(null);
    disableSecurity();
    onNotice("Uygulama kilidi kaldırıldı.");
  }

  function executeDisconnect() {
    setSettingsConfirm(null);
    void (async () => {
      try {
        const me = await api<{ id: string }>(state, "me");
        await api(state, "revoke", json({ deviceId: me.id }));
      } catch {
        // Token zaten geçersiz (401) veya çevrimdışıysa da yerel oturum sıfırlanır.
      }
      try {
        const registration = await navigator.serviceWorker?.getRegistration?.();
        await (await registration?.pushManager?.getSubscription())?.unsubscribe();
      } catch {}
      disableSecurity();
      resetFailedAttempts();
      await commit({ ...emptyState(), sessionClosed: true });
    })().catch(e => onError(e instanceof Error ? e.message : "Bağlantı kesilemedi."));
  }

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("ack-deck.mobile-theme", theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "light" ? "#ebedea" : "#141413");
  }, [theme]);

  const cities = Object.values(TURKEY_CITIES)
    .filter((v, i, a) => a.findIndex(t => t.city === v.city) === i)
    .sort((a, b) => a.city.localeCompare(b.city, "tr"));

  function handleCityChange(selectedCityName: string) {
    const found = Object.values(TURKEY_CITIES).find(c => c.city === selectedCityName);
    if (!found) return;
    const next: PrayerTimesConfig = {
      ...prayerConfig,
      city: found.city,
      latitude: found.lat,
      longitude: found.lng,
      updatedAt: Date.now(),
    };
    setPrayerConfig(next);
    savePrayerConfig(next);
    try {
      localStorage.setItem("ack-deck.weather-city.v1", JSON.stringify(found.city));
    } catch {}
    void api(state, "prayer-config", json({ prayerConfig: next })).catch(() => {});
    window.dispatchEvent(new Event("ack-prayer-config-changed"));
    window.dispatchEvent(new Event("ack-weather-city-changed"));
    onNotice(`Konum ve hava durumu ${found.city} olarak güncellendi.`);
  }

  function handleNotifyAtTimeChange(enabled: boolean) {
    const next: PrayerTimesConfig = { ...prayerConfig, notifyAtTime: enabled, updatedAt: Date.now() };
    setPrayerConfig(next);
    savePrayerConfig(next);
    void api(state, "prayer-config", json({ prayerConfig: next })).catch(() => {});
    window.dispatchEvent(new Event("ack-prayer-config-changed"));
    onNotice(enabled ? "Vakit bildirimleri açıldı." : "Vakit bildirimleri kapatıldı.");
  }

  function handleBeforeMinutesChange(minutes: number) {
    const next: PrayerTimesConfig = { ...prayerConfig, notifyBeforeMinutes: minutes, updatedAt: Date.now() };
    setPrayerConfig(next);
    savePrayerConfig(next);
    void api(state, "prayer-config", json({ prayerConfig: next })).catch(() => {});
    window.dispatchEvent(new Event("ack-prayer-config-changed"));
    onNotice(minutes > 0 ? `Vaktin ${minutes} dakika öncesinde hatırlatılacak.` : "Vakit öncesi hatırlatma kapatıldı.");
  }

  async function handleTogglePush(nextEnabled: boolean) {
    if (pushBusy || busy) return;
    setPushBusy(true);
    try {
      if (nextEnabled) {
        await enablePush(state);
        setPush(true);
        onNotice("Bildirimler açıldı.");
      } else {
        await disablePush(state);
        setPush(false);
        onNotice("Bildirimler kapatıldı.");
      }
    } catch (e) {
      onError(e instanceof Error ? e.message : nextEnabled ? "Bildirim açılamadı." : "Bildirim kapatılamadı.");
    } finally {
      setPushBusy(false);
    }
  }

  return (
    <div className="mobile-settings-page">
      <div className="settings-header-bar">
        <h2>Ayarlar</h2>
        <button type="button" className="back-to-send-btn" onClick={onBack} aria-label="Geri">
          <Icon name="back" size={16} />
          <span>Geri</span>
        </button>
      </div>

      {/* 1. Görünüm */}
      <div className="settings-group">
        <span className="settings-group-label">Görünüm</span>
        <section className="settings-card">
          <div className="settings-row">
            <div className="settings-row-text">
              <span className="settings-row-title">Tema</span>
            </div>
            <div className="theme-toggle-group">
              <button
                type="button"
                className={`theme-btn ${theme === "dark" ? "is-active" : ""}`}
                onClick={() => setTheme("dark")}
              >
                🌙 Koyu
              </button>
              <button
                type="button"
                className={`theme-btn ${theme === "light" ? "is-active" : ""}`}
                onClick={() => setTheme("light")}
              >
                ☀️ Açık
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* 2. Konum & Namaz */}
      <div className="settings-group">
        <span className="settings-group-label">Konum & Namaz</span>
        <section className="settings-card">
          <div className="settings-row">
            <label htmlFor="city-select" className="settings-row-title">Şehir</label>
            <select
              id="city-select"
              className="settings-select"
              value={prayerConfig.city}
              onChange={e => handleCityChange(e.target.value)}
            >
              {cities.map(c => (
                <option key={c.city} value={c.city}>
                  {c.city}
                </option>
              ))}
            </select>
          </div>
          <div className="settings-row">
            <div className="settings-row-text">
              <span className="settings-row-title">Vaktinde Bildirim</span>
            </div>
            <label className="settings-switch">
              <input
                type="checkbox"
                checked={prayerConfig.notifyAtTime}
                onChange={e => handleNotifyAtTimeChange(e.target.checked)}
              />
              <span className="slider" />
            </label>
          </div>
          <div className="settings-row">
            <label htmlFor="before-min-select" className="settings-row-title">Vakit Öncesi</label>
            <select
              id="before-min-select"
              className="settings-select"
              value={prayerConfig.notifyBeforeMinutes}
              onChange={e => handleBeforeMinutesChange(Number(e.target.value))}
            >
              <option value={0}>Kapalı</option>
              <option value={5}>5 dk önce</option>
              <option value={10}>10 dk önce</option>
              <option value={15}>15 dk önce</option>
              <option value={20}>20 dk önce</option>
              <option value={30}>30 dk önce</option>
              <option value={45}>45 dk önce</option>
            </select>
          </div>
        </section>
        <p className="settings-group-note">
          Diyanet İşleri Başkanlığı · Hanefi takvimiyle uyumludur.
        </p>
      </div>

      {/* 3. Bildirimler */}
      <div className="settings-group">
        <span className="settings-group-label">Bildirimler</span>
        <section className="settings-card">
          <div className="settings-row">
            <div className="settings-row-text">
              <span className="settings-row-title">Push Bildirimleri</span>
              <span className="settings-row-sub">Vakitler ve hatırlatmalar kilit ekranında gösterilir.</span>
            </div>
            <label className="settings-switch">
              <input
                type="checkbox"
                checked={push}
                disabled={busy || pushBusy}
                aria-label="Push Bildirimleri"
                onChange={e => void handleTogglePush(e.target.checked)}
              />
              <span className="slider" />
            </label>
          </div>
        </section>
      </div>

      {/* 4. Güvenlik & Kilit */}
      <div className="settings-group">
        <span className="settings-group-label">Güvenlik & Kilit</span>
        <section className="settings-card">
          <div className="settings-row">
            <div className="settings-row-text">
              <span className="settings-row-title">Uygulama Kilidi</span>
              <span className="settings-row-sub">
                {securityConfig.enabled
                  ? securityConfig.biometricsEnabled
                    ? "Aktif · Face ID + Şifre"
                    : "Aktif · Yalnızca Şifre"
                  : "Kapalı · Uygulama doğrudan açılır"}
              </span>
            </div>
            {securityConfig.enabled ? (
              <span className="settings-badge success">Aktif</span>
            ) : (
              <button
                type="button"
                className="primary-action-sm"
                onClick={() => {
                  setPinDraft1("");
                  setPinDraft2("");
                  setPinError("");
                  setShowPinModal(true);
                }}
              >
                Aç
              </button>
            )}
          </div>

          {securityConfig.enabled && (
            <>
              <div className="settings-row">
                <div className="settings-row-text">
                  <span className="settings-row-title">Face ID / Touch ID ile Aç</span>
                  <span className="settings-row-sub">
                    {bioSupported
                      ? "Cihaz biyometrisiyle hızlı kilit aç"
                      : "Bu cihazda biyometri desteği yok"}
                  </span>
                </div>
                <label className="settings-switch">
                  <input
                    type="checkbox"
                    checked={securityConfig.biometricsEnabled}
                    disabled={!bioSupported}
                    aria-label="Face ID / Touch ID ile Aç"
                    onChange={() => void handleToggleFaceId()}
                  />
                  <span className="slider" />
                </label>
              </div>

              <div className="settings-row">
                <label htmlFor="autolock-select" className="settings-row-title">Otomatik Kilitleme</label>
                <select
                  id="autolock-select"
                  className="settings-select"
                  value={securityConfig.autoLockTimeoutSeconds}
                  onChange={e => {
                    const sec = Number(e.target.value);
                    saveSecurityConfig({ ...securityConfig, autoLockTimeoutSeconds: sec });
                    onNotice(
                      sec === 0
                        ? "Uygulamadan çıkıldığında hemen kilitlenecek."
                        : `${sec / 60} dakika sonra kilitlenecek.`
                    );
                  }}
                >
                  <option value={0}>Hemen</option>
                  <option value={60}>1 dk sonra</option>
                  <option value={300}>5 dk sonra</option>
                  <option value={900}>15 dk sonra</option>
                </select>
              </div>

              <div className="settings-lock-actions">
                <button
                  type="button"
                  className="settings-action-btn"
                  onClick={() => {
                    setPinDraft1("");
                    setPinDraft2("");
                    setPinError("");
                    setShowPinModal(true);
                  }}
                >
                  Şifre Değiştir
                </button>
                <button
                  type="button"
                  className="settings-action-btn is-danger"
                  onClick={handleDisableSecurity}
                >
                  Kilidi Kaldır
                </button>
              </div>
            </>
          )}
        </section>
      </div>

      {/* PIN Kurulum / Değiştirme Modalı */}
      {showPinModal && (
        <MobilePinModal
          enabled={securityConfig.enabled}
          pinDraft1={pinDraft1}
          pinDraft2={pinDraft2}
          pinError={pinError}
          isSavingPin={isSavingPin}
          onChangePin1={setPinDraft1}
          onChangePin2={setPinDraft2}
          onSubmit={handleSaveNewPin}
          onClose={() => setShowPinModal(false)}
        />
      )}


      <div className="settings-group">
        <span className="settings-group-label">Tanılama</span>
        <section className="settings-card">
          <details className="mobile-history">
            <summary>Yerel işlem geçmişi</summary>
            <p className="settings-hint">Son 20 olay yalnızca bu telefonda tutulur. Bekleyen işlem sayısı {state.queue.length}.</p>
            <DiagnosticRows />
          </details>
        </section>
      </div>
      {/* 5. Bağlantı */}
      <div className="settings-group">
        <span className="settings-group-label">Bağlantı</span>
        <section className="settings-card danger-zone">
          <p className="settings-hint">
            Bu cihazın bilgisayar bağlantısı kesilir; görev ve notların silinmez.
          </p>
          <button
            type="button"
            className="disconnect-button"
            disabled={busy}
            onClick={() => setSettingsConfirm("disconnect")}
          >
            Cihaz Bağlantısını Kes
          </button>
        </section>
      </div>
      <ConfirmDialog
        open={Boolean(settingsConfirm)}
        title={settingsConfirm === "disable-lock" ? "Uygulama kilidini kaldır" : "Cihaz bağlantısını kes"}
        description={
          settingsConfirm === "disable-lock"
            ? "Uygulama kilidi ve şifresi kaldırılacak."
            : state.queue.length
              ? `Henüz eşitlenmemiş ${state.queue.length} değişiklik var. Yine de bu telefonun masaüstüyle bağlantısı kesilsin mi?`
              : "Bu telefonun masaüstüyle bağlantısı kesilecek. Tekrar bağlanmak için yeniden eşleştirmen gerekir."
        }
        confirmLabel={settingsConfirm === "disable-lock" ? "Kilidi Kaldır" : "Bağlantıyı Kes"}
        busy={busy}
        onConfirm={() => {
          if (settingsConfirm === "disable-lock") executeDisableSecurity();
          else if (settingsConfirm === "disconnect") executeDisconnect();
        }}
        onCancel={() => setSettingsConfirm(null)}
      />
    </div>
  );
}

function DiagnosticRows() {
  const entries = import.meta.env.DEV && isDevPreviewEnabled() ? [] : readDiagnostics();
  return entries.length ? <ol>{entries.map(({code,time,count},i) =>
    <li key={i}><time>{new Date(time).toLocaleString("tr-TR")}</time>
      {messages[code]}{count > 1 ? " × " + count : ""}</li>)}</ol>
    : <p className="settings-hint">Henüz kayıt yok.</p>;
}

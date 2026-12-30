import { emitAppEvent } from "../events";
import { TrashSettings } from "./TrashSettings";
import { ActionMenu } from "../../shared/ActionMenu";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import { pushDesktopToast } from "../desktopToast";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  savePreferences,
  type Preferences,
} from "../preferences";
import {
  aiErrorMessage,
  deleteGeminiKey,
  getGeminiKeyStatus,
  saveGeminiKey,
  testGeminiConnection,
} from "../geminiClient";
import { Icon, type IconName } from "./Icon";
import { DisplayScaleControls } from "./DisplayScaleControls";
import { PhoneSettings } from "./PhoneSettings";
import {
  clearMobileAiKey,
  configurePhone,
  phoneRequest,
  phoneStatus,
  provisionMobileAi,
  savePhoneOwnerSecret,
  type PhoneStatus,
} from "../phoneClient";
import "../styles/phone-settings.css";
import { DesktopSettings } from "./DesktopSettings";
import { BackupSettings } from "./BackupSettings";
import { UpdateSettings } from "./UpdateSettings";
import { NotificationSettings } from "./NotificationSettings";
import { CitySettings } from "./CitySettings";
import type { DesktopStatus } from "../desktopClient";

// 4 Temiz ve Sade Sekme
const sections: { id: string; label: string; description: string; icon: IconName }[] = [
  { id: "general", label: "Genel", description: "Görünüm, şehir ve Windows", icon: "settings" },
  { id: "notifications", label: "Bildirimler", description: "Masaüstü ve mobil bildirimleri", icon: "bell" },
  { id: "connections", label: "Bağlantılar", description: "ACK AI ve telefon eşitleme", icon: "files" },
  { id: "data", label: "Veri & Güncelleme", description: "Yedekler, çöp kutusu ve sürüm", icon: "archive" },
];

type Action = "save" | "delete" | "test";
const DEFAULT_PHONE_URL = "https://ack-deck-phone.ack-deck-cloud.workers.dev";

export function Settings({
  preferences,
  onPreferencesChange,
  desktop,
  onDesktopChange,
}: {
  preferences: Preferences;
  onPreferencesChange: (value: Preferences) => void;
  desktop: DesktopStatus | null;
  onDesktopChange: (status: DesktopStatus) => void;
}) {
  const [selectedSection, setSelectedSection] = useState("general");
  const [confirmRemoveKey, setConfirmRemoveKey] = useState(false);

  function showToast(text: string, kind: "info" | "error" = "info") {
    pushDesktopToast(text, { kind: kind === "error" ? "error" : "success" });
  }

  function changePreference(value: Preferences) {
    if (savePreferences(value)) {
      onPreferencesChange(value);
      showToast("Tercihler kaydedildi.");
    } else {
      showToast("Tercihler kaydedilemedi.", "error");
    }
  }

  // Gemini API Key State
  const inputRef = useRef<HTMLInputElement>(null);
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [action, setAction] = useState<Action | null>(null);

  // Cloud Phone Owner Key & Server State
  const ownerSecretRef = useRef<HTMLInputElement>(null);
  const [phoneState, setPhoneState] = useState<PhoneStatus | null>(null);
  const [serverUrl, setServerUrl] = useState(DEFAULT_PHONE_URL);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [savingServer, setSavingServer] = useState(false);

  useEffect(() => {
    let active = true;
    getGeminiKeyStatus()
      .then((saved) => {
        if (active) setHasKey(saved);
      })
      .catch((error: unknown) => {
        if (active) showToast(aiErrorMessage(error), "error");
      });
    void phoneStatus()
      .then((st) => {
        if (!active) return;
        setPhoneState(st);
        if (st.url) setServerUrl(st.url);
        if (!st.configured) setAdvancedOpen(true);
      })
      .catch(() => {});
    const onConfigured = () => {
      void phoneStatus()
        .then((st) => {
          if (!active) return;
          setPhoneState(st);
          if (st.url) setServerUrl(st.url);
        })
        .catch(() => {});
    };
    window.addEventListener("ack-phone-configured", onConfigured);
    return () => {
      active = false;
      window.removeEventListener("ack-phone-configured", onConfigured);
    };
  }, []);

  async function saveServerConfig(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingServer) return;
    setSavingServer(true);
    try {
      const trimmedUrl = serverUrl.trim().replace(/\/+$/, "");
      let rawSecret = ownerSecretRef.current?.value.trim() ?? "";
      if (!phoneState?.configured && !rawSecret) {
        throw new Error("Yeni bilgisayar kurulumu için sahip anahtarını girin.");
      }
      if (rawSecret) {
        if (ownerSecretRef.current) ownerSecretRef.current.value = "";
        const saveReq = savePhoneOwnerSecret(rawSecret);
        rawSecret = "";
        await saveReq;
      }
      await configurePhone(trimmedUrl, true);
      try {
        window.localStorage.removeItem("ack-deck.phone-restore-review.v1");
      } catch {}
      const updated = await phoneStatus();
      setPhoneState(updated);
      emitAppEvent("ack-phone-configured");
      await phoneRequest("status");
      showToast("Sunucu ve sahip anahtarı doğrulandı, telefon eşitleme hazır.");
    } catch (error) {
      const msg = error instanceof Error ? error.message : typeof error === "string" ? error : "Sunucu bağlantısı doğrulanamadı.";
      showToast(msg, "error");
    } finally {
      setSavingServer(false);
    }
  }

  async function saveKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    let apiKey = inputRef.current?.value.trim() ?? "";
    if (!apiKey) {
      showToast("Gemini API anahtarını girin.", "error");
      return;
    }
    if (inputRef.current) inputRef.current.value = "";
    setAction("save");
    try {
      const request = saveGeminiKey(apiKey);
      apiKey = "";
      await request;
      setHasKey(true);
      let syncedCloud = false;
      try {
        const pStatus = await phoneStatus();
        if (pStatus.enabled && pStatus.configured) {
          await provisionMobileAi();
          syncedCloud = true;
        }
      } catch {
        showToast("Gemini anahtarı bilgisayara kaydedildi ancak mobil ACK AI ile eşitlenemedi. Bulut bağlantısını kontrol et.", "error");
        return;
      }
      showToast(
        syncedCloud
          ? "API anahtarı kaydedildi ve mobil ACK AI ile eşitlendi."
          : "API anahtarı Windows Kimlik Bilgisi Yöneticisi'ne güvenle kaydedildi.",
      );
    } catch (error) {
      showToast(aiErrorMessage(error), "error");
    } finally {
      setAction(null);
    }
  }

  async function removeKey() {
    setAction("delete");
    try {
      await deleteGeminiKey();
      if (inputRef.current) inputRef.current.value = "";
      setHasKey(false);
      let clearedCloud = false;
      try {
        const pStatus = await phoneStatus();
        if (pStatus.enabled && pStatus.configured) {
          await clearMobileAiKey();
          clearedCloud = true;
        }
      } catch {}
      showToast(
        clearedCloud
          ? "API anahtarı masaüstünden ve mobil buluttan silindi."
          : "API anahtarı silindi.",
      );
    } catch (error) {
      showToast(aiErrorMessage(error), "error");
    } finally {
      setAction(null);
    }
  }

  async function testKey() {
    setAction("test");
    try {
      await testGeminiConnection("fast");
      showToast("Gemini bağlantısı başarılı. ACK AI kullanıma hazır.");
    } catch (error) {
      showToast(aiErrorMessage(error), "error");
    } finally {
      setAction(null);
    }
  }

  return (
    <div className="settings-page">
      <div className="settings-topbar">
        <header className="feature-heading">
          <h1>Ayarlar</h1>
        </header>

        <div className="settings-navigation" role="tablist" aria-label="Ayar bölümleri" aria-orientation="horizontal">
          {sections.map((section) => (
            <button
              type="button"
              role="tab"
              id={"settings-tab-" + section.id}
              aria-controls={"settings-panel-" + section.id}
              aria-selected={section.id === selectedSection}
              tabIndex={section.id === selectedSection ? 0 : -1}
              title={section.description}
              key={section.id}
              onClick={() => setSelectedSection(section.id)}
              onKeyDown={(event) => {
                if (!["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
                event.preventDefault();
                const index = sections.findIndex((item) => item.id === selectedSection);
                const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
                const next =
                  sections[
                    event.key === "Home"
                      ? 0
                      : event.key === "End"
                      ? sections.length - 1
                      : (index + step + sections.length) % sections.length
                  ];
                setSelectedSection(next.id);
                document.getElementById("settings-tab-" + next.id)?.focus();
              }}
            >
              <Icon name={section.icon} size={17} />
              <span>{section.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="settings-layout">
        <div className="settings-panels">
          {/* 1. SEKME: GENEL */}
          <section
            role="tabpanel"
            id="settings-panel-general"
            aria-labelledby="settings-tab-general"
            hidden={selectedSection !== "general"}
            className="settings-section-panel"
          >
            {/* Kart 1: Görünüm (Tema & Arayüz Ölçeği Birleşik) */}
            <section className="surface settings-card local-settings" aria-labelledby="theme-settings-title">
              <div className="settings-card-title-row">
                <span className="overview-icon-small"><Icon name="settings" size={17} /></span>
                <h2 id="theme-settings-title">Görünüm</h2>
              </div>
              <p>Göz yormayan koyu çalışma alanı veya yumuşak taş tonlu açık tema arasında geçiş yapabilirsin.</p>
              <div className="theme-toggle-options" role="radiogroup" aria-label="Tema seçimi">
                <button
                  type="button"
                  role="radio"
                  aria-checked={(preferences.theme ?? "dark") === "dark"}
                  className={`theme-choice-card ${(preferences.theme ?? "dark") === "dark" ? "is-selected" : ""}`}
                  onClick={() => changePreference({ ...preferences, theme: "dark" })}
                >
                  <span className="theme-preview-swatch swatch-dark" aria-hidden="true" />
                  <div>
                    <strong>Koyu Tema</strong>
                    <small>Gece mavisi ve derin koyu yüzeyler</small>
                  </div>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={preferences.theme === "light"}
                  className={`theme-choice-card ${preferences.theme === "light" ? "is-selected" : ""}`}
                  onClick={() => changePreference({ ...preferences, theme: "light" })}
                >
                  <span className="theme-preview-swatch swatch-light" aria-hidden="true" />
                  <div>
                    <strong>Açık Tema</strong>
                    <small>Göz almayan yumuşak gri-taş tonları</small>
                  </div>
                </button>
              </div>

              {/* Ölçek Seçimi Kartın İçinde Zarif Bir Şekilde Yer Alır */}
              <DisplayScaleControls />
            </section>

            {/* Kart 2: Şehir ve Konum (Tek Seçim 81 İl) */}
            <CitySettings />

            {/* Kart 4: Windows Davranışı */}
            <DesktopSettings status={desktop} onChange={onDesktopChange} />
          </section>

          {/* 2. SEKME: BİLDİRİMLER */}
          <section
            role="tabpanel"
            id="settings-panel-notifications"
            aria-labelledby="settings-tab-notifications"
            hidden={selectedSection !== "notifications"}
            className="settings-section-panel"
          >
            <NotificationSettings />
          </section>

          {/* 3. SEKME: BAĞLANTILAR (ACK AI & Telefon) */}
          <section
            role="tabpanel"
            id="settings-panel-connections"
            aria-labelledby="settings-tab-connections"
            hidden={selectedSection !== "connections"}
            className="settings-section-panel"
          >
            {/* API & Bulut Anahtarları Kartı */}
            <section className="settings-card surface local-settings" aria-labelledby="ai-settings-heading">
              <div className="settings-card-heading" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                <div>
                  <h2 id="ai-settings-heading" style={{ margin: 0 }}>API &amp; Bulut Anahtarları</h2>
                  <p className="task-hint" style={{ marginTop: "0.25rem" }}>
                    ACK AI (Gemini) sohbeti ve güvenli telefon eşitleme sunucu bağlantısı.
                  </p>
                </div>
                <span className={"key-status " + (hasKey ? "saved" : "")}>
                  {hasKey === null ? "Kontrol ediliyor" : hasKey ? "● Gemini Kayıtlı" : "Gemini Yok"}
                </span>
              </div>

              <form onSubmit={saveKey} className="api-key-form">
                <label htmlFor="gemini-key">Gemini API Anahtarı</label>
                <input
                  id="gemini-key"
                  ref={inputRef}
                  type="password"
                  placeholder={hasKey ? "••••••••••••••••••••••••••••••••" : "AIzaSy... API anahtarını girin"}
                  autoComplete="new-password"
                  spellCheck={false}
                  disabled={action !== null}
                />
                <p className="task-hint" style={{ fontSize: "0.78rem", marginTop: "0.4rem" }}>
                  API anahtarınız yerel Windows Kimlik Bilgisi Yöneticisi'nde şifreli olarak korunur; telefon bağlıyken mobil ACK AI ile otomatik eşitlenir.
                </p>
                <div className="settings-actions" style={{ marginTop: "0.75rem", display: "flex", gap: "0.5rem" }}>
                  <button className="button button-primary" type="submit" disabled={action !== null}>
                    {action === "save" ? "Kaydediliyor..." : "Kaydet"}
                  </button>
                  <button className="button button-secondary" type="button" onClick={testKey} disabled={action !== null || !hasKey}>
                    {action === "test" ? "Test ediliyor..." : "Bağlantıyı Test Et"}
                  </button>
                  <ActionMenu label="İşlemler">
                    <button className="danger-action" type="button" onClick={() => setConfirmRemoveKey(true)} disabled={action !== null || !hasKey}>
                      Kayıtlı Anahtarı Sil
                    </button>
                  </ActionMenu>
                </div>
              </form>

              <details
                className="phone-advanced"
                open={advancedOpen}
                onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}
              >
                <summary className="phone-advanced-summary">
                  <span>Gelişmiş: Bulut Sunucu &amp; Sahip Anahtarı</span>
                  <span className={`phone-advanced-badge ${phoneState?.configured ? "is-ready" : ""}`}>
                    {phoneState?.configured ? "Anahtar Kayıtlı" : "Kurulum Gerekli"}
                  </span>
                </summary>
                <form className="phone-advanced-form" onSubmit={(e) => void saveServerConfig(e)}>
                  <p className="phone-install-note" style={{ marginTop: 0 }}>
                    Yeni bir bilgisayarda kendi Cloudflare sunucunuza bağlanmak için Worker adresini ve sahip anahtarını bir kez kaydedin. Anahtar Windows Kimlik Bilgisi Yöneticisi'nde saklanır.
                  </p>
                  <div className="phone-advanced-fields">
                    <label className="phone-advanced-field">
                      <span>Sunucu Adresi (HTTPS workers.dev)</span>
                      <input
                        type="url"
                        value={serverUrl}
                        onChange={(e) => setServerUrl(e.target.value)}
                        placeholder={DEFAULT_PHONE_URL}
                        required
                        disabled={savingServer}
                      />
                    </label>
                    <label className="phone-advanced-field">
                      <span>Bulut Sahip Anahtarı (OWNER_SECRET)</span>
                      <input
                        ref={ownerSecretRef}
                        type="password"
                        autoComplete="new-password"
                        spellCheck={false}
                        placeholder={
                          phoneState?.configured
                            ? "•••••••••••••••••••••••••••••••• (Kayıtlı — değiştirmek için yenisini girin)"
                            : "En az 32 karakterlik sahip anahtarını yapıştırın"
                        }
                        disabled={savingServer}
                      />
                    </label>
                  </div>
                  <div className="phone-advanced-actions">
                    <button type="submit" className="button button-secondary" disabled={savingServer}>
                      {savingServer ? "Doğrulanıyor..." : "Kaydet ve Bağlan"}
                    </button>
                  </div>
                </form>
              </details>
            </section>

            {/* Telefon Eşitleme Kartı */}
            <PhoneSettings />
          </section>

          {/* 4. SEKME: VERİ & GÜNCELLEME (En Son Sekme) */}
          <section
            role="tabpanel"
            id="settings-panel-data"
            aria-labelledby="settings-tab-data"
            hidden={selectedSection !== "data"}
            className="settings-section-panel"
          >
            {/* Kart 1: Yedekleme */}
            <BackupSettings desktop={desktop} />

            {/* Kart 2: Çöp Kutusu */}
            <TrashSettings />

            {/* Kart 3: Uygulama Güncellemesi */}
            <UpdateSettings version={desktop?.version} />
          </section>
        </div>
      </div>
      <ConfirmDialog
        open={confirmRemoveKey}
        title="Gemini API anahtarını sil"
        description="Kayıtlı Gemini API anahtarı Windows Kimlik Bilgisi Yöneticisi'nden silinecek. Tekrar kullanmak için yeniden eklemen gerekir."
        confirmLabel="Anahtarı Sil"
        busy={action !== null}
        onConfirm={() => {
          setConfirmRemoveKey(false);
          void removeKey();
        }}
        onCancel={() => setConfirmRemoveKey(false)}
      />
    </div>
  );
}

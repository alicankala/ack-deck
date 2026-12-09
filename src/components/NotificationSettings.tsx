import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import { type NotificationPreferences } from "../../shared/notificationPreferences";
import { loadNotificationPreferences, saveNotificationPreferences } from "../notificationStore";
import { notifyDesktop } from "../desktopClient";
import { phoneRequest, phoneStatus, type PhoneStatus } from "../phoneClient";
import {
  DESKTOP_CHANNEL_KEYS,
  MOBILE_CHANNEL_KEYS,
  NotificationChannelGroup,
} from "./NotificationChannelGroup";
import { NotificationDevicesCard, type NotificationDevice } from "./NotificationDevicesCard";
import "./notificationSettings.css";

export function NotificationSettings() {
  const [prefs, setPrefs] = useState<NotificationPreferences>(loadNotificationPreferences);
  const [testBusy, setTestBusy] = useState(false);
  const [phoneState, setPhoneState] = useState<PhoneStatus | null>(null);
  const [devices, setDevices] = useState<NotificationDevice[]>([]);
  const [testingDeviceId, setTestingDeviceId] = useState<string | null>(null);

  function showToast(kind: "info" | "error", text: string) {
    window.dispatchEvent(new CustomEvent("ack-settings-toast", { detail: { kind, text } }));
  }

  useEffect(() => {
    let active = true;
    const handleChanged = (e: Event) => {
      const detail = (e as CustomEvent<NotificationPreferences>).detail;
      setPrefs(detail ?? loadNotificationPreferences());
    };
    window.addEventListener("ack-notification-preferences-changed", handleChanged);

    void phoneStatus()
      .then((st) => {
        if (!active) return;
        setPhoneState(st);
        if (st.configured) {
          return phoneRequest<{ devices: NotificationDevice[] }>("devices")
            .then((res) => {
              if (active && Array.isArray(res?.devices)) setDevices(res.devices);
            })
            .catch(() => {});
        }
      })
      .catch(() => {});

    return () => {
      active = false;
      window.removeEventListener("ack-notification-preferences-changed", handleChanged);
    };
  }, []);

  function updatePrefs(patch: Partial<NotificationPreferences>) {
    const next = { ...prefs, ...patch, matchLeadMinutes: 30 };
    setPrefs(next);
    saveNotificationPreferences(next);
  }

  function toggleAll(enabled: boolean) {
    updatePrefs({
      desktopMaster: enabled,
      desktopTasks: enabled,
      desktopStudy: enabled,
      desktopPrayers: enabled,
      desktopPomodoro: enabled,
      desktopDormMenu: enabled,
      desktopSubscriptions: enabled,
      desktopMatches: enabled,
      mobileMaster: enabled,
      mobileTasks: enabled,
      mobileStudy: enabled,
      mobilePrayers: enabled,
      mobileDormMenu: enabled,
      mobileSubscriptions: enabled,
      mobileMatches: enabled,
    });
    showToast("info", enabled ? "Tüm bildirim kanalları açıldı." : "Tüm bildirimler sessize alındı.");
  }

  async function handleTestDesktop() {
    setTestBusy(true);
    try {
      await notifyDesktop("ACKDeck Test Bildirimi", "Masaüstü bildirim sistemi sorunsuz çalışıyor.");
      showToast("info", "Masaüstü test bildirimi gönderildi. Sağ alt köşeyi kontrol edin.");
    } catch {
      showToast("error", "Windows bildirim sistemi yanıt vermedi.");
    } finally {
      setTestBusy(false);
    }
  }

  async function handleTestDevicePush(deviceId: string, deviceName: string) {
    setTestingDeviceId(deviceId);
    try {
      await phoneRequest("push/test-device", { deviceId });
      showToast("info", `"${deviceName}" cihazına test push bildirimi başarıyla iletildi.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Test push iletilemedi.";
      showToast("error", `${deviceName}: ${msg}`);
    } finally {
      setTestingDeviceId(null);
    }
  }

  const activeDesktopCount = DESKTOP_CHANNEL_KEYS.filter((k) => prefs[k] !== false).length;
  const activeMobileCount = MOBILE_CHANNEL_KEYS.filter((k) => prefs[k] !== false).length;

  return (
    <div className="notifications-settings-container">
      {/* Overview & Global Master Actions */}
      <section className="settings-card surface local-settings" aria-labelledby="notification-overview-heading">
        <div className="settings-card-heading notification-overview-head">
          <span className="feature-icon notification-overview-icon">
            <Icon name={prefs.desktopMaster || prefs.mobileMaster ? "bell" : "bellOff"} size={22} />
          </span>
          <div className="notification-overview-copy">
            <h2 id="notification-overview-heading">Bildirim Merkezi &amp; Kanal Kontrolleri</h2>
            <p className="notification-subtitle">
              Masaüstü ve mobil bildirimleri tek noktadan yönet veya tek tıkla sustur.
            </p>
          </div>
          <span className={`key-status notification-overview-badge ${prefs.desktopMaster || prefs.mobileMaster ? "saved" : ""}`}>
            {prefs.desktopMaster && prefs.mobileMaster
              ? "Tüm Kanallar Açık"
              : prefs.desktopMaster || prefs.mobileMaster
              ? "Kısmi Aktif"
              : "Tümü Sessizde"}
          </span>
        </div>

        <div className="notification-status-bar">
          <div className="notification-status-summary">
            <strong>Durum: </strong>
            <span className={`notification-status-chip ${prefs.desktopMaster ? "is-desktop-on" : "is-off"}`}>
              Masaüstü {prefs.desktopMaster ? `(${activeDesktopCount}/7)` : "(Kapalı)"}
            </span>
            {" · "}
            <span className={`notification-status-chip ${prefs.mobileMaster ? "is-mobile-on" : "is-off"}`}>
              Mobil {prefs.mobileMaster ? `(${activeMobileCount}/6)` : "(Kapalı)"}
            </span>
          </div>

          <div className="notification-status-actions">
            <button type="button" className="button button-secondary notification-action-btn" onClick={() => toggleAll(true)}>
              Tümünü Aç
            </button>
            <button type="button" className="button button-secondary notification-action-btn is-danger" onClick={() => toggleAll(false)}>
              Sessize Al
            </button>
          </div>
        </div>
      </section>

      {/* Unified 7-Row Channel Matrix */}
      <NotificationChannelGroup
        prefs={prefs}
        onToggleMaster={(target, enabled) => updatePrefs({ [target]: enabled })}
        onToggleChannel={(key, enabled) => updatePrefs({ [key]: enabled })}
      />

      {/* Unified Desktop & Mobile Notification Test Card */}
      <NotificationDevicesCard
        devices={devices}
        phoneState={phoneState}
        desktopMaster={prefs.desktopMaster}
        mobileMaster={prefs.mobileMaster}
        testBusy={testBusy}
        testingDeviceId={testingDeviceId}
        onTestDesktop={handleTestDesktop}
        onTestDevicePush={handleTestDevicePush}
      />
    </div>
  );
}

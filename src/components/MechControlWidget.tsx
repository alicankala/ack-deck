import { useCallback, useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { previewMechStatus } from "../../shared/devFixtures";
import { DESKTOP_WIDGETS_REFRESH_EVENT, type DesktopRefreshDetail } from "../desktopRefresh";
import "../styles/mech-control.css";

export interface MechProfileOption {
  slot: number;
  label: string;
}

export interface MechStatus {
  available: boolean;
  chargeLimit: number | null;
  lastProfile: number | null;
  profiles: MechProfileOption[];
}

const SLOT_DEFAULT_ICON: Record<number, string> = {
  3: "🌙",
  4: "⚖️",
  5: "⚡",
};

function isDevPreviewMode(): boolean {
  return (
    import.meta.env.DEV &&
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("preview") === "1"
  );
}

function splitProfileLabel(slot: number, rawLabel: string): { icon: string; name: string } {
  const trimmed = rawLabel.trim();
  const spaceIdx = trimmed.indexOf(" ");
  if (spaceIdx > 0 && spaceIdx <= 4) {
    const first = trimmed.slice(0, spaceIdx);
    const rest = trimmed.slice(spaceIdx + 1).trim();
    if (rest && !/^[A-Za-z0-9]/.test(first)) {
      return { icon: first, name: rest };
    }
  }
  return {
    icon: SLOT_DEFAULT_ICON[slot] ?? "⚙",
    name: trimmed || `Profil ${slot}`,
  };
}

export function MechControlWidget({ onNotice }: { onNotice?: (message: string) => void }) {
  const inTauri = isTauri();
  const preview = !inTauri && isDevPreviewMode();
  const [status, setStatus] = useState<MechStatus | null>(preview ? previewMechStatus : null);
  const [open, setOpen] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [error, setError] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  const refreshStatus = useCallback(async () => {
    if (!inTauri) return;
    try {
      const next = await invoke<MechStatus>("get_mech_status");
      setStatus(next);
    } catch {
      // Sessizce geç: geçici okuma hatasında son işlem hata mesajını silme
    }
  }, [inTauri]);

  useEffect(() => {
    if (!inTauri) return;
    void refreshStatus();

    const onFocus = () => {
      if (!busyLabel) void refreshStatus();
    };
    const onVisibility = () => {
      if (!document.hidden && !busyLabel) void refreshStatus();
    };
    const onForceRefresh = (event: Event) => {
      const task = refreshStatus();
      (event as CustomEvent<DesktopRefreshDetail>).detail?.register?.(task);
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(DESKTOP_WIDGETS_REFRESH_EVENT, onForceRefresh);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(DESKTOP_WIDGETS_REFRESH_EVENT, onForceRefresh);
    };
  }, [inTauri, busyLabel, refreshStatus]);

  useEffect(() => {
    if (!open) return;
    function handlePointer(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
        setShowGuide(false);
        setError("");
      }
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        setShowGuide(false);
        setError("");
      }
    }
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  if (!status || !status.available) {
    return null;
  }

  const busy = busyLabel !== null;
  const isLimit80 = status.chargeLimit === 80;
  const isFullCharge = status.chargeLimit === 100;
  const chargeText = status.chargeLimit !== null ? `${status.chargeLimit}%` : "—";
  const chargeHint = isFullCharge
    ? "Tam şarj aktif"
    : isLimit80
      ? "Koruma açık"
      : status.chargeLimit !== null
        ? `%${status.chargeLimit} limit`
        : "Okunamadı";

  const activeProfile =
    status.lastProfile !== null
      ? status.profiles.find((p) => p.slot === status.lastProfile)
      : undefined;
  const activeProfileParts = activeProfile
    ? splitProfileLabel(activeProfile.slot, activeProfile.label)
    : { icon: "⚙", name: "Bilinmiyor" };

  const handleChargeLimit = async (limit: 80 | 100) => {
    if (busy || status.chargeLimit === limit) return;
    const label = limit === 100 ? "%100 Tam Şarj" : "%80 Koruma";
    setError("");
    setBusyLabel(label);

    if (preview) {
      window.setTimeout(() => {
        setStatus((prev) => (prev ? { ...prev, chargeLimit: limit } : prev));
        setBusyLabel(null);
        onNotice?.(`Pil limiti ${label} yapıldı.`);
      }, 600);
      return;
    }

    try {
      const updated = await invoke<MechStatus>("set_charge_limit", { limit });
      setStatus(updated);
      onNotice?.(`Pil limiti ${label} yapıldı.`);
    } catch (err) {
      const msg = typeof err === "string" ? err : "Pil limiti değiştirilemedi.";
      setError(msg);
      onNotice?.(msg);
    } finally {
      setBusyLabel(null);
    }
  };

  const handleProfile = async (slot: number, rawLabel: string) => {
    if (busy || status.lastProfile === slot) return;
    setError("");
    setBusyLabel(rawLabel);

    if (preview) {
      window.setTimeout(() => {
        setStatus((prev) => (prev ? { ...prev, lastProfile: slot } : prev));
        setBusyLabel(null);
        onNotice?.(`Performans modu ${rawLabel} olarak değiştirildi.`);
      }, 600);
      return;
    }

    try {
      const updated = await invoke<MechStatus>("set_perf_profile", { slot });
      setStatus(updated);
      onNotice?.(`Performans modu ${rawLabel} olarak değiştirildi.`);
    } catch (err) {
      const msg = typeof err === "string" ? err : "Performans profili değiştirilemedi.";
      setError(msg);
      onNotice?.(msg);
    } finally {
      setBusyLabel(null);
    }
  };

  return (
    <div className="mech-control-wrap" ref={containerRef}>
      <button
        type="button"
        className={`mech-control-badge${isFullCharge ? " is-full" : ""}${open ? " is-open" : ""}`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => {
            const next = !prev;
            if (!next) {
              setShowGuide(false);
              setError("");
            }
            if (next && inTauri && !busy) void refreshStatus();
            return next;
          });
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`MechControl: ${activeProfileParts.name}, pil limiti ${chargeText}`}
        title={`MechControl: ${activeProfileParts.name} · Pil limiti ${chargeText}`}
      >
        <span className="mech-badge-icon" aria-hidden="true">{activeProfileParts.icon}</span>
        <span className="mech-badge-limit">{chargeText}</span>
        {busy && (
          <svg className="mech-spinner" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="8" cy="8" r="5.5" strokeOpacity="0.25" />
            <path d="M13.5 8a5.5 5.5 0 0 0-5.5-5.5" strokeLinecap="round" />
          </svg>
        )}
      </button>

      {open && (
        <div
          className={`mech-control-popover${showGuide ? " is-guide" : ""}`}
          role="dialog"
          aria-label={showGuide ? "MechControl Güncelleme Rehberi" : "Güç ve Performans"}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mech-popover-head">
            <span className="mech-popover-title">
              {showGuide ? "Güncelleme Rehberi" : "Güç ve Performans"}
            </span>
            <div className="mech-popover-head-right">
              {!showGuide && <span className="mech-popover-sub">MechControl</span>}
              <button
                type="button"
                className={`mech-guide-btn${showGuide ? " is-active" : ""}`}
                onClick={() => setShowGuide((prev) => !prev)}
                aria-label={showGuide ? "Kontrollere dön" : "Güncelleme Rehberi"}
                title={showGuide ? "Kontrollere dön" : "Güncelleme Rehberi"}
              >
                {showGuide ? "←" : "?"}
              </button>
            </div>
          </div>

          {showGuide ? (
            <ol className="mech-guide-list">
              <li>
                <span className="mech-guide-step">1</span>
                <span><strong>Sürüm notlarına bak:</strong> İşine yarayan yenilik yoksa görmezden gel.</span>
              </li>
              <li>
                <span className="mech-guide-step">2</span>
                <span><strong>Kapat:</strong> Sağ alttaki MechControl simgesine sağ tıkla → <strong>Exit</strong>.</span>
              </li>
              <li>
                <span className="mech-guide-step">3</span>
                <span><strong>İndir:</strong> GitHub sürüm sayfasından <code>MechControl-win-x64.zip</code> indir.</span>
              </li>
              <li>
                <span className="mech-guide-step">4</span>
                <span><strong>Üstüne yaz:</strong> ZIP içeriğini <code>C:\Tools\MechControl</code> içine sürükle → <strong>Değiştir</strong> (Yönetici izni çıkınca <strong>Devam / Evet</strong> de).</span>
              </li>
              <li>
                <span className="mech-guide-step">5</span>
                <span><strong>Başlat:</strong> Başlat menüsünden MechControl&apos;ü aç; ayarların, profillerin ve ACKDeck entegrasyonu aynen devam eder.</span>
              </li>
            </ol>
          ) : (
            <>
              <div className="mech-section">
                <div className="mech-section-head">
                  <span className="mech-section-label">Pil Şarj Limiti</span>
                  <span className={`mech-section-hint${isFullCharge ? " is-full" : ""}`}>
                    {chargeHint}
                  </span>
                </div>
                <div className="mech-charge-grid">
                  <button
                    type="button"
                    disabled={busy}
                    className={`mech-option-btn${isLimit80 ? " is-active" : ""}`}
                    onClick={() => void handleChargeLimit(80)}
                  >
                    <span className="mech-option-title">%80 Koruma</span>
                    <span className="mech-option-desc">Günlük kullanım</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className={`mech-option-btn${isFullCharge ? " is-active-warn" : ""}`}
                    onClick={() => void handleChargeLimit(100)}
                  >
                    <span className="mech-option-title">%100 Tam Şarj</span>
                    <span className="mech-option-desc">Dışarı çıkıyorum</span>
                  </button>
                </div>
              </div>

              <div className="mech-section">
                <div className="mech-section-head">
                  <span className="mech-section-label">Performans Modu</span>
                  <span className="mech-section-hint">{activeProfileParts.name}</span>
                </div>
                <div className="mech-profile-grid">
                  {status.profiles.map((profile) => {
                    const { icon, name } = splitProfileLabel(profile.slot, profile.label);
                    const active = status.lastProfile === profile.slot;
                    return (
                      <button
                        key={profile.slot}
                        type="button"
                        disabled={busy}
                        className={`mech-profile-btn${active ? " is-active" : ""}`}
                        onClick={() => void handleProfile(profile.slot, profile.label)}
                      >
                        <span className="mech-profile-icon" aria-hidden="true">{icon}</span>
                        <span className="mech-profile-name">{name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {busy && (
                <div className="mech-busy-bar" role="status">
                  <svg className="mech-spinner" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <circle cx="8" cy="8" r="5.5" strokeOpacity="0.25" />
                    <path d="M13.5 8a5.5 5.5 0 0 0-5.5-5.5" strokeLinecap="round" />
                  </svg>
                  <span>{busyLabel} uygulanıyor...</span>
                </div>
              )}

              {error && !busy && (
                <div className="mech-error-bar" role="alert">
                  {error}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

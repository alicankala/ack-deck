import { useState, type FormEvent } from "react";
import type { WeatherData } from "../../shared/weather";
import { WeatherIcon } from "../../shared/WeatherIcon";
import type { CloudRecord, Mutation } from "../../shared/phone";
import { upsertRecord, type MobileState } from "./store";
import { enablePush } from "./push";
import { Icon } from "./Icon";

function formatPairingCodeInput(raw: string): string {
  // Preserve legacy long base64url tokens if pasted verbatim
  if (raw.trim().length > 12) return raw.trim();
  const compact = raw.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 8);
  return compact.length > 4 ? `${compact.slice(0, 4)}-${compact.slice(4)}` : compact;
}

function isIosSafariBrowser(): boolean {
  if (typeof navigator === "undefined" || typeof window === "undefined") return false;
  const ua = navigator.userAgent || "";
  const isIos = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (!isIos) return false;
  const isStandalone =
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone) ||
    Boolean(window.matchMedia?.("(display-mode: standalone)").matches);
  return !isStandalone;
}

export function MobilePairingScreen(props: {
  name: string;
  setName: (v: string) => void;
  code: string;
  setCode: (v: string) => void;
  busy: boolean;
  ready: boolean;
  error: string;
  onSubmit: (e: FormEvent) => void;
}) {
  const { name, setName, code, setCode, busy, ready, error, onSubmit } = props;
  const [iosSafari] = useState(isIosSafariBrowser);
  const [bypassSafariGuide, setBypassSafariGuide] = useState(false);

  return (
    <main className="pairing-page">
      <header>
        <img src="/ack-mark.svg" alt="ACK" />
        <h1>ACKDeck</h1>
      </header>
      <div className="pairing-intro">
        <span className="mobile-eyebrow">TELEFON VE BİLGİSAYAR</span>
        <h2>Her şey yanında.</h2>
        <p>Görevlerin, notların, derslerin ve namaz vakitlerin tek yerde.</p>
      </div>

      {error && <p role="alert" className="error">{error}</p>}
      {iosSafari && !bypassSafariGuide ? (
        <section className="pairing-ios-guide" aria-label="Ana Ekrana Ekle rehberi">
          <h3>Önce Ana Ekrana Ekle</h3>
          <ol className="pairing-steps">
            <li>
              Safari alt menüsündeki <strong>Paylaş</strong> simgesine dokun ve <strong>Ana Ekrana Ekle</strong>'yi seç.
            </li>
            <li>
              Ana Ekrandaki <strong>ACKDeck</strong> simgesinden aç ve bilgisayardaki 8 haneli kodu gir.
            </li>
          </ol>
          <p className="pairing-guide-note">
            Safari'de eşleştirirsen iOS depolamayı ayırdığı için Ana Ekran uygulamasında tekrar kod girmen gerekir.
          </p>
          <button
            type="button"
            className="pairing-secondary-btn"
            onClick={() => setBypassSafariGuide(true)}
          >
            Yine de Safari'de devam et
          </button>
        </section>
      ) : (
        <>
          <h3>Telefonunu eşleştir</h3>
          <p className="pairing-subtitle">
            Bilgisayarda <strong>Ayarlar › Telefon Eşitleme › Telefon Eşleştir</strong> bölümünde görünen 8 haneli kodu gir.
          </p>
          <form onSubmit={onSubmit}>
            <label>
              Eşleştirme kodu
              <input
                className="pairing-code-input"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="ABCD-1234"
                value={code}
                onChange={e => setCode(formatPairingCodeInput(e.target.value))}
                required
              />
            </label>
            <label>
              Cihaz adı
              <input value={name} onChange={e => setName(e.target.value)} required maxLength={80} />
            </label>
            <button disabled={busy || !ready || code.trim().length < 4}>
              {busy ? "Eşleştiriliyor..." : "Eşleştir"}
            </button>
          </form>
        </>
      )}
    </main>
  );
}

export function MobilePostPairPushPrompt(props: {
  state: MobileState;
  onEnabled: () => void;
  onSkip: () => void;
}) {
  const { state, onEnabled, onSkip } = props;
  const [enabling, setEnabling] = useState(false);
  const [err, setErr] = useState("");

  async function handleEnable() {
    if (enabling) return;
    setEnabling(true);
    setErr("");
    try {
      await enablePush(state);
      onEnabled();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Bildirim açılamadı.");
    } finally {
      setEnabling(false);
    }
  }

  return (
    <main className="pairing-page">
      <header>
        <img src="/ack-mark.svg" alt="ACK" />
        <h1>ACKDeck</h1>
      </header>
      <div className="pairing-intro">
        <span className="mobile-eyebrow">EŞLEŞTİRME TAMAMLANDI</span>
        <h2>Bildirimleri aç</h2>
        <p>Görev hatırlatıcıları, namaz vakitleri ve ders programı uyarıları kilit ekranına gelsin.</p>
      </div>
      <section className="pairing-ios-guide" aria-label="Bildirim kurulumu">
        <div className="pairing-push-actions">
          <button
            type="button"
            className="pairing-primary-btn"
            disabled={enabling}
            onClick={() => void handleEnable()}
          >
            {enabling ? "Açılıyor..." : "Bildirimleri Aç"}
          </button>
          <button
            type="button"
            className="pairing-secondary-btn"
            disabled={enabling}
            onClick={onSkip}
          >
            Şimdi değil
          </button>
        </div>
        {err && <p role="alert" className="error">{err}</p>}
      </section>
    </main>
  );
}

export function MobileAppHeader(props: {
  online: boolean;
  busy: boolean;
  settingsOpen?: boolean;
  onRefresh: () => Promise<void>;
  onOpenSettings: () => void;
}) {
  const { online, busy, settingsOpen = false, onRefresh, onOpenSettings } = props;
  const [refreshing, setRefreshing] = useState(false);

  async function handleRefresh() {
    if (busy || refreshing) return;
    setRefreshing(true);
    // Hızlı eşitlemede de simge en az bir tam tur dönsün.
    const minimumSpin = new Promise<void>(resolve => window.setTimeout(resolve, 800));
    try {
      await onRefresh();
    } finally {
      await minimumSpin;
      setRefreshing(false);
    }
  }

  return (
    <header className="mobile-header">
      <div className="mobile-brand">
        <img src="/ack-mark.svg" alt="ACK" className="mobile-brand-icon" />
        <div>
          <strong>ACKDeck</strong>
          <span>{new Date().toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "short" })}</span>
        </div>
      </div>
      <div className="mobile-header-tools">
        <button
          type="button"
          className={`mobile-connection-pill ${online ? "online" : ""}`}
          onClick={onOpenSettings}
          aria-pressed={settingsOpen}
          aria-label={settingsOpen ? "Ayarları kapat" : "Ayarlar"}
          title={settingsOpen ? "Ayarları kapat" : "Ayarlar"}
        >
          <span className="pill-dot" />
          <span>{online ? "PC Açık" : "Çevrimdışı"}</span>
        </button>
        <button
          type="button"
          className={`refresh-button ${refreshing ? "is-busy" : ""}`}
          aria-label="Kayıtları yenile"
          aria-busy={refreshing}
          disabled={busy || refreshing}
          onClick={handleRefresh}
        >
          <Icon name="refresh" size={19} />
        </button>
      </div>
    </header>
  );
}

export function CollapseChevron({ direction, size = 15 }: { direction: "up" | "down"; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0 }}
    >
      {direction === "up" ? <path d="m18 15-6-6-6 6" /> : <path d="m6 9 6 6 6-6" />}
    </svg>
  );
}

export function MobileTodayHero(props: {
  mobileGreeting: string;
  weather: WeatherData | null;
  weatherError: boolean;
  onOpenWeatherModal: () => void;
}) {
  const { mobileGreeting, weather, weatherError, onOpenWeatherModal } = props;

  return (
    <div className="mobile-greeting-strip">
      <span className="mobile-greeting-title">{mobileGreeting}</span>
      {weather ? (
        <button
          type="button"
          className="mobile-greeting-weather"
          onClick={onOpenWeatherModal}
          title={`${weather.city} Hava Durumu: ${Math.round(weather.temperature)}°C, ${weather.desc} — Detaylar için tıkla`}
        >
          <span className="weather-symbol" aria-hidden="true">
            <WeatherIcon code={weather.code} size={16} />
          </span>
          <span className="weather-text">
            {weather.city} {Math.round(weather.temperature)}°C · {weather.desc}
          </span>
        </button>
      ) : (
        <div className="mobile-greeting-weather" role={weatherError ? "status" : undefined} title={weatherError ? "Hava durumu alınamadı" : "Hava durumu yükleniyor"}>
          <span className="weather-symbol" aria-hidden="true">{weatherError ? "—" : "…"}</span>
          <span className="weather-text">{weatherError ? "Hava durumu alınamadı" : "Yükleniyor…"}</span>
        </div>
      )}
    </div>
  );
}

export function MobileConflictCards(props: {
  state: MobileState;
  busy: boolean;
  commit: (next: MobileState) => Promise<void>;
  refresh: (next: MobileState) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const { state, busy, commit, refresh, onError } = props;
  return (
    <>
      {state.conflicts.map((conflict, index) => (
        <article key={index} className="mobile-conflict-card">
          <h3>Eşitleme çakışması</h3>
          <p>Bu kayıt başka cihazda değişti. İki sürüm korundu.</p>
          <div className="actions">
            <button
              disabled={busy}
              onClick={() => {
                void commit({
                  ...state,
                  conflicts: state.conflicts.filter((_, i) => i !== index),
                  records: conflict.server
                    ? upsertRecord(state.records, conflict.server)
                    : state.records,
                }).catch(e => onError(e.message));
              }}
            >
              Bulut sürümünü kullan
            </button>
            <button
              disabled={busy}
              onClick={() => {
                const mutation = {
                  ...conflict.mutation,
                  mutationId: crypto.randomUUID(),
                  baseVersion: conflict.server?.version ?? 0,
                };
                const next = {
                  ...state,
                  conflicts: state.conflicts.filter((_, i) => i !== index),
                  queue: [...state.queue, mutation],
                };
                void commit(next)
                  .then(() => refresh(next))
                  .catch(e => onError(e.message));
              }}
            >
              Yerel sürümü gönder
            </button>
          </div>
        </article>
      ))}
    </>
  );
}

export function MobileToasts(props: {
  undo: { row: CloudRecord; expires: number } | null;
  notice: string;
  busy: boolean;
  records: CloudRecord[];
  saveMutation: (m: Mutation) => Promise<void>;
  onClearUndo: () => void;
  onError: (msg: string) => void;
}) {
  const { undo, notice, busy, records, saveMutation, onClearUndo, onError } = props;
  return (
    <>
      {undo && undo.expires > Date.now() && (
        <div className="undo-toast" role="status">
          Kayıt silindi
          <button
            disabled={busy}
            onClick={() => {
              const row = records.find(r => r.kind === undo.row.kind && r.id === undo.row.id);
              void saveMutation({
                mutationId: crypto.randomUUID(),
                kind: undo.row.kind,
                id: undo.row.id,
                baseVersion: row?.version ?? undo.row.version + 1,
                data: undo.row.data,
                deleted: false,
              })
                .then(onClearUndo)
                .catch(e => onError(e.message));
            }}
          >
            Geri al
          </button>
        </div>
      )}

      {notice && (
        <div className="mobile-toast" role="status">
          <span>{notice}</span>
        </div>
      )}
    </>
  );
}

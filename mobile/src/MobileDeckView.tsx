import { useCallback, useEffect, useRef, useState } from "react";
import {
  DECK_SHUTDOWN_PRESETS,
  type DeckAction,
  type DeckState,
} from "../../shared/deck";
import { buildDevFixtureBundle } from "../../shared/devFixtures";
import { isDevPreviewEnabled } from "./devPreview";
import { hapticLight, hapticMedium, hapticSuccess } from "./haptics";
import { Icon, type IconName } from "./Icon";
import { api, type MobileState } from "./store";

const HOLD_DURATION_MS = 1000;
const RING_RADIUS = 22;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function formatCountdown(remainingMs: number): string {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function HoldPowerButton({
  icon,
  label,
  tone,
  disabled,
  onTrigger,
}: {
  icon: IconName;
  label: string;
  tone?: "warning" | "danger";
  disabled: boolean;
  onTrigger: () => void;
}) {
  const [progress, setProgress] = useState(0);
  const [completed, setCompleted] = useState(false);
  const rafRef = useRef<number | null>(null);
  const doneTimerRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);
  const firedRef = useRef(false);

  const cancelHold = useCallback((force = false) => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (force || !firedRef.current) {
      setProgress(0);
    }
  }, []);

  useEffect(() => {
    if (disabled) {
      cancelHold(true);
    }
  }, [disabled, cancelHold]);

  useEffect(
    () => () => {
      cancelHold(true);
      if (doneTimerRef.current !== null) {
        window.clearTimeout(doneTimerRef.current);
        doneTimerRef.current = null;
      }
    },
    [cancelHold],
  );

  function startHold() {
    if (disabled) return;
    if (doneTimerRef.current !== null) {
      window.clearTimeout(doneTimerRef.current);
      doneTimerRef.current = null;
    }
    cancelHold(true);
    firedRef.current = false;
    setCompleted(false);
    startRef.current = performance.now();
    hapticLight();

    const tick = (now: number) => {
      const elapsed = now - startRef.current;
      const ratio = Math.min(1, elapsed / HOLD_DURATION_MS);
      setProgress(ratio);
      if (ratio >= 1) {
        rafRef.current = null;
        if (!firedRef.current) {
          firedRef.current = true;
          setCompleted(true);
          hapticSuccess();
          onTrigger();
          doneTimerRef.current = window.setTimeout(() => {
            doneTimerRef.current = null;
            firedRef.current = false;
            setCompleted(false);
            setProgress(0);
          }, 600);
        }
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }

  const dashOffset = RING_CIRCUMFERENCE * (1 - progress);

  return (
    <button
      type="button"
      className={`deck-power-btn ${tone ? `is-${tone}` : ""} ${progress > 0 ? "is-holding" : ""} ${completed ? "is-done" : ""}`}
      disabled={disabled}
      onPointerDown={(e) => {
        if (e.button !== 0 && e.pointerType === "mouse") return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        startHold();
      }}
      onPointerUp={() => cancelHold(false)}
      onPointerCancel={() => cancelHold(false)}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={`${label} (1 saniye basılı tut)`}
    >
      <span className="deck-ring-wrap" aria-hidden="true">
        <svg className="deck-ring-svg" width="52" height="52" viewBox="0 0 52 52">
          <circle className="deck-ring-track" cx="26" cy="26" r={RING_RADIUS} />
          <circle
            className="deck-ring-fill"
            cx="26"
            cy="26"
            r={RING_RADIUS}
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={dashOffset}
          />
        </svg>
        <span className="deck-ring-icon">
          <Icon name={icon} size={20} />
        </span>
      </span>
      <span className="deck-power-label">{label}</span>
    </button>
  );
}

export function MobileDeckView({
  state,
  online,
  onNotice,
  onError,
}: {
  state: MobileState;
  online: boolean;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const devPreview = isDevPreviewEnabled();
  const [deck, setDeck] = useState<DeckState | null>(() =>
    devPreview ? buildDevFixtureBundle().deckState : null,
  );
  const [pcOnline, setPcOnline] = useState(devPreview ? true : online);
  const [sending, setSending] = useState(false);
  const [localVol, setLocalVol] = useState<number>(devPreview ? 64 : 50);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const draggingUntilRef = useRef<number>(0);
  const optimisticUntilRef = useRef<number>(0);
  const serverOffsetRef = useRef<number>(0);
  const volDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeStateRef = useRef(state);
  activeStateRef.current = state;

  useEffect(() => {
    setPcOnline(devPreview ? true : online);
  }, [online, devPreview]);

  const fetchState = useCallback(async () => {
    if (devPreview || !navigator.onLine) return;
    try {
      const res = await api<{
        ok: boolean;
        online: boolean;
        deckActive: boolean;
        state: DeckState | null;
        now?: number;
      }>(activeStateRef.current, "deck/state?wake=1");
      if (typeof res.now === "number" && Number.isFinite(res.now)) {
        serverOffsetRef.current = res.now - Date.now();
      }
      setPcOnline(Boolean(res.online));
      if (res.state) {
        const nowLocal = Date.now();
        if (nowLocal > optimisticUntilRef.current) {
          setDeck(res.state);
        }
        if (nowLocal > draggingUntilRef.current) {
          setLocalVol(res.state.volume);
        }
      }
    } catch {
      // Transient network hiccup; next poll will recover
    }
  }, [devPreview]);

  useEffect(() => {
    if (devPreview) return;
    void fetchState();
    const poll = window.setInterval(() => {
      if (!document.hidden) {
        void fetchState();
      }
    }, 2000);
    const onVis = () => {
      if (!document.hidden) void fetchState();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [devPreview, fetchState]);

  useEffect(() => {
    if (!deck?.shutdownAt) return;
    setNowTick(Date.now());
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [deck?.shutdownAt]);

  useEffect(() => {
    return () => {
      if (volDebounceRef.current) clearTimeout(volDebounceRef.current);
    };
  }, []);

  async function sendCommand(action: DeckAction, value?: number, successNotice?: string) {
    if (devPreview) {
      setDeck((cur) => {
        const base: DeckState = cur ?? buildDevFixtureBundle().deckState;
        if (action === "play_pause" && base.nowPlaying) {
          return {
            ...base,
            nowPlaying: {
              ...base.nowPlaying,
              status: base.nowPlaying.status === "playing" ? "paused" : "playing",
            },
          };
        }
        if (action === "toggle_mute") {
          return { ...base, muted: !base.muted };
        }
        if (action === "set_volume" && typeof value === "number") {
          return { ...base, volume: value, muted: value === 0 ? true : false };
        }
        if (action === "shutdown_timer" && typeof value === "number") {
          return { ...base, shutdownAt: Date.now() + value * 60_000 };
        }
        if (action === "cancel_shutdown") {
          return { ...base, shutdownAt: null };
        }
        return base;
      });
      if (successNotice) onNotice(successNotice);
      return;
    }

    if (!navigator.onLine) {
      onError("Deck komutu için internet bağlantısı gerekir.");
      return;
    }

    setSending(true);
    try {
      await api(activeStateRef.current, "deck/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...(typeof value === "number" ? { value } : {}) }),
      });
      if (successNotice) onNotice(successNotice);
      window.setTimeout(() => void fetchState(), 900);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Komut gönderilemedi.");
    } finally {
      setSending(false);
    }
  }

  function handleVolumeInput(nextVal: number) {
    setLocalVol(nextVal);
    draggingUntilRef.current = Date.now() + 2000;
    setDeck((cur) => (cur ? { ...cur, volume: nextVal, muted: nextVal === 0 ? cur.muted : false } : cur));
    if (volDebounceRef.current) clearTimeout(volDebounceRef.current);
    volDebounceRef.current = setTimeout(() => {
      void sendCommand("set_volume", nextVal);
    }, 220);
  }

  function handleVolumeCommit(nextVal: number) {
    draggingUntilRef.current = Date.now() + 2000;
    if (volDebounceRef.current) {
      clearTimeout(volDebounceRef.current);
      volDebounceRef.current = null;
    }
    hapticLight();
    void sendCommand("set_volume", nextVal);
  }

  function handleVolumeStep(delta: number) {
    const nextVal = Math.max(0, Math.min(100, localVol + delta));
    setLocalVol(nextVal);
    draggingUntilRef.current = Date.now() + 2000;
    setDeck((cur) => (cur ? { ...cur, volume: nextVal, muted: nextVal === 0 ? cur.muted : false } : cur));
    hapticLight();
    if (volDebounceRef.current) clearTimeout(volDebounceRef.current);
    volDebounceRef.current = setTimeout(() => {
      void sendCommand("set_volume", nextVal);
    }, 160);
  }

  function handleMediaTap(action: "prev" | "play_pause" | "next") {
    hapticMedium();
    if (action === "play_pause") {
      optimisticUntilRef.current = Date.now() + 2600;
      setDeck((cur) =>
        cur?.nowPlaying
          ? {
              ...cur,
              nowPlaying: {
                ...cur.nowPlaying,
                status: cur.nowPlaying.status === "playing" ? "paused" : "playing",
              },
            }
          : cur,
      );
    }
    void sendCommand(action);
  }

  function handleMuteTap() {
    hapticLight();
    optimisticUntilRef.current = Date.now() + 2600;
    setDeck((cur) => (cur ? { ...cur, muted: !cur.muted } : cur));
    void sendCommand("toggle_mute");
  }

  function handleShutdownPreset(minutes: number) {
    hapticMedium();
    optimisticUntilRef.current = Date.now() + 2600;
    const targetAt = Date.now() + serverOffsetRef.current + minutes * 60_000;
    setDeck((cur) =>
      cur
        ? { ...cur, shutdownAt: targetAt }
        : {
            volume: localVol,
            muted: false,
            nowPlaying: null,
            shutdownAt: targetAt,
            updatedAt: Date.now() + serverOffsetRef.current,
          },
    );
    void sendCommand("shutdown_timer", minutes, `Kapatma zamanlayıcısı (${minutes} dk) gönderildi.`);
  }

  function handleCancelShutdown() {
    hapticLight();
    optimisticUntilRef.current = Date.now() + 2600;
    setDeck((cur) => (cur ? { ...cur, shutdownAt: null } : cur));
    void sendCommand("cancel_shutdown", undefined, "Zamanlayıcı iptal komutu gönderildi.");
  }

  const nowPlaying = deck?.nowPlaying ?? null;
  const isPlaying = nowPlaying?.status === "playing";
  const isMuted = Boolean(deck?.muted);
  const adjustedNow = nowTick + serverOffsetRef.current;
  const shutdownRemaining =
    deck?.shutdownAt && deck.shutdownAt > adjustedNow ? deck.shutdownAt - adjustedNow : 0;
  const freshState = Boolean(
    deck && (devPreview || Date.now() + serverOffsetRef.current - deck.updatedAt < 15_000),
  );
  const controlsDisabled = !pcOnline && !devPreview;

  return (
    <div className="deck-view" aria-label="PC Kumanda">
      {/* Now Playing + Media & Volume Card */}
      <section className="deck-card deck-media-card" aria-label="Medya ve Ses">
        <div className="deck-card-head">
          <div className={`deck-status-pill ${pcOnline ? (freshState ? "is-live" : "is-waking") : "is-offline"}`}>
            <span className="deck-status-dot" aria-hidden="true" />
            <span>
              {!pcOnline ? "PC Çevrimdışı" : freshState ? "Canlı" : "Bağlanıyor…"}
            </span>
          </div>
          {nowPlaying?.source ? (
            <span className="deck-source-badge">{nowPlaying.source}</span>
          ) : null}
        </div>

        <div className="deck-now-playing">
          {nowPlaying ? (
            <>
              <div className="deck-track-title">{nowPlaying.title || "Bilinmeyen Medya"}</div>
              <div className="deck-track-artist">
                {nowPlaying.artist || (isPlaying ? "Oynatılıyor" : "Duraklatıldı")}
              </div>
            </>
          ) : (
            <>
              <div className="deck-track-title is-empty">Şu an çalan medya yok</div>
              {!pcOnline ? (
                <div className="deck-track-artist">Bilgisayar açık olduğunda canlı görünür</div>
              ) : null}
            </>
          )}
        </div>

        <div className="deck-transport-row">
          <button
            type="button"
            className="deck-transport-btn"
            disabled={controlsDisabled}
            onClick={() => handleMediaTap("prev")}
            aria-label="Önceki parça"
          >
            <Icon name="skipBack" size={22} />
          </button>
          <button
            type="button"
            className="deck-transport-btn is-primary"
            disabled={controlsDisabled}
            onClick={() => handleMediaTap("play_pause")}
            aria-label={isPlaying ? "Duraklat" : "Oynat"}
          >
            <Icon name={isPlaying ? "pause" : "play"} size={26} />
          </button>
          <button
            type="button"
            className="deck-transport-btn"
            disabled={controlsDisabled}
            onClick={() => handleMediaTap("next")}
            aria-label="Sonraki parça"
          >
            <Icon name="skipForward" size={22} />
          </button>
        </div>

        <div className="deck-volume-row">
          <button
            type="button"
            className={`deck-mute-btn ${isMuted ? "is-muted" : ""}`}
            disabled={controlsDisabled}
            onClick={handleMuteTap}
            aria-label={isMuted ? "Sesi aç" : "Sessize al"}
          >
            <Icon name={isMuted ? "volumeMute" : "volume"} size={18} />
          </button>
          <button
            type="button"
            className="deck-vol-step-btn"
            disabled={controlsDisabled || localVol <= 0}
            onClick={() => handleVolumeStep(-5)}
            aria-label="Sesi azalt"
          >
            −
          </button>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={localVol}
            disabled={controlsDisabled}
            className="deck-volume-slider"
            aria-label="Ses seviyesi"
            style={{ ["--vol-pct" as string]: `${localVol}%` }}
            onChange={(e) => handleVolumeInput(Number(e.target.value))}
            onPointerUp={(e) => handleVolumeCommit(Number((e.target as HTMLInputElement).value))}
            onPointerCancel={(e) => handleVolumeCommit(Number((e.target as HTMLInputElement).value))}
          />
          <button
            type="button"
            className="deck-vol-step-btn"
            disabled={controlsDisabled || localVol >= 100}
            onClick={() => handleVolumeStep(5)}
            aria-label="Sesi artır"
          >
            +
          </button>
          <span className="deck-volume-pct">{isMuted ? "Sessiz" : `%${localVol}`}</span>
        </div>
      </section>

      {/* Shutdown Timer Card */}
      <section className="deck-card deck-timer-card" aria-label="Kapatma Zamanlayıcısı">
        <div className="deck-section-head">
          <div className="deck-section-title">
            <Icon name="clock" size={16} />
            <h2>Kapatma Zamanlayıcısı</h2>
          </div>
          {shutdownRemaining > 0 ? (
            <span className="deck-countdown-pill">{formatCountdown(shutdownRemaining)}</span>
          ) : null}
        </div>

        {shutdownRemaining > 0 ? (
          <div className="deck-active-timer">
            <div className="deck-active-timer-copy">
              <strong>PC {formatCountdown(shutdownRemaining)} sonra kapanacak</strong>
              <span>İstersen süreyi değiştirebilir veya iptal edebilirsin.</span>
            </div>
            <button
              type="button"
              className="deck-cancel-timer-btn"
              disabled={controlsDisabled || sending}
              onClick={handleCancelShutdown}
            >
              İptal Et
            </button>
          </div>
        ) : null}

        <div className="deck-preset-row">
          {DECK_SHUTDOWN_PRESETS.map((mins) => (
            <button
              key={mins}
              type="button"
              className="deck-preset-btn"
              disabled={controlsDisabled || sending}
              onClick={() => handleShutdownPreset(mins)}
            >
              {mins} dk
            </button>
          ))}
        </div>
      </section>

      {/* Power & Sleep Hold-to-Confirm Card */}
      <section className="deck-card deck-power-card" aria-label="Güç ve Yatma Modu">
        <div className="deck-section-head">
          <div className="deck-section-title">
            <Icon name="power" size={16} />
            <h2>Güç &amp; Yatma Modu</h2>
          </div>
          <span className="deck-hold-hint">1 sn basılı tut</span>
        </div>

        <div className="deck-power-grid">
          <HoldPowerButton
            icon="lock"
            label="Kilitle"
            disabled={controlsDisabled}
            onTrigger={() => void sendCommand("lock", undefined, "Ekran kilitleme komutu gönderildi.")}
          />
          <HoldPowerButton
            icon="monitor"
            label="Ekranı Kapat"
            tone="warning"
            disabled={controlsDisabled}
            onTrigger={() => void sendCommand("monitor_off", undefined, "Monitör kapatma komutu gönderildi.")}
          />
          <HoldPowerButton
            icon="moon"
            label="Uyku Modu"
            tone="warning"
            disabled={controlsDisabled}
            onTrigger={() => void sendCommand("sleep", undefined, "Uyku modu komutu gönderildi.")}
          />
          <HoldPowerButton
            icon="power"
            label="PC'yi Kapat"
            tone="danger"
            disabled={controlsDisabled}
            onTrigger={() => void sendCommand("shutdown_now", undefined, "Bilgisayar 5 saniye içinde kapatılıyor.")}
          />
        </div>
      </section>
    </div>
  );
}

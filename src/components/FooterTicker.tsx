import { useEffect, useRef, useState } from "react";
import { DESKTOP_WIDGETS_REFRESH_EVENT, type DesktopRefreshDetail } from "../desktopRefresh";
import {
  MARKET_RATE_DEFS,
  formatMarketRateCompact,
  formatMarketRateDetail,
  type MarketRateCode,
  type MarketRateDef,
} from "../../shared/marketRates";
import { MarketIcon } from "../../shared/MarketIcon";
import {
  RATES_REFRESH_MS,
  fetchRates,
  isMarketRatesFresh,
  loadMarketRatesCache,
  loadRateHistory,
  recordRateHistory,
  type RateHistoryMap,
  type Rates,
} from "../footerInfo";
import {
  MODE_LABELS,
  clearPomodoroTargetAndReset,
  confirmPomodoroTargetDone,
  dismissPomodoroConfirm,
  extendPomodoro,
  togglePomodoroPause,
  usePomodoroStore,
} from "../pomodoroStore";

let rateCache: { data: Rates; at: number } | undefined;

const SOURCE_TITLES: Record<MarketRateDef["type"], string> = {
  fiat: "Serbest Piyasa · Canlı kur",
  gold: "Serbest Piyasa · Canlı Altın",
  crypto: "Binance / Global Piyasa · Canlı (USD)",
  stock: "Borsa İstanbul (BIST) · Canlı Endeks",
};

function PomodoroFooterPill() {
  const { mode, timeLeft, totalSeconds, isRunning, target, pendingConfirm } = usePomodoroStore();

  if (!isRunning && timeLeft >= totalSeconds && !pendingConfirm) {
    return null;
  }

  if (pendingConfirm) {
    return (
      <div className="footer-pomodoro-pill is-confirm" role="status">
        <span className="footer-pomodoro-label" title={pendingConfirm.label}>
          🍅 {pendingConfirm.label}
        </span>
        <button
          type="button"
          className="footer-pomodoro-btn is-done"
          onClick={confirmPomodoroTargetDone}
          title={pendingConfirm.kind === "study" ? "Çalıştım olarak işaretle" : "Tamamlandı olarak işaretle"}
        >
          ✓ {pendingConfirm.kind === "study" ? "Çalıştım" : "Tamamlandı"}
        </button>
        <button
          type="button"
          className="footer-pomodoro-btn"
          onClick={() => extendPomodoro(15)}
          title="15 dakika uzat"
        >
          +15 dk
        </button>
        <button
          type="button"
          className="footer-pomodoro-btn"
          onClick={dismissPomodoroConfirm}
          aria-label="Bildirimi kapat"
        >
          ✕
        </button>
      </div>
    );
  }

  const mins = Math.floor(timeLeft / 60);
  const secs = timeLeft % 60;
  const formatted = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;

  return (
    <div className={`footer-pomodoro-pill ${isRunning ? "is-running" : "is-paused"}`} role="status">
      <span className="footer-pomodoro-time">
        {MODE_LABELS[mode].icon} {formatted}
      </span>
      {target && (
        <span className="footer-pomodoro-label" title={target.label}>
          · {target.label}
        </span>
      )}
      <button
        type="button"
        className="footer-pomodoro-btn"
        onClick={togglePomodoroPause}
        title={isRunning ? "Duraklat" : "Devam et"}
        aria-label={isRunning ? "Sayacı duraklat" : "Sayacı devam ettir"}
      >
        {isRunning ? "⏸" : "▶"}
      </button>
      {target && (
        <button
          type="button"
          className="footer-pomodoro-btn is-done"
          onClick={confirmPomodoroTargetDone}
          title={target.kind === "study" ? "Erken bitir ve Çalıştım işaretle" : "Erken bitir ve Tamamlandı işaretle"}
          aria-label="Tamamlandı işaretle"
        >
          ✓
        </button>
      )}
      <button
        type="button"
        className="footer-pomodoro-btn"
        onClick={clearPomodoroTargetAndReset}
        title="Sayacı iptal et"
        aria-label="Sayacı iptal et"
      >
        ✕
      </button>
    </div>
  );
}

function TickerSparkline({ values, positive }: { values: number[]; positive: boolean }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1e-6, max - min);
  const W = 38;
  const H = 13;
  const pts = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * W;
      const y = 1.5 + ((max - v) / span) * (H - 3);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const color = positive ? "var(--app-success)" : "var(--app-danger)";
  return (
    <svg
      width={W}
      height={H}
      viewBox={`0 0 ${W} ${H}`}
      aria-hidden="true"
      style={{ display: "inline-block", verticalAlign: "middle", flexShrink: 0, marginLeft: "4px" }}
    >
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
}

export function FooterTicker({ hidePomodoro = false }: { hidePomodoro?: boolean } = {}) {
  const [rates, setRates] = useState<Rates | undefined>(() => rateCache?.data ?? loadMarketRatesCache() ?? undefined);
  const [history, setHistory] = useState<RateHistoryMap>(() => loadRateHistory());
  const [rateError, setRateError] = useState(false);
  const [index, setIndex] = useState(0);
  const [prevIndex, setPrevIndex] = useState<number | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    let active = true;
    async function refresh(force = false) {
      if (!force) {
        const memFresh = rateCache && Date.now() - rateCache.at < RATES_REFRESH_MS;
        const stored = loadMarketRatesCache();
        if (memFresh && isMarketRatesFresh(stored)) {
          if (active) setRates(rateCache!.data);
          return;
        }
      }
      try {
        const data = await fetchRates(force ? { force: true } : undefined);
        if (active) {
          rateCache = { data, at: Date.now() };
          setRates(data);
          setHistory(recordRateHistory(data));
          setRateError(false);
        }
      } catch {
        if (active) setRateError(true);
      }
    }
    void refresh();
    const onWake = () => {
      if (document.hidden) return;
      if (!isMarketRatesFresh(loadMarketRatesCache())) {
        void refresh();
      }
    };
    const onForceRefresh = (event: Event) => {
      const task = refresh(true);
      (event as CustomEvent<DesktopRefreshDetail>).detail?.register?.(task);
    };
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, RATES_REFRESH_MS);
    window.addEventListener("focus", onWake);
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener(DESKTOP_WIDGETS_REFRESH_EVENT, onForceRefresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onWake);
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener(DESKTOP_WIDGETS_REFRESH_EVENT, onForceRefresh);
    };
  }, []);

  const items = MARKET_RATE_DEFS.map(def => {
    const rate = rates?.rates.find(value => value.code === def.code);
    if (!rate && rates) {
      return null;
    }
    const sourceTitle = SOURCE_TITLES[def.type];
    const compactValue = rate ? formatMarketRateCompact(def, rate) : rateError ? "—" : "…";
    const detailValue = rate ? formatMarketRateDetail(def, rate) : rateError ? "Alınamadı" : "Yükleniyor…";

    const changePercent = typeof rate?.changePercent === "number" && Number.isFinite(rate.changePercent) ? rate.changePercent : null;
    const apiSpark = Array.isArray(rate?.sparkline) ? rate.sparkline.filter((v) => typeof v === "number" && Number.isFinite(v)) : [];
    const recorded = (history[def.code] ?? []).map((p) => p.value);
    let sparkValues = apiSpark.length >= 2 ? apiSpark : recorded;
    if (sparkValues.length < 2 && rate && changePercent !== null) {
      const prev = rate.selling / (1 + changePercent / 100);
      if (Number.isFinite(prev) && prev > 0) sparkValues = [prev, rate.selling];
    }

    return {
      code: def.code,
      type: def.type,
      shortLabel: def.shortLabel,
      fullLabel: def.fullLabel,
      symbol: def.symbol,
      compactValue,
      detailValue,
      sourceLabel: def.sourceLabel,
      changePercent,
      sparkValues,
      title: `${def.fullLabel}: ${detailValue} · ${sourceTitle}${rates?.date ? ` (${rates.date})` : ""}${rateError ? " · Son veri" : ""}`,
    };
  })
    .filter(Boolean) as {
      code: MarketRateCode;
      type: MarketRateDef["type"];
      shortLabel: string;
      fullLabel: string;
      symbol: string;
      compactValue: string;
      detailValue: string;
      sourceLabel: string;
      changePercent: number | null;
      sparkValues: number[];
      title: string;
    }[];

  useEffect(() => {
    if (hovered || focused || open || items.length <= 1) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        setIndex(value => {
          setPrevIndex(value % items.length);
          return (value + 1) % items.length;
        });
      }
    }, 7500);
    return () => window.clearInterval(timer);
  }, [hovered, focused, open, items.length]);

  useEffect(() => {
    if (prevIndex === null) return;
    const timer = window.setTimeout(() => setPrevIndex(null), 340);
    return () => window.clearTimeout(timer);
  }, [prevIndex]);

  const activeIdx = items.length > 0 ? index % items.length : 0;
  const item = items[activeIdx];
  const prevItem =
    prevIndex !== null && prevIndex !== activeIdx && items.length > 1
      ? items[prevIndex % items.length]
      : null;

  const renderTickerSlide = (entry: (typeof items)[number]) => {
    const entryPos = (entry.changePercent ?? (entry.sparkValues[entry.sparkValues.length - 1] - entry.sparkValues[0])) >= 0;
    return (
      <>
        <MarketIcon code={entry.code} type={entry.type} variant="inline" className="footer-symbol" />
        <span className="footer-ticker-label">{entry.shortLabel}</span>
        <strong>{entry.compactValue}</strong>
        {entry.changePercent !== null && (
          <span className={`footer-change-badge ${entryPos ? "is-up" : "is-down"}`}>
            {entry.changePercent >= 0 ? "+" : ""}
            {entry.changePercent.toFixed(2)}%
          </span>
        )}
        <TickerSparkline values={entry.sparkValues} positive={entryPos} />
      </>
    );
  };

  return (
    <footer className="app-footer" aria-label="Döviz bilgileri">
      {!hidePomodoro && <PomodoroFooterPill />}
      {item && (
        <div className="footer-market-wrap" ref={wrapRef}>
          {open && (
            <div className="footer-market-popover" role="dialog" aria-label="Piyasa kurları detayı">
              <div className="footer-market-popover-head">
                <div>
                  <strong>Piyasalar</strong>
                  <small>{rates?.date ? `Güncelleme: ${rates.date}` : "Alış / Satış ve günlük değişim"}</small>
                </div>
                <button
                  type="button"
                  className="footer-market-close"
                  onClick={() => setOpen(false)}
                  aria-label="Piyasalar kartını kapat"
                >
                  ✕
                </button>
              </div>
              <div className="footer-market-list">
                {items.map((row, idx) => {
                  const rowPos = (row.changePercent ?? (row.sparkValues[row.sparkValues.length - 1] - row.sparkValues[0])) >= 0;
                  return (
                    <button
                      key={row.code}
                      type="button"
                      className={`footer-market-row ${idx === activeIdx ? "is-active" : ""}`}
                      onClick={() => {
                        if (idx !== activeIdx) setPrevIndex(activeIdx);
                        setIndex(idx);
                        setOpen(false);
                      }}
                    >
                      <span className="footer-market-row-left">
                        <MarketIcon code={row.code} type={row.type} variant="badge" />
                        <span className="footer-market-row-copy">
                          <strong>{row.fullLabel}</strong>
                          <small>{row.sourceLabel}</small>
                        </span>
                      </span>
                      <span className="footer-market-row-right">
                        <strong className="footer-market-row-val">{row.detailValue}</strong>
                        <span className="footer-market-row-meta">
                          {row.changePercent !== null && (
                            <span className={`footer-change-badge ${rowPos ? "is-up" : "is-down"}`}>
                              {row.changePercent >= 0 ? "+" : ""}
                              {row.changePercent.toFixed(2)}%
                            </span>
                          )}
                          <TickerSparkline values={row.sparkValues} positive={rowPos} />
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <button
            type="button"
            className={`footer-ticker ${open ? "is-open" : ""}`}
            title={`${item.title} · Tüm kurlar için tıkla`}
            aria-label={`${item.fullLabel}: ${item.compactValue}. Tüm piyasaları aç`}
            aria-expanded={open}
            aria-haspopup="dialog"
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onClick={() => setOpen(v => !v)}
          >
            <span className="footer-ticker-viewport">
              {prevItem && (
                <span key={`out-${prevIndex}`} className="footer-ticker-slide is-exit" aria-hidden="true">
                  {renderTickerSlide(prevItem)}
                </span>
              )}
              <span key={`in-${activeIdx}`} className={`footer-ticker-slide ${prevItem ? "is-enter" : ""}`}>
                {renderTickerSlide(item)}
              </span>
            </span>
            <span className="footer-ticker-caret" aria-hidden="true">{open ? "▾" : "▴"}</span>
          </button>
        </div>
      )}
    </footer>
  );
}

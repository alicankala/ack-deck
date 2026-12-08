import { useEffect, useRef, useState } from "react";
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
const number = (value: number) => value.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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
  const color = positive ? "#34d399" : "#f87171";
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
    async function refresh() {
      const memFresh = rateCache && Date.now() - rateCache.at < RATES_REFRESH_MS;
      const stored = loadMarketRatesCache();
      if (memFresh && isMarketRatesFresh(stored)) {
        if (active) setRates(rateCache!.data);
        return;
      }
      try {
        const data = await fetchRates();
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
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, RATES_REFRESH_MS);
    window.addEventListener("focus", onWake);
    document.addEventListener("visibilitychange", onWake);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onWake);
      document.removeEventListener("visibilitychange", onWake);
    };
  }, []);

  const items = [
    { code: "USD", shortLabel: "USD", fullLabel: "Dolar", symbol: "$", type: "fiat" },
    { code: "EUR", shortLabel: "EUR", fullLabel: "Euro", symbol: "€", type: "fiat" },
    { code: "GBP", shortLabel: "GBP", fullLabel: "Sterlin", symbol: "£", type: "fiat" },
    { code: "GRA", shortLabel: "Altın", fullLabel: "Gram Altın", symbol: "🪙", type: "gold" },
    { code: "BTC", shortLabel: "BTC", fullLabel: "Bitcoin", symbol: "₿", type: "crypto" },
    { code: "ETH", shortLabel: "ETH", fullLabel: "Ethereum", symbol: "Ξ", type: "crypto" },
    { code: "XU100", shortLabel: "BIST", fullLabel: "BIST 100", symbol: "📈", type: "stock" },
  ]
    .map(def => {
      const rate = rates?.rates.find(value => value.code === def.code);
      if (!rate && rates) {
        return null;
      }
      let sourceLabel = "Serbest Piyasa";
      let sourceTitle = "Serbest Piyasa · Canlı kur";
      let compactValue = "…";
      let detailValue = "Yükleniyor…";

      if (rate) {
        if (def.type === "crypto") {
          sourceLabel = "Binance · 24s";
          sourceTitle = "Binance / Global Piyasa · Canlı (USD)";
          compactValue = `$${Math.round(rate.selling).toLocaleString("en-US")}`;
          detailValue = `$${rate.selling.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        } else if (def.type === "stock") {
          sourceLabel = "BIST · Günlük";
          sourceTitle = "Borsa İstanbul (BIST) · Canlı Endeks";
          compactValue = `${Math.round(rate.selling).toLocaleString("tr-TR")} P`;
          detailValue = `${rate.selling.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} P`;
        } else if (def.type === "gold") {
          sourceLabel = "Serbest Piyasa";
          sourceTitle = "Serbest Piyasa · Canlı Altın";
          compactValue = `${number(rate.selling)} ₺`;
          detailValue = `${number(rate.buying)} / ${number(rate.selling)} ₺`;
        } else {
          sourceLabel = "Serbest Piyasa";
          sourceTitle = "Serbest Piyasa · Canlı kur";
          compactValue = `${number(rate.selling)} ₺`;
          detailValue = `${number(rate.buying)} / ${number(rate.selling)} ₺`;
        }
      } else if (rateError) {
        compactValue = "—";
        detailValue = "Alınamadı";
      }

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
        shortLabel: def.shortLabel,
        fullLabel: def.fullLabel,
        symbol: def.symbol,
        compactValue,
        detailValue,
        sourceLabel,
        changePercent,
        sparkValues,
        title: `${def.fullLabel}: ${detailValue} · ${sourceTitle}${rates?.date ? ` (${rates.date})` : ""}${rateError ? " · Son veri" : ""}`,
      };
    })
    .filter(Boolean) as {
      code: string;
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
    if (hovered || focused || open || items.length === 0) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setIndex(value => (value + 1) % items.length);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [hovered, focused, open, items.length]);

  const activeIdx = items.length > 0 ? index % items.length : 0;
  const item = items[activeIdx];
  const isPositive = item ? (item.changePercent ?? (item.sparkValues[item.sparkValues.length - 1] - item.sparkValues[0])) >= 0 : true;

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
                        setIndex(idx);
                        setOpen(false);
                      }}
                    >
                      <span className="footer-market-row-left">
                        <span className="footer-symbol" aria-hidden="true">{row.symbol}</span>
                        <span>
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
            <span key={activeIdx} className="footer-ticker-content">
              <span className="footer-symbol" aria-hidden="true">
                {item.symbol}
              </span>
              <span className="footer-ticker-label">{item.shortLabel}</span>
              <strong>{item.compactValue}</strong>
              {item.changePercent !== null && (
                <span className={`footer-change-badge ${isPositive ? "is-up" : "is-down"}`}>
                  {item.changePercent >= 0 ? "+" : ""}
                  {item.changePercent.toFixed(2)}%
                </span>
              )}
              <TickerSparkline values={item.sparkValues} positive={isPositive} />
              <span className="footer-ticker-caret" aria-hidden="true">{open ? "▾" : "▴"}</span>
            </span>
          </button>
        </div>
      )}
    </footer>
  );
}

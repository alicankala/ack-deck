import { useCallback, useEffect, useState } from "react";
import { isDevPreviewEnabled } from "./devPreview";
import {
  MARKET_RATE_DEFS,
  MARKET_RATES_TTL_MS,
  fetchMarketRates,
  formatMarketRateCompact,
  formatMarketRateDetail,
  isMarketRatesFresh,
  loadMarketRatesCache,
  type MarketRatesPayload,
} from "../../shared/marketRates";
import { MarketIcon } from "../../shared/MarketIcon";
import "./styles/mobile-markets.css";

const DEV_PREVIEW_RATES: MarketRatesPayload = {
  date: "Önizleme",
  updatedAt: Date.now(),
  rates: [
    { code: "GRA", buying: 6163.1, selling: 6164.05, changePercent: -0.72, sparkline: [6210, 6202, 6190, 6196, 6175, 6164] },
    { code: "USD", buying: 35.05, selling: 35.12, changePercent: 0.14, sparkline: [35.01, 35.04, 35.03, 35.08, 35.1, 35.12] },
    { code: "EUR", buying: 37.4, selling: 37.48, changePercent: -0.18, sparkline: [37.56, 37.55, 37.52, 37.53, 37.49, 37.48] },
    { code: "GBP", buying: 44.1, selling: 44.25, changePercent: 0.22, sparkline: [44.12, 44.14, 44.16, 44.15, 44.21, 44.25] },
    { code: "BTC", buying: 47933.01, selling: 47933.01, changePercent: 3.03, sparkline: [46450, 46820, 46710, 47250, 47690, 47933] },
    { code: "ETH", buying: 2518.4, selling: 2518.4, changePercent: 1.42, sparkline: [2475, 2488, 2480, 2496, 2509, 2518] },
    { code: "XU100", buying: 10142.3, selling: 10142.3, changePercent: 0.85, sparkline: [10040, 10072, 10065, 10105, 10128, 10142] },
  ],
};

function MiniSparkline({ points, positive }: { points?: number[]; positive: boolean }) {
  const valid = Array.isArray(points) ? points.filter(v => typeof v === "number" && Number.isFinite(v)) : [];
  if (valid.length < 2) return null;
  const color = positive ? "var(--app-success)" : "var(--app-danger)";
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  const span = Math.max(1e-6, max - min);
  const d = valid
    .map((v, i) => {
      const x = 1 + (i / (valid.length - 1)) * 26;
      const y = 10.5 - ((v - min) / span) * 9;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg className="mobile-market-spark" width="28" height="12" viewBox="0 0 28 12" fill="none" aria-hidden="true">
      <path d={d} stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function MobileMarketsStrip() {
  const isDevPreview = import.meta.env.DEV && isDevPreviewEnabled();
  const [payload, setPayload] = useState<MarketRatesPayload | null>(() => (isDevPreview ? DEV_PREVIEW_RATES : loadMarketRatesCache()));
  const [index, setIndex] = useState(0);
  const [prevIndex, setPrevIndex] = useState<number | null>(null);
  const [open, setOpen] = useState(false);

  const refresh = useCallback(async (force = false) => {
    if (isDevPreview) {
      setPayload(DEV_PREVIEW_RATES);
      return;
    }
    try {
      const next = await fetchMarketRates(force ? { force: true } : undefined);
      if (next.rates.length > 0) setPayload(next);
    } catch {
      // Mevcut önbellek korunur.
    }
  }, [isDevPreview]);

  useEffect(() => {
    const cached = loadMarketRatesCache();
    if (!cached || !isMarketRatesFresh(cached)) {
      void refresh();
    }
    const onWake = () => {
      if (document.hidden) return;
      if (!isMarketRatesFresh(loadMarketRatesCache())) {
        void refresh();
      }
    };
    const onForceRefresh = (event: Event) => {
      const task = refresh(true);
      (event as CustomEvent<{ register?: (p: Promise<unknown>) => void }>).detail?.register?.(task);
    };
    const timer = window.setInterval(() => {
      if (!document.hidden && !isMarketRatesFresh(loadMarketRatesCache())) {
        void refresh();
      }
    }, MARKET_RATES_TTL_MS);
    window.addEventListener("focus", onWake);
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("ack-mobile-force-refresh", onForceRefresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onWake);
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("ack-mobile-force-refresh", onForceRefresh);
    };
  }, [refresh]);

  const items = MARKET_RATE_DEFS.map(def => {
    const rate = payload?.rates.find(r => r.code === def.code);
    if (!rate && payload) return null;
    const changePercent = typeof rate?.changePercent === "number" && Number.isFinite(rate.changePercent) ? rate.changePercent : null;
    return {
      def,
      rate,
      compact: formatMarketRateCompact(def, rate),
      detail: formatMarketRateDetail(def, rate),
      changePercent,
      positive: (changePercent ?? 0) >= 0,
    };
  }).filter((v): v is NonNullable<typeof v> => v !== null);

  useEffect(() => {
    if (open || items.length <= 1) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        setIndex(v => {
          setPrevIndex(v % items.length);
          return (v + 1) % items.length;
        });
      }
    }, 7500);
    return () => window.clearInterval(timer);
  }, [open, items.length]);

  useEffect(() => {
    if (prevIndex === null) return;
    const timer = window.setTimeout(() => setPrevIndex(null), 340);
    return () => window.clearTimeout(timer);
  }, [prevIndex]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (items.length === 0) return null;
  const activeIdx = index % items.length;
  const active = items[activeIdx];
  const prevItem =
    prevIndex !== null && prevIndex !== activeIdx && items.length > 1
      ? items[prevIndex % items.length]
      : null;

  const renderStripSlide = (entry: (typeof items)[number]) => (
    <>
      <span className="mobile-markets-strip-left">
        <MarketIcon code={entry.def.code} type={entry.def.type} variant="inline" className="mobile-markets-sym" />
        <span className="mobile-markets-label">{entry.def.shortLabel}</span>
        <strong className="mobile-markets-val">{entry.compact}</strong>
      </span>
      <span className="mobile-markets-strip-right">
        {entry.changePercent !== null && (
          <span className={`mobile-markets-chg ${entry.positive ? "is-up" : "is-down"}`}>
            {entry.changePercent >= 0 ? "+" : ""}
            {entry.changePercent.toFixed(2)}%
          </span>
        )}
        <MiniSparkline points={entry.rate?.sparkline} positive={entry.positive} />
      </span>
    </>
  );

  return (
    <>
      <button
        type="button"
        className="mobile-markets-strip"
        onClick={() => setOpen(true)}
        aria-label={`Piyasalar: ${active.def.fullLabel} ${active.compact}. Tüm kurları aç`}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <span className="mobile-markets-viewport">
          {prevItem && (
            <span key={`out-${prevIndex}`} className="mobile-markets-slide is-exit" aria-hidden="true">
              {renderStripSlide(prevItem)}
            </span>
          )}
          <span key={`in-${activeIdx}`} className={`mobile-markets-slide ${prevItem ? "is-enter" : ""}`}>
            {renderStripSlide(active)}
          </span>
        </span>
        <span className="mobile-markets-chevron" aria-hidden="true">›</span>
      </button>

      {open && (
        <div className="mobile-markets-backdrop" role="presentation" onClick={() => setOpen(false)}>
          <section
            className="mobile-markets-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Piyasa kurları"
            onClick={e => e.stopPropagation()}
          >
            <div className="mobile-markets-handle" aria-hidden="true" />
            <div className="mobile-markets-sheet-head">
              <div>
                <h3>Piyasalar</h3>
                <small>{payload?.date ? `Güncelleme: ${payload.date}` : "Alış / Satış · Düne göre değişim"}</small>
              </div>
              <div className="mobile-markets-sheet-actions">
                <button
                  type="button"
                  className="mobile-markets-close"
                  onClick={() => setOpen(false)}
                  aria-label="Kapat"
                >
                  Kapat
                </button>
              </div>
            </div>

            <div className="mobile-markets-list">
              {items.map((row, idx) => (
                <button
                  key={row.def.code}
                  type="button"
                  className={`mobile-markets-row ${idx === activeIdx ? "is-active" : ""}`}
                  onClick={() => {
                    if (idx !== activeIdx) setPrevIndex(activeIdx);
                    setIndex(idx);
                    setOpen(false);
                  }}
                >
                  <span className="mobile-markets-row-left">
                    <MarketIcon code={row.def.code} type={row.def.type} variant="badge" />
                    <span className="mobile-markets-row-copy">
                      <strong>{row.def.fullLabel}</strong>
                      <small>{row.def.sourceLabel}</small>
                    </span>
                  </span>
                  <span className="mobile-markets-row-right">
                    <strong className="mobile-markets-row-val">{row.detail}</strong>
                    {(row.changePercent !== null || (row.rate?.sparkline?.length ?? 0) >= 2) && (
                      <span className="mobile-markets-row-meta">
                        {row.changePercent !== null && (
                          <span className={`mobile-markets-chg ${row.positive ? "is-up" : "is-down"}`}>
                            {row.changePercent >= 0 ? "+" : ""}
                            {row.changePercent.toFixed(2)}%
                          </span>
                        )}
                        <MiniSparkline points={row.rate?.sparkline} positive={row.positive} />
                      </span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}
    </>
  );
}

import { useCallback, useEffect, useState } from "react";
import { isDevPreviewEnabled } from "./devPreview";
import {
  MARKET_RATE_DEFS,
  fetchMarketRates,
  formatMarketRateCompact,
  formatMarketRateDetail,
  isMarketRatesFresh,
  loadMarketRatesCache,
  type MarketRatesPayload,
} from "../../shared/marketRates";
import "./styles/mobile-markets.css";

const DEV_PREVIEW_RATES: MarketRatesPayload = {
  date: "Önizleme",
  updatedAt: Date.now(),
  rates: [
    { code: "GRA", buying: 6163.1, selling: 6164.05, changePercent: -0.72 },
    { code: "USD", buying: 35.05, selling: 35.12, changePercent: 0.14 },
    { code: "EUR", buying: 37.4, selling: 37.48, changePercent: -0.18 },
    { code: "GBP", buying: 44.1, selling: 44.25, changePercent: 0.22 },
    { code: "BTC", buying: 47933.01, selling: 47933.01, changePercent: 3.03 },
    { code: "ETH", buying: 2518.4, selling: 2518.4, changePercent: 1.42 },
    { code: "XU100", buying: 10142.3, selling: 10142.3, changePercent: 0.85 },
  ],
};

function MiniSparkline({ points, positive }: { points?: number[]; positive: boolean }) {
  const color = positive ? "var(--app-success)" : "var(--app-danger)";
  let d = positive ? "M1 9 L7 7 L13 8 L19 4 L27 2" : "M1 3 L7 5 L13 4 L19 8 L27 10";
  if (points && points.length >= 2) {
    const min = Math.min(...points);
    const max = Math.max(...points);
    const span = max - min || 1;
    d = points
      .map((v, i) => {
        const x = 1 + (i / (points.length - 1)) * 26;
        const y = 10.5 - ((v - min) / span) * 9;
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(" ");
  }
  return (
    <svg className="mobile-market-spark" width="26" height="12" viewBox="0 0 28 12" fill="none" aria-hidden="true">
      <path d={d} stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function MobileMarketsStrip() {
  const isDevPreview = import.meta.env.DEV && isDevPreviewEnabled();
  const [payload, setPayload] = useState<MarketRatesPayload | null>(() => (isDevPreview ? DEV_PREVIEW_RATES : loadMarketRatesCache()));
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async (force = false) => {
    if (isDevPreview) {
      setPayload(DEV_PREVIEW_RATES);
      return;
    }
    setLoading(true);
    try {
      const next = await fetchMarketRates({ force });
      if (next.rates.length > 0) setPayload(next);
    } catch {
      // Mevcut önbellek korunur.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh(false);
    const onWake = () => {
      if (document.hidden) return;
      if (!isMarketRatesFresh(loadMarketRatesCache())) {
        void refresh(false);
      }
    };
    const timer = window.setInterval(() => {
      if (!document.hidden && !isMarketRatesFresh(loadMarketRatesCache())) {
        void refresh(false);
      }
    }, 15 * 60 * 1000);
    window.addEventListener("focus", onWake);
    document.addEventListener("visibilitychange", onWake);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onWake);
      document.removeEventListener("visibilitychange", onWake);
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
      if (!document.hidden) setIndex(v => (v + 1) % items.length);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [open, items.length]);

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
        <span key={activeIdx} className="mobile-markets-strip-left">
          <span className="mobile-markets-sym" aria-hidden="true">{active.def.symbol}</span>
          <span className="mobile-markets-label">{active.def.shortLabel}</span>
          <strong className="mobile-markets-val">{active.compact}</strong>
        </span>
        <span className="mobile-markets-strip-right">
          {active.changePercent !== null && (
            <span className={`mobile-markets-chg ${active.positive ? "is-up" : "is-down"}`}>
              {active.changePercent >= 0 ? "+" : ""}
              {active.changePercent.toFixed(2)}%
            </span>
          )}
          {(active.changePercent !== null || (active.rate?.sparkline?.length ?? 0) >= 2) && (
            <MiniSparkline points={active.rate?.sparkline} positive={active.positive} />
          )}
          <span className="mobile-markets-chevron" aria-hidden="true">›</span>
        </span>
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
                  className="mobile-markets-refresh"
                  onClick={() => void refresh(true)}
                  disabled={loading}
                  aria-label="Kurları yenile"
                >
                  {loading ? "…" : "↻"}
                </button>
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
                    setIndex(idx);
                    setOpen(false);
                  }}
                >
                  <span className="mobile-markets-row-left">
                    <span className="mobile-markets-sym" aria-hidden="true">{row.def.symbol}</span>
                    <span>
                      <strong>{row.def.fullLabel}</strong>
                      <small>{row.def.sourceLabel}</small>
                    </span>
                  </span>
                  <span className="mobile-markets-row-right">
                    <strong className="mobile-markets-row-val">{row.detail}</strong>
                    {row.changePercent !== null && (
                      <span className={`mobile-markets-chg ${row.positive ? "is-up" : "is-down"}`}>
                        {row.changePercent >= 0 ? "+" : ""}
                        {row.changePercent.toFixed(2)}%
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

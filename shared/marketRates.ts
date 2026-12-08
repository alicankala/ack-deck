export type MarketRateCode = "USD" | "EUR" | "GBP" | "GRA" | "BTC" | "ETH" | "XU100";

export type MarketRate = {
  code: MarketRateCode;
  buying: number;
  selling: number;
  changePercent?: number | null;
  sparkline?: number[];
};

export type MarketRatesPayload = {
  date: string;
  updatedAt: number;
  rates: MarketRate[];
};

export type MarketRateDef = {
  code: MarketRateCode;
  shortLabel: string;
  fullLabel: string;
  symbol: string;
  sourceLabel: string;
  type: "fiat" | "gold" | "crypto" | "stock";
};

export const MARKET_RATE_DEFS: MarketRateDef[] = [
  { code: "USD", shortLabel: "USD", fullLabel: "Dolar", symbol: "$", sourceLabel: "Serbest Piyasa", type: "fiat" },
  { code: "EUR", shortLabel: "EUR", fullLabel: "Euro", symbol: "€", sourceLabel: "Serbest Piyasa", type: "fiat" },
  { code: "GBP", shortLabel: "GBP", fullLabel: "Sterlin", symbol: "£", sourceLabel: "Serbest Piyasa", type: "fiat" },
  { code: "GRA", shortLabel: "Altın", fullLabel: "Gram Altın", symbol: "🪙", sourceLabel: "Serbest Piyasa", type: "gold" },
  { code: "BTC", shortLabel: "BTC", fullLabel: "Bitcoin", symbol: "₿", sourceLabel: "Binance · 24s", type: "crypto" },
  { code: "ETH", shortLabel: "ETH", fullLabel: "Ethereum", symbol: "Ξ", sourceLabel: "Binance · 24s", type: "crypto" },
  { code: "XU100", shortLabel: "BIST", fullLabel: "BIST 100", symbol: "📈", sourceLabel: "BIST · Günlük", type: "stock" },
];

export const MARKET_RATES_CACHE_KEY = "ack-deck.market-rates.v1";
export const MARKET_RATES_TTL_MS = 3 * 60 * 1000;
const MARKET_RATES_FETCH_TIMEOUT_MS = 8000;
const DEFAULT_WORKER_URL = "https://ack-deck-phone.ack-deck-cloud.workers.dev";

const trNum = (v: number) => v.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatMarketRateCompact(def: MarketRateDef, rate?: MarketRate): string {
  if (!rate) return "—";
  if (def.type === "crypto") return `$${Math.round(rate.selling).toLocaleString("en-US")}`;
  if (def.type === "stock") return `${Math.round(rate.selling).toLocaleString("tr-TR")} P`;
  return `${trNum(rate.selling)} ₺`;
}

export function formatMarketRateDetail(def: MarketRateDef, rate?: MarketRate): string {
  if (!rate) return "Alınamadı";
  if (def.type === "crypto") return `$${rate.selling.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (def.type === "stock") return `${trNum(rate.selling)} P`;
  return `${trNum(rate.buying)} / ${trNum(rate.selling)} ₺`;
}

type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

function getStorage(): StorageLike | null {
  try {
    const g = globalThis as unknown as { localStorage?: StorageLike; window?: { localStorage?: StorageLike } };
    return g.window?.localStorage ?? g.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadMarketRatesCache(): MarketRatesPayload | null {
  try {
    const raw = getStorage()?.getItem(MARKET_RATES_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MarketRatesPayload>;
    if (!parsed || typeof parsed.updatedAt !== "number" || !Array.isArray(parsed.rates)) return null;
    return { date: typeof parsed.date === "string" ? parsed.date : "", updatedAt: parsed.updatedAt, rates: parsed.rates };
  } catch {
    return null;
  }
}

export function saveMarketRatesCache(payload: MarketRatesPayload): void {
  try {
    getStorage()?.setItem(MARKET_RATES_CACHE_KEY, JSON.stringify(payload));
  } catch {}
}

export function isMarketRatesFresh(payload: MarketRatesPayload | null, now = Date.now()): boolean {
  if (!payload || payload.rates.length < 5) return false;
  if (!payload.rates.some(r => typeof r.changePercent === "number" && Number.isFinite(r.changePercent))) return false;
  return now - payload.updatedAt < MARKET_RATES_TTL_MS;
}

function resolveRatesBaseUrl(workerUrl?: string): string {
  const clean = workerUrl?.trim().replace(/\/+$/, "");
  if (clean) return clean;
  try {
    const g = globalThis as unknown as { location?: { origin?: string; protocol?: string } };
    if (g.location?.protocol?.startsWith("http") && !g.location.origin?.includes("localhost") && !g.location.origin?.includes("127.0.0.1")) {
      return g.location.origin!;
    }
  } catch {}
  return DEFAULT_WORKER_URL;
}

export async function fetchMarketRates(options?: { workerUrl?: string; force?: boolean }): Promise<MarketRatesPayload> {
  const cached = loadMarketRatesCache();
  if (!options?.force && isMarketRatesFresh(cached)) return cached!;
  const base = resolveRatesBaseUrl(options?.workerUrl);
  const signal =
    typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
      ? AbortSignal.timeout(MARKET_RATES_FETCH_TIMEOUT_MS)
      : undefined;
  let res: Response;
  try {
    res = await fetch(`${base}/api/rates${options?.force ? "?force=1" : ""}`, {
      cache: "no-store",
      ...(signal ? { signal } : {}),
    });
  } catch (err) {
    if (cached) return cached;
    throw err;
  }
  if (!res.ok) {
    if (cached) return cached;
    throw new Error(`Piyasa kurları alınamadı (${res.status}).`);
  }
  const json = (await res.json()) as Partial<MarketRatesPayload>;
  const payload: MarketRatesPayload = {
    date: typeof json.date === "string" ? json.date : "",
    updatedAt: typeof json.updatedAt === "number" ? json.updatedAt : Date.now(),
    rates: Array.isArray(json.rates) ? json.rates : [],
  };
  if (payload.rates.length > 0) saveMarketRatesCache(payload);
  return payload;
}

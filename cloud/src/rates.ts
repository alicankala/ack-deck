import type { MarketRate, MarketRateCode, MarketRatesPayload } from "../../shared/marketRates";

const RATES_KV_KEY = "rates:cache";
const SPARKLINES_KV_KEY = "rates:sparklines";
const RATES_KV_TTL_MS = 3 * 60 * 1000;
const RATES_PARTIAL_TTL_MS = 3 * 60 * 1000;
const SPARKLINES_KV_TTL_MS = 30 * 60 * 1000;
const RATES_STALE_MERGE_MS = 2 * 60 * 60 * 1000;
const EXPECTED_CODES: MarketRateCode[] = ["USD", "EUR", "GBP", "GRA", "BTC", "ETH", "XU100"];
const TROY_OUNCE_GRAMS = 31.1034768;

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function buildTryGoldSparkline(
  onsSeries?: number[],
  usdSeries?: number[],
  fallbackUsdRate?: number | null,
): number[] {
  if (!Array.isArray(onsSeries) || onsSeries.length < 2) return [];
  if (Array.isArray(usdSeries) && usdSeries.length >= 2) {
    const len = Math.min(onsSeries.length, usdSeries.length);
    const onsSlice = onsSeries.slice(-len);
    const usdSlice = usdSeries.slice(-len);
    return onsSlice.map((ons, i) => round2((ons * usdSlice[i]) / TROY_OUNCE_GRAMS));
  }
  if (typeof fallbackUsdRate === "number" && Number.isFinite(fallbackUsdRate) && fallbackUsdRate > 0) {
    return onsSeries.map(ons => round2((ons * fallbackUsdRate) / TROY_OUNCE_GRAMS));
  }
  return onsSeries;
}

function parseNum(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const clean = v.trim().replace("%", "").replace(/\s+/g, "").replace(",", ".");
    if (!clean) return null;
    const n = Number(clean);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function parseChange(v: unknown): number | null {
  const n = parseNum(v);
  if (n === null || Math.abs(n) >= 500) return null;
  return Math.round(n * 100) / 100;
}

export function formatIstanbulDateTime(now: number): string {
  try {
    const parts = new Intl.DateTimeFormat("tr-TR", {
      timeZone: "Europe/Istanbul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date(now));
    const get = (t: string) => parts.find(p => p.type === t)?.value;
    const d = get("day");
    const m = get("month");
    const y = get("year");
    const h = get("hour");
    const min = get("minute");
    if (d && m && y && h && min) {
      return `${d}.${m}.${y} · ${h === "24" ? "00" : h}:${min}`;
    }
  } catch {}
  return new Date(now).toLocaleDateString("tr-TR");
}

export function formatTruncgilDate(raw: unknown, now = Date.now()): string {
  if (typeof raw === "string") {
    const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})/);
    if (m) return `${m[3]}.${m[2]}.${m[1]} · ${m[4]}:${m[5]}`;
  }
  return formatIstanbulDateTime(now);
}

type TruncgilResult = {
  updateDate: string;
  fiat: MarketRate[];
  gra: MarketRate | null;
  xu100: MarketRate | null;
};

async function fetchTruncgil(now: number): Promise<TruncgilResult> {
  const empty: TruncgilResult = { updateDate: "", fiat: [], gra: null, xu100: null };
  const res = await fetch("https://finans.truncgil.com/v4/today.json", {
    headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) return empty;
  const json = (await res.json()) as Record<string, unknown>;

  const readRate = (code: MarketRateCode): MarketRate | null => {
    const row = json?.[code] as Record<string, unknown> | undefined;
    if (!row || typeof row !== "object") return null;
    const selling = parseNum(row.Selling);
    const buying = parseNum(row.Buying) ?? selling;
    if (!selling || !buying || selling <= 0 || buying <= 0) return null;
    return { code, buying, selling, changePercent: parseChange(row.Change), sparkline: [] };
  };

  const fiat: MarketRate[] = [];
  for (const code of ["USD", "EUR", "GBP"] as const) {
    const item = readRate(code);
    if (item) fiat.push(item);
  }

  return {
    updateDate: formatTruncgilDate(json?.Update_Date, now),
    fiat,
    gra: readRate("GRA"),
    xu100: readRate("XU100"),
  };
}

type YahooChart = { price: number | null; changePercent: number | null; sparkline: number[] };
type SparklinesCache = { updatedAt: number; charts: Partial<Record<MarketRateCode, YahooChart>> };

async function fetchYahooChart(symbol: string): Promise<YahooChart> {
  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1h&range=5d`,
      {
        headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
        signal: AbortSignal.timeout(6000),
      },
    );
    if (!res.ok) return { price: null, changePercent: null, sparkline: [] };
    const json = (await res.json()) as {
      chart?: {
        result?: Array<{
          meta?: { regularMarketPrice?: number; chartPreviousClose?: number };
          indicators?: { quote?: Array<{ close?: Array<number | null> }> };
        }>;
      };
    };
    const result = json.chart?.result?.[0];
    if (!result) return { price: null, changePercent: null, sparkline: [] };
    const rawCloses = result.indicators?.quote?.[0]?.close ?? [];
    let closes = rawCloses.filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0);
    if (closes.length > 24) closes = closes.slice(-24);
    const price = parseNum(result.meta?.regularMarketPrice) ?? (closes.length > 0 ? closes[closes.length - 1] : null);
    const base = closes.length >= 2 ? closes[0] : parseNum(result.meta?.chartPreviousClose);
    const changePercent =
      price && base && base > 0 ? parseChange(((price - base) / base) * 100) : null;
    return { price, changePercent, sparkline: closes };
  } catch {
    return { price: null, changePercent: null, sparkline: [] };
  }
}

async function fetchYahooSparklines(): Promise<Partial<Record<MarketRateCode, YahooChart>>> {
  const [usdY, eurY, gbpY, graY, xuY] = await Promise.allSettled([
    fetchYahooChart("USDTRY=X"),
    fetchYahooChart("EURTRY=X"),
    fetchYahooChart("GBPTRY=X"),
    fetchYahooChart("GC=F"),
    fetchYahooChart("XU100.IS"),
  ]);
  return {
    USD: usdY.status === "fulfilled" ? usdY.value : undefined,
    EUR: eurY.status === "fulfilled" ? eurY.value : undefined,
    GBP: gbpY.status === "fulfilled" ? gbpY.value : undefined,
    GRA: graY.status === "fulfilled" ? graY.value : undefined,
    XU100: xuY.status === "fulfilled" ? xuY.value : undefined,
  };
}

async function fetchBinanceSparkline(symbol: string): Promise<number[]> {
  try {
    const res = await fetch(
      `https://data-api.binance.vision/api/v3/klines?symbol=${symbol}&interval=1h&limit=24`,
      { signal: AbortSignal.timeout(5000) },
    );
    if (!res.ok) return [];
    const rows = (await res.json()) as unknown[][];
    return rows
      .map(row => parseNum(row?.[4]))
      .filter((v): v is number => v !== null && v > 0);
  } catch {
    return [];
  }
}

async function fetchCrypto(): Promise<MarketRate[]> {
  // 1. Binance public market data host (works reliably from Cloudflare Workers without US/EU geo-block)
  try {
    const [tickerRes, btcSpark, ethSpark] = await Promise.all([
      fetch("https://data-api.binance.vision/api/v3/ticker/24hr?symbols=%5B%22BTCUSDT%22,%22ETHUSDT%22%5D", {
        signal: AbortSignal.timeout(6000),
      }),
      fetchBinanceSparkline("BTCUSDT"),
      fetchBinanceSparkline("ETHUSDT"),
    ]);
    if (tickerRes.ok) {
      const items = (await tickerRes.json()) as Array<{ symbol?: string; lastPrice?: string; priceChangePercent?: string }>;
      const out: MarketRate[] = [];
      for (const item of items) {
        const price = parseNum(item.lastPrice);
        if (!price || price <= 0) continue;
        const chg = parseChange(item.priceChangePercent);
        if (item.symbol === "BTCUSDT") out.push({ code: "BTC", buying: price, selling: price, changePercent: chg, sparkline: btcSpark });
        if (item.symbol === "ETHUSDT") out.push({ code: "ETH", buying: price, selling: price, changePercent: chg, sparkline: ethSpark });
      }
      if (out.length > 0) return out;
    }
  } catch {}

  // 2. Kraken public ticker fallback
  try {
    const res = await fetch("https://api.kraken.com/0/public/Ticker?pair=XBTUSD,ETHUSD", {
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        result?: Record<string, { c?: string[]; o?: string }>;
      };
      const out: MarketRate[] = [];
      const readKraken = (keys: string[], code: "BTC" | "ETH") => {
        for (const k of keys) {
          const row = json.result?.[k];
          const price = parseNum(row?.c?.[0]);
          if (!price || price <= 0) continue;
          const open = parseNum(row?.o);
          const chg = open && open > 0 ? parseChange(((price - open) / open) * 100) : null;
          out.push({ code, buying: price, selling: price, changePercent: chg, sparkline: [] });
          return;
        }
      };
      readKraken(["XXBTZUSD", "XBTUSD"], "BTC");
      readKraken(["XETHZUSD", "ETHUSD"], "ETH");
      if (out.length > 0) return out;
    }
  } catch {}

  // 3. CoinGecko fallback
  try {
    const res = await fetch(
      "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum&vs_currencies=usd&include_24hr_change=true",
      { signal: AbortSignal.timeout(5000) },
    );
    if (res.ok) {
      const json = (await res.json()) as {
        bitcoin?: { usd?: number; usd_24h_change?: number };
        ethereum?: { usd?: number; usd_24h_change?: number };
      };
      const out: MarketRate[] = [];
      const btc = parseNum(json.bitcoin?.usd);
      if (btc && btc > 0) out.push({ code: "BTC", buying: btc, selling: btc, changePercent: parseChange(json.bitcoin?.usd_24h_change), sparkline: [] });
      const eth = parseNum(json.ethereum?.usd);
      if (eth && eth > 0) out.push({ code: "ETH", buying: eth, selling: eth, changePercent: parseChange(json.ethereum?.usd_24h_change), sparkline: [] });
      return out;
    }
  } catch {}

  return [];
}

function isCompletePayload(payload: MarketRatesPayload | null): boolean {
  if (!payload || !Array.isArray(payload.rates) || payload.rates.length < EXPECTED_CODES.length) return false;
  return payload.rates.every(r => typeof r.changePercent === "number" && Number.isFinite(r.changePercent));
}

function hasAnySparkline(charts?: Partial<Record<MarketRateCode, YahooChart>>): boolean {
  if (!charts) return false;
  return Object.values(charts).some(c => Array.isArray(c?.sparkline) && c.sparkline.length >= 2);
}

export async function getRatesWithCache(
  kv: { get(key: string, type: "json"): Promise<unknown>; put(key: string, val: string, opts?: { expirationTtl?: number }): Promise<void> },
  force = false,
  now = Date.now(),
): Promise<MarketRatesPayload & { cached?: boolean }> {
  const [cached, sparkCached] = (await Promise.all([
    kv.get(RATES_KV_KEY, "json").catch(() => null),
    kv.get(SPARKLINES_KV_KEY, "json").catch(() => null),
  ])) as [MarketRatesPayload | null, SparklinesCache | null];

  const cacheTtl = isCompletePayload(cached) ? RATES_KV_TTL_MS : RATES_PARTIAL_TTL_MS;
  if (!force && cached && Array.isArray(cached.rates) && cached.rates.length > 0 && now - cached.updatedAt < cacheTtl) {
    return { ...cached, cached: true };
  }

  const sparkFresh =
    !force &&
    sparkCached &&
    typeof sparkCached.updatedAt === "number" &&
    now - sparkCached.updatedAt < SPARKLINES_KV_TTL_MS &&
    hasAnySparkline(sparkCached.charts);

  const [truncgilRes, cryptoRes, yahooRes] = await Promise.allSettled([
    fetchTruncgil(now),
    fetchCrypto(),
    sparkFresh ? Promise.resolve(sparkCached!.charts) : fetchYahooSparklines(),
  ]);

  const truncgil = truncgilRes.status === "fulfilled" ? truncgilRes.value : null;
  const crypto = cryptoRes.status === "fulfilled" ? cryptoRes.value : [];
  const fetchedYahoo = yahooRes.status === "fulfilled" ? yahooRes.value : undefined;
  const yahooByCode: Partial<Record<MarketRateCode, YahooChart>> =
    hasAnySparkline(fetchedYahoo) ? fetchedYahoo! : (sparkCached?.charts ?? {});

  if (!sparkFresh && hasAnySparkline(fetchedYahoo)) {
    const nextSpark: SparklinesCache = { updatedAt: now, charts: fetchedYahoo! };
    await kv.put(SPARKLINES_KV_KEY, JSON.stringify(nextSpark), { expirationTtl: 7200 }).catch(() => {});
  }

  const byCode = new Map<MarketRateCode, MarketRate>();

  // Fiat (Truncgil Serbest Piyasa -> Yahoo Finance fallback)
  const truncgilFiatByCode = new Map((truncgil?.fiat ?? []).map(r => [r.code, r]));
  for (const code of ["USD", "EUR", "GBP"] as const) {
    const r = truncgilFiatByCode.get(code);
    const y = yahooByCode[code];
    if (r) {
      byCode.set(code, {
        ...r,
        changePercent: r.changePercent ?? y?.changePercent ?? null,
        sparkline: y?.sparkline ?? [],
      });
    } else if (y?.price && y.price > 0) {
      const price = round2(y.price);
      byCode.set(code, {
        code,
        buying: price,
        selling: price,
        changePercent: y.changePercent ?? null,
        sparkline: y.sparkline ?? [],
      });
    }
  }

  // Gram Altın (Truncgil Serbest Piyasa -> Yahoo GC=F * USDTRY / 31.1035 fallback; TL bazlı sparkline)
  const usdRefPrice = byCode.get("USD")?.selling ?? yahooByCode.USD?.price ?? null;
  const graSparkline = buildTryGoldSparkline(
    yahooByCode.GRA?.sparkline,
    yahooByCode.USD?.sparkline,
    usdRefPrice,
  );
  if (truncgil?.gra) {
    const graFallbackChange =
      graSparkline.length >= 2
        ? parseChange(((graSparkline[graSparkline.length - 1] - graSparkline[0]) / graSparkline[0]) * 100)
        : yahooByCode.GRA?.changePercent ?? null;
    byCode.set("GRA", {
      ...truncgil.gra,
      changePercent: truncgil.gra.changePercent ?? graFallbackChange,
      sparkline: graSparkline,
    });
  } else if (yahooByCode.GRA?.price && yahooByCode.GRA.price > 0 && usdRefPrice && usdRefPrice > 0) {
    const gramTry = round2((yahooByCode.GRA.price * usdRefPrice) / TROY_OUNCE_GRAMS);
    const graChange =
      graSparkline.length >= 2
        ? parseChange(((gramTry - graSparkline[0]) / graSparkline[0]) * 100)
        : yahooByCode.GRA.changePercent ?? null;
    byCode.set("GRA", {
      code: "GRA",
      buying: gramTry,
      selling: gramTry,
      changePercent: graChange,
      sparkline: graSparkline,
    });
  }

  // Crypto (Binance Vision -> Kraken -> CoinGecko)
  for (const c of crypto) byCode.set(c.code, c);

  // BIST 100 (Truncgil -> Yahoo XU100.IS fallback)
  if (truncgil?.xu100) {
    byCode.set("XU100", {
      ...truncgil.xu100,
      changePercent: truncgil.xu100.changePercent ?? yahooByCode.XU100?.changePercent ?? null,
      sparkline: yahooByCode.XU100?.sparkline ?? [],
    });
  } else if (yahooByCode.XU100?.price && yahooByCode.XU100.price > 0) {
    const xuPrice = round2(yahooByCode.XU100.price);
    byCode.set("XU100", {
      code: "XU100",
      buying: xuPrice,
      selling: xuPrice,
      changePercent: yahooByCode.XU100.changePercent ?? null,
      sparkline: yahooByCode.XU100.sparkline ?? [],
    });
  }

  // Merge missing codes or missing changePercent/sparkline from recent cache so temporary upstream blips never drop symbols
  if (cached && Array.isArray(cached.rates) && now - cached.updatedAt < RATES_STALE_MERGE_MS) {
    for (const prev of cached.rates) {
      const cur = byCode.get(prev.code);
      if (!cur) {
        byCode.set(prev.code, prev);
      } else {
        if ((cur.changePercent === null || cur.changePercent === undefined) && typeof prev.changePercent === "number") {
          cur.changePercent = prev.changePercent;
        }
        if ((!cur.sparkline || cur.sparkline.length === 0) && prev.sparkline && prev.sparkline.length > 0) {
          cur.sparkline = prev.sparkline;
        }
      }
    }
  }

  const rates = EXPECTED_CODES.map(code => byCode.get(code)).filter((r): r is MarketRate => Boolean(r));

  if (rates.length > 0) {
    const date = truncgil?.updateDate || formatIstanbulDateTime(now);
    const payload: MarketRatesPayload = { date, updatedAt: now, rates };
    await kv.put(RATES_KV_KEY, JSON.stringify(payload), { expirationTtl: 86400 }).catch(() => {});
    return { ...payload, cached: false };
  }

  if (cached && Array.isArray(cached.rates)) {
    return { ...cached, cached: true };
  }
  return { date: "", updatedAt: now, rates: [], cached: false };
}

import type { MarketRate, MarketRateCode, MarketRatesPayload } from "../../shared/marketRates";

const RATES_KV_KEY = "rates:cache";
const RATES_KV_TTL_MS = 15 * 60 * 1000;
const RATES_PARTIAL_TTL_MS = 2 * 60 * 1000;
const RATES_STALE_MERGE_MS = 2 * 60 * 60 * 1000;
const TROY_OZ_TO_GRAM = 31.1034768;
const EXPECTED_CODES: MarketRateCode[] = ["USD", "EUR", "GBP", "GRA", "BTC", "ETH", "XU100"];

function parseNum(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const clean = v.trim().replace("%", "").replace(/\s+/g, "").replace(",", ".");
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

export function parseTcmbXml(xml: string): { date: string; rates: MarketRate[] } {
  const dateMatch = xml.match(/Tarih="([^"]+)"/i);
  const date = dateMatch ? dateMatch[1].trim() : "";
  const rates: MarketRate[] = [];
  for (const code of ["USD", "EUR", "GBP"] as const) {
    const blockRe = new RegExp(`<Currency[^>]*Kod="${code}"[^>]*>([\\s\\S]*?)<\\/Currency>`, "i");
    const block = xml.match(blockRe)?.[1];
    if (!block) continue;
    const buying = parseNum(block.match(/<ForexBuying>([^<]+)<\/ForexBuying>/i)?.[1]);
    const selling = parseNum(block.match(/<ForexSelling>([^<]+)<\/ForexSelling>/i)?.[1]);
    if (buying && selling && buying > 0 && selling > 0) {
      rates.push({ code, buying, selling, changePercent: null, sparkline: [] });
    }
  }
  return { date, rates };
}

async function fetchTcmb(): Promise<{ date: string; rates: MarketRate[] } | null> {
  const res = await fetch("https://www.tcmb.gov.tr/kurlar/today.xml", {
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) return null;
  return parseTcmbXml(await res.text());
}

async function fetchTruncgil(): Promise<{
  gra: MarketRate | null;
  xu100: MarketRate | null;
  fiatChanges: Partial<Record<MarketRateCode, number>>;
  fiatFallback: MarketRate[];
}> {
  const empty = { gra: null, xu100: null, fiatChanges: {} as Partial<Record<MarketRateCode, number>>, fiatFallback: [] as MarketRate[] };
  const res = await fetch("https://finans.truncgil.com/v4/today.json", {
    headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) return empty;
  const json = (await res.json()) as Record<string, Record<string, unknown>>;

  const readRate = (code: MarketRateCode): MarketRate | null => {
    const row = json?.[code];
    if (!row) return null;
    const selling = parseNum(row.Selling);
    const buying = parseNum(row.Buying) ?? selling;
    if (!selling || !buying || selling <= 0 || buying <= 0) return null;
    return { code, buying, selling, changePercent: parseChange(row.Change), sparkline: [] };
  };

  const fiatChanges: Partial<Record<MarketRateCode, number>> = {};
  const fiatFallback: MarketRate[] = [];
  for (const code of ["USD", "EUR", "GBP"] as const) {
    const chg = parseChange(json?.[code]?.Change);
    if (chg !== null) fiatChanges[code] = chg;
    const fb = readRate(code);
    if (fb) fiatFallback.push(fb);
  }

  return {
    gra: readRate("GRA"),
    xu100: readRate("XU100"),
    fiatChanges,
    fiatFallback,
  };
}

type YahooChart = { price: number | null; changePercent: number | null; sparkline: number[] };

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

export async function getRatesWithCache(
  kv: { get(key: string, type: "json"): Promise<unknown>; put(key: string, val: string, opts?: { expirationTtl?: number }): Promise<void> },
  force = false,
  now = Date.now(),
): Promise<MarketRatesPayload & { cached?: boolean }> {
  const cached = (await kv.get(RATES_KV_KEY, "json").catch(() => null)) as MarketRatesPayload | null;
  const cacheTtl = isCompletePayload(cached) ? RATES_KV_TTL_MS : RATES_PARTIAL_TTL_MS;
  if (!force && cached && Array.isArray(cached.rates) && cached.rates.length > 0 && now - cached.updatedAt < cacheTtl) {
    return { ...cached, cached: true };
  }

  const [tcmbRes, truncgilRes, cryptoRes, usdY, eurY, gbpY, graY, xuY] = await Promise.allSettled([
    fetchTcmb(),
    fetchTruncgil(),
    fetchCrypto(),
    fetchYahooChart("USDTRY=X"),
    fetchYahooChart("EURTRY=X"),
    fetchYahooChart("GBPTRY=X"),
    fetchYahooChart("GC=F"),
    fetchYahooChart("XU100.IS"),
  ]);

  const tcmb = tcmbRes.status === "fulfilled" ? tcmbRes.value : null;
  const truncgil = truncgilRes.status === "fulfilled" ? truncgilRes.value : null;
  const crypto = cryptoRes.status === "fulfilled" ? cryptoRes.value : [];
  const yahooByCode: Partial<Record<MarketRateCode, YahooChart>> = {
    USD: usdY.status === "fulfilled" ? usdY.value : undefined,
    EUR: eurY.status === "fulfilled" ? eurY.value : undefined,
    GBP: gbpY.status === "fulfilled" ? gbpY.value : undefined,
    GRA: graY.status === "fulfilled" ? graY.value : undefined,
    XU100: xuY.status === "fulfilled" ? xuY.value : undefined,
  };

  const byCode = new Map<MarketRateCode, MarketRate>();

  // Fiat (TCMB -> Truncgil -> Yahoo)
  const baseFiat = tcmb && tcmb.rates.length > 0 ? tcmb.rates : (truncgil?.fiatFallback ?? []);
  for (const r of baseFiat) {
    const y = yahooByCode[r.code];
    const chg = truncgil?.fiatChanges[r.code] ?? r.changePercent ?? y?.changePercent ?? null;
    byCode.set(r.code, { ...r, changePercent: chg, sparkline: y?.sparkline ?? [] });
  }
  for (const code of ["USD", "EUR", "GBP"] as const) {
    if (!byCode.has(code)) {
      const y = yahooByCode[code];
      if (y?.price && y.price > 0) {
        byCode.set(code, { code, buying: y.price, selling: y.price, changePercent: y.changePercent, sparkline: y.sparkline });
      }
    }
  }

  // Gram Altın (Truncgil -> Yahoo GC=F * USDTRY / 31.1034768)
  if (truncgil?.gra) {
    byCode.set("GRA", {
      ...truncgil.gra,
      changePercent: truncgil.gra.changePercent ?? yahooByCode.GRA?.changePercent ?? null,
      sparkline: yahooByCode.GRA?.sparkline ?? [],
    });
  } else {
    const usdSelling = byCode.get("USD")?.selling ?? yahooByCode.USD?.price;
    const ozPrice = yahooByCode.GRA?.price;
    if (usdSelling && ozPrice && ozPrice > 0) {
      const gram = Math.round(((ozPrice / TROY_OZ_TO_GRAM) * usdSelling) * 100) / 100;
      byCode.set("GRA", {
        code: "GRA",
        buying: gram,
        selling: gram,
        changePercent: yahooByCode.GRA?.changePercent ?? null,
        sparkline: yahooByCode.GRA?.sparkline ?? [],
      });
    }
  }

  // Crypto (Binance Vision -> Kraken -> CoinGecko)
  for (const c of crypto) byCode.set(c.code, c);

  // BIST 100 (Truncgil -> Yahoo XU100.IS)
  if (truncgil?.xu100) {
    byCode.set("XU100", {
      ...truncgil.xu100,
      changePercent: truncgil.xu100.changePercent ?? yahooByCode.XU100?.changePercent ?? null,
      sparkline: yahooByCode.XU100?.sparkline ?? [],
    });
  } else if (yahooByCode.XU100?.price && yahooByCode.XU100.price > 0) {
    byCode.set("XU100", {
      code: "XU100",
      buying: yahooByCode.XU100.price,
      selling: yahooByCode.XU100.price,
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
    const date = tcmb?.date || new Date(now).toLocaleDateString("tr-TR");
    const payload: MarketRatesPayload = { date, updatedAt: now, rates };
    await kv.put(RATES_KV_KEY, JSON.stringify(payload), { expirationTtl: 86400 }).catch(() => {});
    return { ...payload, cached: false };
  }

  if (cached && Array.isArray(cached.rates)) {
    return { ...cached, cached: true };
  }
  return { date: "", updatedAt: now, rates: [], cached: false };
}

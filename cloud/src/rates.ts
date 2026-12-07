import type { MarketRate, MarketRateCode, MarketRatesPayload } from "../../shared/marketRates";

const RATES_KV_KEY = "rates:cache";
const RATES_KV_TTL_MS = 15 * 60 * 1000;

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
    signal: AbortSignal.timeout(5000),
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
    signal: AbortSignal.timeout(5000),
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

async function fetchCrypto(): Promise<MarketRate[]> {
  try {
    const res = await fetch("https://api.binance.com/api/v3/ticker/24hr?symbols=%5B%22BTCUSDT%22,%22ETHUSDT%22%5D", {
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const items = (await res.json()) as Array<{ symbol?: string; lastPrice?: string; priceChangePercent?: string }>;
      const out: MarketRate[] = [];
      for (const item of items) {
        const price = parseNum(item.lastPrice);
        if (!price || price <= 0) continue;
        const chg = parseChange(item.priceChangePercent);
        if (item.symbol === "BTCUSDT") out.push({ code: "BTC", buying: price, selling: price, changePercent: chg, sparkline: [] });
        if (item.symbol === "ETHUSDT") out.push({ code: "ETH", buying: price, selling: price, changePercent: chg, sparkline: [] });
      }
      if (out.length > 0) return out;
    }
  } catch {}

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

export async function getRatesWithCache(
  kv: { get(key: string, type: "json"): Promise<unknown>; put(key: string, val: string, opts?: { expirationTtl?: number }): Promise<void> },
  force = false,
  now = Date.now(),
): Promise<MarketRatesPayload & { cached?: boolean }> {
  const cached = (await kv.get(RATES_KV_KEY, "json").catch(() => null)) as MarketRatesPayload | null;
  if (!force && cached && Array.isArray(cached.rates) && cached.rates.length > 0 && now - cached.updatedAt < RATES_KV_TTL_MS) {
    return { ...cached, cached: true };
  }

  const [tcmbRes, truncgilRes, cryptoRes] = await Promise.allSettled([fetchTcmb(), fetchTruncgil(), fetchCrypto()]);
  const tcmb = tcmbRes.status === "fulfilled" ? tcmbRes.value : null;
  const truncgil = truncgilRes.status === "fulfilled" ? truncgilRes.value : null;
  const crypto = cryptoRes.status === "fulfilled" ? cryptoRes.value : [];

  const rates: MarketRate[] = [];
  const baseFiat = tcmb && tcmb.rates.length > 0 ? tcmb.rates : (truncgil?.fiatFallback ?? []);
  for (const r of baseFiat) {
    const chg = truncgil?.fiatChanges[r.code] ?? r.changePercent ?? null;
    rates.push({ ...r, changePercent: chg });
  }
  if (truncgil?.gra) rates.push(truncgil.gra);
  for (const c of crypto) rates.push(c);
  if (truncgil?.xu100) rates.push(truncgil.xu100);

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

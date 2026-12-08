import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = new URL("../", import.meta.url);

async function loadRatesModule() {
  const result = await build({
    entryPoints: [fileURLToPath(new URL("src/rates.ts", root))],
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "es2022",
  });
  return import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64"));
}

function createMemoryKv() {
  const map = new Map();
  return {
    async get(key, type) {
      const raw = map.get(key);
      if (raw === undefined) return null;
      return type === "json" ? JSON.parse(raw) : raw;
    },
    async put(key, val) {
      map.set(key, val);
    },
  };
}

test("formatTruncgilDate formats YYYY-MM-DD HH:mm:ss into DD.MM.YYYY · HH:mm", async () => {
  const { formatTruncgilDate } = await loadRatesModule();
  assert.equal(formatTruncgilDate("2026-12-08 13:33:02"), "08.12.2026 · 13:33");
});

test("getRatesWithCache uses Truncgil + Binance with 3m price cache, 30m Yahoo sparkline cache, and zero TCMB calls", async () => {
  const { getRatesWithCache } = await loadRatesModule();
  const kv = createMemoryKv();
  const fetchedUrls = [];
  const origFetch = globalThis.fetch;

  globalThis.fetch = async (input) => {
    const url = String(input);
    fetchedUrls.push(url);

    if (url.includes("truncgil.com")) {
      return new Response(
        JSON.stringify({
          Update_Date: "2026-12-08 13:45:00",
          USD: { Buying: 51.04, Selling: 51.05, Change: 0.08 },
          EUR: { Buying: 55.44, Selling: 55.45, Change: -0.07 },
          GBP: { Buying: 66.42, Selling: 66.43, Change: 0.12 },
          GRA: { Buying: 6208.55, Selling: 6209.52, Change: 0.14 },
          XU100: { Buying: "", Selling: 10638.8, Change: -0.5 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("binance.vision/api/v3/ticker/24hr")) {
      return new Response(
        JSON.stringify([
          { symbol: "BTCUSDT", lastPrice: "95000.50", priceChangePercent: "1.25" },
          { symbol: "ETHUSDT", lastPrice: "3200.10", priceChangePercent: "-0.45" },
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("binance.vision/api/v3/klines")) {
      return new Response(
        JSON.stringify([
          [0, "1", "2", "1", "100"],
          [0, "1", "2", "1", "105"],
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("finance.yahoo.com")) {
      return new Response(
        JSON.stringify({
          chart: {
            result: [{ meta: { regularMarketPrice: 51.05 }, indicators: { quote: [{ close: [50.8, 50.9, 51.05] }] } }],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  try {
    const t0 = Date.UTC(2026, 11, 8, 10, 45, 0);
    const first = await getRatesWithCache(kv, false, t0);
    assert.equal(first.cached, false);
    assert.equal(first.date, "08.12.2026 · 13:45");
    assert.equal(first.rates.length, 7);
    assert.equal(first.rates.find(r => r.code === "USD")?.selling, 51.05);
    assert.deepEqual(first.rates.find(r => r.code === "USD")?.sparkline, [50.8, 50.9, 51.05]);
    assert.equal(fetchedUrls.some(u => u.includes("tcmb.gov.tr")), false);
    assert.equal(fetchedUrls.filter(u => u.includes("finance.yahoo.com")).length, 5);

    // Within 3 minutes: full KV cache hit, zero upstream calls
    fetchedUrls.length = 0;
    const second = await getRatesWithCache(kv, false, t0 + 2 * 60 * 1000);
    assert.equal(second.cached, true);
    assert.equal(fetchedUrls.length, 0);

    // After 4 minutes: prices refresh (Truncgil + Binance), Yahoo sparklines reused from 30m cache
    fetchedUrls.length = 0;
    const third = await getRatesWithCache(kv, false, t0 + 4 * 60 * 1000);
    assert.equal(third.cached, false);
    assert.equal(fetchedUrls.some(u => u.includes("truncgil.com")), true);
    assert.equal(fetchedUrls.some(u => u.includes("binance.vision")), true);
    assert.equal(fetchedUrls.some(u => u.includes("finance.yahoo.com")), false);
    assert.deepEqual(third.rates.find(r => r.code === "USD")?.sparkline, [50.8, 50.9, 51.05]);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("buildTryGoldSparkline converts USD ounce series to TRY gram gold series", async () => {
  const { buildTryGoldSparkline } = await loadRatesModule();
  // 3110.34768 USD/oz * 40 TRY/USD / 31.1034768 = 4000 TRY/gram
  const result = buildTryGoldSparkline([3110.34768, 3110.34768], [40, 41]);
  assert.deepEqual(result, [4000, 4100]);
  assert.deepEqual(buildTryGoldSparkline([3110.34768]), []);
});

test("getRatesWithCache falls back to Yahoo prices when Truncgil is unavailable", async () => {
  const { getRatesWithCache } = await loadRatesModule();
  const kv = createMemoryKv();
  const origFetch = globalThis.fetch;

  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("truncgil.com")) {
      return new Response("upstream down", { status: 503 });
    }
    if (url.includes("binance.vision/api/v3/ticker/24hr")) {
      return new Response(
        JSON.stringify([
          { symbol: "BTCUSDT", lastPrice: "95000", priceChangePercent: "1.0" },
          { symbol: "ETHUSDT", lastPrice: "3200", priceChangePercent: "-0.5" },
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("binance.vision/api/v3/klines")) {
      return new Response(JSON.stringify([[0, "1", "2", "1", "100"], [0, "1", "2", "1", "102"]]), { status: 200 });
    }
    if (url.includes("USDTRY%3DX")) {
      return new Response(
        JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 40 }, indicators: { quote: [{ close: [39.5, 40] }] } }] } }),
        { status: 200 },
      );
    }
    if (url.includes("EURTRY%3DX")) {
      return new Response(
        JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 44 }, indicators: { quote: [{ close: [43.5, 44] }] } }] } }),
        { status: 200 },
      );
    }
    if (url.includes("GBPTRY%3DX")) {
      return new Response(
        JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 52 }, indicators: { quote: [{ close: [51.5, 52] }] } }] } }),
        { status: 200 },
      );
    }
    if (url.includes("GC%3DF")) {
      return new Response(
        JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 3110.34768 }, indicators: { quote: [{ close: [3110.34768, 3110.34768] }] } }] } }),
        { status: 200 },
      );
    }
    if (url.includes("XU100.IS")) {
      return new Response(
        JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 10500 }, indicators: { quote: [{ close: [10400, 10500] }] } }] } }),
        { status: 200 },
      );
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  try {
    const res = await getRatesWithCache(kv, false, Date.UTC(2026, 11, 8, 12, 0, 0));
    assert.equal(res.rates.length, 7);
    assert.equal(res.rates.find(r => r.code === "USD")?.selling, 40);
    assert.equal(res.rates.find(r => r.code === "EUR")?.selling, 44);
    assert.equal(res.rates.find(r => r.code === "GBP")?.selling, 52);
    assert.equal(res.rates.find(r => r.code === "GRA")?.selling, 4000);
    assert.deepEqual(res.rates.find(r => r.code === "GRA")?.sparkline, [3950, 4000]);
    assert.equal(res.rates.find(r => r.code === "XU100")?.selling, 10500);
  } finally {
    globalThis.fetch = origFetch;
  }
});

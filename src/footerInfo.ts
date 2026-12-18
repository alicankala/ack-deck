import { emitAppEvent } from "./events";
import { invoke } from "@tauri-apps/api/core";
import {
  MARKET_RATES_TTL_MS,
  fetchMarketRates,
  isMarketRatesFresh,
  loadMarketRatesCache,
  type MarketRate,
  type MarketRatesPayload,
} from "../shared/marketRates";
const KEY = "ack-deck.weather-city.v1";
export const FOOTER_REFRESH_MS = 15 * 60 * 1000;
export const RATES_REFRESH_MS = MARKET_RATES_TTL_MS;
export { isMarketRatesFresh, loadMarketRatesCache };
export type HourlyForecast = { time: string; temperature: number; code: number; precipProb?: number | null };
export type Weather = {
  city: string;
  temperature: number;
  code: number;
  apparentTemperature?: number;
  humidity?: number;
  windSpeed?: number;
  tempMax?: number;
  tempMin?: number;
  hourly?: HourlyForecast[];
};
export type RateItem = MarketRate;
export type Rates = MarketRatesPayload;

const RATE_HISTORY_KEY = "ack-deck.rate-history.v1";
export type RateHistoryMap = Record<string, { at: number; value: number }[]>;

export function loadRateHistory(): RateHistoryMap {
  try {
    const raw = window.localStorage.getItem(RATE_HISTORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as RateHistoryMap) : {};
  } catch {
    return {};
  }
}

export function recordRateHistory(rates: Rates): RateHistoryMap {
  const history = loadRateHistory();
  const now = Date.now();
  let changed = false;
  for (const r of rates.rates) {
    if (!Number.isFinite(r.selling) || r.selling <= 0) continue;
    const list = Array.isArray(history[r.code]) ? [...history[r.code]] : [];
    const last = list[list.length - 1];
    if (!last || Math.abs(last.value - r.selling) > 1e-6 || now - last.at >= 25 * 60 * 1000) {
      list.push({ at: now, value: r.selling });
      history[r.code] = list.slice(-20);
      changed = true;
    }
  }
  if (changed) {
    try {
      window.localStorage.setItem(RATE_HISTORY_KEY, JSON.stringify(history));
    } catch {}
  }
  return history;
}
export function loadWeatherCity(): string {
  try { const raw = window.localStorage.getItem(KEY); if (raw === null) return "Ankara"; const value = JSON.parse(raw); return validCity(value) ? value.trim() : "Ankara"; } catch { return "Ankara"; }
}
function validCity(value: unknown): value is string { return typeof value === "string" && !!value.trim() && [...value.trim()].length <= 80 && !/[\u0000-\u001f\u007f]/.test(value); }
export function saveWeatherCity(city: string): boolean {
  if (!validCity(city)) return false;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw !== null && !validCity(JSON.parse(raw))) return false;
    window.localStorage.setItem(KEY, JSON.stringify(city.trim()));
    emitAppEvent("ack-weather-city-changed"); return true;
  } catch { return false; }
}
export const fetchWeather = (city: string) => invoke<Weather>("footer_weather", { city });
export const fetchRates = (options?: { force?: boolean }): Promise<Rates> => fetchMarketRates(options);
export function weatherDescription(code: number): string {
  if (code === 0) return "Açık";
  if (code === 1) return "Az bulutlu";
  if (code === 2) return "Parçalı bulutlu";
  if (code === 3) return "Bulutlu";
  if ([45, 48].includes(code)) return "Sisli";
  if (code >= 51 && code <= 57) return "Çiseleme";
  if (code >= 61 && code <= 67) return "Yağmurlu";
  if (code >= 71 && code <= 77) return "Karlı";
  if (code >= 80 && code <= 82) return "Sağanak";
  if ([85, 86].includes(code)) return "Kar sağanağı";
  if ([95, 96, 99].includes(code)) return "Gök gürültülü";
  return "Durum alınamadı";
}
export function weatherSymbol(code: number): string {
  if (code === 0) return "☀️";
  if (code === 1) return "🌤️";
  if (code === 2) return "⛅";
  if (code === 3) return "☁️";
  if ([45, 48].includes(code)) return "🌫️";
  if (code >= 51 && code <= 57) return "🌦️";
  if (code >= 61 && code <= 67) return "🌧️";
  if (code >= 71 && code <= 77) return "🌨️";
  if (code >= 80 && code <= 82) return "🌧️";
  if ([85, 86].includes(code)) return "❄️";
  if ([95, 96, 99].includes(code)) return "⛈️";
  return "🌡️";
}

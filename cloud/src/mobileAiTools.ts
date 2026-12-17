import {
  type AiRecords,
  type AiToolEnv,
  type LiveInfoKind,
} from "../../shared/aiReadTools";
import { findMenuForDate, type DormMenuRecord } from "../../shared/dormMenu";
import { formatIstanbulNow } from "../../shared/dailyBriefing";
import { formatMatchChannels, formatMatchWhen, upcomingMatches, type MatchesPayload } from "../../shared/matches";
import type { StandingsPayload } from "../../shared/matchDetails";
import { lookupTurkeyCity } from "../../shared/prayerTimes";
import { weatherDescription } from "../../shared/weather";
import { getMatchesWithCache } from "./matches";
import { getRatesWithCache } from "./rates";
import type { Env } from "./types";

function safeParse<T>(raw: string | null | undefined): T | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as T) : null;
  } catch {
    return null;
  }
}

async function queryRows<T>(env: Env, sql: string): Promise<T[]> {
  try {
    const res = await env.DB.prepare(sql).all<{ id: string; data: string }>();
    const out: T[] = [];
    for (const row of res.results ?? []) {
      const parsed = safeParse<Record<string, unknown>>(row.data);
      if (parsed) out.push({ ...parsed, id: row.id } as T);
    }
    return out;
  } catch {
    return [];
  }
}

async function loadPrayerConfig(env: Env): Promise<AiToolEnv["prayerConfig"]> {
  try {
    const row = await env.DB.prepare("SELECT prayer_config FROM desktop_state WHERE id=1").first<{
      prayer_config?: string | null;
    }>();
    const parsed = safeParse<{ city?: string; latitude?: number; longitude?: number }>(row?.prayer_config);
    if (
      parsed &&
      typeof parsed.city === "string" &&
      typeof parsed.latitude === "number" &&
      typeof parsed.longitude === "number"
    ) {
      return { city: parsed.city, latitude: parsed.latitude, longitude: parsed.longitude };
    }
  } catch {}
  const fallback = lookupTurkeyCity("Karabük");
  return fallback ? { city: fallback.city, latitude: fallback.lat, longitude: fallback.lng } : null;
}

async function fetchLiveWeather(
  prayerConfig: AiToolEnv["prayerConfig"],
  fetcher: typeof fetch,
): Promise<unknown> {
  const city = prayerConfig?.city ?? "Karabük";
  const lat = prayerConfig?.latitude ?? 41.20488;
  const lng = prayerConfig?.longitude ?? 32.62768;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto`;
  const res = await fetcher(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error("weather failed");
  const data = (await res.json()) as {
    current?: {
      temperature_2m?: number;
      apparent_temperature?: number;
      relative_humidity_2m?: number;
      weather_code?: number;
    };
    daily?: { temperature_2m_max?: number[]; temperature_2m_min?: number[] };
  };
  const c = data.current;
  if (!c) throw new Error("weather empty");
  const code = Number(c.weather_code ?? 0);
  return {
    city,
    temperatureC: Math.round(Number(c.temperature_2m) * 10) / 10,
    description: weatherDescription(code),
    apparentC: c.apparent_temperature !== undefined ? Math.round(Number(c.apparent_temperature) * 10) / 10 : null,
    humidity: c.relative_humidity_2m !== undefined ? Math.round(Number(c.relative_humidity_2m)) : null,
    maxC: Array.isArray(data.daily?.temperature_2m_max) ? Math.round(Number(data.daily!.temperature_2m_max[0])) : null,
    minC: Array.isArray(data.daily?.temperature_2m_min) ? Math.round(Number(data.daily!.temperature_2m_min[0])) : null,
  };
}

export async function createCloudToolEnv(
  env: Env,
  nowMs = Date.now(),
  fetcher: typeof fetch = fetch,
): Promise<AiToolEnv> {
  const now = new Date(nowMs);
  const today = formatIstanbulNow(nowMs).date;
  const prayerConfig = await loadPrayerConfig(env);
  const cache = new Map<keyof AiRecords, Promise<AiRecords[keyof AiRecords]>>();

  const loadKey = <K extends keyof AiRecords>(key: K): Promise<AiRecords[K]> => {
    const existing = cache.get(key);
    if (existing) return existing as Promise<AiRecords[K]>;
    const promise = (async () => {
      switch (key) {
        case "tasks":
          return queryRows(env, "SELECT id, data FROM records WHERE kind='tasks' AND deleted=0 ORDER BY updated_at DESC LIMIT 200");
        case "notes":
          return queryRows(env, "SELECT id, data FROM records WHERE kind='notes' AND deleted=0 ORDER BY updated_at DESC LIMIT 80");
        case "projects":
          return queryRows(env, "SELECT id, data FROM projects WHERE deleted=0 LIMIT 50");
        case "media":
          return queryRows(env, "SELECT id, data FROM media_items WHERE deleted=0 ORDER BY updated_at DESC LIMIT 500");
        case "subscriptions":
          return queryRows(env, "SELECT id, data FROM subscriptions WHERE deleted=0 LIMIT 60");
        case "studyprograms":
          return queryRows(env, "SELECT id, data FROM study_programs WHERE deleted=0 LIMIT 20");
        case "attendance":
          return queryRows(env, "SELECT id, data FROM study_attendance WHERE deleted=0 ORDER BY id DESC LIMIT 60");
        case "prayer":
          return queryRows(env, "SELECT id, data FROM prayer_logs WHERE deleted=0 ORDER BY id DESC LIMIT 30");
        case "pomodoro":
          return queryRows(env, "SELECT id, data FROM pomodoro_logs WHERE deleted=0 ORDER BY id DESC LIMIT 60");
        case "scratches":
          return queryRows(env, "SELECT id, data FROM scratches WHERE deleted=0 ORDER BY updated_at DESC LIMIT 100");
      }
    })();
    cache.set(key, promise as Promise<AiRecords[keyof AiRecords]>);
    return promise as Promise<AiRecords[K]>;
  };

  const live = async (kind: LiveInfoKind): Promise<unknown> => {
    if (kind === "weather") {
      return fetchLiveWeather(prayerConfig, fetcher);
    }
    if (kind === "rates") {
      const payload = await getRatesWithCache(env.ATTACHMENTS, false, nowMs);
      return {
        date: payload.date,
        rates: payload.rates.map((r) => ({
          code: r.code,
          buying: r.buying,
          selling: r.selling,
          changePercent: r.changePercent ?? null,
        })),
      };
    }
    if (kind === "matches") {
      const cached = (await env.ATTACHMENTS.get("matches:cache", "json").catch(() => null)) as MatchesPayload | null;
      const data =
        cached && Array.isArray(cached.matches)
          ? cached
          : await getMatchesWithCache(env.ATTACHMENTS, false, nowMs).catch(() => null);
      return upcomingMatches(data?.matches ?? [], nowMs, 8).map((m) => ({
        team: m.team === "galatasaray" ? "Galatasaray" : m.team === "f1" ? "Formula 1" : "Türkiye A Milli",
        match: m.away ? `${m.home} - ${m.away}` : m.home,
        when: formatMatchWhen(m, nowMs),
        date: m.dateKey,
        time: m.time,
        league: m.league,
        channels: formatMatchChannels(m),
      }));
    }
    if (kind === "standings") {
      const cached = (await env.ATTACHMENTS.get("standings:cache", "json").catch(() => null)) as StandingsPayload | null;
      return cached?.tables
        ? cached.tables.map((t) => ({
            league: t.title,
            rows: t.rows.slice(0, 10).map((r) => ({ rank: r.rank, team: r.team, played: r.played, points: r.points })),
          }))
        : null;
    }
    const cachedDorm = (await env.ATTACHMENTS.get("dorm-menu:cache", "json").catch(() => null)) as
      | { records?: DormMenuRecord[] }
      | DormMenuRecord[]
      | null;
    const records = Array.isArray(cachedDorm) ? cachedDorm : Array.isArray(cachedDorm?.records) ? cachedDorm.records : [];
    const menu = records.length > 0 ? findMenuForDate(records, today) : null;
    return menu
      ? { date: menu.date, isFallback: menu.isFallback, breakfast: menu.breakfastDishes, dinner: menu.dinnerDishes }
      : null;
  };

  return { now, prayerConfig, read: loadKey, live };
}

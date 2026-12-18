import { readDormMenu } from "./dormMenuCache";
import {
  type AiRecords,
  type AiReadOptions,
  matchesQuery,
  type AiToolEnv,
  type LiveInfoKind,
} from "../../shared/aiReadTools";
import { findMenuForDate } from "../../shared/dormMenu";
import { formatIstanbulNow } from "../../shared/dailyBriefing";
import { formatMatchChannels, formatMatchWhen, upcomingMatches } from "../../shared/matches";
import { isLineupWindowOpen } from "../../shared/matchDetails";
import { getMatchLineupWithCache, getStandingsWithCache } from "./matchDetails";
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

const sources = {
  tasks: ["records", "tasks"], notes: ["records", "notes"], projects: ["projects", "projects"],
  media: ["media_items", "mediaItems"], subscriptions: ["subscriptions", "subscriptions"],
  studyprograms: ["study_programs", "studyPrograms"], attendance: ["study_attendance", "studyAttendance"],
  prayer: ["prayer_logs", "prayerLogs"], pomodoro: ["pomodoro_logs", "pomodoroLogs"],
  scratches: ["scratches", "scratches"],
} as const;

// Only identifiers from the fixed table map enter SQL. Page by the (kind,id) primary key,
// so a result limit never silently excludes older records from searches or totals.
async function queryRows<K extends keyof AiRecords>(env: Env, key: K, options: AiReadOptions): Promise<AiRecords[K]> {
  const [table, kind] = sources[key];
  const noteId = key === "notes" ? options.noteId : undefined;
  const projection = key === "notes" && options.titlesOnly
    ? "json_object('title',json_extract(data,'$.title'),'updatedAt',json_extract(data,'$.updatedAt'))"
    : "data";
  const pageSize = key === "notes" && !options.titlesOnly ? 64 : 256;
  const sql = `SELECT id, updated_at, ${projection} AS data FROM ${table}
    WHERE kind=? AND deleted=0 AND id ${noteId ? "=" : ">"} ? ORDER BY id LIMIT ?`;
  const found: { updated: number; item: Record<string, unknown> }[] = [];
  let cursor = "";
  for (;;) {
    const page = await env.DB.prepare(sql).bind(kind, noteId || cursor, pageSize)
      .all<{ id: string; updated_at: number; data: string }>();
    if (!page.success) throw new Error("Kayıtlar okunamadı.");
    for (const row of page.results) {
      const data = safeParse<Record<string, unknown>>(row.data);
      if (!data) throw new Error("Kayıt çözümlenemedi.");
      // Discard long non-matching notes page by page using the desktop Turkish matcher.
      if (key === "notes" && options.query && !noteId &&
          !matchesQuery(`${data.title} ${data.content}`, options.query)) continue;
      found.push({ updated: row.updated_at, item: { ...data, id: row.id } });
    }
    if (noteId || page.results.length < pageSize) break;
    cursor = page.results[page.results.length - 1].id;
  }
  if (key === "attendance" || key === "prayer" || key === "pomodoro") {
    return found.reverse().map(r => r.item) as AiRecords[K];
  }
  return found.sort((a, b) => b.updated - a.updated).map(r => r.item) as AiRecords[K];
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
  const cache = new Map<string, Promise<AiRecords[keyof AiRecords]>>();
  const loadKey = <K extends keyof AiRecords>(key: K, options: AiReadOptions = {}): Promise<AiRecords[K]> => {
    const cacheKey = JSON.stringify([key, options]);
    const existing = cache.get(cacheKey);
    if (existing) return existing as Promise<AiRecords[K]>;
    const promise = queryRows(env, key, options);
    cache.set(cacheKey, promise);
    return promise;
  };

  const live = async (kind: LiveInfoKind, query = ""): Promise<unknown> => {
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
      const data = await getMatchesWithCache(env.ATTACHMENTS, false, nowMs).catch(() => null);
      const lineupRequested = /ilk\s*(11|on bir)|kadro/i.test(query.toLocaleLowerCase("tr-TR"));
      return Promise.all(upcomingMatches(data?.matches ?? [], nowMs, 8).map(async m => {
        const lineup = lineupRequested && m.team !== "f1" && isLineupWindowOpen(m.timestampMs, nowMs)
          ? await getMatchLineupWithCache(env.ATTACHMENTS, { matchId: m.id, team: m.team, dateKey: m.dateKey, timestampMs: m.timestampMs }, false, nowMs).catch(() => null)
          : null;
        return {
        ...(lineup?.status === "confirmed" ? { lineup: [lineup.home, lineup.away].map(side =>
          side ? { team: side.teamName, formation: side.formation, players: side.players.map(p => p.name) } : null) } : {}),
        team: m.team === "galatasaray" ? "Galatasaray" : m.team === "f1" ? "Formula 1" : "Türkiye A Milli",
        match: m.away ? `${m.home} - ${m.away}` : m.home,
        when: formatMatchWhen(m, nowMs),
        date: m.dateKey,
        time: m.time,
        league: m.league,
        channels: formatMatchChannels(m),
        };
      }));
    }
    if (kind === "standings") {
      const cached = await getStandingsWithCache(env.ATTACHMENTS, false, nowMs).catch(() => null);
      return cached?.tables
        ? cached.tables.map((t) => ({
            league: t.title,
            rows: t.rows.slice(0, 10).map((r) => ({ rank: r.rank, team: r.team, played: r.played, points: r.points })),
          }))
        : null;
    }
    const { records } = await readDormMenu(env, nowMs);
    const menu = records.length > 0 ? findMenuForDate(records, today) : null;
    return menu
      ? { date: menu.date, isFallback: menu.isFallback, breakfast: menu.breakfastDishes, dinner: menu.dinnerDishes }
      : null;
  };

  return { now, prayerConfig, read: loadKey, live };
}

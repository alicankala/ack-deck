import { resolveMatchChannels, type MatchItem, type MatchesPayload, type MatchTeamKey } from "../../shared/matches.ts";
import { fetchTeamFromMackolik } from "./mackolikFixtures.ts";

const MATCHES_KV_KEY = "matches:cache";
const MATCHES_KV_TTL_MS = 3 * 60 * 60 * 1000;

type SporekraniRawMatch = {
  id?: number;
  sport_id?: number;
  event_type_name?: string;
  league_name?: string;
  home_id?: number;
  away_id?: number;
  home_name?: string;
  away_name?: string;
  name?: string;
  date_time?: string;
  stadium?: string;
  channels?: Array<number | string | { name?: string }>;
};


function foldTurkishAscii(input: string): string {
  return input
    .toLocaleLowerCase("tr-TR")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ş/g, "s")
    .replace(/ü/g, "u")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

const NON_SENIOR_MATCH_RE =
  /(?:\b(?:u-?2[0-3]|u-?1[0-9]|umit|genclik|kadin\w*|bayan\w*|women\w*|woman|female|ladies|girls|youth|junior|altyapi|akademi|rezerv|paf|espor\w*|e-spor\w*|tefl|ampute|futsal|regions\s+cup|amator\w*|plaj|beach|tekerlekli|engelli|isitme|basketbol|voleybol|hentbol|sutopu)\b|\(\s*(?:k|w|kadin\w*|bayan\w*)\s*\)|\b(?:galatasaray|turkiye)\s+b\b)/i;

function isExcludedNonSeniorMatch(text: string): boolean {
  return NON_SENIOR_MATCH_RE.test(foldTurkishAscii(text));
}

const TR_MONTH_MAP: Record<string, string> = {
  ocak: "01",
  şubat: "02",
  subat: "02",
  mart: "03",
  nisan: "04",
  mayıs: "05",
  mayis: "05",
  haziran: "06",
  temmuz: "07",
  ağustos: "08",
  agustos: "08",
  eylül: "09",
  eylul: "09",
  ekim: "10",
  kasım: "11",
  kasim: "11",
  aralık: "12",
  aralik: "12",
};

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export function parseSporxMatches(html: string, team: MatchTeamKey): MatchItem[] {
  const results: MatchItem[] = [];
  const seen = new Set<string>();

  // Modern Sporx fixture card format (<a class="sxfx-m" ... title="Home - Away, DD.MM.YYYY[ HH:MM]">)
  const cardRe = /<a\s+class="sxfx-m"[^>]*title="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let cm: RegExpExecArray | null;
  while ((cm = cardRe.exec(html)) !== null) {
    const titleAttr = cm[1];
    const body = cm[2];
    const dateMatch = titleAttr.match(/(\d{2})\.(\d{2})\.(\d{4})(?:\s+(\d{2}:\d{2}))?/);
    if (!dateMatch) continue;
    const dateKey = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`;

    const scoreRaw = body.match(/class="sxfx-s[^"]*"[^>]*>([\s\S]*?)<\/span>/i)?.[1];
    const score = scoreRaw ? stripTags(scoreRaw) : "";
    if (score && /\d/.test(score)) continue;

    const timeBodyRaw = body.match(/class="sxfx-t"[\s\S]*?<b>([^<]+)<\/b>/i)?.[1]?.trim() ?? "";
    const timeCandidate = dateMatch[4] || timeBodyRaw.replace(".", ":");
    const time = /^\d{2}:\d{2}$/.test(timeCandidate) && timeCandidate !== "00:00" ? timeCandidate : "";

    const league = (body.match(/class="sxfx-l"[^>]*title="([^"]+)"/i)?.[1] ?? "").trim();
    const home = stripTags(body.match(/class="sxfx-h[^"]*"[^>]*><span>([\s\S]*?)<\/span>/i)?.[1] ?? "");
    const away = stripTags(body.match(/class="sxfx-a[^"]*"[^>]*><span>([\s\S]*?)<\/span>/i)?.[1] ?? "");
    if (!home || !away) continue;
    if (isExcludedNonSeniorMatch(`${league} ${home} ${away}`)) continue;

    const timestampMs = Date.parse(`${dateKey}T${time || "00:00"}:00+03:00`);
    if (!Number.isFinite(timestampMs)) continue;

    const id = `${team}:sporx:${dateKey}:${home}:${away}`;
    if (seen.has(id)) continue;
    seen.add(id);

    results.push({
      id,
      team,
      home,
      away,
      league,
      dateTime: time ? `${dateKey} ${time}` : dateKey,
      dateKey,
      time,
      timestampMs,
      channels: [],
    });
  }
  if (results.length > 0) return results;

  const rowRe = /<tr\s+class="([^"]*fixture-(?:date|match)-row[^"]*)"[^>]*>([\s\S]*?)<\/tr>/gi;
  let currentDateKey: string | null = null;
  let m: RegExpExecArray | null;

  while ((m = rowRe.exec(html)) !== null) {
    const cls = m[1];
    const body = m[2];
    if (cls.includes("fixture-date-row")) {
      const text = stripTags(body);
      const dm = text.match(/(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]+)\s+(\d{4})/);
      if (dm) {
        const mon = TR_MONTH_MAP[dm[2].toLocaleLowerCase("tr-TR")];
        if (mon) {
          currentDateKey = `${dm[3]}-${mon}-${dm[1].padStart(2, "0")}`;
        }
      }
      continue;
    }

    if (!currentDateKey) continue;
    const timeRaw = body.match(/class="fixture-match-time"[^>]*>([\s\S]*?)<\/span>/i)?.[1];
    const timeClean = timeRaw ? stripTags(timeRaw).replace(".", ":") : "00:00";
    const time = /^\d{2}:\d{2}$/.test(timeClean) ? timeClean : "00:00";

    const leagueRaw = body.match(/class="fixture-match-league"[^>]*>([\s\S]*?)<\/span>/i)?.[1];
    const league = leagueRaw ? stripTags(leagueRaw) : "";

    const teamNames = [...body.matchAll(/class="fixture-team-name"[^>]*>([\s\S]*?)<\/span>/gi)].map(x => stripTags(x[1]));
    if (teamNames.length < 2) continue;
    const [home, away] = teamNames;
    if (!home || !away) continue;
    if (isExcludedNonSeniorMatch(`${league} ${home} ${away}`)) continue;

    const scoreRaw = body.match(/class="fixture-score"[^>]*>([\s\S]*?)<\/span>/i)?.[1];
    const score = scoreRaw ? stripTags(scoreRaw) : "-";
    if (score && score !== "-" && /\d/.test(score)) continue;

    const timestampMs = Date.parse(`${currentDateKey}T${time}:00+03:00`);
    if (!Number.isFinite(timestampMs)) continue;

    const id = `${team}:sporx:${currentDateKey}:${home}:${away}`;
    if (seen.has(id)) continue;
    seen.add(id);

    results.push({
      id,
      team,
      home,
      away,
      league,
      dateTime: `${currentDateKey} ${time}`,
      dateKey: currentDateKey,
      time,
      timestampMs,
      channels: [],
    });
  }

  return results;
}

function extractBalancedObject(src: string, startIdx: number): string | null {
  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = startIdx; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === "\"") {
        inStr = false;
      }
      continue;
    }
    if (ch === "\"") {
      inStr = true;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return src.slice(startIdx, i + 1);
      }
    }
  }
  return null;
}

function extractSporekraniChannelMap(html: string): Map<number, string> {
  const map = new Map<number, string>();
  const re = /"(\d+)":\{"id":\1,"alt":[^}]*?"name":"((?:\\.|[^"\\])+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const id = Number(m[1]);
    if (!Number.isFinite(id)) continue;
    try {
      const name = (JSON.parse(`"${m[2]}"`) as string).trim();
      if (name) map.set(id, name);
    } catch {
      const fallback = m[2].trim();
      if (fallback) map.set(id, fallback);
    }
  }
  return map;
}

export function parseSporekraniMatches(html: string, team: MatchTeamKey): MatchItem[] {
  const results: MatchItem[] = [];
  const seenIds = new Set<string>();
  const channelMap = extractSporekraniChannelMap(html);
  const needle = "\"sport_id\":1";
  let pos = 0;

  while (pos < html.length) {
    const hit = html.indexOf(needle, pos);
    if (hit < 0) break;
    pos = hit + needle.length;

    const objStart = html.lastIndexOf("{", hit);
    if (objStart < 0 || hit - objStart > 40) continue;

    const jsonText = extractBalancedObject(html, objStart);
    if (!jsonText) continue;

    let raw: SporekraniRawMatch;
    try {
      raw = JSON.parse(jsonText) as SporekraniRawMatch;
    } catch {
      continue;
    }

    if (raw.sport_id !== 1 || raw.event_type_name !== "match" || !raw.date_time) continue;
    const league = (raw.league_name ?? "").trim();
    const home = (raw.home_name ?? "").trim();
    const away = (raw.away_name ?? "").trim();
    const name = (raw.name ?? "").trim();
    if (!home || !away) continue;

    if (isExcludedNonSeniorMatch(`${league} ${name} ${home} ${away}`)) continue;

    if (team === "galatasaray") {
      const isSeniorGsId = raw.home_id === 5859 || raw.away_id === 5859;
      const hasGsName = home === "Galatasaray" || away === "Galatasaray";
      if (!isSeniorGsId && !hasGsName) continue;
    } else {
      const hasTurkeyName = home === "Türkiye" || away === "Türkiye";
      if (!hasTurkeyName) continue;
    }

    const dtMatch = raw.date_time.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/);
    if (!dtMatch) continue;
    const dateKey = dtMatch[1];
    const time = dtMatch[2];
    const timestampMs = Date.parse(`${dateKey}T${time}:00+03:00`);
    if (!Number.isFinite(timestampMs)) continue;

    const id = `${team}:${raw.id ?? `${dateKey}_${time}_${home}_${away}`}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const channels = Array.isArray(raw.channels)
      ? raw.channels
          .map(c => {
            if (typeof c === "number" || typeof c === "string") {
              return channelMap.get(Number(c)) ?? "";
            }
            return (c?.name ?? "").trim();
          })
          .filter(Boolean)
      : [];

    results.push({
      id,
      team,
      home,
      away,
      league,
      dateTime: `${dateKey} ${time}`,
      dateKey,
      time,
      timestampMs,
      channels,
      ...(raw.stadium?.trim() ? { stadium: raw.stadium.trim() } : {}),
    });
  }

  return results;
}

async function fetchTeamFromSporekrani(team: MatchTeamKey): Promise<MatchItem[]> {
  const slug = team === "galatasaray" ? "galatasaray" : "turkiye";
  const res = await fetch(`https://www.sporekrani.com/home/team/${slug}`, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      "Accept-Language": "tr-TR,tr;q=0.9",
    },
    signal: AbortSignal.timeout(6_000),
  });
  if (!res.ok) {
    throw new Error(`Sporekrani HTTP ${res.status}`);
  }
  const html = await res.text();
  return parseSporekraniMatches(html, team);
}

async function fetchTeamFromSporx(team: MatchTeamKey): Promise<MatchItem[]> {
  const url = team === "galatasaray" ? "https://www.sporx.com/galatasaray-fiksturu" : "https://www.sporx.com/turkiye-fiksturu";
  const res = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      "Accept-Language": "tr-TR,tr;q=0.9",
    },
    signal: AbortSignal.timeout(6_000),
  });
  if (!res.ok) throw new Error(`Sporx HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  let html: string;
  try {
    html = new TextDecoder("windows-1254").decode(buf);
  } catch {
    html = new TextDecoder("utf-8").decode(buf);
  }
  return parseSporxMatches(html, team);
}

const MATCH_DEDUPE_WINDOW_MS = 4 * 24 * 60 * 60 * 1000;
const TEAM_TOKEN_NOISE = new Set([
  "fk",
  "sk",
  "as",
  "fc",
  "sc",
  "cf",
  "ac",
  "bk",
  "jk",
  "spor",
  "futbol",
  "kulubu",
  "club",
  "belediye",
  "belediyespor",
  "belediyesi",
  "buyuksehir",
  "bsb",
]);

function normalizeTeamTokens(name: string): string[] {
  const rawTokens = foldTurkishAscii(name)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const tokens: string[] = [];
  for (const token of rawTokens) {
    if (TEAM_TOKEN_NOISE.has(token) || /^\d+$/.test(token)) continue;
    const stem = token.length >= 7 && token.endsWith("spor") ? token.slice(0, -4) : token;
    if (stem.length >= 3 && !TEAM_TOKEN_NOISE.has(stem)) {
      tokens.push(stem);
    }
  }
  return tokens;
}

function matchOpponentName(item: MatchItem): string {
  const homeFold = foldTurkishAscii(item.home);
  if (item.team === "galatasaray") {
    return homeFold.includes("galatasaray") ? item.away : item.home;
  }
  if (item.team === "turkey") {
    return homeFold.includes("turkiye") || homeFold.includes("turkey") ? item.away : item.home;
  }
  return `${item.home} ${item.away}`.trim();
}

function competitionBucket(league: string): string {
  const folded = foldTurkishAscii(league);
  if (!folded) return "";
  if (/\bsuper\s*(?:kupa(?:si)?|cup)\b/.test(folded)) return "supercup";
  if (/\b(?:sampiyonlar|champions|avrupa|europa|konferans|conference)\b/.test(folded)) return "europe";
  if (/\b(?:kupa|kupasi|cup)\b/.test(folded)) return "cup";
  if (/\b(?:lig|ligi|league)\b/.test(folded)) return "league";
  return "";
}

function isSameFixtureNearDate(a: MatchItem, b: MatchItem): boolean {
  if (a.team !== b.team) return false;
  if (a.dateKey === b.dateKey) return true;
  if (Math.abs(a.timestampMs - b.timestampMs) > MATCH_DEDUPE_WINDOW_MS) return false;
  const bucketA = competitionBucket(a.league);
  const bucketB = competitionBucket(b.league);
  if (bucketA && bucketB && bucketA !== bucketB) return false;
  const tokensA = normalizeTeamTokens(matchOpponentName(a));
  const tokensB = new Set(normalizeTeamTokens(matchOpponentName(b)));
  return tokensA.some(token => tokensB.has(token));
}

export function mergeMatchSources(primary: MatchItem[], fallback: MatchItem[], now = Date.now()): MatchItem[] {
  const cutoff = now - 150 * 60_000;
  const merged = primary.filter(m => m.timestampMs >= cutoff);
  for (const item of fallback) {
    if (item.timestampMs < cutoff) continue;
    if (merged.some(existing => isSameFixtureNearDate(existing, item))) continue;
    merged.push(item);
  }
  return merged.sort((a, b) => a.timestampMs - b.timestampMs);
}

export function mergeTffFixtures(feeds: MatchItem[], weekly: MatchItem[], announcements: MatchItem[], now: number): MatchItem[] {
  // The weekly programme supersedes older draw dates. Keep broadcasters and IDs from live feeds.
  const result = feeds.filter(m => {
    if (competitionBucket(m.league) !== "supercup" || m.team !== "galatasaray") return true;
    const teams = [m.home, m.away].map(foldTurkishAscii);
    return teams.some(team => /\bgalatasaray\b/.test(team)) &&
      teams.every(team => /[a-z]/.test(team) && !/\b(?:tbd|kazanan\w*|galibi|belirlen\w*|winner\w*)\b/.test(team));
  });
  for (const item of weekly) {
    if (item.timestampMs < now - 150 * 60_000) continue;
    const index = result.findIndex(m => isSameFixtureNearDate(m, item));
    if (index < 0) {
      result.push(item);
      continue;
    }
    const live = result[index];
    result[index] = {
      ...live, dateKey: item.dateKey, time: item.time, dateTime: item.dateTime,
      timestampMs: item.timestampMs, stadium: item.stadium || live.stadium,
      league: competitionBucket(item.league) === "supercup" ? item.league : live.league,
    };
  }
  return mergeMatchSources(result, announcements, now);
}

type EspnF1Competition = {
  type?: { abbreviation?: string; text?: string };
  date?: string;
};

type EspnF1Event = {
  id?: string;
  name?: string;
  circuit?: { fullName?: string };
  competitions?: EspnF1Competition[];
};

type EspnF1Scoreboard = {
  leagues?: Array<{ calendar?: Array<{ startDate?: string; endDate?: string; label?: string }> }>;
  events?: EspnF1Event[];
};

function istanbulDateAndTime(isoDate: string): { dateKey: string; time: string } | null {
  const ms = Date.parse(isoDate);
  if (!Number.isFinite(ms)) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Istanbul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date(ms));
    const get = (t: string) => parts.find((p) => p.type === t)?.value;
    const y = get("year");
    const m = get("month");
    const d = get("day");
    const h = get("hour");
    const min = get("minute");
    if (y && m && d && h && min) {
      return { dateKey: `${y}-${m}-${d}`, time: `${h === "24" ? "00" : h}:${min}` };
    }
  } catch {}
  return null;
}

export function parseEspnF1Race(ev: EspnF1Event): MatchItem | null {
  if (!ev.id || !ev.name) return null;
  // The event date can point to the first practice session.
  const iso = ev.competitions?.find((c) => c.type?.abbreviation === "Race")?.date;
  if (!iso) return null;
  const timestampMs = Date.parse(iso);
  if (!Number.isFinite(timestampMs)) return null;
  const dt = istanbulDateAndTime(iso);
  if (!dt) return null;
  return {
    id: `f1:${ev.id}`,
    team: "f1",
    home: ev.name.trim(),
    away: "",
    league: "Formula 1",
    dateTime: `${dt.dateKey} ${dt.time}`,
    dateKey: dt.dateKey,
    time: dt.time,
    timestampMs,
    channels: ["beIN Sports / F1 TV"],
    ...(ev.circuit?.fullName?.trim() ? { stadium: ev.circuit.fullName.trim() } : {}),
  };
}

async function fetchUpcomingF1Races(now = Date.now()): Promise<MatchItem[]> {
  const cutoff = now - 150 * 60_000;
  const base = await fetch("https://site.api.espn.com/apis/site/v2/sports/racing/f1/scoreboard", {
    headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
    signal: AbortSignal.timeout(6000),
  });
  if (!base.ok) return [];
  const data = (await base.json()) as EspnF1Scoreboard;
  const results = new Map<string, MatchItem>();

  for (const ev of data.events ?? []) {
    const item = parseEspnF1Race(ev);
    if (item && item.timestampMs >= cutoff) results.set(item.id, item);
  }

  const upcomingCal = (data.leagues?.[0]?.calendar ?? [])
    .filter((entry) => entry.endDate && Date.parse(entry.endDate) >= cutoff)
    .slice(0, 3);

  await Promise.allSettled(
    upcomingCal.map(async (entry) => {
      const endMs = Date.parse(entry.endDate!);
      if (!Number.isFinite(endMs)) return;
      const ymd = new Date(endMs).toISOString().slice(0, 10).replace(/-/g, "");
      const res = await fetch(`https://site.api.espn.com/apis/site/v2/sports/racing/f1/scoreboard?dates=${ymd}`, {
        headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) return;
      const calData = (await res.json()) as EspnF1Scoreboard;
      for (const ev of calData.events ?? []) {
        const item = parseEspnF1Race(ev);
        if (item && item.timestampMs >= cutoff) results.set(item.id, item);
      }
    }),
  );

  if (results.size < 3) {
    const nextYear = new Date(now).getUTCFullYear() + 1;
    try {
      const nextRes = await fetch(`https://site.api.espn.com/apis/site/v2/sports/racing/f1/scoreboard?dates=${nextYear}`, {
        headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
        signal: AbortSignal.timeout(6000),
      });
      if (nextRes.ok) {
        const nextData = (await nextRes.json()) as EspnF1Scoreboard;
        for (const ev of nextData.events ?? []) {
          const item = parseEspnF1Race(ev);
          if (item && item.timestampMs >= cutoff) results.set(item.id, item);
        }
      }
    } catch {}
  }

  return [...results.values()];
}

export async function getMatchesWithCache(
  kv: { get(key: string, type: "json"): Promise<unknown>; put(key: string, val: string, opts?: { expirationTtl?: number }): Promise<void> },
  force = false,
  now = Date.now(),
): Promise<MatchesPayload & { cached?: boolean }> {
  const cached = (await kv.get(MATCHES_KV_KEY, "json").catch(() => null)) as MatchesPayload | null;
  if (!force && cached && Array.isArray(cached.matches) && now - cached.updatedAt < MATCHES_KV_TTL_MS) {
    return { ...cached, cached: true };
  }

  try {
    const [gsSporekrani, trSporekrani, gsMackolik, trMackolik, f1Races] = await Promise.allSettled([
      fetchTeamFromSporekrani("galatasaray"),
      fetchTeamFromSporekrani("turkey"),
      fetchTeamFromMackolik("galatasaray"),
      fetchTeamFromMackolik("turkey"),
      fetchUpcomingF1Races(now),
    ]);

    const gsSchedule =
      gsMackolik.status === "fulfilled" && gsMackolik.value.length > 0
        ? gsMackolik.value
        : await fetchTeamFromSporx("galatasaray").catch(() => []);
    const trSchedule =
      trMackolik.status === "fulfilled" && trMackolik.value.length > 0
        ? trMackolik.value
        : await fetchTeamFromSporx("turkey").catch(() => []);

    const primary = [
      ...(gsSporekrani.status === "fulfilled" ? gsSporekrani.value : []),
      ...(trSporekrani.status === "fulfilled" ? trSporekrani.value : []),
      ...(f1Races.status === "fulfilled" ? f1Races.value : []),
    ];
    const fallback = [...gsSchedule, ...trSchedule];
    const combined = mergeMatchSources(primary, fallback, now).map(item => ({
      ...item,
      channels: resolveMatchChannels(item),
    }));

    if (combined.length > 0 || [gsSporekrani, trSporekrani, gsMackolik, trMackolik, f1Races].some(r => r.status === "fulfilled")) {
      const payload: MatchesPayload = { updatedAt: now, matches: combined };
      await kv.put(MATCHES_KV_KEY, JSON.stringify(payload), { expirationTtl: 86400 }).catch(() => {});
      return { ...payload, cached: false };
    }
  } catch {}

  if (cached && Array.isArray(cached.matches)) {
    return { ...cached, cached: true };
  }
  return { updatedAt: now, matches: [], cached: false };
}

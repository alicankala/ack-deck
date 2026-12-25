import { isExcludedNonSeniorMatch, type MatchItem, type MatchTeamKey } from "../../shared/matches.ts";

const MACKOLIK_URLS: Partial<Record<MatchTeamKey, string>> = {
  galatasaray: "https://www.mackolik.com/takim/galatasaray/ma%C3%A7lar/esa748l653sss1wurz5ps3228",
  turkey: "https://www.mackolik.com/takim/t%C3%BCrkiye/ma%C3%A7lar/9s2kpeunkes0g17l95r3t91j6",
};

function stripTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function istanbulDateAndTime(timestampMs: number): { dateKey: string; time: string } | null {
  if (!Number.isFinite(timestampMs)) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Istanbul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date(timestampMs));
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

export function parseMackolikMatches(html: string, team: MatchTeamKey): MatchItem[] {
  const results: MatchItem[] = [];
  const seen = new Set<string>();
  const rowRe = /<tr\s+class="p0c-team-matches__row"[^>]*>([\s\S]*?)<\/tr>/gi;
  let currentLeague = "";
  let m: RegExpExecArray | null;

  while ((m = rowRe.exec(html)) !== null) {
    const row = m[1];
    const leagueMatch = row.match(/class="p0c-team-matches__league-link"[^>]*>([\s\S]*?)<\/a>/i);
    if (leagueMatch) {
      currentLeague = stripTags(leagueMatch[1]);
      continue;
    }

    // Skip already played rows (they carry explicit score spans or win/draw/lose buttons)
    if (row.includes("p0c-team-matches__score\">") || /p0c-team-matches__button--(?:win|draw|lose)\b/.test(row)) {
      continue;
    }

    const tsSec = Number(row.match(/data-start-timestamp="(\d+)"/i)?.[1]);
    if (!Number.isFinite(tsSec) || tsSec <= 0) continue;
    const timestampMs = tsSec * 1000;
    const dt = istanbulDateAndTime(timestampMs);
    if (!dt) continue;
    // Mackolik stores TBD kickoff times either as UTC midnight (00:00Z -> 03:00 TRT)
    // or as 09:00Z (12:00 TRT) on provisional /mac/.../macko<digits> cup entries before Opta/TFF confirms
    const isProvisionalMacko = /\/mac\/[^"]+\/macko\d+/i.test(row);
    const time = tsSec % 86400 === 0 || (isProvisionalMacko && dt.time === "12:00") ? "" : dt.time;

    const homeBlock = row.match(/p0c-team-matches__team--home"[^>]*>([\s\S]*?)<\/div>/i)?.[1] ?? "";
    const awayBlock = row.match(/p0c-team-matches__team--away"[^>]*>([\s\S]*?)<\/div>/i)?.[1] ?? "";
    const home = stripTags(homeBlock.match(/class="p0c-team-matches__team-full-name"[^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? "");
    const away = stripTags(awayBlock.match(/class="p0c-team-matches__team-full-name"[^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? "");
    if (!home || !away) continue;
    if (isExcludedNonSeniorMatch(`${currentLeague} ${home} ${away}`)) continue;

    const id = `${team}:mackolik:${dt.dateKey}:${home}:${away}`;
    if (seen.has(id)) continue;
    seen.add(id);

    results.push({
      id,
      team,
      home,
      away,
      league: currentLeague,
      dateTime: time ? `${dt.dateKey} ${time}` : dt.dateKey,
      dateKey: dt.dateKey,
      time,
      timestampMs,
      channels: [],
    });
  }

  return results;
}

export async function fetchTeamFromMackolik(team: MatchTeamKey): Promise<MatchItem[]> {
  const url = MACKOLIK_URLS[team];
  if (!url) return [];
  const res = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      "Accept-Language": "tr-TR,tr;q=0.9",
    },
    signal: AbortSignal.timeout(6_000),
  });
  if (!res.ok) throw new Error(`Mackolik HTTP ${res.status}`);
  const html = await res.text();
  return parseMackolikMatches(html, team);
}

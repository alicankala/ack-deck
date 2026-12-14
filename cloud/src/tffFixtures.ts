import type { MatchItem } from "../../shared/matches";

const cup = "Turkcell Süper Kupa";
const origin = "https://www.tff.org/default.aspx?pageID=";

async function page(query: string): Promise<string> {
  const response = await fetch(origin + query, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error("TFF programı alınamadı.");
  const buffer = await response.arrayBuffer();
  const utf8 = new TextDecoder().decode(buffer);
  return utf8.includes("\uFFFD") ? new TextDecoder("windows-1254").decode(buffer) : utf8;
}

function text(html: string): string {
  return html.replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

function fixture(home: string, away: string, dateKey: string, time: string, league: string, stadium?: string): MatchItem | null {
  const timestampMs = Date.parse(`${dateKey}T${time}:00+03:00`);
  if (!Number.isFinite(timestampMs) || !home || !away) return null;
  if (home !== "Galatasaray" && away !== "Galatasaray") return null;
  const opponent = home === "Galatasaray" ? away : home;
  if (/kazanan|galib|galip|belirlen|finalist|winner|tbd|^[-?]+$/iu.test(opponent)) return null;
  return {
    id: "galatasaray:tff:" + dateKey, team: "galatasaray", home, away, league,
    dateKey, time, dateTime: dateKey + " " + time, timestampMs, channels: [], stadium,
  };
}

// TFF's weekly programme lists multiple competitions. Only read senior men's sections.
export function parseTffWeek(html: string): MatchItem[] {
  const matches: MatchItem[] = [];
  for (const section of html.split(/_lblMacOrgAdi["']>/i).slice(1)) {
    const name = text(section.split("</span>", 1)[0]);
    const league = /^(?:Turkcell |TFF )?Süper Kupa/i.test(name) ? cup
      : /^Ziraat Türkiye Kupası/i.test(name) ? "Türkiye Kupası"
      : /^Trendyol Süper Lig/i.test(name) ? "Trendyol Süper Lig" : "";
    if (!league) continue;
    for (const row of section.split(/class=["']row\s+haftaninMaclariMaclar["']>/i).slice(1)) {
      if (!/kulupID=3604\b/i.test(row)) continue;
      const date = text(row).match(/^(\d{2})\.(\d{2})\.(\d{4})\s+\S+\s+(\d{2}:\d{2})/);
      if (!date) continue;
      const team = (pattern: RegExp) => {
        const link = row.match(pattern);
        if (!link) return "";
        return /kulupID=3604\b/i.test(link[0]) ? "Galatasaray" : text(link[1]).replace(/ A\.Ş\.$/, "");
      };
      const stadium = text(row.match(/_hypsaha["'][^>]*>([\s\S]*?)<\/a>/i)?.[1] ?? "");
      const home = team(/_hypEvSahibi["'][^>]*>([\s\S]*?)<\/a>/i);
      const away = team(/_hypMisafir["'][^>]*>([\s\S]*?)<\/a>/i);
      const item = fixture(home, away, date[3] + "-" + date[2] + "-" + date[1], date[4], league, stadium);
      if (item) matches.push(item);
    }
  }
  return matches;
}

// Draw announcements precede the weekly list. A final date alone is not a pairing.
export function parseTffAnnouncement(html: string, months: Record<string, string>): MatchItem[] {
  const body = text(html.replace(/<script\b[\s\S]*?<\/script>/gi, ""));
  const commonTime = body.match(/tüm maçlar saat (\d{1,2})[.:](\d{2})/i);
  const matches: MatchItem[] = [];
  const pairs = /(?:^|sonucunda |, |[.!?] |; |: )([\p{L}. ]{2,48}?)\s+[-–]\s+([\p{L}. ]{2,48}?)\s+(?:maçı|müsabakası)(?: da| de| ise)? (\d{1,2}) (\p{L}+) (\d{4})([^,;]{0,100})/gu;
  for (const m of body.matchAll(pairs)) {
    const month = months[m[4].toLocaleLowerCase("tr-TR")];
    const time = m[6].match(/saat (\d{1,2})[.:](\d{2})/i) ?? commonTime;
    if (!month || !time) continue;
    const clean = (team: string) => team.trim().replace(/^.*?sonucunda /i, "").replace(/ A\.Ş\.$/, "");
    const dateKey = [m[5], month, m[3].padStart(2, "0")].join("-");
    const stadium = m[6].match(/günü ([^'’]+Stadyumu)/)?.[1];
    const item = fixture(clean(m[1]), clean(m[2]), dateKey, time[1].padStart(2, "0") + ":" + time[2], cup, stadium);
    if (item) matches.push(item);
  }
  return matches;
}

export async function fetchTffAnnouncements(months: Record<string, string>): Promise<MatchItem[]> {
  const html = await page("329");
  const ids = new Set<string>();
  for (const link of html.matchAll(/<a\b[^>]*[?&]ftxtID=(\d+)["'][^>]*>([^<]+)<\/a>/gi)) {
    if (/^Turkcell Süper Kupa/i.test(text(link[2])) && /kura|program|finali|final maçı/i.test(link[2])) ids.add(link[1]);
  }
  const pages = await Promise.allSettled([...ids].slice(0, 3).map(id => page("267&ftxtID=" + id)));
  return pages.flatMap(result => result.status === "fulfilled" ? parseTffAnnouncement(result.value, months) : []);
}

export async function fetchTffWeek(): Promise<MatchItem[]> {
  return parseTffWeek(await page("600&ftxtID=2966"));
}

import {externalSources} from "../shared/aiChatSources";
import { buildIntelligenceContext, loadInboxIndex } from "./productIntelligence";
import { loadSubscriptions } from "./subscriptionStore";
import { loadActivity } from "./activityStore";
import { paymentOccurrence } from "../shared/subscriptions";
import { redactSecrets, safeAiContext } from "./privacy";
export { redactSecrets } from "./privacy";
import { withAiTimeout } from "./aiTimeout";
import { invoke } from "@tauri-apps/api/core";
import { filterTasks, localDateKey, loadTasks } from "./taskStore";
import { loadProjectSnapshot } from "./projectStore";
import { loadNotes } from "./notesStore";
import { loadArchive } from "./archiveStore";
import { loadSpeedResult } from "./speedTestStore";
import { searchLocal } from "./localSearch";
import { loadPreferences } from "./preferences";
import { getSavedAiModel } from "./aiModelPreference";
import { loadWorkspaces, loadShortcuts } from "./workHubStore";
import { resolveRecents } from "./recentStore";
import { loadUsage, rankMatch } from "./usageStore";
import { loadStudyPrograms } from "./studyProgramStore";
import { studyBlocks } from "../shared/studyPrograms";
import { loadStudyAttendanceSnapshot } from "../shared/studyAttendance";
import { loadMedia } from "./mediaStore";
import { fetchMatches, loadMatchesCache, upcomingMatches, formatMatchWhen, formatMatchChannels } from "../shared/matches";
import { fetchStandings, loadStandingsCache, fetchMatchLineup, isLineupWindowOpen } from "../shared/matchDetails";
import { getTodayPrayerInfo, loadPrayerConfig, loadPrayerLogs } from "./prayerStore";
import { getTrackedPrayersForDate, formatRemainingTime } from "../shared/prayerTimes";
import { fetchDormMenu, loadDormMenuCache, findMenuForDate, turkeyDateKey } from "../shared/dormMenu";
import { getPomodoroSnapshot } from "./pomodoroStore";
import { loadPomodoroLogs, buildPomodoroHistorySummary } from "../shared/pomodoroHistory";
import { fetchWeather, fetchRates, loadWeatherCity, weatherDescription } from "./footerInfo";
import {
  formatIstanbulNow,
  isDailyBriefingQuery,
  partitionTasksForBriefing,
  selectTodayStudyBlocks,
  selectUpcomingSubscriptions,
} from "../shared/dailyBriefing";

export type AckSource = "scratches" | "tasks" | "projects" | "notes" | "archive" | "files" | "speed" | "ip" | "settings" | "workspaces" | "shortcuts" | "recent" | "pinned" | "inbox" | "subscriptions" | "activity" | "studyprograms" | "media" | "matches" | "standings" | "prayer" | "dorm_menu" | "pomodoro" | "weather" | "rates";
export type AckContext = { source: AckSource; data: string };
export function contextReferences(context: AckContext[]): { source: string; id: string; label: string }[] {
  const result: { source: string; id: string; label: string }[] = [];
  for (const item of context) {
    if (!["tasks", "projects", "notes", "archive", "files", "shortcuts", "workspaces", "recent", "pinned", "inbox", "subscriptions", "studyprograms", "media"].includes(item.source)) continue;
    try {
      const value: unknown = JSON.parse(item.data);
      if (!Array.isArray(value)) continue;
      for (const row of value) {
        const source = ["recent", "pinned"].includes(item.source) ? row.source : item.source;
        const page = source === "shortcuts" ? "files" : source === "studyprograms" ? "calendar" : source;
        if (!["tasks", "projects", "notes", "archive", "files", "workspaces", "inbox", "subscriptions", "calendar", "media"].includes(page) || typeof row.id !== "string" || !/^[a-zA-Z0-9_.-]{1,128}$/.test(row.id)) continue;
        const label = row.title ?? row.text ?? row.name;
        if (typeof label !== "string" || result.some(r => r.source === page && r.id === row.id)) continue;
        result.push({ source: page, id: row.id, label: redactSecrets(label).slice(0,200) });
        if (result.length === 20) return result;
      }
    } catch { /* A bounded or unavailable context has no invented references. */ }
  }
  return result;
}
export const SOURCE_LABELS: Record<AckSource, string> = { scratches:"Karalamalar", tasks: "Görevler", projects: "Projeler", notes: "Notlar", archive: "Arşiv", files: "Dosya bilgileri", speed: "Son hız testi", ip: "IP bilgileri", settings: "Yerel tercihler", workspaces: "Çalışma Alanları", shortcuts: "Kısayollar", recent: "Son Kullanılanlar", pinned: "Sabitlenenler", inbox:"Gelenler",subscriptions:"Abonelikler",activity:"Çalışma geçmişi ve plan",studyprograms:"Ders Programları",media:"Koleksiyon",matches:"Maç ve yarış takvimi",standings:"Puan durumu",prayer:"Namaz vakitleri ve takibi",dorm_menu:"Yurt yemek menüsü",pomodoro:"Pomodoro odak geçmişi",weather:"Hava durumu",rates:"Döviz ve piyasa kurları" };
export const normalizeAckText = (text: string) => text.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/ı/g, "i");

export function planAckSources(text: string): AckSource[] {
  const value = normalizeAckText(text);
  const sources: AckSource[] = [];
  if (/ders program|calisma program|calisma plan|haftalik plan|cizelge|\bders(?:ler|im|i|lere|te|de)?\b|\bvize\b|\bfinal\b|calismadim|calistim|yoklama/.test(value)) sources.push("studyprograms");
  if (/koleksiyon|medya|\bfilm|\bdizi|\bkitap|\boyun|izledi|okudu|oynadi|afis/.test(value)) sources.push("media");
  if (/\bgorev|yapilacak|\bbugun (?:ne yapmam gerekiyor|ne var)/.test(value)) sources.push("tasks");
  if (/\bproje/.test(value)) sources.push("projects");
  if (/\bnot(?:lar|um|un|u|a|ta|larda|$)|notlarim/.test(value)) sources.push("notes");
  if (/arsiv/.test(value)) sources.push("archive");
  if (/\bdosya|\bklasor/.test(value) && !sources.includes("projects")) sources.push("files");
  if (/hiz testi|indirme hiz|yukleme hiz|son hiz/.test(value)) sources.push("speed");
  if (/\bip\b|ag gecidi|ag adaptor/.test(value)) sources.push("ip");
  if (/ayar|tercih/.test(value)) sources.push("settings");
  if (/calisma alan|calismas|calismalar/.test(value)) sources.push("workspaces");
  if (/kisayol/.test(value)) sources.push("shortcuts");
  if (/en son.*(?:ugras|calis|ac|kullan)|son kullanilan|nerede kalmistim/.test(value)) sources.push("recent");
  if (/sabitlen|sik kullan/.test(value)) sources.push("pinned");
  if (/abonelik|odeme|yenileme/.test(value)) sources.push("subscriptions");
  if (/gelen|gonderilen/.test(value)) sources.push("inbox");
  if (/\bmac(?:i|im|lar|lari|imiz|a)?\b|galatasaray|\bgs\b|cimbom|milli takim|turkiye.*mac|fikstur|yayin|hangi kanal|derbi|\bf1\b|formula|grand prix|yaris|ilk 11|ilk on bir|kadro/.test(value)) sources.push("matches");
  if (/puan durumu|kacinci sira|lider kim|super lig.*tablo|sampiyonlar ligi.*tablo/.test(value)) sources.push("standings");
  if (/namaz|vakit|imsak|ezan|kerahat|kaza|sabah namaz|ogle namaz|ikindi|aksam namaz|yatsi/.test(value)) sources.push("prayer");
  if (/yemek|menu|yurt|altinkalem|yemekte|corba/.test(value)) sources.push("dorm_menu");
  if (/pomodoro|odaklan|odak sure|odak gecmis|kac seans|kac dakika calistim/.test(value)) sources.push("pomodoro");
  if (/hava durumu|hava nasil|sicaklik|yagmur|kac derece/.test(value)) sources.push("weather");
  if (/dolar|euro|sterlin|altin|gram altin|bitcoin|\bbtc\b|\beth\b|bist|doviz|borsa|\bkur(?:lar|u)?\b/.test(value)) sources.push("rates");
  return sources;
}

const stopWords = new Set("ben benim bana ne neler nasil hakkinda ilgili kaydetmisim var mi bir bu su o bugun bugunku yarin yarinki kayit kayitlar arsiv arsivim not notlar notlarim proje projesi projeler gorev gorevler gorevlerim aciklama goster listele soyle bilgisi bilgi ve ile icin hangi dosya dosyalar lutfen kaydetmis kaydettim oncelik onemli tarih saat hatirlatma tamamlanmis film filmler filmlerim izledigim dizi diziler dizilerim kitap kitaplar kitaplarim okudugum oyun oyunlar oyunlarim oynadigim koleksiyon koleksiyonum medya oneri oner".split(" "));
function searchTerms(text: string): string[] {
  return normalizeAckText(text).split(/[^a-z0-9]+/).filter((word) => word.length > 2 && !stopWords.has(word) &&
    !/^(?:notlar|projeler|gorevler|dosyalar|kayitlar|arsiv)(?:im|imi|imda|imde|imdeki|imdan|lar|larim|larimi|de|deki)?$/.test(word) &&
    !/^(?:ozetle|ozet|oku|okur|misin|icerik|icerigi|iceriklerini|icerikleri)$/.test(word));
}
function matching<T>(items: T[], query: string, text: (item: T) => string): T[] {
  const terms = searchTerms(query);
  return (terms.length ? items.filter((item) => terms.some((term) => normalizeAckText(text(item)).includes(term))) : items).slice(0, 8);
}
function requireReadable<T>(loaded: { locked?: boolean; error?: string | null; entries?: T[]; warning?: string | null }): void {
  if (loaded.locked || loaded.error) throw new Error("unreadable local source");
}

export const ackReadTools = {
  get_study_programs: (query = "") => {
    const loaded = loadStudyPrograms();
    requireReadable(loaded);
    const attendance = loadStudyAttendanceSnapshot();
    const blocks = studyBlocks(loaded.entries, new Date());
    const matches = loaded.entries.filter(p => normalizeAckText(query).includes(normalizeAckText(p.name)) || p.sessions.some(s => normalizeAckText(query).includes(normalizeAckText(s.subject))));
    return (matches.length ? matches : loaded.entries).slice(0, 8).map(p => ({
      id: p.id,
      name: p.name,
      startDate: p.startDate,
      endDate: p.endDate,
      active: p.active,
      sessions: p.sessions,
      thisWeekAttendance: blocks.filter(b => b.programId === p.id).slice(0, 30).map(b => ({
        blockId: b.id,
        date: b.date,
        time: b.time,
        subject: b.label,
        topic: b.topic,
        status: attendance.map[b.id]?.status ?? "pending",
      })),
    }));
  },
  get_media_items: (query = "") => {
    const loaded = loadMedia();
    requireReadable(loaded);
    const norm = normalizeAckText(query);
    const typeFilter = /\bfilm/.test(norm) ? "movie" : /\bdizi/.test(norm) ? "series" : /\bkitap/.test(norm) ? "book" : /\boyun/.test(norm) ? "game" : null;
    const pool = typeFilter ? loaded.entries.filter(m => m.type === typeFilter) : loaded.entries;
    const matched = matching(pool, query, m => `${m.title} ${m.creator ?? ""} ${m.review ?? ""}`);
    const list = matched.length ? matched : pool;
    return list.slice(0, 20).map(m => ({
      id: m.id,
      type: m.type,
      title: m.title,
      status: m.status,
      rating: m.rating,
      year: m.year,
      creator: m.creator,
      progress: m.progress,
      completedDate: m.completedDate,
      ...(m.review ? { review: m.review.slice(0, 300) } : {}),
    }));
  },
  get_subscriptions: (query:string) => {const loaded=loadSubscriptions();requireReadable(loaded);const matches=loaded.entries.filter(s=>normalizeAckText(query).includes(normalizeAckText(s.name)));return (matches.length?matches:loaded.entries).slice(0,8).map(s=>({id:s.id,name:s.name,nextPayment:paymentOccurrence(s,Date.now()-1)?.date??s.nextPayment,status:s.status,amount:s.amount,currency:s.currency,cycle:s.cycle,reminderDays:s.reminderDays}));},
  get_inbox: () => {const entries=loadInboxIndex();if(entries===null)throw new Error("Inbox metadata not loaded");return entries.slice(0,12);},
  get_activity: () => {const loaded=loadActivity();requireReadable(loaded);return loaded.entries.slice(0,20);},
  search_workspaces: (query: string) => { const loaded = loadWorkspaces(); requireReadable(loaded); const terms = hubTerms(query); return loaded.entries.filter(v => !terms.length || terms.some(term => normalizeAckText(v.name + " " + v.description).includes(term))).slice(0, 8).map(v => ({ id: v.id, name: v.name, description: v.description.slice(0, 500), items: v.items.map(item => ({ name: item.name, type: item.type === "project" ? "project" : item.saved.kind })), lastUsedAt: v.lastUsedAt, useCount: v.useCount })); },
  search_shortcuts: (query: string) => { const loaded = loadShortcuts(); requireReadable(loaded); const terms = hubTerms(query); return loaded.entries.filter(v => !terms.length || terms.some(term => normalizeAckText(v.name + " " + v.description + " " + v.target).includes(term))).slice(0, 8).map(v => ({ id: v.id, name: v.name, type: v.type, target: v.target, description: v.description.slice(0, 500) })); },
  get_recent_items: () => resolveRecents(8).map(v => ({ source: v.source, id: v.id, name: v.title, lastUsedAt: v.usedAt })),
  get_pinned_items: () => { const loaded = loadUsage(); requireReadable(loaded); const records = [...loadWorkspaces().entries.map(v => ({ source: "workspaces", id: v.id, name: v.name })), ...loadShortcuts().entries.map(v => ({ source: "shortcuts", id: v.id, name: v.name })), ...loadProjectSnapshot().entries.map(v => ({ source: "projects", id: v.id, name: v.name })), ...loadNotes().notes.map(v => ({ source: "notes", id: v.id, name: v.title })), ...loadArchive().entries.map(v => ({ source: "archive", id: v.id, name: v.title }))]; return loaded.entries.filter(v => v.pinned || v.useCount > 0).sort((a, b) => rankMatch("", "", "", b) - rankMatch("", "", "", a)).slice(0, 8).flatMap(v => { const record = records.find(r => r.id === v.id && r.source === v.source); return record ? [{ ...record, pinned: v.pinned, useCount: v.useCount, lastUsedAt: v.lastUsedAt }] : []; }); },
  get_tasks: (query = "") => { const value = loadTasks(); requireReadable(value); const normalized = normalizeAckText(query), today = /bugun/.test(normalized); const entries = today ? filterTasks(value.entries, "today", localDateKey()) : value.entries; const ordered = [...entries].sort((a, b) => Number(Boolean(a.completed)) - Number(Boolean(b.completed))); const terms = searchTerms(/\bbugun (?:ne yapmam gerekiyor|ne var)/.test(normalized) ? "" : query); const filtered = terms.length ? ordered.filter((item) => terms.some((term) => normalizeAckText(item.text).includes(term))) : ordered; return filtered.slice(0, 15); },
  get_projects: (query: string) => { const value = loadProjectSnapshot(); requireReadable(value); return matching(value.entries, query, (item) => item.name + " " + item.description).map(({id,name,description,nextStep,workspaceId})=>({id,name,description,nextStep,workspaceId})); },
  get_notes: (query: string) => { const value = loadNotes(); requireReadable(value); const id=query.match(/Not ID:\s*([a-zA-Z0-9_.-]{1,128})/i)?.[1]; const detailed = !!id || searchTerms(query).length > 0 || /ozet|\boku\b|icerik/.test(normalizeAckText(query)); const notes=id?value.notes.filter(n=>n.id===id):matching(value.notes, query, (item) => item.title + " " + item.content); return notes.map((item) => ({ id: item.id, title: item.title, updatedAt: item.updatedAt, ...(detailed ? { content: item.content.slice(0, 1200),contentTruncated:item.content.length>1200 } : {}) })); },
  get_archive_entries: (query: string) => { const value = loadArchive(); requireReadable(value); const detailed = searchTerms(query).length > 0; return matching(value.entries, query, (item) => item.title + " " + item.description + " " + item.tags.join(" ") + " " + item.category).map((item) => ({ ...item, description: detailed ? item.description.slice(0, 1200) : "" })); },
  get_files: (query: string) => { const value = loadShortcuts(); requireReadable(value); return matching(value.entries.filter(v => v.type === "file" || v.type === "folder"), query, (item) => item.name + " " + item.target).map(v => ({ id: v.id, name: v.name, path: v.target, kind: v.type })); },
  get_last_speed_test: () => loadSpeedResult(),
  get_ip_info: async (query: string) => ({ local: await invoke("local_ip_info"), ...(/genel|public|dis ip/.test(normalizeAckText(query)) ? { publicIp: await invoke("public_ip_info") } : {}) }),
  get_settings: () => ({ ...loadPreferences(), aiModel: getSavedAiModel() }),
  get_matches: async (query = "") => {
    const payload = await fetchMatches().catch(() => loadMatchesCache());
    const list = upcomingMatches(payload?.matches ?? [], Date.now(), 10);
    const wantsLineup = /ilk 11|ilk on bir|kadro/.test(normalizeAckText(query));
    const nowMs = Date.now();
    return Promise.all(list.map(async m => {
      const base = {
        team: m.team === "galatasaray" ? "Galatasaray" : m.team === "f1" ? "Formula 1" : "Türkiye A Milli",
        match: m.away ? `${m.home} - ${m.away}` : m.home,
        when: formatMatchWhen(m),
        date: m.dateKey,
        time: m.time,
        league: m.league,
        channels: formatMatchChannels(m),
      };
      if (wantsLineup && m.team !== "f1" && isLineupWindowOpen(m.timestampMs, nowMs)) {
        const lineup = await withAiTimeout(fetchMatchLineup(m), 4000).catch(() => null);
        if (lineup?.status === "confirmed" && (lineup.home || lineup.away)) {
          return {
            ...base,
            lineup: {
              home: lineup.home ? { team: lineup.home.teamName, formation: lineup.home.formation, players: lineup.home.players.map(p => p.name) } : null,
              away: lineup.away ? { team: lineup.away.teamName, formation: lineup.away.formation, players: lineup.away.players.map(p => p.name) } : null,
            },
          };
        }
      }
      return base;
    }));
  },
  get_standings: async () => {
    const payload = await withAiTimeout(fetchStandings({ force: false }).catch(() => loadStandingsCache()), 5000);
    if (!payload) return null;
    return (payload.tables ?? []).map(t => ({
      league: t.title,
      key: t.key,
      rows: t.rows.slice(0, 12).map(r => ({ rank: r.rank, team: r.team, played: r.played, points: r.points, gd: r.goalDiff })),
    }));
  },
  get_prayer: () => {
    const config = loadPrayerConfig();
    const info = getTodayPrayerInfo(config);
    const logs = loadPrayerLogs();
    const today = localDateKey();
    const todayLog = logs.entries.find(l => l.date === today);
    const recentMissed = logs.entries
      .filter(l => l.date <= today)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 7)
      .map(l => {
        const trackedForDay = getTrackedPrayersForDate(l.date);
        return {
          date: l.date,
          prayed: trackedForDay.filter(p => l.prayers[p.name] === "prayed").map(p => p.label),
          missed: trackedForDay.filter(p => l.prayers[p.name] === "missed").map(p => p.label),
        };
      });
    return {
      city: info.city,
      date: today,
      times: info.items.map(p => ({ name: p.name, label: p.label, time: p.time })),
      nextPrayer: info.nextPrayer ? { label: info.nextPrayer.label, time: info.nextPrayer.time, remaining: formatRemainingTime(info.timeToNextMs) } : null,
      kerahat: info.kerahat.inKerahat ? { active: true, label: info.kerahat.label, remaining: formatRemainingTime(info.kerahat.remainingMs ?? 0) } : { active: false },
      todayTracked: getTrackedPrayersForDate(today).map(p => ({ name: p.name, label: p.label, status: todayLog?.prayers[p.name] ?? "unmarked" })),
      recent7Days: recentMissed,
    };
  },
  get_dorm_menu: async () => {
    const records = await withAiTimeout(fetchDormMenu(false).catch(() => loadDormMenuCache()), 5000);
    const todayKey = turkeyDateKey();
    const today = findMenuForDate(records, todayKey);
    return {
      todayDate: todayKey,
      today: today ? { date: today.date, isFallback: today.isFallback, breakfast: today.breakfastDishes, dinner: today.dinnerDishes } : null,
    };
  },
  get_pomodoro: () => {
    const snap = getPomodoroSnapshot();
    const logs = loadPomodoroLogs().entries;
    const today = localDateKey();
    const todayEntry = logs.find(d => d.date === today);
    const summary = buildPomodoroHistorySummary(logs, today);
    return {
      live: { mode: snap.mode, isRunning: snap.isRunning, timeLeftSeconds: snap.timeLeft, completedToday: snap.completedSessions, target: snap.target?.label ?? null },
      today: { sessions: todayEntry?.sessions ?? snap.completedSessions, minutes: todayEntry?.minutes ?? snap.completedSessions * 25 },
      thisWeek: { sessions: summary.weekSessions, minutes: summary.weekMinutes },
      thisMonth: { sessions: summary.monthSessions, minutes: summary.monthMinutes },
      streakDays: summary.streakDays,
      recentDays: logs.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 7).map(d => ({ date: d.date, sessions: d.sessions, minutes: d.minutes })),
    };
  },
  get_weather: async () => {
    const city = loadWeatherCity();
    const w = await withAiTimeout(fetchWeather(city), 5000);
    return {
      city: w.city,
      temperatureC: w.temperature,
      description: weatherDescription(w.code),
      apparentC: w.apparentTemperature ?? null,
      humidity: w.humidity ?? null,
      minC: w.tempMin ?? null,
      maxC: w.tempMax ?? null,
    };
  },
  get_rates: async () => {
    const r = await withAiTimeout(fetchRates(), 5000);
    return {
      date: r.date,
      rates: r.rates.map(item => ({ code: item.code, buying: item.buying, selling: item.selling, changePercent: item.changePercent ?? null })),
    };
  },
};
type ReadTools = typeof ackReadTools;
function hubTerms(text: string) { return searchTerms(text).filter(term => !/^(?:calisma|alan|alanlar|alanlarim|calismalar|calismalarim|kisayol|kisayollar|kisayollarim|neler|ac|acil|sabit|sik|kullanilan)$/.test(term)); }

async function collectDailyBriefingData(): Promise<Record<string, unknown>> {
  const nowMs = Date.now();
  const istNow = formatIstanbulNow(nowMs);
  const today = localDateKey();
  const tasksLoaded = loadTasks();
  const partitioned = tasksLoaded.locked ? null : partitionTasksForBriefing(tasksLoaded.entries, today);
  const compactTask = (t: { id: string; text: string; dueDate?: string | null; dueTime?: string | null; priority?: string }) => ({
    id: t.id,
    text: t.text,
    ...(t.dueDate ? { dueDate: t.dueDate } : {}),
    ...(t.dueTime ? { dueTime: t.dueTime } : {}),
    ...(t.priority === "important" ? { priority: "important" } : {}),
  });

  const studyLoaded = loadStudyPrograms();
  const attendance = loadStudyAttendanceSnapshot();
  const blocks = studyLoaded.locked ? [] : studyBlocks(studyLoaded.entries, new Date());
  const todayStudyBlocks = selectTodayStudyBlocks(blocks, today, attendance.map);

  const subsLoaded = loadSubscriptions();
  const upcomingSubscriptions7d = subsLoaded.locked ? [] : selectUpcomingSubscriptions(subsLoaded.entries, nowMs, 7);

  const inbox = loadInboxIndex();
  const pendingInboxCount = inbox ? inbox.filter((i) => !i.handled).length : null;

  let prayer: unknown = null;
  try { prayer = ackReadTools.get_prayer(); } catch {}

  let pomodoro: unknown = null;
  try { pomodoro = ackReadTools.get_pomodoro(); } catch {}

  const [dormMenu, matchesList, weather] = await Promise.all([
    ackReadTools.get_dorm_menu().catch(() => null),
    ackReadTools.get_matches("").catch(() => []),
    ackReadTools.get_weather().catch(() => null),
  ]);

  const todayMatches = Array.isArray(matchesList) ? matchesList.filter((m) => m.date === today) : [];
  const nextMatches = Array.isArray(matchesList) ? matchesList.slice(0, 3) : [];

  return {
    briefingType: "daily_summary",
    date: today,
    weekday: istNow.weekday,
    localTime: istNow.time,
    ...(partitioned
      ? {
          overdueTasks: partitioned.overdue.slice(0, 10).map(compactTask),
          todayTasks: partitioned.todayOpen.slice(0, 15).map(compactTask),
          importantUndatedTasks: partitioned.importantUndated.slice(0, 5).map(compactTask),
          completedTodayCount: partitioned.completedTodayCount,
        }
      : {}),
    todayStudyBlocks,
    upcomingSubscriptions7d,
    ...(prayer ? { prayer } : {}),
    ...(pomodoro ? { pomodoro } : {}),
    ...(dormMenu?.today ? { dormMenu: dormMenu.today } : {}),
    ...(todayMatches.length ? { todayMatches } : nextMatches.length ? { upcomingMatches: nextMatches } : {}),
    ...(weather ? { weather } : {}),
    ...(pendingInboxCount !== null && pendingInboxCount > 0 ? { pendingInboxCount } : {}),
  };
}

export async function collectAckContext(text: string, tools: ReadTools = ackReadTools, previousUserText?: string, evidence?: string): Promise<{ context: AckContext[]; warnings: string[] }> {
  if (evidence) {
    const sources = planAckSources(text);
    const source = sources.find(s => ["media","tasks","notes","projects","subscriptions","studyprograms","prayer","pomodoro"].includes(s)) ?? "activity";
    let data = JSON.stringify({ sorguSonucu: evidence });
    while (new TextEncoder().encode(data).length > 16000) {
      evidence = evidence.slice(0, Math.floor(evidence.length * 0.8));
      data = JSON.stringify({ sorguSonucu: evidence, kisaltildi: true });
    }
    const context: AckContext[] = [{ source, data }];
    const warnings: string[] = [];
    for (const source of externalSources(text)) {
      try {
        const data = source==="weather" ? await tools.get_weather() : source==="rates" ? await tools.get_rates()
          : source==="matches" ? await tools.get_matches(text) : source==="standings" ? await tools.get_standings() : await tools.get_dorm_menu();
        context.push({ source, data: redactSecrets(JSON.stringify(data??null)).slice(0,3600) });
      } catch { warnings.push(SOURCE_LABELS[source] + " alınamadı."); }
    }
    return { context, warnings };
  }
  if (tools === ackReadTools && isDailyBriefingQuery(text)) {
    const briefing = await collectDailyBriefingData();
    const serialized = redactSecrets(JSON.stringify(safeAiContext(briefing)));
    return { context: [{ source: "activity", data: serialized.slice(0, 14000) }], warnings: [] };
  }
  if (tools === ackReadTools && /ilgili ne kaydet|hakkinda ne kaydet|ne kaydetmisim/.test(normalizeAckText(text))) {
    const query = searchTerms(text).join(" ");
    if (query) {
      const { results, warnings } = searchLocal(query, ["projects", "tasks", "notes", "archive", "workspaces", "shortcuts"], 8);
      const groups = new Map<AckSource, unknown[]>();
      for (const result of results) {
        const record = { ...result.record } as Record<string, unknown>;
        if (result.source === "projects") delete record.folderPath;
        if (typeof record.content === "string") record.content = snippet(record.content, query);
        if (typeof record.description === "string") record.description = snippet(record.description, query);
        groups.set(result.source, [...(groups.get(result.source) ?? []), record]);
      }
      if (!groups.size) groups.set("projects", []);
      return { context: [...groups].map(([source, records]) => ({ source, data: redactSecrets(JSON.stringify(safeAiContext(records))).slice(0, 4000) })), warnings };
    }
  }
  const intelligence=tools===ackReadTools?buildIntelligenceContext(text):null;
  if(intelligence)return {context:[{source:"activity",data:JSON.stringify(safeAiContext(JSON.parse(intelligence.text)))}],warnings:[]};
  let sources = planAckSources(text);
  let queryText = text;
  if (!sources.length && previousUserText) {
    const prevSources = planAckSources(previousUserText);
    if (prevSources.length) {
      sources = prevSources;
      queryText = `${previousUserText} ${text}`;
    }
  }
  const context: AckContext[] = []; const warnings: string[] = [];
  let budget = 16000;
  if (sources.length > 6) warnings.push("Bir mesajda en fazla altı veri kaynağı kullanılabilir. Daha dar bir soru sorun.");
  for (const source of sources.slice(0, 6)) {
    try {
      let data: unknown;
      switch (source) {
        case "studyprograms": data = await tools.get_study_programs(queryText); break;
        case "media": data = await (tools.get_media_items ?? ackReadTools.get_media_items)(queryText); break;
        case "subscriptions": data=await tools.get_subscriptions(queryText);break;
        case "inbox": data=await tools.get_inbox();break;
        case "activity": data=await tools.get_activity();break;
        case "workspaces": data = await tools.search_workspaces(queryText); break;
        case "shortcuts": data = await tools.search_shortcuts(queryText); break;
        case "recent": data = await tools.get_recent_items(); break;
        case "pinned": data = await tools.get_pinned_items(); break;
        case "tasks": data = await tools.get_tasks(queryText); break;
        case "projects": {
          data = await tools.get_projects(queryText);
          // Only matching project records may bring matching notes/archive snippets.
          if (Array.isArray(data) && data.length && /ne kaydet|hakkinda|ilgili/.test(normalizeAckText(queryText))) {
            for (const project of data.slice(0, 2)) {
              const query = project.name;
              try { context.push({ source: "notes", data: redactSecrets(JSON.stringify(safeAiContext(await tools.get_notes(query)))).slice(0, 2000) }); } catch { warnings.push("İlgili notlara erişemedim."); }
              try { context.push({ source: "archive", data: redactSecrets(JSON.stringify(safeAiContext(await tools.get_archive_entries(query)))).slice(0, 2000) }); } catch { warnings.push("İlgili arşiv kayıtlarına erişemedim."); }
              budget -= 4000;
            }
          }
          break;
        }
        case "notes": data = await tools.get_notes(queryText); break;
        case "archive": data = await tools.get_archive_entries(queryText); break;
        case "files": data = await tools.get_files(queryText); break;
        case "speed": data = await tools.get_last_speed_test(); break;
        case "ip": data = await withAiTimeout(Promise.resolve(tools.get_ip_info(queryText)), 5000); break;
        case "settings": data = await tools.get_settings(); break;
        case "matches": data = await (tools.get_matches ?? ackReadTools.get_matches)(queryText); break;
        case "standings": data = await (tools.get_standings ?? ackReadTools.get_standings)(); break;
        case "prayer": data = await (tools.get_prayer ?? ackReadTools.get_prayer)(); break;
        case "dorm_menu": data = await (tools.get_dorm_menu ?? ackReadTools.get_dorm_menu)(); break;
        case "pomodoro": data = await (tools.get_pomodoro ?? ackReadTools.get_pomodoro)(); break;
        case "weather": data = await (tools.get_weather ?? ackReadTools.get_weather)(); break;
        case "rates": data = await (tools.get_rates ?? ackReadTools.get_rates)(); break;
      }
      const serialized = redactSecrets(JSON.stringify(safeAiContext(data)) ?? "null");
      if (budget > 0) { context.push({ source, data: serialized.slice(0, Math.min(6000, budget)) }); budget -= Math.min(serialized.length, 6000); }
    } catch { warnings.push(SOURCE_LABELS[source] + " bilgilerine şu anda erişemedim."); }
  }
  return { context, warnings };
}
function snippet(text: string, query: string): string { const term = searchTerms(query)[0]; const at = term ? normalizeAckText(text).indexOf(term) : 0; return text.slice(Math.max(0, at - 160), Math.max(0, at - 160) + 1200); }

import toolDefs from "./aiReadToolDefs.json";
import type { ChatLink, ChatSource } from "./aiChatSources";
import { localMediaDate, type MediaItem } from "./media";
import {
  formatIstanbulNow,
  normalizeTurkishAiText,
  partitionTasksForBriefing,
  selectTodayStudyBlocks,
  selectUpcomingSubscriptions,
} from "./dailyBriefing";
import { calculatePrayerTimes, type PrayerLogDay } from "./prayerTimes";
import { buildPomodoroHistorySummary, type PomodoroLogDay } from "./pomodoroHistory";
import { scrubPrivateText, scrubSync } from "./privacy";
import { isOccurrenceCompleted, scheduleDate } from "./recurrence";
import type { StudyAttendanceDay } from "./studyAttendance";
import { studyBlocks, type StudyProgram } from "./studyPrograms";
import type { Subscription } from "./subscriptions";
import { runCollectionTool, runRoutinesTool } from "./aiReadToolsExtra";

export type AiRecords = {
  media: MediaItem[];
  tasks: {
    id?: string;
    projectId?: string | null;
    lastCompletedAt?: number | null;
    text: string;
    completed: boolean;
    dueDate?: string | null;
    dueTime?: string | null;
    priority?: "normal" | "important";
    checklist?: { text: string; done?: boolean }[];
  }[];
  notes: {
    id?: string;
    projectId?: string | null;
    updatedAt?: number;
    title: string;
    content: string;
  }[];
  projects: { id?: string; name: string; description: string; nextStep?: string }[];
  subscriptions: Subscription[];
  studyprograms: StudyProgram[];
  attendance: StudyAttendanceDay[];
  prayer: PrayerLogDay[];
  pomodoro: PomodoroLogDay[];
  scratches: { id?: string; text: string; updatedAt?: number }[];
};

// Two tool rounds, followed by a tools-disabled answer on both clients.
export const MAX_TOOL_ROUNDS = 2;
export type AiReadOptions = { noteId?: string; query?: string; titlesOnly?: boolean };
export type AiReaderAsync = <K extends keyof AiRecords>(key: K, options?: AiReadOptions) => AiRecords[K] | Promise<AiRecords[K]>;
export type LiveInfoKind = "weather" | "rates" | "matches" | "standings" | "dorm_menu";
export type DesktopInfoKind = "archive" | "workspaces" | "shortcuts" | "speed" | "ip" | "inbox" | "recent";

export type AiToolEnv = {
  read: AiReaderAsync;
  now?: Date;
  prayerConfig?: { city: string; latitude: number; longitude: number } | null;
  live?: (kind: LiveInfoKind, query?: string) => Promise<unknown>;
  desktop?: (kind: DesktopInfoKind, query?: string) => Promise<unknown>;
};

export type AiToolCall = {
  id?: string;
  name: string;
  args?: Record<string, unknown>;
};

export type AiToolExecResult = {
  response: Record<string, unknown>;
  sources: ChatSource[];
  references: ChatLink[];
};

export const READ_TOOL_DECLARATIONS = toolDefs.declarations;
export const ALLOWED_READ_TOOL_NAMES = new Set(toolDefs.declarations.map((d) => d.name));

const norm = (s: string) => normalizeTurkishAiText(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const clampInt = (value: unknown, fallback: number, min: number, max: number): number => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
};
const str = (value: unknown, max = 200): string =>
  typeof value === "string" ? value.trim().slice(0, max) : "";
const isoDate = (value: unknown): string => {
  const s = str(value, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
};
const round = (n: number) => Number(n.toFixed(2));

function makeLinks(
  source: ChatLink["source"],
  rows: { id?: string; title?: string; text?: string; name?: string }[],
  max = 5,
): ChatLink[] {
  const out: ChatLink[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (out.length >= max) break;
    const label = row.title || row.text || row.name;
    if (!row.id || !label || seen.has(row.id)) continue;
    seen.add(row.id);
    out.push({ source, id: row.id, label: scrubPrivateText(label).slice(0, 90) });
  }
  return out;
}

/** Match against raw text without normalized-string offset drift. */
function extractSnippet(raw: string, query: string, maxLen = 700): string {
  const clean = scrubPrivateText(raw);
  if (clean.length <= maxLen) return clean;
  const q = norm(query);
  if (!q) return clean.slice(0, maxLen) + "…";
  const tokens = q.split(" ").filter((t) => t.length >= 2).sort((a, b) => b.length - a.length);
  const lower = clean.toLocaleLowerCase("tr-TR");
  let idx = -1;
  for (const tok of tokens) {
    idx = lower.indexOf(tok);
    if (idx >= 0) break;
    const lines = clean.split(/\r?\n/);
    let offset = 0;
    for (const line of lines) {
      if (norm(line).includes(tok)) {
        idx = offset;
        break;
      }
      offset += line.length + 1;
    }
    if (idx >= 0) break;
  }
  if (idx < 0) return clean.slice(0, maxLen) + "…";
  const start = Math.max(0, idx - 140);
  const end = Math.min(clean.length, start + maxLen);
  return (start > 0 ? "…" : "") + clean.slice(start, end) + (end < clean.length ? "…" : "");
}

export function matchesQuery(haystack: string, query: string): boolean {
  const q = norm(query);
  if (!q) return true;
  const h = norm(haystack);
  if (h.includes(q)) return true;
  const tokens = q.split(" ").filter((t) => t.length >= 2);
  return tokens.length > 0 && tokens.every((t) => h.includes(t));
}

export async function executeReadTool(call: AiToolCall, env: AiToolEnv): Promise<AiToolExecResult> {
  const name = call.name;
  const args = call.args && typeof call.args === "object" ? call.args : {};
  if (!ALLOWED_READ_TOOL_NAMES.has(name)) {
    return {
      response: { error: "Bu araç desteklenmiyor. Yalnızca salt-okunur araçlar kullanılabilir." },
      sources: [],
      references: [],
    };
  }

  const now = env.now ?? new Date();
  const nowMs = now.getTime();
  const today = localMediaDate(now);
  const istNow = formatIstanbulNow(nowMs);
  const sources = new Set<ChatSource>();
  const references: ChatLink[] = [];
  const warnings: string[] = [];

  async function safeRead<K extends keyof AiRecords>(key: K): Promise<AiRecords[K] | null> {
    try {
      const options = key !== "notes" ? undefined : name === "get_overview"
        ? { titlesOnly: true }
        : { noteId: str(args.note_id, 128), query: str(args.query) };
      const data = await env.read(key, options);
      sources.add(key === "attendance" ? "studyprograms" : key);
      return data;
    } catch {
      warnings.push(`${key} okunamadı`);
      return null;
    }
  }

  if (name === "query_collection") {
    return runCollectionTool({
      args, env, now, nowMs, today, weekday: istNow.weekday, sources, warnings, safeRead,
      str, isoDate, clampInt, round, matchesQuery, makeLinks,
    });
  }

  if (name === "query_routines") {
    return runRoutinesTool({
      args, env, now, nowMs, today, weekday: istNow.weekday, sources, warnings, safeRead,
      str, isoDate, clampInt, round, matchesQuery, makeLinks,
    });
  }

  if (name === "get_overview") {
    const [tasks, notes, projects, media, subs, programs, attendance, prayer, pomodoro, scratches] =
      await Promise.all([
        safeRead("tasks"),
        safeRead("notes"),
        safeRead("projects"),
        safeRead("media"),
        safeRead("subscriptions"),
        safeRead("studyprograms"),
        safeRead("attendance"),
        safeRead("prayer"),
        safeRead("pomodoro"),
        safeRead("scratches"),
      ]);

    const partitioned = tasks ? partitionTasksForBriefing(tasks, today) : null;
    const compactTask = (t: AiRecords["tasks"][number]) => ({
      id: t.id,
      text: t.text.slice(0, 140),
      dueDate: scheduleDate(t, nowMs) ?? t.dueDate ?? undefined,
      dueTime: t.dueTime ?? undefined,
      priority: t.priority,
    });
    if (partitioned) {
      references.push(
        ...makeLinks("tasks", [...partitioned.overdue, ...partitioned.todayOpen, ...partitioned.importantUndated], 4),
      );
    }

    const attMap = attendance?.find((d) => d.date === today)?.entries ?? {};
    const todayLessons = programs ? selectTodayStudyBlocks(studyBlocks(programs, now, [today]), today, attMap) : [];
    const upcomingSubs = subs ? selectUpcomingSubscriptions(subs, nowMs, 7).slice(0, 8) : [];
    const recentNotes = notes ? [...notes].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)).slice(0, 5) : [];
    if (recentNotes.length) references.push(...makeLinks("notes", recentNotes, 2));

    let prayerTimesInfo: unknown = undefined;
    if (env.prayerConfig) {
      try {
        const info = calculatePrayerTimes(env.prayerConfig.latitude, env.prayerConfig.longitude, now, env.prayerConfig.city);
        prayerTimesInfo = {
          city: info.city,
          times: info.items.map((p) => `${p.label}: ${p.time}`),
          next: info.nextPrayer ? `${info.nextPrayer.label} (${info.nextPrayer.time})` : null,
          kerahat: info.kerahat.inKerahat,
        };
      } catch {}
    }

    const pomoSummary = pomodoro ? buildPomodoroHistorySummary(pomodoro, today) : null;
    const todayPomo = pomodoro?.find((d) => d.date === today);

    const live: Record<string, unknown> = {};
    if (args.include_live === true && env.live) {
      const [weather, dormMenu, matches] = await Promise.all([
        env.live("weather").then((v) => { sources.add("weather"); return v; }).catch(() => null),
        env.live("dorm_menu").then((v) => { sources.add("dorm_menu"); return v; }).catch(() => null),
        env.live("matches").then((v) => { sources.add("matches"); return v; }).catch(() => null),
      ]);
      if (weather) live.weather = weather;
      if (dormMenu) live.dormMenu = dormMenu;
      if (matches) live.matches = matches;
    }

    return {
      response: scrubSync({
        today,
        weekday: istNow.weekday,
        time: istNow.time,
        counts: {
          tasks: tasks?.length ?? null,
          notes: notes?.length ?? null,
          projects: projects?.length ?? null,
          media: media?.length ?? null,
          subscriptions: subs?.length ?? null,
          studyPrograms: programs?.length ?? null,
          scratches: scratches?.length ?? null,
        },
        tasks: partitioned
          ? {
              overdueCount: partitioned.overdue.length,
              todayOpenCount: partitioned.todayOpen.length,
              completedTodayCount: partitioned.completedTodayCount,
              overdue: partitioned.overdue.slice(0, 8).map(compactTask),
              today: partitioned.todayOpen.slice(0, 12).map(compactTask),
              importantUndated: partitioned.importantUndated.slice(0, 5).map(compactTask),
            }
          : null,
        todayLessons,
        upcomingSubscriptions7d: upcomingSubs,
        projects: projects?.slice(0, 6).map((p) => ({ name: p.name, nextStep: p.nextStep || undefined, description: p.description.slice(0, 120) })) ?? null,
        recentNotes: recentNotes.map((n) => ({ id: n.id, title: n.title })),
        scratches: scratches?.slice(0, 6).map((s) => s.text.slice(0, 140)) ?? null,
        collectionSummary: media
          ? {
              total: media.length,
              movie: media.filter((m) => m.type === "movie").length,
              series: media.filter((m) => m.type === "series").length,
              book: media.filter((m) => m.type === "book").length,
              game: media.filter((m) => m.type === "game").length,
              inProgress: media.filter((m) => m.status === "in_progress" && !m.droppedAt).slice(0, 6).map((m) => `${m.title} (${m.progress || "devam"})`),
            }
          : null,
        prayer: { times: prayerTimesInfo, todayLog: prayer?.find((d) => d.date === today)?.prayers ?? null },
        pomodoro: pomoSummary
          ? {
              todaySessions: todayPomo?.sessions ?? 0,
              todayMinutes: todayPomo?.minutes ?? 0,
              weekMinutes: pomoSummary.weekMinutes,
              streakDays: pomoSummary.streakDays,
            }
          : null,
        ...(Object.keys(live).length ? { live } : {}),
        ...(warnings.length ? { warnings } : {}),
      }),
      sources: [...sources],
      references: references.slice(0, 5),
    };
  }

  if (name === "query_tasks") {
    const raw = await safeRead("tasks");
    if (!raw) return { response: { error: "Görevler okunamadı." }, sources: [...sources], references: [] };
    const status = str(args.status) || "open";
    const from = isoDate(args.date_from);
    const to = isoDate(args.date_to);
    const priority = str(args.priority);
    const assessment = str(args.assessment);
    const q = str(args.query);
    const limit = clampInt(args.limit, 30, 1, 60);

    let rows = raw.map((t) => ({
      ...t,
      effectiveDate: scheduleDate(t, nowMs) ?? t.dueDate ?? null,
      effectiveCompleted: isOccurrenceCompleted(t, nowMs),
    }));
    if (status === "open") rows = rows.filter((t) => !t.effectiveCompleted);
    else if (status === "completed") rows = rows.filter((t) => t.effectiveCompleted);
    else if (status === "overdue") rows = rows.filter((t) => !t.effectiveCompleted && !!t.effectiveDate && t.effectiveDate < today);

    if (from) rows = rows.filter((t) => !!t.effectiveDate && t.effectiveDate >= from);
    if (to) rows = rows.filter((t) => !!t.effectiveDate && t.effectiveDate <= to);
    if (priority === "important" || priority === "normal") rows = rows.filter((t) => (t.priority ?? "normal") === priority);
    if (assessment === "exam" || assessment === "homework") {
      rows = rows.filter((t) => {
        const tag = t.text.trim().match(/^(?:🎓\s*)?\[(Vize|Final|Büt|Quiz|Ödev|Sınav)\]/)?.[1];
        return Boolean(tag && (assessment === "homework" ? tag === "Ödev" : tag !== "Ödev"));
      });
    }
    if (q) {
      rows = rows.filter((t) => matchesQuery(`${t.text} ${(t.checklist ?? []).map((c) => c.text).join(" ")}`, q));
    }
    rows.sort((a, b) => (a.effectiveDate || "9999").localeCompare(b.effectiveDate || "9999"));
    const slice = rows.slice(0, limit);
    references.push(...makeLinks("tasks", slice, 5));

    return {
      response: scrubSync({
        today,
        totalMatched: rows.length,
        shown: slice.length,
        tasks: slice.map((t) => ({
          id: t.id,
          text: t.text,
          completed: t.effectiveCompleted,
          dueDate: t.effectiveDate,
          dueTime: t.dueTime ?? undefined,
          priority: t.priority,
          checklist: t.checklist?.length ? t.checklist.map((c) => c.text) : undefined,
        })),
      }),
      sources: [...sources],
      references,
    };
  }

  if (name === "query_notes") {
    const scope = str(args.scope) || "all";
    const q = str(args.query);
    const noteId = str(args.note_id, 128);
    const limit = clampInt(args.limit, 15, 1, 30);
    const out: Record<string, unknown> = {};

    if (scope === "notes" || scope === "all" || noteId) {
      const notes = await safeRead("notes");
      if (notes) {
        let matched = noteId ? notes.filter((n) => n.id === noteId) : notes;
        if (!noteId && q) matched = matched.filter((n) => matchesQuery(`${n.title} ${n.content}`, q));
        matched = [...matched].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
        const slice = matched.slice(0, limit);
        references.push(...makeLinks("notes", slice, 5));
        const contentBudget = noteId ? 4000 : slice.length <= 3 ? 1200 : 500;
        out.notes = {
          totalMatched: matched.length,
          items: slice.map((n) => ({
            id: n.id,
            title: n.title,
            content: extractSnippet(n.content, q, contentBudget),
            truncated: n.content.length > contentBudget,
          })),
        };
      }
    }
    if (!noteId && (scope === "projects" || scope === "all")) {
      const projects = await safeRead("projects");
      if (projects) {
        const matched = q ? projects.filter((p) => matchesQuery(`${p.name} ${p.description} ${p.nextStep ?? ""}`, q)) : projects;
        out.projects = {
          totalMatched: matched.length,
          items: matched.slice(0, limit).map((p) => ({
            id: p.id,
            name: p.name,
            description: p.description.slice(0, 400),
            nextStep: p.nextStep || undefined,
          })),
        };
      }
    }
    if (!noteId && (scope === "scratches" || scope === "all")) {
      const scratches = await safeRead("scratches");
      if (scratches) {
        const matched = q ? scratches.filter((s) => matchesQuery(s.text, q)) : scratches;
        out.scratches = { totalMatched: matched.length, items: matched.slice(0, limit).map((s) => s.text) };
      }
    }
    if (warnings.length) out.warnings = warnings;
    return { response: scrubSync(out), sources: [...sources], references: references.slice(0, 5) };
  }

  if (name === "get_live_info") {
    const kind = str(args.kind);
    const q = str(args.query);
    if (!env.live) {
      return { response: { error: "Canlı veri kaynağı bu ortamda kullanılamıyor." }, sources: [], references: [] };
    }
    const kinds: LiveInfoKind[] =
      kind === "all"
        ? ["weather", "rates", "matches", "standings", "dorm_menu"]
        : ["weather", "rates", "matches", "standings", "dorm_menu"].includes(kind)
          ? [kind as LiveInfoKind]
          : [];
    if (!kinds.length) return { response: { error: "Geçersiz canlı veri türü." }, sources: [], references: [] };
    const out: Record<string, unknown> = {};
    await Promise.all(
      kinds.map(async (k) => {
        try {
          out[k] = await env.live!(k, q);
          sources.add(k);
        } catch {
          out[k] = { error: "Alınamadı." };
        }
      }),
    );
    return { response: scrubSync(out), sources: [...sources], references: [] };
  }

  if (name === "get_desktop_info") {
    const kind = str(args.kind);
    const q = str(args.query);
    if (!env.desktop) {
      return {
        response: { unavailable: "Bu bilgi yalnızca ACKDeck Masaüstü uygulamasında mevcuttur." },
        sources: [],
        references: [],
      };
    }
    if (!["archive", "workspaces", "shortcuts", "speed", "ip", "inbox", "recent"].includes(kind)) {
      return { response: { error: "Geçersiz masaüstü veri türü." }, sources: [], references: [] };
    }
    try {
      const data = await env.desktop(kind as DesktopInfoKind, q);
      return { response: scrubSync({ kind, data }), sources: [], references: [] };
    } catch {
      return { response: { error: "Bu masaüstü verisine şu an erişilemedi." }, sources: [], references: [] };
    }
  }

  return { response: { error: "Bilinmeyen araç." }, sources: [], references: [] };
}

/** Bound serialized tool response size so Gemini payload stays within safe limits. */
export function boundToolResponse(response: Record<string, unknown>, maxBytes = 14000): Record<string, unknown> {
  const raw = JSON.stringify(response);
  if (new TextEncoder().encode(raw).length <= maxBytes) return response;
  return { truncated: true, summary: raw.slice(0, Math.floor(maxBytes * 0.75)) + "…" };
}

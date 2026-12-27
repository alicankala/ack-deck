import type { ChatLink, ChatSource } from "./aiChatSources";
import {
  effectiveMediaRating,
  lastMediaRating,
  localMediaDate,
  mediaRuns,
  type MediaItem,
} from "./media";
import { collectionStats } from "./mediaStats";
import { calculatePrayerTimes, getTrackedPrayersForDate } from "./prayerTimes";
import { buildPomodoroHistorySummary } from "./pomodoroHistory";
import { scrubSync } from "./privacy";
import { studyBlocks } from "./studyPrograms";
import { monthlyTotals, paymentOccurrence } from "./subscriptions";
import { weekDates } from "./weeklyPlan";
import type { AiRecords, AiToolEnv, AiToolExecResult } from "./aiReadTools";

type SafeRead = <K extends keyof AiRecords>(key: K) => Promise<AiRecords[K] | null>;

type ExtraHelpers = {
  args: Record<string, unknown>;
  env: AiToolEnv;
  now: Date;
  nowMs: number;
  today: string;
  weekday: string;
  sources: Set<ChatSource>;
  warnings: string[];
  safeRead: SafeRead;
  str: (value: unknown, max?: number) => string;
  isoDate: (value: unknown) => string;
  clampInt: (value: unknown, fallback: number, min: number, max: number) => number;
  round: (n: number) => number;
  matchesQuery: (haystack: string, query: string) => boolean;
  makeLinks: (
    source: ChatLink["source"],
    rows: { id?: string; title?: string; text?: string; name?: string }[],
    max?: number,
  ) => ChatLink[];
};

function dateRangeDates(from: string, to: string, maxDays = 31): string[] {
  if (!from || !to || from > to) return [];
  const start = new Date(`${from}T12:00:00`);
  const end = new Date(`${to}T12:00:00`);
  const out: string[] = [];
  for (let d = new Date(start); d <= end && out.length < maxDays; d.setDate(d.getDate() + 1)) {
    out.push(localMediaDate(d));
  }
  return out;
}

function finishedRunsOf(m: MediaItem) {
  const runs = mediaRuns(m);
  if (m.status !== "completed" && runs.length && !runs[runs.length - 1]?.end) runs.pop();
  return runs;
}

const runYearOf = (r: ReturnType<typeof mediaRuns>[number]): string =>
  r.isHistorical ? String(r.historicalYear ?? "") : (r.end ?? "").slice(0, 4);

const runDateOf = (r: ReturnType<typeof mediaRuns>[number]): string =>
  r.isHistorical ? String(r.historicalYear ?? "Geçmişte") : r.end || r.start || "";

export async function runCollectionTool(h: ExtraHelpers): Promise<AiToolExecResult> {
  const { args, now, sources, safeRead, str, clampInt, round, matchesQuery, makeLinks } = h;
  const items = await safeRead("media");
  if (!items) return { response: { error: "Koleksiyon okunamadı." }, sources: [...sources], references: [] };

  const mediaType = str(args.media_type) || "all";
  const status = str(args.status) || "all";
  const period = str(args.period) || "all";
  const year = str(args.year, 4);
  const yearFrom = str(args.year_from, 4);
  const yearTo = str(args.year_to, 4);
  const q = str(args.query);
  const sortBy = str(args.sort_by) || (q ? "recent" : "rating_desc");
  const includeStats = args.include_stats !== false;
  const limit = clampInt(args.limit, 25, 1, 50);

  let filtered = items.slice();
  if (["movie", "series", "book", "game"].includes(mediaType)) {
    filtered = filtered.filter((m) => m.type === mediaType);
  }
  if (status === "dropped") filtered = filtered.filter((m) => Boolean(m.droppedAt));
  else if (["completed", "in_progress", "planned"].includes(status)) {
    filtered = filtered.filter((m) => m.status === status && !m.droppedAt);
  }
  if (period === "history") {
    filtered = filtered.filter((m) => Boolean(m.isHistorical) || finishedRunsOf(m).some((r) => r.isHistorical));
  } else if (period === "current") {
    filtered = filtered.filter((m) => !m.isHistorical);
  }
  if (q) {
    filtered = filtered.filter((m) =>
      matchesQuery([m.title, m.creator, m.director, m.review, m.year].filter(Boolean).join(" "), q),
    );
  }

  const yearMatch = (y: string) => {
    if (!y) return false;
    if (year && y !== year) return false;
    if (yearFrom && y < yearFrom) return false;
    if (yearTo && y > yearTo) return false;
    return true;
  };
  if (year || yearFrom || yearTo) {
    filtered = filtered.filter((m) => {
      const runs = finishedRunsOf(m);
      const runMatch = runs.some((r) => yearMatch(runYearOf(r)));
      const releaseMatch = yearMatch((m.year ?? "").match(/\d{4}/)?.[0] ?? "");
      return runMatch || releaseMatch;
    });
  }

  const scoreOf = (m: MediaItem) => lastMediaRating(m) ?? effectiveMediaRating(m);
  filtered.sort((a, b) => {
    if (sortBy === "rating_asc") return (scoreOf(a) ?? 11) - (scoreOf(b) ?? 11);
    if (sortBy === "title") return a.title.localeCompare(b.title, "tr-TR");
    if (sortBy === "recent") return (b.completedDate || "").localeCompare(a.completedDate || "") || b.updatedAt - a.updatedAt;
    return (scoreOf(b) ?? -1) - (scoreOf(a) ?? -1);
  });

  const slice = filtered.slice(0, limit);
  const references = makeLinks("media", slice, 5);

  const out: Record<string, unknown> = {
    totalInCollection: items.length,
    totalMatched: filtered.length,
    shown: slice.length,
    items: slice.map((m) => {
      const runs = finishedRunsOf(m);
      const rating = scoreOf(m);
      return {
        id: m.id,
        type: m.type,
        title: m.title,
        year: m.year,
        status: m.droppedAt ? "dropped" : m.status,
        rating,
        isHistorical: m.isHistorical || undefined,
        historicalYear: m.historicalYear,
        completedDate: m.completedDate,
        creator: m.director || m.creator || undefined,
        progress: m.progress || undefined,
        runs:
          runs.length > 1 || m.isHistorical
            ? runs.map((r) => ({ date: runDateOf(r), rating: r.rating, isHistorical: r.isHistorical || undefined }))
            : undefined,
        seasonRatings: m.seasonRatings?.length ? m.seasonRatings : undefined,
        review: m.review ? m.review.slice(0, 260) : undefined,
      };
    }),
  };

  if (includeStats) {
    const stats = collectionStats(filtered, now);
    const yearly = [...stats.periods.entries()]
      .filter(([k]) => k.length === 4)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([yr, counts]) => ({ year: yr, ...counts }));
    out.stats = {
      completedWorks: stats.works,
      totalFinishes: stats.totals.total,
      byType: { movie: stats.totals.movie, series: stats.totals.series, book: stats.totals.book, game: stats.totals.game },
      averageRating: stats.average !== undefined ? round(stats.average) : null,
      thisMonthFinishes: stats.periods.get(stats.month)?.total ?? 0,
      thisYearFinishes: stats.periods.get(stats.year)?.total ?? 0,
      noYearFinishes: stats.noYear,
      byYear: yearly,
    };
  }

  return { response: scrubSync(out), sources: [...sources], references };
}

export async function runRoutinesTool(h: ExtraHelpers): Promise<AiToolExecResult> {
  const { args, env, now, nowMs, today, weekday, sources, warnings, safeRead, str, isoDate, round, matchesQuery, makeLinks } = h;
  const topic = str(args.topic) || "all";
  const from = isoDate(args.date_from);
  const to = isoDate(args.date_to);
  const q = str(args.query);
  const out: Record<string, unknown> = { today, weekday };
  const references: ChatLink[] = [];

  if (topic === "study" || topic === "all") {
    const [programs, attendance] = await Promise.all([safeRead("studyprograms"), safeRead("attendance")]);
    if (programs) {
      const matched = q
        ? programs.filter((p) => matchesQuery(p.name, q) || p.sessions.some((s) => matchesQuery(`${s.subject} ${s.topic}`, q)))
        : programs;
      const dates = from && to ? dateRangeDates(from, to) : from ? [from] : weekDates(now);
      const attLookup = new Map((attendance ?? []).flatMap((day) => Object.entries(day.entries)));
      const blocks = studyBlocks(matched, now, dates);
      let attended = 0, skipped = 0;
      for (const day of attendance ?? []) {
        if (from && day.date < from) continue;
        if (to && day.date > to) continue;
        for (const [blockId, entry] of Object.entries(day.entries)) {
          if (q && !matched.some((p) => blockId.startsWith(`${p.id}:`))) continue;
          if (entry.status === "attended") attended++;
          else skipped++;
        }
      }
      out.study = {
        programs: matched.map((p) => ({
          id: p.id,
          name: p.name,
          active: p.active,
          startDate: p.startDate,
          endDate: p.endDate,
          sessions: p.sessions,
        })),
        attendanceTotals: { attended, skipped },
        blocks: blocks.slice(0, 40).map((b) => ({
          date: b.date,
          time: b.time && b.endTime ? `${b.time}-${b.endTime}` : `Gün içi (${b.minutes} dk)`,
          subject: b.label,
          topic: b.topic || undefined,
          status: attLookup.get(b.id)?.status ?? "pending",
        })),
      };
    }
  }

  if (topic === "pomodoro" || topic === "all") {
    const logs = await safeRead("pomodoro");
    if (logs) {
      const filtered = logs.filter((d) => (!from || d.date >= from) && (!to || d.date <= to));
      const summary = buildPomodoroHistorySummary(logs, today);
      out.pomodoro = {
        totalSessions: filtered.reduce((a, r) => a + r.sessions, 0),
        totalMinutes: filtered.reduce((a, r) => a + r.minutes, 0),
        weekMinutes: summary.weekMinutes,
        monthMinutes: summary.monthMinutes,
        streakDays: summary.streakDays,
        days: filtered.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 14),
      };
    }
  }

  if (topic === "prayer" || topic === "all") {
    const logs = await safeRead("prayer");
    let times: unknown = undefined;
    if (env.prayerConfig) {
      try {
        const targetDate = from ? new Date(`${from}T12:00:00`) : now;
        const info = calculatePrayerTimes(env.prayerConfig.latitude, env.prayerConfig.longitude, targetDate, env.prayerConfig.city);
        times = {
          city: info.city,
          date: localMediaDate(targetDate),
          items: info.items.map((p) => ({ label: p.label, time: p.time })),
          next: info.nextPrayer ? { label: info.nextPrayer.label, time: info.nextPrayer.time } : null,
          kerahat: info.kerahat.inKerahat ? { active: true, label: info.kerahat.label } : { active: false },
        };
      } catch {}
    }
    const filteredLogs = (logs ?? [])
      .filter((d) => (!from || d.date >= from) && (!to || d.date <= to))
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 14)
      .map((d) => {
        const tracked = getTrackedPrayersForDate(d.date);
        return {
          date: d.date,
          prayed: tracked.filter((p) => d.prayers?.[p.name] === "prayed").map((p) => p.label),
          missed: tracked.filter((p) => d.prayers?.[p.name] === "missed").map((p) => p.label),
        };
      });
    out.prayer = { times, logs: filteredLogs };
  }

  if (topic === "subscriptions" || topic === "all") {
    const subs = await safeRead("subscriptions");
    if (subs) {
      const matched = q ? subs.filter((s) => matchesQuery(s.name, q)) : subs;
      references.push(...makeLinks("subscriptions", matched, 5));
      out.subscriptions = {
        count: matched.length,
        monthlyTotals: monthlyTotals(matched).map(([currency, total]) => ({ currency, total: round(total) })),
        items: matched.slice(0, 25).map((s) => ({
          id: s.id,
          name: s.name,
          amount: s.amount,
          currency: s.currency,
          cycle: s.cycle,
          status: s.status,
          nextPayment: paymentOccurrence(s, nowMs - 1)?.date ?? s.nextPayment,
        })),
      };
    }
  }

  if (warnings.length) out.warnings = warnings;
  return { response: scrubSync(out), sources: [...sources], references: references.slice(0, 5) };
}

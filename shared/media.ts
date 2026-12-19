import { hasCredentials } from "./privacy";

export type MediaType = "movie" | "series" | "book" | "game";
export type MediaStatus = "completed" | "in_progress" | "planned";

export type SeasonRating = {
  season: number; // 1..100
  rating: number; // 0..10
};

export type MediaRun = {
  rating?: number;
  isHistorical?: boolean;
  historicalYear?: number;
  start?: string; // YYYY-MM-DD
  end?: string; // YYYY-MM-DD
};

export type MediaItem = {
  id: string;
  type: MediaType;
  title: string;
  status: MediaStatus;
  rating?: number; // 1-10
  seasonRatings?: SeasonRating[];
  totalSeasons?: number; // 1..100
  runtimeMinutes?: number; // 1..1440 (movies)
  director?: string; // movie director or series director/creator
  review?: string;
  progress?: string;
  currentSeason?: number; // 1..100
  currentEpisode?: number; // 0..10000
  currentPage?: number; // 0..100000
  totalPages?: number; // 1..100000
  droppedAt?: string; // YYYY-MM-DD
  runs?: MediaRun[];
  isHistorical?: boolean;
  historicalYear?: number;
  completedDate?: string; // YYYY-MM-DD
  posterUrl?: string;
  year?: string;
  creator?: string;
  imdbId?: string; // tt1234567
  imdbRating?: number; // 0-10
  imdbUpdatedAt?: number; // timestamp
  createdAt: number;
  updatedAt: number;
};

export const MEDIA_TYPE_LABELS: Record<MediaType, string> = {
  movie: "Film",
  series: "Dizi",
  book: "Kitap",
  game: "Oyun",
};

export const MEDIA_TYPE_ICONS: Record<MediaType, string> = {
  movie: "🎬",
  series: "📺",
  book: "📚",
  game: "🎮",
};

export const MEDIA_STATUS_LABELS: Record<MediaStatus, string> = {
  completed: "Bitirildi",
  in_progress: "Devam Ediyor",
  planned: "Listemde",
};

const MEDIA_ALLOWED_KEYS = new Set([
  "id",
  "type",
  "title",
  "status",
  "rating",
  "seasonRatings",
  "totalSeasons",
  "runtimeMinutes",
  "director",
  "review",
  "progress",
  "currentSeason",
  "currentEpisode",
  "currentPage",
  "totalPages",
  "droppedAt",
  "runs",
  "isHistorical",
  "historicalYear",
  "completedDate",
  "posterUrl",
  "year",
  "creator",
  "imdbId",
  "imdbRating",
  "imdbUpdatedAt",
  "createdAt",
  "updatedAt",
]);

function safeHttpsPoster(value: unknown): boolean {
  if (value === undefined || value === "") return true;
  if (typeof value !== "string" || value.length > 600 || hasCredentials(value)) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

const safeMediaText = (value: unknown, max: number, required = false): value is string =>
  typeof value === "string" &&
  value.length <= max &&
  (!required || !!value.trim()) &&
  !hasCredentials(value) &&
  !/(?:\b[A-Za-z]:[\\/]|\\\\)/.test(value);

const safeTimestamp = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15;

function validPeriod(value: Record<string, unknown>): boolean {
  if (value.isHistorical !== undefined && typeof value.isHistorical !== "boolean") return false;
  const year = value.historicalYear;
  return year === undefined || (value.isHistorical === true && typeof year === "number" &&
    Number.isInteger(year) && year >= 1000 && year <= new Date().getFullYear());
}

// Worker accepts 64 KiB per mutation. Reserve 1 KiB for its envelope and IDs.
export function mediaFitsSync(item: object & { runs?: unknown }): boolean {
  if (!Array.isArray(item.runs) || item.runs.length <= 50) return true;
  return new TextEncoder().encode(JSON.stringify(item)).byteLength <= 63 * 1024;
}

export const MEDIA_SIZE_NOTICE = "Kayıt eşitleme sınırını aşıyor. Geçmişin korunuyor.";

export function validMediaItem(v: unknown): v is MediaItem {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const item = v as Record<string, unknown>;
  if (!Object.keys(item).every((k) => MEDIA_ALLOWED_KEYS.has(k))) return false;
  if (typeof item.id !== "string" || !/^[a-zA-Z0-9_.-]{1,128}$/.test(item.id)) return false;
  if (!["movie", "series", "book", "game"].includes(String(item.type))) return false;
  if (!["completed", "in_progress", "planned"].includes(String(item.status))) return false;
  if (!safeMediaText(item.title, 300, true)) return false;
  if (item.rating !== undefined && (typeof item.rating !== "number" || !Number.isFinite(item.rating) || item.rating < 0 || item.rating > 10)) return false;
  if (item.seasonRatings !== undefined) {
    if (!Array.isArray(item.seasonRatings) || item.seasonRatings.length > 100) return false;
    const seenSeasons = new Set<number>();
    for (const entry of item.seasonRatings) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
      const rec = entry as Record<string, unknown>;
      const keys = Object.keys(rec);
      if (keys.length !== 2 || !keys.every((k) => k === "season" || k === "rating")) return false;
      if (typeof rec.season !== "number" || !Number.isInteger(rec.season) || rec.season < 1 || rec.season > 100) return false;
      if (typeof rec.rating !== "number" || !Number.isFinite(rec.rating) || rec.rating < 0 || rec.rating > 10) return false;
      if (seenSeasons.has(rec.season)) return false;
      seenSeasons.add(rec.season);
    }
  }
  if (
    item.totalSeasons !== undefined &&
    (typeof item.totalSeasons !== "number" ||
      !Number.isInteger(item.totalSeasons) ||
      item.totalSeasons < 1 ||
      item.totalSeasons > 100)
  ) {
    return false;
  }
  if (
    item.runtimeMinutes !== undefined &&
    (typeof item.runtimeMinutes !== "number" ||
      !Number.isInteger(item.runtimeMinutes) ||
      item.runtimeMinutes < 1 ||
      item.runtimeMinutes > 1440)
  ) {
    return false;
  }
  if (item.director !== undefined && !safeMediaText(item.director, 160)) return false;
  if (item.review !== undefined && !safeMediaText(item.review, 5000)) return false;
  if (item.progress !== undefined && !safeMediaText(item.progress, 200)) return false;
  if (item.currentSeason !== undefined && (typeof item.currentSeason !== "number" || !Number.isInteger(item.currentSeason) || item.currentSeason < 1 || item.currentSeason > 100)) return false;
  if (item.currentEpisode !== undefined && (typeof item.currentEpisode !== "number" || !Number.isInteger(item.currentEpisode) || item.currentEpisode < 0 || item.currentEpisode > 10000)) return false;
  if (item.currentPage !== undefined && (typeof item.currentPage !== "number" || !Number.isInteger(item.currentPage) || item.currentPage < 0 || item.currentPage > 100000)) return false;
  if (item.totalPages !== undefined && (typeof item.totalPages !== "number" || !Number.isInteger(item.totalPages) || item.totalPages < 1 || item.totalPages > 100000)) return false;
  if (item.droppedAt !== undefined && item.droppedAt !== "" && (typeof item.droppedAt !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(item.droppedAt))) return false;
  if (item.runs !== undefined) {
    if (!Array.isArray(item.runs)) return false;
    for (const run of item.runs) {
      if (!run || typeof run !== "object" || Array.isArray(run)) return false;
      const rec = run as Record<string, unknown>;
      if (!Object.keys(rec).every((k) => ["start", "end", "rating", "isHistorical", "historicalYear"].includes(k))) return false;
      if (!validPeriod(rec) || (rec.isHistorical && rec.end)) return false;
      if (rec.rating !== undefined && (typeof rec.rating !== "number" || !Number.isFinite(rec.rating) || rec.rating < 0 || rec.rating > 10)) return false;
      if (rec.start !== undefined && (typeof rec.start !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(rec.start))) return false;
      if (rec.end !== undefined && (typeof rec.end !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(rec.end))) return false;
    }
  }
  if (!mediaFitsSync(item)) return false;
  if (!validPeriod(item)) return false;
  if (item.completedDate !== undefined && item.completedDate !== "" && (typeof item.completedDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(item.completedDate))) return false;
  if (!safeHttpsPoster(item.posterUrl)) return false;
  if (item.year !== undefined && !safeMediaText(item.year, 24)) return false;
  if (item.creator !== undefined && !safeMediaText(item.creator, 160)) return false;
  if (item.imdbId !== undefined && (typeof item.imdbId !== "string" || !/^tt\d{5,12}$/.test(item.imdbId))) return false;
  if (item.imdbRating !== undefined && (typeof item.imdbRating !== "number" || !Number.isFinite(item.imdbRating) || item.imdbRating < 0 || item.imdbRating > 10)) return false;
  if (item.imdbUpdatedAt !== undefined && !safeTimestamp(item.imdbUpdatedAt)) return false;
  if (!safeTimestamp(item.createdAt) || !safeTimestamp(item.updatedAt)) return false;
  return true;
}

/** Local calendar date (YYYY-MM-DD) avoiding UTC midnight day shifts. */
export function localMediaDate(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Average of season ratings rounded to 1 decimal place, or undefined when empty. */
export function formatMovieRuntime(minutes?: number): string | undefined {
  if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes < 1) return undefined;
  const rounded = Math.round(minutes);
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hours === 0) return `${mins}dk`;
  if (mins === 0) return `${hours} s`;
  return `${hours} s ${mins}dk`;
}

export function seriesDisplaySeasonCount(
  item: Pick<MediaItem, "type" | "totalSeasons" | "seasonRatings">,
): number | undefined {
  if (item.type !== "series") return undefined;
  const ratedMax = item.seasonRatings?.reduce((max, s) => Math.max(max, s.season), 0) ?? 0;
  const total = typeof item.totalSeasons === "number" && item.totalSeasons >= 1 ? item.totalSeasons : 0;
  const count = Math.max(total, ratedMax);
  return count > 0 ? count : undefined;
}

export function averageSeasonRating(seasonRatings?: SeasonRating[]): number | undefined {
  if (!seasonRatings || seasonRatings.length === 0) return undefined;
  const sum = seasonRatings.reduce((acc, entry) => acc + entry.rating, 0);
  return Math.round((sum / seasonRatings.length) * 10) / 10;
}

/** Effective user rating: explicit overall rating if set, otherwise season average for series. */
export function effectiveMediaRating(
  item: Pick<MediaItem, "type" | "rating" | "seasonRatings">
): number | undefined {
  if (item.rating !== undefined) return item.rating;
  if (item.type === "series") return averageSeasonRating(item.seasonRatings);
  return undefined;
}

/** Normalize and sort season ratings by season number ascending. */
export function normalizeSeasonRatings(seasonRatings?: SeasonRating[]): SeasonRating[] | undefined {
  if (!seasonRatings || seasonRatings.length === 0) return undefined;
  const bySeason = new Map<number, number>();
  for (const entry of seasonRatings) {
    if (!Number.isInteger(entry.season) || entry.season < 1 || entry.season > 100) continue;
    if (!Number.isFinite(entry.rating)) continue;
    const clamped = Math.max(1, Math.min(10, Math.round(entry.rating * 10) / 10));
    bySeason.set(entry.season, clamped);
  }
  if (bySeason.size === 0) return undefined;
  return [...bySeason.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([season, rating]) => ({ season, rating }));
}

export function newMediaItem(type: MediaType = "movie"): MediaItem {
  return {
    id: typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `m-${Date.now()}`,
    type,
    title: "",
    status: "planned",
    review: "",
    progress: "",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export function mediaStatusLabel(item: Pick<MediaItem, "status" | "droppedAt">): string {
  return item.droppedAt ? "Yarım Bıraktım" : MEDIA_STATUS_LABELS[item.status];
}

export function mediaRewatchCount(item: Pick<MediaItem, "runs"> & Partial<Pick<MediaItem, "status">>): number {
  const runs = item.runs;
  if (!runs?.length) return 0;
  const pending = item.status === "planned" && !runs[runs.length - 1].start;
  return Math.max(0, runs.length - (pending ? 2 : 1));
}

export function incrementMediaProgress(item: MediaItem, now: number = Date.now()): MediaItem {
  if (item.type === "series" || item.type === "book") item = resumeMedia(item);
  if (item.type === "series") {
    let season = item.currentSeason;
    let episode = item.currentEpisode;
    if (season === undefined || episode === undefined) {
      const m = (item.progress ?? "").match(/S(\d+)\s*B(\d+)/i);
      if (m) {
        season = season ?? Math.max(1, Math.min(100, Number(m[1])));
        episode = episode ?? Math.max(0, Math.min(10000, Number(m[2])));
      } else {
        const bOnly = (item.progress ?? "").match(/(\d+)\s*\.?\s*b[oö]l[uü]m/i);
        season = season ?? 1;
        episode = episode ?? (bOnly ? Math.max(0, Number(bOnly[1])) : 0);
      }
    }
    const nextEp = Math.min(10000, episode + 1);
    return {
      ...item,
      status: "in_progress",
      droppedAt: undefined,
      currentSeason: season,
      currentEpisode: nextEp,
      progress: `S${season} B${nextEp}`,
      updatedAt: now,
    };
  }
  if (item.type === "book") {
    let page = item.currentPage;
    if (page === undefined) {
      const m = (item.progress ?? "").match(/(\d+)/);
      page = m ? Math.max(0, Number(m[1])) : 0;
    }
    const nextPage = item.totalPages ? Math.min(item.totalPages, page + 10) : Math.min(100000, page + 10);
    return {
      ...item,
      status: "in_progress",
      droppedAt: undefined,
      currentPage: nextPage,
      progress: item.totalPages ? `${nextPage} / ${item.totalPages} s.` : `${nextPage}. sayfa`,
      updatedAt: now,
    };
  }
  return item;
}

export function toggleMediaDropped(item: MediaItem, now: Date = new Date()): MediaItem {
  const isDropped = Boolean(item.droppedAt);
  return {
    ...(isDropped ? resumeMedia(item) : item),
    droppedAt: isDropped ? undefined : localMediaDate(now),
    updatedAt: now.getTime(),
  };
}

export function sanitizeMediaProgress(progress?: string): string | undefined {
  if (!progress) return undefined;
  const trimmed = progress.trim();
  if (trimmed === "Başlandı" || trimmed === "Yeniden başlandı") return undefined;
  return trimmed || undefined;
}

export function startMediaItem(item: MediaItem, now: number = Date.now()): MediaItem {
  return {
    ...resumeMedia(item),
    progress: sanitizeMediaProgress(item.progress),
    updatedAt: now,
  };
}

export function finishMediaDraft(item: MediaItem): MediaItem {
  return {
    ...item,
    status: "completed",
    droppedAt: undefined,
    rating: effectiveMediaRating(item),
    completedDate: item.isHistorical ? undefined : localMediaDate(),
  };
}

function roundProgressInt(value: number | undefined, min: number, max: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function prepareMediaSave(editor: MediaItem): MediaItem {
  const progress = editor.progress?.trim();
  const item: MediaItem = {
    ...editor,
    title: editor.title.trim(),
    posterUrl: editor.posterUrl?.trim() || undefined,
    year: editor.year?.trim() || undefined,
    creator: editor.creator?.trim() || undefined,
    director: editor.director?.trim() || undefined,
    currentSeason: roundProgressInt(editor.currentSeason, 1, 100),
    currentEpisode: roundProgressInt(editor.currentEpisode, 0, 10000),
    currentPage: roundProgressInt(editor.currentPage, 0, 100000),
    totalPages: roundProgressInt(editor.totalPages, 1, 100000),
    progress: editor.status === "completed" && (progress === "Başlandı" || progress === "Yeniden başlandı")
      ? undefined : progress || undefined,
    review: editor.review?.trim() || undefined,
    updatedAt: Date.now(),
  };
  if (item.type === "series" && (item.status !== "planned" || item.runs?.length)) item.seasonRatings = normalizeSeasonRatings(editor.seasonRatings);
  else delete item.seasonRatings;
  if (item.status === "completed") {
    item.rating = effectiveMediaRating(item);
    delete item.droppedAt;
  } else if (item.runs?.length) {
    item.rating = lastMediaRating(editor) ?? editor.rating;
  } else delete item.rating;
  if (item.isHistorical || item.status !== "completed") delete item.completedDate;
  const saved = saveMediaRun(item);
  if (!saved.completedDate) delete saved.completedDate;
  return saved;
}

/** Starting or resuming an unfinished work is not a second completion. */
export function resumeMedia(item: MediaItem): MediaItem {
  const next: MediaItem = { ...item, status: "in_progress" };
  delete next.isHistorical;
  delete next.historicalYear;
  delete next.droppedAt;
  delete next.completedDate;
  if (item.status === "planned" && item.runs?.length && !item.runs[item.runs.length - 1].start && !item.runs[item.runs.length - 1].end) {
    next.runs = [...item.runs.slice(0, -1), { start: localMediaDate() }];
  }
  return next;
}

function completedRun(item: MediaItem, start?: string): MediaRun {
  const run: MediaRun = {};
  if (start) run.start = start;
  if (item.isHistorical) {
    run.isHistorical = true;
    if (item.historicalYear) run.historicalYear = item.historicalYear;
  } else if (item.completedDate) run.end = item.completedDate;
  const rating = effectiveMediaRating(item);
  if (rating !== undefined) run.rating = rating;
  return run;
}

/** Only Tekrar Başla appends a run. Corrections replace the current snapshot. */
export function mediaRuns(item: MediaItem): MediaRun[] {
  const runs = item.runs?.slice() ?? [];
  if (item.status === "completed") {
    const last = runs.pop();
    const snapshot = completedRun(item, last?.start);
    // Older records may only carry the last completion date inside runs.
    if (last?.end && item.completedDate === undefined && !item.isHistorical) snapshot.end = last.end;
    runs.push(snapshot);
  }
  return runs;
}

export function saveMediaRun(item: MediaItem): MediaItem {
  if (!item.runs?.length || item.status !== "completed") return item;
  return { ...item, runs: mediaRuns(item) };
}

export function reopenMedia(item: MediaItem, status: "in_progress" | "planned" | "dropped"): MediaItem {
  const next = recordMediaRewatch(item);
  if (status === "planned") return { ...next, status, runs: [...next.runs!.slice(0, -1), {}] };
  if (status === "dropped") return { ...next, droppedAt: localMediaDate() };
  return next;
}

export function lastMediaRating(item: MediaItem): number | undefined {
  if (item.status === "completed") return effectiveMediaRating(item);
  const runs = item.runs;
  if (runs && runs.length > 1) return runs[runs.length - 2].rating ?? item.rating;
  return undefined;
}

export function recordMediaRewatch(item: MediaItem, now: Date = new Date()): MediaItem {
  if (item.status !== "completed") return item;
  return {
    ...resumeMedia(item),
    rating: effectiveMediaRating(item),
    runs: [...mediaRuns(item), { start: localMediaDate(now) }],
    currentSeason: item.type === "series" ? 1 : item.currentSeason,
    currentEpisode: item.type === "series" ? 0 : item.currentEpisode,
    currentPage: item.type === "book" ? 0 : item.currentPage,
    progress: item.type === "series" ? "S1 B0" : item.type === "book" ? "0. sayfa" : undefined,
    updatedAt: now.getTime(),
  };
}

export const MEDIA_STORAGE_KEY = "ack-deck.media-entries.v1";

export function readLegacyLocalMedia(): MediaItem[] {
  try {
    const storage = (globalThis as { localStorage?: { getItem(key: string): string | null } }).localStorage;
    const raw = storage ? storage.getItem(MEDIA_STORAGE_KEY) : null;
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const entries: MediaItem[] = [];
    const ids = new Set<string>();
    const now = Date.now();
    for (const rawRow of parsed) {
      const candidate =
        rawRow && typeof rawRow === "object" && !Array.isArray(rawRow)
          ? {
              ...(rawRow as Record<string, unknown>),
              createdAt:
                typeof (rawRow as Record<string, unknown>).createdAt === "number" &&
                Number.isSafeInteger((rawRow as Record<string, unknown>).createdAt)
                  ? (rawRow as Record<string, unknown>).createdAt
                  : now,
              updatedAt:
                typeof (rawRow as Record<string, unknown>).updatedAt === "number" &&
                Number.isSafeInteger((rawRow as Record<string, unknown>).updatedAt)
                  ? (rawRow as Record<string, unknown>).updatedAt
                  : now,
            }
          : rawRow;
      if (validMediaItem(candidate) && !ids.has(candidate.id)) {
        entries.push(candidate);
        ids.add(candidate.id);
      }
    }
    return entries;
  } catch {
    return [];
  }
}

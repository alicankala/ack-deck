import { hasCredentials } from "./privacy";

export type MediaType = "movie" | "series" | "book" | "game";
export type MediaStatus = "completed" | "in_progress" | "planned";

export type SeasonRating = {
  season: number; // 1..100
  rating: number; // 0..10
};

export type MediaItem = {
  id: string;
  type: MediaType;
  title: string;
  status: MediaStatus;
  rating?: number; // 1-10
  seasonRatings?: SeasonRating[];
  review?: string;
  progress?: string;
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
  "review",
  "progress",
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
  if (item.review !== undefined && !safeMediaText(item.review, 5000)) return false;
  if (item.progress !== undefined && !safeMediaText(item.progress, 200)) return false;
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
    status: "completed",
    rating: 8,
    review: "",
    progress: "",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

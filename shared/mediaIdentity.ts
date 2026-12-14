import type { MediaItem } from "./media";
import type { MediaSearchCandidate } from "./mediaSearch";

export const titleKey = (title: string) => title.toLowerCase().normalize("NFKD")
  .replace(/[\p{M}\p{P}\s]/gu, "");
const firstYear = (year?: string) => year?.match(/\d{4}/)?.[0];

export function exactCandidate(item: Pick<MediaItem, "title" | "year" | "type">, results: MediaSearchCandidate[]) {
  const year = firstYear(item.year);
  const matches = results.filter(c => c.imdbId && (!c.suggestedType || c.suggestedType === item.type)
    && titleKey(c.title) === titleKey(item.title) && (!year || firstYear(c.year) === year));
  return matches.length === 1 ? matches[0] : undefined;
}

export function sameFilm(a: MediaItem, b: MediaItem) {
  if (a.type !== "movie" || b.type !== "movie") return false;
  const year = firstYear(a.year);
  if (year && firstYear(b.year) && year !== firstYear(b.year)) return false;
  return Boolean(a.imdbId && a.imdbId === b.imdbId) ||
    Boolean(year && year === firstYear(b.year) && titleKey(a.title) === titleKey(b.title));
}

// Keep both source records intact. Only suppress empty watchlist copies beside a completed film.
export function collectionItems(items: MediaItem[]) {
  const finished = new Set<string>();
  const keys = (i: MediaItem) => [i.imdbId && i.imdbId + ":" + (i.year || ""), i.year && titleKey(i.title) + ":" + i.year]
    .filter((k): k is string => Boolean(k));
  for (const i of items) {
    if (i.type === "movie" && i.status === "completed") keys(i).forEach(key => finished.add(key));
  }
  return items.filter(i => i.type !== "movie" || i.status === "completed" || !i.imdbId ||
    i.review?.trim() || i.progress?.trim() || i.rating !== undefined || i.completedDate || i.droppedAt ||
    i.runs?.length || i.seasonRatings?.length || !keys(i).some(key => finished.has(key)));
}

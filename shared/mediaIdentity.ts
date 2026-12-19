import { MEDIA_SIZE_NOTICE, mediaFitsSync, prepareMediaSave, type MediaItem } from "./media";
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

export function sameWork(a: MediaItem, b: MediaItem): boolean {
  if (a.type !== b.type) return false;
  if (a.imdbId && b.imdbId) return a.imdbId === b.imdbId;
  const title = titleKey(a.title);
  if (!title || title !== titleKey(b.title)) return false;
  const year = firstYear(a.year);
  if (year && firstYear(b.year) && year !== firstYear(b.year)) return false;
  const creator = titleKey(a.creator || a.director || "");
  const other = titleKey(b.creator || b.director || "");
  if (creator && other && creator !== other) return false;
  return Boolean((year && year === firstYear(b.year)) || (creator && creator === other));
}

// A matching title alone is a hint, not proof (remakes, editions and namesakes).
export function possibleDuplicate(items: MediaItem[], draft: MediaItem) {
  const title = titleKey(draft.title);
  if (!title) return undefined;
  const saved = items.find(item => item.id === draft.id);
  if (saved && saved.title === draft.title && saved.type === draft.type && saved.year === draft.year &&
      saved.creator === draft.creator && saved.imdbId === draft.imdbId && saved.director === draft.director) return undefined;
  const exact = items.find(item => item.id !== draft.id && sameWork(item, draft));
  return exact ?? items.find(item => item.id !== draft.id && item.type === draft.type && (
    (titleKey(item.title) === title &&
      (!item.year || !draft.year || firstYear(item.year) === firstYear(draft.year)) &&
      (!item.imdbId || !draft.imdbId || item.imdbId === draft.imdbId))
  ));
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
    i.review?.trim() || i.progress?.trim() || i.rating !== undefined || i.isHistorical || i.completedDate || i.droppedAt ||
    i.runs?.length || i.seasonRatings?.length || !keys(i).some(key => finished.has(key)));
}

/** Normalizes and validates a media draft before saving across desktop and mobile. */
export function validateMediaSave(
  editor: MediaItem | null | undefined,
  items: MediaItem[],
): { ok: true; item: MediaItem } | { ok: false; error?: string } {
  if (!editor || !editor.title.trim()) return { ok: false };
  const cleanItem = prepareMediaSave(editor);
  if (!mediaFitsSync(cleanItem)) {
    return { ok: false, error: MEDIA_SIZE_NOTICE };
  }
  const duplicate = possibleDuplicate(items, cleanItem);
  if (duplicate && sameWork(duplicate, cleanItem)) {
    return { ok: false, error: "Bu eser koleksiyonunda zaten var." };
  }
  return { ok: true, item: cleanItem };
}

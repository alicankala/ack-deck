import type { MediaItem } from "./media";
import { fetchMediaDetails, searchMediaCatalog } from "./mediaSearch";

const REFRESH_STALE_MS = 7 * 86400 * 1000;
const BATCH_SIZE = 3;
const BATCH_PAUSE_MS = 250;

export function needsMediaMetadataRefresh(item: MediaItem, now = Date.now()): boolean {
  if (item.type !== "movie" && item.type !== "series") return false;
  if (!item.imdbId || item.imdbRating === undefined) return true;
  if (!item.director?.trim()) return true;
  if (item.type === "series" && item.totalSeasons === undefined) return true;
  if (item.type === "movie" && item.runtimeMinutes === undefined) return true;
  if (!item.imdbUpdatedAt || now - item.imdbUpdatedAt > REFRESH_STALE_MS) return true;
  return false;
}

export async function refreshMediaItemMetadata(item: MediaItem): Promise<MediaItem | null> {
  if (item.type !== "movie" && item.type !== "series") return null;

  let activeImdbId = item.imdbId;
  let matchedPoster = item.posterUrl;
  let matchedYear = item.year;
  let matchedCreator = item.creator;

  if (!activeImdbId && item.title.trim().length >= 2) {
    const candidates = await searchMediaCatalog(item.type, item.title);
    const matched = candidates.find((c) => c.imdbId);
    if (matched?.imdbId) {
      activeImdbId = matched.imdbId;
      if (!matchedPoster && matched.posterUrl) matchedPoster = matched.posterUrl;
      if (!matchedYear && matched.year) matchedYear = matched.year;
      if (!matchedCreator && matched.creator) matchedCreator = matched.creator;
    }
  }

  if (!activeImdbId) return null;

  const details = await fetchMediaDetails(activeImdbId, { type: item.type });

  const nextRating = details.rating !== undefined ? details.rating : item.imdbRating;
  const nextSeasons =
    item.type === "series" && details.totalSeasons !== undefined
      ? details.totalSeasons
      : item.totalSeasons;
  const nextRuntime =
    item.type === "movie" && details.runtimeMinutes !== undefined && item.runtimeMinutes === undefined
      ? details.runtimeMinutes
      : item.runtimeMinutes;
  const nextDirector =
    details.director && !item.director?.trim() ? details.director : item.director;

  const changed =
    activeImdbId !== item.imdbId ||
    nextRating !== item.imdbRating ||
    nextSeasons !== item.totalSeasons ||
    nextRuntime !== item.runtimeMinutes ||
    nextDirector !== item.director ||
    matchedPoster !== item.posterUrl ||
    matchedYear !== item.year ||
    matchedCreator !== item.creator;

  if (!changed) return null;

  return {
    ...item,
    imdbId: activeImdbId,
    ...(nextRating !== undefined ? { imdbRating: nextRating } : {}),
    ...(nextSeasons !== undefined ? { totalSeasons: nextSeasons } : {}),
    ...(nextRuntime !== undefined ? { runtimeMinutes: nextRuntime } : {}),
    ...(nextDirector ? { director: nextDirector } : {}),
    ...(matchedPoster ? { posterUrl: matchedPoster } : {}),
    ...(matchedYear ? { year: matchedYear } : {}),
    ...(matchedCreator ? { creator: matchedCreator } : {}),
    imdbUpdatedAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export async function refreshMediaCollectionMetadata(
  items: MediaItem[],
  onItemUpdated: (updated: MediaItem) => Promise<void> | void,
): Promise<{ checkedCount: number; updatedCount: number }> {
  const targets = items.filter((item) => needsMediaMetadataRefresh(item));
  let updatedCount = 0;

  for (let i = 0; i < targets.length; i += BATCH_SIZE) {
    const batch = targets.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      batch.map((item) => refreshMediaItemMetadata(item).catch(() => null)),
    );
    for (const updated of results) {
      if (updated) {
        updatedCount += 1;
        await onItemUpdated(updated);
      }
    }
    if (i + BATCH_SIZE < targets.length) {
      await new Promise((r) => setTimeout(r, BATCH_PAUSE_MS));
    }
  }

  return { checkedCount: targets.length, updatedCount };
}

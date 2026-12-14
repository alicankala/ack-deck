import { exactCandidate, titleKey } from "./mediaIdentity";
import type { MediaItem } from "./media";
import { fetchMediaDetails, searchMediaCatalog } from "./mediaSearch";

const REFRESH_STALE_MS = 7 * 86400 * 1000;
const BATCH_SIZE = 3;
const BATCH_PAUSE_MS = 250;

export function needsMediaMetadataRefresh(item: MediaItem, now = Date.now()): boolean {
  if (item.type !== "movie" && item.type !== "series") return false;
  if (!item.posterUrl || !item.creator || !item.imdbId || item.imdbRating === undefined) return true;
  if (!item.director?.trim()) return true;
  if (item.type === "series" && item.totalSeasons === undefined) return true;
  if (item.type === "movie" && item.runtimeMinutes === undefined) return true;
  if (!item.imdbUpdatedAt || now - item.imdbUpdatedAt > REFRESH_STALE_MS) return true;
  return false;
}

export async function lookupMetadata(item: MediaItem, options: { force?: boolean; verify?: boolean; signal?: AbortSignal } = {}) {
  if (item.type !== "movie" && item.type !== "series") return null;
  const { signal, force, verify } = options;
  let id = item.imdbId;
  let match;
  if (!id || verify || !item.posterUrl || !item.creator || !item.year) {
    const results = await searchMediaCatalog(item.type, item.title, signal);
    const exact = exactCandidate(item, results);
    let byId = results.find(c => id && c.imdbId === id);
    if (id && !byId && (!item.posterUrl || !item.creator || (exact && exact.imdbId !== id))) {
      byId = (await searchMediaCatalog(item.type, id, signal)).find(c => c.imdbId === id);
    }
    // Only replace a stored ID when the catalog confirms the conflict and a unique alternative.
    const conflict = item.type === "movie" && item.year && byId?.year && byId.year !== item.year;
    if (conflict && !exact) return null;
    match = !id || conflict ? exact : byId;
    if (match?.imdbId) id = match.imdbId;
  }
  if (!id || signal?.aborted) return null;
  const details = await fetchMediaDetails(id, { type: item.type, signal, force });
  const received = Object.values(details).some(value => value !== undefined);
  const corrected = Boolean(item.imdbId && item.imdbId !== id);
  if (signal?.aborted || (!received && !match)) return null;
  const next = { ...item, imdbId: id };
  if (corrected) {
    delete next.imdbRating;
    delete next.imdbUpdatedAt;
    delete next.director;
    delete next.runtimeMinutes;
    delete next.creator;
    delete next.posterUrl;
  }
  if (!next.posterUrl && match?.posterUrl) next.posterUrl = match.posterUrl;
  if (!next.creator && match?.creator) next.creator = match.creator;
  if (!next.year && match?.year) next.year = match.year;
  if (details.rating !== undefined) next.imdbRating = details.rating;
  if (details.director && (force || !next.director)) next.director = details.director;
  if (item.type === "movie" && details.runtimeMinutes && (force || !next.runtimeMinutes)) next.runtimeMinutes = details.runtimeMinutes;
  if (item.type === "series" && details.totalSeasons) next.totalSeasons = details.totalSeasons;
  const changed = JSON.stringify(item) !== JSON.stringify(next);
  if (!changed && !received) return null;
  if (details.rating !== undefined) next.imdbUpdatedAt = Date.now();
  return { item: next, changed };
}

export async function refreshMediaItemMetadata(item: MediaItem): Promise<MediaItem | null> {
  const result = await lookupMetadata(item, { verify: true });
  return result?.changed ? { ...result.item, updatedAt: Date.now() } : null;
}

// Check conflicting IDs first, then fill in films previously added without poster or credits.
export async function backfillCollection(items: MediaItem[], raw: MediaItem[], signal: AbortSignal,
  save: (original: MediaItem, updated: MediaItem) => void | Promise<void>) {
  const key = (i: MediaItem) => titleKey(i.title) + ":" + i.year;
  const ids = new Map<string, string>();
  const conflicts = new Set<string>();
  for (const i of raw) {
    if (i.type !== "movie" || !i.year || !i.imdbId) continue;
    const k = key(i);
    if (ids.has(k) && ids.get(k) !== i.imdbId) conflicts.add(k);
    ids.set(k, i.imdbId);
  }
  const priority = (i: MediaItem) => i.type === "movie" && conflicts.has(key(i)) ? 0 : !i.posterUrl ? 1 : 2;
  const targets = items.filter(i => priority(i) === 0 || needsMediaMetadataRefresh(i))
    .sort((a, b) => priority(a) - priority(b));
  for (const item of targets) {
    if (signal.aborted) break;
    try {
      const result = await lookupMetadata(item, { verify: true, signal });
      if (result?.changed && !signal.aborted) await save(item, { ...result.item, updatedAt: Date.now() });
    } catch {
      // Offline or concurrently edited. Leave the original untouched for the next refresh.
    }
    if (!signal.aborted) await new Promise(resolve => setTimeout(resolve, 1600));
  }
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

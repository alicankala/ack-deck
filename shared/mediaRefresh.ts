import { exactCandidate, titleKey } from "./mediaIdentity";
import type { MediaItem } from "./media";
import { fetchMediaDetails, searchMediaCatalog } from "./mediaSearch";

const REFRESH_STALE_MS = 7 * 86400 * 1000;
const BATCH_SIZE = 3;
const BATCH_PAUSE_MS = 250;

const retryKey = "ack.mediaChecks.v1";
const checks = new Map<string, number>();
const persist = typeof location !== "undefined" && !location.search.includes("preview=1");
if (persist) {
  try {
    for (const [key, until] of JSON.parse(window.localStorage.getItem(retryKey) || "[]")) {
      if (typeof until === "number" && until > Date.now()) checks.set(key, until);
    }
  } catch { /* Optional cache. */ }
}
const checkKey = (i: MediaItem) => [i.id, i.imdbId, i.updatedAt].join(":");
function deferCheck(item: MediaItem, delay: number) {
  checks.set(checkKey(item), Date.now() + delay);
  if (persist) {
    try { window.localStorage.setItem(retryKey, JSON.stringify([...checks].slice(-1000))); }
    catch { /* Memory fallback. */ }
  }
}

export function needsMediaMetadataRefresh(item: MediaItem, now = Date.now()): boolean {
  if (item.type !== "movie" && item.type !== "series") return false;
  if ((checks.get(checkKey(item)) ?? 0) > now) return false;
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

type Save = (original: MediaItem, updated: MediaItem) => boolean | void | Promise<boolean | void>;
async function checkItem(item: MediaItem, save: Save, signal?: AbortSignal) {
  try {
    const result = await lookupMetadata(item, { verify: true, signal });
    if (signal?.aborted) return "failed";
    if (!result) {
      deferCheck(item, 15 * 60000);
      return "failed";
    }
    const updated = result.changed ? { ...result.item, updatedAt: Date.now() } : item;
    if (result.changed && await save(item, updated) === false) return "unsaved";
    deferCheck(updated, needsMediaMetadataRefresh(result.item) ? 86400000 : REFRESH_STALE_MS);
    return result.changed ? "updated" : "unchanged";
  } catch {
    if (!signal?.aborted) deferCheck(item, 15 * 60000);
    return "failed";
  }
}

// Check conflicting IDs first, then fill in films previously added without poster or credits.
export async function backfillCollection(items: MediaItem[], raw: MediaItem[], signal: AbortSignal,
  save: Save) {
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
    await checkItem(item, save, signal);
    if (!signal.aborted) await new Promise(resolve => setTimeout(resolve, 1600));
  }
}

export async function refreshMediaCollectionMetadata(items: MediaItem[], save: Save) {
  const targets = items.filter(item => needsMediaMetadataRefresh(item));
  const counts = { checked: targets.length, updated: 0, unchanged: 0, failed: 0, unsaved: 0 };
  // Keep writes sequential so mobile mutations cannot overwrite each other.
  let writes = Promise.resolve();
  const enqueue: Save = (original, updated) => {
    const task = writes.then(() => save(original, updated)).catch(() => false);
    writes = task.then(() => {});
    return task;
  };
  for (let i = 0; i < targets.length; i += BATCH_SIZE) {
    const results = await Promise.all(targets.slice(i, i + BATCH_SIZE).map(item => checkItem(item, enqueue)));
    for (const outcome of results) counts[outcome]++;
    if (i + BATCH_SIZE < targets.length) await new Promise(r => setTimeout(r, BATCH_PAUSE_MS));
  }
  return counts;
}

export function refreshSummary(c: Awaited<ReturnType<typeof refreshMediaCollectionMetadata>>) {
  return c.checked + " eser kontrol edildi. " + [
    c.updated && c.updated + " güncellendi",
    c.unchanged && c.unchanged + " değişmedi",
    c.failed && c.failed + " sorgulanamadı",
    c.unsaved && c.unsaved + " kaydedilemedi"
  ].filter(Boolean).join(", ") + ".";
}

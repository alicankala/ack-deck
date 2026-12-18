import { ensureSyncTables } from "./sync";
import type { MediaItem } from "../../shared/media";
import type { Env } from "./types";

export type UpcomingMediaRelease = {
  mediaId: string;
  title: string;
  season: number;
  episode: number;
  episodeName: string;
  airDate: string; // YYYY-MM-DD
  airStamp?: string;
};

type CachedShowRelease = {
  checkedAt: number;
  next: {
    season: number;
    episode: number;
    episodeName: string;
    airDate: string;
    airStamp?: string;
  } | null;
};

type MediaReleaseCacheDoc = {
  cursor: number;
  items: Record<string, CachedShowRelease>;
};

export const MEDIA_RELEASES_CACHE_KEY = "media-releases:cache";
const CACHE_TTL_SEC = 12 * 3600;
const CACHE_TTL_MS = CACHE_TTL_SEC * 1000;
const CACHE_STORE_TTL_SEC = 48 * 3600;

function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

function cacheIdForItem(item: Pick<MediaItem, "title" | "imdbId">): string {
  return item.imdbId && /^tt\d{5,12}$/.test(item.imdbId) ? item.imdbId : slugifyTitle(item.title);
}

async function fetchTvMazeNextEpisode(
  item: Pick<MediaItem, "title" | "imdbId">,
  fetcher: typeof fetch,
): Promise<CachedShowRelease["next"]> {
  const url =
    item.imdbId && /^tt\d{5,12}$/.test(item.imdbId)
      ? `https://api.tvmaze.com/lookup/shows?imdb=${encodeURIComponent(item.imdbId)}&embed=nextepisode`
      : item.title.trim()
        ? `https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(item.title.trim())}&embed=nextepisode`
        : null;
  if (!url) return null;

  try {
    const res = await fetcher(url, {
      headers: { Accept: "application/json", "User-Agent": "ACKDeck/2.6" },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      _embedded?: {
        nextepisode?: {
          season?: number;
          number?: number;
          name?: string;
          airdate?: string;
          airstamp?: string;
        };
      };
    };
    const ep = data?._embedded?.nextepisode;
    if (
      ep &&
      typeof ep.season === "number" &&
      typeof ep.number === "number" &&
      typeof ep.airdate === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(ep.airdate)
    ) {
      return {
        season: ep.season,
        episode: ep.number,
        episodeName: typeof ep.name === "string" ? ep.name.slice(0, 120) : "",
        airDate: ep.airdate,
        airStamp: typeof ep.airstamp === "string" ? ep.airstamp : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function collectUpcomingMediaReleases(
  env: Env,
  maxLiveFetches = 8,
  fetcher: typeof fetch = fetch,
  now = Date.now(),
): Promise<UpcomingMediaRelease[]> {
  const query = () => env.DB.prepare(
    "SELECT id, data FROM media_items WHERE kind='mediaItems' AND deleted=0 AND json_valid(data) AND json_extract(data,'$.type')='series' AND json_extract(data,'$.status')!='completed' AND json_extract(data,'$.droppedAt') IS NULL ORDER BY updated_at DESC LIMIT 60",
  ).all<{ id: string; data: string }>();

  const rows = await query().catch(async error => {
    if (!String(error).includes("no such table: media_items")) throw error;
    await ensureSyncTables(env);
    return query();
  });
  const activeSeries: MediaItem[] = [];
  for (const row of rows.results) {
    try {
      const item = JSON.parse(row.data) as MediaItem;
      if (item.type === "series" && item.status !== "completed" && !item.droppedAt && item.title?.trim()) {
        activeSeries.push(item);
      }
    } catch {}
  }

  if (activeSeries.length === 0) return [];

  let cacheDoc: MediaReleaseCacheDoc = { cursor: 0, items: {} };
  try {
    const raw = (await env.ATTACHMENTS.get(MEDIA_RELEASES_CACHE_KEY, "json")) as Partial<MediaReleaseCacheDoc> | null;
    if (raw && typeof raw === "object") {
      cacheDoc = {
        cursor: typeof raw.cursor === "number" && Number.isInteger(raw.cursor) && raw.cursor >= 0 ? raw.cursor : 0,
        items: raw.items && typeof raw.items === "object" && !Array.isArray(raw.items) ? { ...raw.items } : {},
      };
    }
  } catch {}

  const total = activeSeries.length;
  const startCursor = cacheDoc.cursor % total;
  let nextCursor = startCursor;
  let liveFetches = 0;
  let dirty = false;

  for (let offset = 0; offset < total && liveFetches < maxLiveFetches; offset++) {
    const idx = (startCursor + offset) % total;
    const item = activeSeries[idx];
    const cacheId = cacheIdForItem(item);
    if (!cacheId) continue;

    const existing = cacheDoc.items[cacheId];
    const isFresh = Boolean(existing && now - existing.checkedAt < CACHE_TTL_MS);
    if (!isFresh) {
      liveFetches++;
      const next = await fetchTvMazeNextEpisode(item, fetcher);
      cacheDoc.items[cacheId] = { checkedAt: now, next };
      nextCursor = (idx + 1) % total;
      dirty = true;
    }
  }

  // Prune stale cache entries not belonging to any active series
  const activeIds = new Set(activeSeries.map(cacheIdForItem).filter(Boolean));
  for (const key of Object.keys(cacheDoc.items)) {
    if (!activeIds.has(key)) {
      delete cacheDoc.items[key];
      dirty = true;
    }
  }

  if (dirty) {
    cacheDoc.cursor = nextCursor;
    try {
      await env.ATTACHMENTS.put(MEDIA_RELEASES_CACHE_KEY, JSON.stringify(cacheDoc), {
        expirationTtl: CACHE_STORE_TTL_SEC,
      });
    } catch {}
  }

  const releases: UpcomingMediaRelease[] = [];
  for (const item of activeSeries) {
    const cacheId = cacheIdForItem(item);
    if (!cacheId) continue;
    const cached = cacheDoc.items[cacheId];
    if (cached?.next) {
      releases.push({
        mediaId: item.id,
        title: item.title,
        season: cached.next.season,
        episode: cached.next.episode,
        episodeName: cached.next.episodeName,
        airDate: cached.next.airDate,
        airStamp: cached.next.airStamp,
      });
    }
  }

  releases.sort((a, b) => a.airDate.localeCompare(b.airDate) || a.title.localeCompare(b.title, "tr"));
  return releases;
}

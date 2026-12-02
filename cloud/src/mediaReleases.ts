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

const CACHE_TTL_SEC = 12 * 3600;
const CACHE_TTL_MS = CACHE_TTL_SEC * 1000;

function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

async function fetchTvMazeNextEpisode(
  item: Pick<MediaItem, "title" | "imdbId">,
  fetcher: typeof fetch,
): Promise<CachedShowRelease["next"]> {
  const urls: string[] = [];
  if (item.imdbId && /^tt\d{5,12}$/.test(item.imdbId)) {
    urls.push(`https://api.tvmaze.com/lookup/shows?imdb=${encodeURIComponent(item.imdbId)}&embed=nextepisode`);
  }
  const cleanTitle = item.title.trim();
  if (cleanTitle) {
    urls.push(`https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(cleanTitle)}&embed=nextepisode`);
  }

  for (const url of urls) {
    try {
      const res = await fetcher(url, {
        headers: { Accept: "application/json", "User-Agent": "ACKDeck/2.6" },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) continue;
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
      // Try next fallback URL
    }
  }
  return null;
}

export async function collectUpcomingMediaReleases(
  env: Env,
  maxLiveFetches = 6,
  fetcher: typeof fetch = fetch,
  now = Date.now(),
): Promise<UpcomingMediaRelease[]> {
  const rows = await env.DB.prepare(
    "SELECT id, data FROM records WHERE kind='media' AND deleted=0 ORDER BY updated_at DESC LIMIT 60",
  ).all<{ id: string; data: string }>();

  const activeSeries: MediaItem[] = [];
  for (const row of rows.results) {
    try {
      const item = JSON.parse(row.data) as MediaItem;
      if (item.type === "series" && item.status !== "completed" && !item.droppedAt && item.title?.trim()) {
        activeSeries.push(item);
      }
    } catch {}
  }

  const releases: UpcomingMediaRelease[] = [];
  let liveFetches = 0;

  for (const item of activeSeries.slice(0, 20)) {
    const cacheId = item.imdbId ? item.imdbId : slugifyTitle(item.title);
    if (!cacheId) continue;
    const cacheKey = `media-release:${cacheId}`;
    let cached: CachedShowRelease | null = null;
    try {
      cached = (await env.ATTACHMENTS.get(cacheKey, "json")) as CachedShowRelease | null;
    } catch {}

    let next = cached && now - cached.checkedAt < CACHE_TTL_MS ? cached.next : undefined;
    if (next === undefined) {
      if (liveFetches >= maxLiveFetches) continue;
      liveFetches++;
      next = await fetchTvMazeNextEpisode(item, fetcher);
      try {
        await env.ATTACHMENTS.put(cacheKey, JSON.stringify({ checkedAt: now, next }), {
          expirationTtl: CACHE_TTL_SEC,
        });
      } catch {}
    }

    if (next) {
      releases.push({
        mediaId: item.id,
        title: item.title,
        season: next.season,
        episode: next.episode,
        episodeName: next.episodeName,
        airDate: next.airDate,
        airStamp: next.airStamp,
      });
    }
  }

  releases.sort((a, b) => a.airDate.localeCompare(b.airDate) || a.title.localeCompare(b.title, "tr"));
  return releases;
}

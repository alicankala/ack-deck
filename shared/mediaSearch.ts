import type { MediaType } from "./media";

export type MediaSearchCandidate = {
  title: string;
  year?: string;
  creator?: string;
  posterUrl?: string;
  progressHint?: string;
  suggestedType?: MediaType;
  imdbId?: string;
  imdbRating?: number;
  totalSeasons?: number;
};

export async function searchMediaCatalog(
  type: MediaType,
  query: string,
  signal?: AbortSignal,
): Promise<MediaSearchCandidate[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  const params = `type=${encodeURIComponent(type)}&q=${encodeURIComponent(q.slice(0, 100))}`;
  const loc = (globalThis as { location?: { hostname?: string } }).location;
  const isWorkersOrigin = Boolean(loc?.hostname?.endsWith(".workers.dev"));
  const urls = isWorkersOrigin
    ? [`/api/media-search?${params}`]
    : [
        `https://ack-deck-phone.ack-deck-cloud.workers.dev/api/media-search?${params}`,
        `/api/media-search?${params}`,
      ];

  for (const url of urls) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal,
      });
      if (!res.ok) continue;
      const json = (await res.json()) as { results?: unknown };
      if (!Array.isArray(json?.results)) continue;
      return json.results
        .filter(
          (r): r is MediaSearchCandidate =>
            !!r && typeof r === "object" && typeof (r as MediaSearchCandidate).title === "string",
        )
        .slice(0, 6)
        // Older cached responses may include an episode duration as progress.
        .map(item => (item.suggestedType ?? type) === "series"
          ? { ...item, progressHint: undefined }
          : item);
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return [];
    }
  }
  return [];
}

export function proxyPosterUrl(url?: string): string | undefined {
  if (!url || typeof url !== "string") return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (trimmed.includes("/api/image-proxy?url=")) return trimmed;

  const normalized = trimmed.replace(/^http:\/\//i, "https://");

  const shouldProxy =
    normalized.includes("media-amazon.com") ||
    normalized.includes("ssl-images-amazon.com") ||
    normalized.includes("images-amazon.com") ||
    normalized.includes("imdb.com") ||
    normalized.includes("tvmaze.com") ||
    normalized.includes("tmdb.org") ||
    normalized.includes("themoviedb.org") ||
    normalized.includes("books.google.com") ||
    normalized.includes("googleusercontent.com") ||
    normalized.includes("openlibrary.org") ||
    normalized.includes("archive.org") ||
    normalized.includes("steamstatic.com") ||
    normalized.includes("steampowered.com") ||
    normalized.includes("akamaihd.net") ||
    normalized.includes("rawg.io") ||
    normalized.includes("igdb.com") ||
    normalized.includes("wikimedia.org");

  if (shouldProxy) {
    const loc = (globalThis as { location?: { hostname?: string } }).location;
    const isWorkersOrigin = Boolean(loc?.hostname?.endsWith(".workers.dev"));
    return isWorkersOrigin
      ? `/api/image-proxy?url=${encodeURIComponent(normalized)}`
      : `https://ack-deck-phone.ack-deck-cloud.workers.dev/api/image-proxy?url=${encodeURIComponent(normalized)}`;
  }
  return normalized;
}

export function getPosterFallbackUrls(url?: string): string[] {
  if (!url || typeof url !== "string") return [];
  const trimmed = url.trim();
  if (!trimmed) return [];
  const normalized = trimmed.replace(/^http:\/\//i, "https://");
  const candidates: string[] = [];

  // 1. Primary: edge-proxied URL
  const proxied = proxyPosterUrl(normalized);
  if (proxied && !candidates.includes(proxied)) candidates.push(proxied);

  // 2. Steam specific fallback: library_600x900 -> header
  if (normalized.includes("library_600x900.jpg")) {
    const headerUrl = normalized.replace("library_600x900.jpg", "header.jpg");
    const proxiedHeader = proxyPosterUrl(headerUrl);
    if (proxiedHeader && !candidates.includes(proxiedHeader)) candidates.push(proxiedHeader);
    if (!candidates.includes(headerUrl)) candidates.push(headerUrl);
  }

  // 3. Direct normalized URL (in case proxy has issues)
  if (!candidates.includes(normalized)) {
    candidates.push(normalized);
  }

  return candidates;
}

export type MediaDetailsResult = {
  rating?: number;
  totalSeasons?: number;
  director?: string;
  runtimeMinutes?: number;
};

export async function fetchMediaDetails(
  imdbId: string,
  options?: { type?: MediaType; signal?: AbortSignal; force?: boolean },
): Promise<MediaDetailsResult> {
  const cleanId = (imdbId || "").trim();
  if (!/^tt\d{5,12}$/.test(cleanId)) return {};

  const typeParam = options?.type === "series" || options?.type === "movie" ? `&type=${options.type}` : "";
  const forceParam = options?.force ? "&force=1" : "";
  const params = `imdbId=${encodeURIComponent(cleanId)}${typeParam}${forceParam}`;
  const loc = (globalThis as { location?: { hostname?: string } }).location;
  const isWorkersOrigin = Boolean(loc?.hostname?.endsWith(".workers.dev"));
  const urls = isWorkersOrigin
    ? [`/api/media-rating?${params}`]
    : [
        `https://ack-deck-phone.ack-deck-cloud.workers.dev/api/media-rating?${params}`,
        `/api/media-rating?${params}`,
      ];

  for (const url of urls) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: options?.signal,
      });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        ok?: boolean;
        rating?: number | null;
        totalSeasons?: number;
        director?: string;
        runtimeMinutes?: number;
      };
      if (json?.ok) {
        const rating = typeof json.rating === "number" && json.rating > 0 ? json.rating : undefined;
        const totalSeasons =
          typeof json.totalSeasons === "number" &&
          Number.isInteger(json.totalSeasons) &&
          json.totalSeasons >= 1 &&
          json.totalSeasons <= 100
            ? json.totalSeasons
            : undefined;
        const director =
          typeof json.director === "string" && json.director.trim()
            ? json.director.trim().slice(0, 160)
            : undefined;
        const runtimeMinutes =
          typeof json.runtimeMinutes === "number" &&
          Number.isInteger(json.runtimeMinutes) &&
          json.runtimeMinutes >= 1 &&
          json.runtimeMinutes <= 1440
            ? json.runtimeMinutes
            : undefined;
        if (
          rating !== undefined ||
          totalSeasons !== undefined ||
          director !== undefined ||
          runtimeMinutes !== undefined
        ) {
          return { rating, totalSeasons, director, runtimeMinutes };
        }
      }
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return {};
    }
  }
  return {};
}

export async function fetchMediaRating(
  imdbId: string,
  signal?: AbortSignal,
): Promise<number | undefined> {
  const { rating } = await fetchMediaDetails(imdbId, { signal });
  return rating;
}

import { useEffect, useState } from "react";
import type { MediaItem } from "./media";
import type { MovieGroups } from "./mediaGrouping";
import { catalogTitle, findSeriesMovie, type SeriesMovie } from "./movieSeries";

const cache = new Map<string, Promise<SeriesMovie[]>>();
const requestTimes: number[] = [];
async function loadSeries(id: string): Promise<SeriesMovie[]> {
  if (import.meta.env.DEV && new URLSearchParams(location.search).get("preview") === "1") {
    const { previewMovieSeries } = await import("./devFixtures");
    return previewMovieSeries.some(m => m.imdbId === id) ? previewMovieSeries : [];
  }
  // Worker allows 15 series lookups per minute. Prioritize the visible cards.
  const now = Date.now();
  const start = Math.max(now, requestTimes.length < 15 ? now : requestTimes.shift()! + 61000);
  requestTimes.push(start);
  const wait = start - now;
  if (wait) await new Promise(resolve => window.setTimeout(resolve, wait));
  const origin = location.hostname.endsWith(".workers.dev") ? "" : "https://ack-deck-phone.ack-deck-cloud.workers.dev";
  const res = await fetch(origin + "/api/movie-series?imdbId=" + encodeURIComponent(id), { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error();
  const { movies } = await res.json();
  if (!Array.isArray(movies)) throw new Error();
  return movies.filter((m, index) => m && /^tt\d{5,12}$/.test(m.imdbId) && typeof m.title === "string" &&
    typeof m.year === "string" && movies.findIndex(other => other?.imdbId === m.imdbId) === index);
}


const preview = import.meta.env.DEV && new URLSearchParams(location.search).get("preview") === "1";
const storageKey = "ack.movieCatalog.v1";
type Entry = { expires: number; movies: SeriesMovie[] };
const catalog = new Map<string, Entry>();
const listeners = new Set<() => void>();

function index(id: string, entry: Entry) {
  catalog.set(id, entry);
  for (const movie of entry.movies) catalog.set(movie.imdbId, entry);
}

// Only public movie metadata is cached. Never rewrite the user's collection on discovery.
if (!preview) {
  try {
    for (const [id, entry] of JSON.parse(localStorage.getItem(storageKey) || "[]")) {
      if (entry.expires > Date.now() && Array.isArray(entry.movies)) index(id, entry);
    }
  } catch { /* Private browsing or obsolete cache. */ }
}

export function requestCatalog(id: string) {
  const stored = catalog.get(id);
  if (stored && stored.expires > Date.now()) return Promise.resolve(stored.movies);
  const pending = cache.get(id);
  if (pending) return pending;
  const request = loadSeries(id).then(movies => {
    const entry = { movies, expires: Date.now() + (movies.length ? 7 * 86400000 : 3600000) };
    if (movies.length || !catalog.get(id)?.movies.length) index(id, entry);
    if (!preview) {
      try {
        const unique = new Map<Entry, string>();
        for (const [key, value] of catalog) if (value.expires > Date.now()) unique.set(value, key);
        localStorage.setItem(storageKey, JSON.stringify([...unique].slice(-500).map(([value, key]) => [key, value])));
      } catch { /* The in-memory catalog remains available. */ }
    }
    if (movies.length) listeners.forEach(notify => notify());
    return movies;
  }).finally(() => cache.delete(id));
  cache.set(id, request);
  return request;
}

export function useMovieGroups(items: MediaItem[], visibleCount?: number): MovieGroups {
  const [, refresh] = useState(0);
  const ids = items.slice(0, visibleCount).filter(i => i.type === "movie" && i.imdbId).map(i => i.imdbId!);
  const key = ids.join(",");
  useEffect(() => {
    let active = true;
    const notify = () => refresh(n => n + 1);
    listeners.add(notify);
    async function discover() {
      if (!key.includes(",")) return;
      for (const id of key.split(",")) {
        if (!active) break;
        if ((catalog.get(id)?.expires ?? 0) > Date.now()) continue;
        try { await requestCatalog(id); } catch { /* Keep title grouping available offline. */ }
      }
    }
    void discover();
    return () => { active = false; listeners.delete(notify); };
  }, [key]);
  const groups: MovieGroups = new Map();
  const seen = new Set<Entry>();
  for (const id of ids) {
    const entry = catalog.get(id);
    if (!entry || entry.movies.length < 2 || seen.has(entry)) continue;
    seen.add(entry);
    const movies = entry.movies;
    const group = { key: "catalog:" + movies[0].imdbId, title: catalogTitle(movies) };
    const matches = movies.map(movie => findSeriesMovie(items, movie, movies)).filter(Boolean);
    if (matches.length > 1) {
      for (const match of matches) if (match) groups.set(match.id, group);
    }
  }
  return groups;
}

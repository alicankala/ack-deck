import { localSeries, rememberName } from "./movieNames";
import { useEffect, useState } from "react";
import type { MediaItem } from "./media";
import type { MovieGroups } from "./mediaGrouping";
import { searchMediaCatalog } from "./mediaSearch";
import { matchMovieGroups, numberedSeries, type SeriesMovie } from "./movieSeries";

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
  const { movies, original, preferred } = await res.json();
  if (typeof original === "string" && typeof preferred === "string") aliases.set(id, { id, original, preferred });
  if (!Array.isArray(movies)) throw new Error();
  return movies.filter((m, index) => m && /^tt\d{5,12}$/.test(m.imdbId) && typeof m.title === "string" &&
    typeof m.year === "string" && movies.findIndex(other => other?.imdbId === m.imdbId) === index);
}


const preview = import.meta.env.DEV && new URLSearchParams(location.search).get("preview") === "1";
const storageKey = "ack.movieCatalog.v3";
type Alias = { id: string; original: string; preferred: string };
const aliases = new Map<string, Alias>();
type Entry = { alias?: Alias; expires: number; movies: SeriesMovie[] };
const catalog = new Map<string, Entry>();
const listeners = new Set<() => void>();

function index(id: string, entry: Entry) {
  if (entry.alias) rememberName(entry.alias.id, entry.alias.original, entry.alias.preferred);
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
  const local = !preview && localSeries(id);
  if (local) {
    const remote = catalog.get(id);
    if (remote && remote.expires > Date.now() && local.every(m => remote.movies.some(other => other.imdbId === m.imdbId))) return Promise.resolve(remote.movies);
    return Promise.resolve(local);
  }
  const stored = catalog.get(id);
  if (stored && stored.expires > Date.now()) return Promise.resolve(stored.movies);
  const pending = cache.get(id);
  if (pending) return pending;
  const request = loadSeries(id).then(movies => {
    const entry = { movies, alias: aliases.get(id), expires: Date.now() + (movies.length ? 7 * 86400000 : 3600000) };
    if (movies.length || !catalog.get(id)?.movies.length) index(id, entry);
    if (!preview) {
      try {
        const unique = new Map<Entry, string>();
        for (const [key, value] of catalog) if (value.expires > Date.now() && !unique.has(value)) unique.set(value, key);
        localStorage.setItem(storageKey, JSON.stringify([...unique].slice(-500).map(([value, key]) => [key, value])));
      } catch { /* The in-memory catalog remains available. */ }
    }
    if (movies.length || entry.alias) listeners.forEach(notify => notify());
    return movies;
  }).finally(() => cache.delete(id));
  cache.set(id, request);
  return request;
}

export function useMovieGroups(items: MediaItem[]): MovieGroups {
  const [, refresh] = useState(0);
  const ids = items.filter(i => i.type === "movie" && i.imdbId).map(i => i.imdbId!);
  const key = ids.join(",");
  useEffect(() => {
    let active = true;
    const notify = () => refresh(n => n + 1);
    listeners.add(notify);
    async function discover() {
      if (!key) return;
      for (const id of key.split(",")) {
        if (!active) break;
        if (localSeries(id) || (catalog.get(id)?.expires ?? 0) > Date.now()) continue;
        try { await requestCatalog(id); } catch { /* Keep title grouping available offline. */ }
      }
    }
    void discover();
    return () => { active = false; listeners.delete(notify); };
  }, [key, items.length]);
  const entries = new Set(ids.map(id => catalog.get(id)));
  return matchMovieGroups(items, Array.from(entries, entry => entry?.movies ?? []));
}

const fallback = new Map<string, { until: number; request: Promise<SeriesMovie[]> }>();
// Only search on explicit menu open. Background discovery stays within the series quota.
export function searchNumberedSeries(id: string, title: string) {
  if (preview) return Promise.resolve([]);
  const cached = fallback.get(id);
  if (cached && cached.until > Date.now()) return cached.request;
  const base = title.replace(/\s+(?:part\s+|bölüm\s+)?([2-9]|[1-9]\d|II|III|IV|V|VI|VII|VIII|IX|X)$/i, "");
  const request = searchMediaCatalog("movie", base, AbortSignal.timeout(10000)).then(results => {
    const movies = numberedSeries(id, results);
    if (movies.length && !catalog.get(id)?.movies.length) {
      index(id, { movies, expires: Date.now() + 3600000 });
      listeners.forEach(notify => notify());
    }
    return movies;
  });
  fallback.set(id, { until: Date.now() + 900000, request });
  return request;
}

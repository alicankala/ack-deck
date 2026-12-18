import { displayTitle, familyName } from "./movieNames";
import type { MediaSearchCandidate } from "./mediaSearch";
import { titleKey } from "./mediaIdentity";
import { newMediaItem, prepareMediaSave, type MediaItem } from "./media";

export type SeriesMovie = { imdbId: string; title: string; year: string; seriesTitle?: string };

export function findSeriesMovie(items: MediaItem[], movie: SeriesMovie, series: SeriesMovie[] = []) {
  const matches = items.filter(item => {
    if (item.type !== "movie" || (item.year && item.year !== movie.year)) return false;
    if (item.imdbId === movie.imdbId) return true;
    const conflict = series.some(other => other.imdbId === item.imdbId && other.year !== item.year);
    return (!item.imdbId || (item.year && conflict)) && titleKey(item.title) === titleKey(movie.title);
  });
  return matches.find(item => item.status === "completed") ?? matches[0];
}

export function plannedSeriesMovie(movie: SeriesMovie): MediaItem {
  const draft = newMediaItem("movie");
  return { ...draft, title: movie.title, year: movie.year, imdbId: movie.imdbId, status: "planned" };
}

export function canArchiveMovie(item?: MediaItem) {
  return !item || (item.type === "movie" && item.status === "planned" && !item.droppedAt &&
    !item.runs?.length && item.rating === undefined);
}

export function archiveMovie(item: MediaItem) {
  return prepareMediaSave({ ...item, status: "completed", isHistorical: true, historicalYear: undefined });
}

export function catalogTitle(movies: SeriesMovie[]) {
  const first = movies[0];
  const families = new Set(movies.map(familyName).filter(Boolean));
  if (families.size === 1) return [...families][0]!;
  const words = first.title.split(/\s+/);
  while (words.length && !movies.every(m => m.title.startsWith(words.join(" ")))) words.pop();
  const common = words.join(" ").replace(/(?:\s+(?:and the|and|ve|part)|[:–—-])+$/i, "").trim();
  return first.seriesTitle?.replace(/ (?:film series|film serisi)$/i, "") || (common.length >= 3 ? common : displayTitle(first));
}

// Resolve competing catalogs as whole sets. A later partial response must never
// take one member away from a more complete series.
export function matchMovieGroups(items: MediaItem[], catalogs: SeriesMovie[][]) {
  const groups = new Map<string, { key: string; title: string }>();
  const candidates = catalogs.filter(m => m.length > 1).map(movies => ({
    movies,
    matches: [...new Set(movies.map(m => findSeriesMovie(items, m, movies)).filter((i): i is MediaItem => !!i))]
  })).sort((a,b) => b.matches.length - a.matches.length || a.movies.length - b.movies.length ||
    a.movies[0].imdbId.localeCompare(b.movies[0].imdbId));
  for (const { movies, matches } of candidates) {
    if (matches.length < 2 || matches.some(i => groups.has(i.id))) continue;
    const families = new Set(matches.map(familyName).filter(Boolean));
    if (families.size > 1) continue;
    const title = catalogTitle(movies);
    const group = { key: families.size ? "family:" + title : "catalog:" + movies.map(m => m.imdbId).sort().join(","), title };
    for (const item of matches) groups.set(item.id, group);
  }
  return groups;
}

// Numbered sequels without a Wikidata series need corroborating cast and release data.
export function numberedSeries(id: string, results: MediaSearchCandidate[]): SeriesMovie[] {
  const films = results.filter(r => r.suggestedType === "movie" && r.imdbId && /^\d{4}$/.test(r.year || ""));
  const seed = films.find(r => r.imdbId === id);
  if (!seed?.creator) return [];
  const cast = seed.creator.split(",").map(name => titleKey(name.trim())).filter(Boolean);
  const parts = (title: string) => title.match(/^(.+?)\s+(?:part\s+|bölüm\s+)?([2-9]|[1-9]\d|II|III|IV|V|VI|VII|VIII|IX|X)$/i);
  const base = parts(seed.title)?.[1] || seed.title;
  const matches = films.filter(r => {
    const name = parts(r.title)?.[1] || r.title;
    return titleKey(name) === titleKey(base) && r.creator?.split(",").some(actor => cast.includes(titleKey(actor.trim())));
  });
  if (!matches.some(r => parts(r.title)) || matches.length < 2 ||
      new Set(matches.map(r => titleKey(r.title))).size !== matches.length) return [];
  return matches.map(r => ({ imdbId: r.imdbId!, year: r.year!, title: r.title, seriesTitle: base }))
    .sort((a,b) => a.year.localeCompare(b.year));
}

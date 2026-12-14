import { titleKey } from "./mediaIdentity";
import { newMediaItem, type MediaItem } from "./media";

export type SeriesMovie = { imdbId: string; title: string; year: string };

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

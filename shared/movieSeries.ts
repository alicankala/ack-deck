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
  const words = first.title.split(/\s+/);
  while (words.length && !movies.every(m => m.title.startsWith(words.join(" ")))) words.pop();
  const common = words.join(" ").replace(/(?:\s+(?:and the|and|ve|part)|[:–—-])+$/i, "").trim();
  return first.seriesTitle?.replace(/ (?:film series|film serisi)$/i, "") || (common.length >= 3 ? common : first.title);
}

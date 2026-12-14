import { newMediaItem, type MediaItem } from "./media";

export type SeriesMovie = { imdbId: string; title: string; year: string };

const normalized = (title: string) => title.toLowerCase().normalize("NFKD")
  .replace(/[\p{M}\p{P}\s]/gu, "");

export function findSeriesMovie(items: MediaItem[], movie: SeriesMovie) {
  const matches = items.filter(item => item.type === "movie" && (
    item.imdbId ? item.imdbId === movie.imdbId :
    (!item.year || item.year === movie.year) && normalized(item.title) === normalized(movie.title)
  ));
  return matches.find(item => item.status === "completed") ?? matches[0];
}

export function plannedSeriesMovie(movie: SeriesMovie): MediaItem {
  const draft = newMediaItem("movie");
  delete draft.rating;
  return { ...draft, title: movie.title, year: movie.year, imdbId: movie.imdbId, status: "planned" };
}

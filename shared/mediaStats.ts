import { lastMediaRating, localMediaDate, mediaRuns, type MediaItem, type MediaType } from "./media";

const emptyCounts = () => ({ movie: 0, series: 0, book: 0, game: 0, total: 0 });

export function collectionStats(items: MediaItem[], now = new Date()) {
  const today = localMediaDate(now);
  const periods = new Map<string, ReturnType<typeof emptyCounts>>();
  const totals = emptyCounts();
  let works = 0, rated = 0, score = 0, noYear = 0;
  function count(key: string, type: MediaType) {
    const counts = periods.get(key) ?? emptyCounts();
    counts[type]++;
    counts.total++;
    periods.set(key, counts);
  }
  for (const item of items) {
    const runs = mediaRuns(item);
    // The final slot of a repeat belongs to the current unfinished run.
    if (item.status !== "completed" && runs.length && !runs[runs.length - 1].end) runs.pop();
    if (!runs.length) continue;
    works++;
    const rating = lastMediaRating(item);
    if (rating !== undefined) {
      rated++;
      score += rating;
    }
    for (const run of runs) {
      totals[item.type]++;
      totals.total++;
      const year = run.isHistorical ? run.historicalYear?.toString() : run.end?.slice(0, 4);
      if (year) count(year, item.type);
      else noYear++;
      if (!run.isHistorical && run.end) count(run.end.slice(0, 7), item.type);
    }
  }
  return { totals, works, noYear, average: rated ? score / rated : undefined, periods,
    year: today.slice(0, 4), month: today.slice(0, 7) };
}

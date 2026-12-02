import assert from "node:assert/strict";
import test from "node:test";
import { setupModules } from "./helpers.mjs";

const {
  averageSeasonRating,
  effectiveMediaRating,
  localMediaDate,
  newMediaItem,
  normalizeSeasonRatings,
  validMediaItem,
} = setupModules().load("../shared/media");

test("localMediaDate formats local calendar date without UTC midnight shift", () => {
  const localEarlyMorning = new Date(2026, 10, 29, 0, 30, 0);
  assert.equal(localMediaDate(localEarlyMorning), "2026-11-29");
  const singleDigit = new Date(2026, 0, 5, 2, 15, 0);
  assert.equal(localMediaDate(singleDigit), "2026-01-05");
});

test("newMediaItem leaves completedDate empty so past items are not stamped with today", () => {
  const item = newMediaItem("movie");
  assert.equal(item.completedDate, undefined);
  assert.equal(validMediaItem({ ...item, title: "Interstellar" }), true);
});

test("seasonRatings validation accepts valid seasons and rejects duplicates or out-of-range values", () => {
  const base = {
    id: "series-1",
    type: "series",
    title: "Severance",
    status: "completed",
    rating: 9,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  };
  assert.equal(validMediaItem(base), true);
  assert.equal(
    validMediaItem({ ...base, seasonRatings: [{ season: 1, rating: 9.5 }, { season: 2, rating: 8.5 }] }),
    true
  );
  assert.equal(
    validMediaItem({ ...base, seasonRatings: [{ season: 1, rating: 9 }, { season: 1, rating: 8 }] }),
    false
  );
  assert.equal(
    validMediaItem({ ...base, seasonRatings: [{ season: 0, rating: 9 }] }),
    false
  );
  assert.equal(
    validMediaItem({ ...base, seasonRatings: [{ season: 1, rating: 11 }] }),
    false
  );
});

test("hybrid season rating helpers compute averages and preserve manual overall override", () => {
  const seasons = [
    { season: 2, rating: 8.5 },
    { season: 1, rating: 9 },
    { season: 3, rating: 7 },
  ];
  const normalized = normalizeSeasonRatings(seasons);
  assert.deepEqual(JSON.parse(JSON.stringify(normalized)), [
    { season: 1, rating: 9 },
    { season: 2, rating: 8.5 },
    { season: 3, rating: 7 },
  ]);
  assert.equal(averageSeasonRating(normalized), 8.2);
  assert.equal(
    effectiveMediaRating({ type: "series", rating: undefined, seasonRatings: normalized }),
    8.2
  );
  assert.equal(
    effectiveMediaRating({ type: "series", rating: 9.5, seasonRatings: normalized }),
    9.5
  );
});

test("incrementMediaProgress, toggleMediaDropped, and recordMediaRewatch preserve validMediaItem schema", () => {
  const {
    incrementMediaProgress,
    mediaRewatchCount,
    mediaStatusLabel,
    recordMediaRewatch,
    toggleMediaDropped,
  } = setupModules().load("../shared/media");

  const series = {
    id: "series-progress-1",
    type: "series",
    title: "Dark",
    status: "in_progress",
    progress: "S2 B4",
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  };
  const nextEp = incrementMediaProgress(series, 1700000005000);
  assert.equal(nextEp.currentSeason, 2);
  assert.equal(nextEp.currentEpisode, 5);
  assert.equal(nextEp.progress, "S2 B5");
  assert.equal(validMediaItem(nextEp), true);

  const dropped = toggleMediaDropped(nextEp, new Date(2026, 11, 3));
  assert.equal(dropped.droppedAt, "2026-12-03");
  assert.equal(mediaStatusLabel(dropped), "Yarım Bıraktım");
  assert.equal(validMediaItem(dropped), true);

  const completed = { ...series, status: "completed", completedDate: "2026-01-10" };
  const rewatch = recordMediaRewatch(completed, new Date(2026, 11, 3));
  assert.equal(rewatch.status, "in_progress");
  assert.equal(mediaRewatchCount(rewatch), 1);
  assert.equal(validMediaItem(rewatch), true);
});

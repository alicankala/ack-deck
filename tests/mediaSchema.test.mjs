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

test("Geçmiş kaydı yıl olmadan da eşitlenir, çıkış yılı ayrı kalır", () => {
  const { validMutation } = setupModules().load("../shared/phone");
  const data = { ...newMediaItem(), title: "Film", year: "1998", isHistorical: true, status: "completed" };
  const mutation = { kind: "mediaItems", id: data.id, mutationId: "history-1", baseVersion: 0, deleted: false, data };
  assert.ok(validMutation(mutation));
  assert.ok(validMutation({ ...mutation, data: { ...data, historicalYear: 2019 } }));
  for (const historicalYear of [2020.5, 99, "2020", new Date().getFullYear() + 1]) {
    assert.equal(validMediaItem({ ...data, historicalYear }), false);
  }
  assert.equal(validMediaItem({ ...data, isHistorical: false, historicalYear: 2019 }), false);
});

test("Yeniden başlayınca önceki puan ve dönem korunur, düzeltme yeni tur oluşturmaz", () => {
  const env = setupModules();
  const { recordMediaRewatch, finishMediaDraft, prepareMediaSave, mediaRewatchCount, toggleMediaDropped,
    incrementMediaProgress } = env.load("../shared/media");
  const { validMutation, validCloudRecord } = env.load("../shared/phone");
  const { buildMediaRecommendationPrompt } = env.load("../shared/mediaAiAssistant");
  const { matchesPeriod } = env.load("../shared/mediaGrouping");
  for (const type of ["movie", "book", "series", "game"]) {
    const first = { ...newMediaItem(type), title: "Örnek", status: "completed", isHistorical: true,
      historicalYear: 2018, rating: 6, review: "Not", progress: "Bitti",
      ...(type === "series" ? { seasonRatings: [{ season: 1, rating: 9 }], currentSeason: 3, currentEpisode: 12 } : {}),
      ...(type === "book" ? { currentPage: 150, totalPages: 150 } : {}) };
    const active = recordMediaRewatch(first, new Date(2026, 4, 1));
    assert.equal(active.runs[0].historicalYear, 2018);
    assert.equal(first.runs, undefined);
    assert.equal(active.runs[1].start, "2026-05-01");
    assert.equal(mediaRewatchCount(active), 1);
    assert.equal(matchesPeriod(active, "current"), true);
    assert.equal(active.completedDate, undefined);
    assert.equal(prepareMediaSave(active).rating, 6);
    assert.match(buildMediaRecommendationPrompt([active], type, []).promptText, /Puan: 6\/10/);
    if (type === "book") assert.equal(active.currentPage, 0);
    if (type === "series") {
      assert.equal(active.currentSeason, 1);
      assert.equal(active.currentEpisode, 0);
      assert.equal(active.seasonRatings[0].rating, 9);
    }
    const draft = finishMediaDraft(active);
    assert.equal(draft.rating, 6);
    assert.equal(draft.completedDate, localMediaDate());
    const second = prepareMediaSave({ ...draft, rating: 8, completedDate: "2026-05-13" });
    assert.equal(second.runs[1].end, "2026-05-13");
    assert.equal(second.runs[0].rating, 6);
    assert.equal(second.runs[1].rating, 8);
    assert.equal(second.review, "Not");
    assert.match(buildMediaRecommendationPrompt([second], type, []).promptText, /Puan: 8\/10/);
    const updated = prepareMediaSave({ ...second, rating: 8.5 });
    assert.equal(updated.runs.length, 2);
    assert.equal(updated.runs[1].rating, 8.5);
    const third = prepareMediaSave(finishMediaDraft(recordMediaRewatch(updated)));
    assert.equal(third.runs.length, 3);
    assert.equal(third.runs[2].rating, 8.5);
    const data = JSON.parse(JSON.stringify(third));
    assert.ok(validMutation({ kind: "mediaItems", mutationId: "repeat-test", id: data.id, baseVersion: 1, data, deleted: false }));
    assert.ok(validCloudRecord({ kind: "mediaItems", id: data.id, version: 2, data, deleted: false, updatedAt: 123 }));
    assert.equal(validMediaItem({ ...data, runs: [{ rating: 11 }] }), false);
    assert.equal(validMediaItem({ ...data, runs: [{ historicalYear: 2020 }] }), false);
    const resumed = toggleMediaDropped({ ...first, status: "in_progress", droppedAt: "2025-01-01" });
    assert.equal(resumed.isHistorical, undefined);
    assert.equal(resumed.runs, undefined);
    const corrected = prepareMediaSave({ ...second, rating: 9 });
    assert.equal(corrected.runs[1].rating, 9);
    assert.equal(corrected.runs.length, 2);
  }
  const old = { ...newMediaItem("book"), title: "Kitap", status: "completed", isHistorical: true };
  assert.equal(incrementMediaProgress(old).isHistorical, undefined);
  const repeat = recordMediaRewatch(old);
  assert.equal(repeat.runs[0].end, undefined);
  assert.equal(repeat.runs[0].rating, undefined);
  assert.equal(repeat.runs[0].isHistorical, true);
  assert.equal(mediaRewatchCount(repeat), 1);
  const full = { ...old, runs: Array.from({ length: 50 }, () => ({ rating: 7 })) };
  const extended = recordMediaRewatch(full);
  assert.equal(extended.runs.length, 51);
  assert.ok(validMediaItem(extended));
  assert.equal(extended.runs[0].rating, 7);
});

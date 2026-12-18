import test from "node:test";
import assert from "node:assert/strict";
import { setupModules } from "./helpers.mjs";

const env = setupModules();
const { applyMediaStatusChange: change } = env.load("../shared/mediaForm");
const { collectionStats } = env.load("../shared/mediaStats");
const { sameWork, possibleDuplicate } = env.load("../shared/mediaIdentity");
const { newMediaItem, prepareMediaSave: save, validMediaItem, localMediaDate,
  mediaRewatchCount, recordMediaRewatch, finishMediaDraft, resumeMedia } = env.load("../shared/media");
const { hiddenMediaNotice } = env.load("../shared/mediaGrouping");

for (const type of ["movie", "series", "book", "game"]) {
  test(type + " · durum alanı ve hızlı işlem aynı geçmişi korur", () => {
    for (const date of [{ completedDate: "2020-02-01" }, { isHistorical: true, historicalYear: 2018 }, { isHistorical: true }]) {
      const item = { ...newMediaItem(type), ...date, title: "Örnek", rating: 6, status: "completed" };
      const active = save(change(item, "in_progress"));
      assert.equal(active.rating, 6);
      assert.equal(active.isHistorical, undefined);
      assert.equal(active.completedDate, undefined);
      assert.deepEqual(active.runs, recordMediaRewatch(item).runs);
      assert.equal(validMediaItem(active), true);
      assert.match(hiddenMediaNotice(active, "history", "all"), /Güncel/);
      const second = save({ ...change(active, "completed"), rating: 8 });
      assert.equal(second.completedDate, localMediaDate());
      const third = save({ ...finishMediaDraft(save(change(second, "in_progress"))), rating: 9 });
      assert.deepEqual(Array.from(third.runs, r => r.rating), [6, 8, 9]);
      const cancelled = change(change(third, "in_progress"), "completed", undefined, third);
      assert.equal(cancelled.runs.length, 3);
      assert.equal(cancelled.rating, 9);
      for (const state of ["planned", "dropped"]) {
        const pending = save(change(item, state));
        if (state === "planned") assert.equal(mediaRewatchCount(pending), 0);
        const restarted = resumeMedia(pending);
        assert.equal(mediaRewatchCount(restarted), 1);
        assert.equal(restarted.runs.length, 2);
        assert.equal(restarted.rating, 6);
        assert.equal(restarted.runs[0].historicalYear, date.historicalYear);
        assert.equal(restarted.runs[1].start, localMediaDate());
      }
    }
  });

  test(type + " · kesin eşleşme ve adaş eser ayrımı", () => {
    const a = { ...newMediaItem(type), title: "Örnek", year: "2007" };
    const b = { ...a, id: "other", title: "ÖRNEK" };
    assert.equal(sameWork(a, b), true);
    assert.equal(sameWork(a, { ...b, year: "2024" }), false);
    assert.equal(sameWork({ ...a, creator: "Biri" }, { ...b, creator: "Başka" }), false);
    assert.equal(sameWork(a, { ...b, year: undefined }), false);
    assert.equal(possibleDuplicate([a], { ...b, year: undefined }), a);
    assert.equal(possibleDuplicate([a, b], { ...a, rating: 9 }), undefined);
  });
}

test("Yıl, ay ve genel toplam yalnız biten turları, ortalama son puanları kullanır", () => {
  const item = { ...newMediaItem(), title: "Film", status: "completed", isHistorical: true, historicalYear: 2018, rating: 6 };
  const second = save({ ...finishMediaDraft(recordMediaRewatch(item)), completedDate: "2026-12-02", rating: 8 });
  const active = recordMediaRewatch(second);
  const stats = collectionStats([active, { ...item, id: "other", historicalYear: undefined, rating: 10 },
    { ...item, id: "now", historicalYear: 2026, rating: undefined }, newMediaItem("book")], new Date(2026, 11, 3));
  assert.equal(stats.totals.total, 4);
  assert.equal(stats.works, 3);
  assert.equal(stats.noYear, 1);
  assert.equal(stats.average, 9);
  assert.equal(stats.periods.get("2018").movie, 1);
  assert.equal(stats.periods.get(stats.year).movie, 2);
  assert.equal(stats.periods.get(stats.month).movie, 1);
});

test("Yeni formda durum değiştirmek sahte tekrar oluşturmaz", () => {
  const draft = { ...newMediaItem(), title: "Yeni", status: "completed" };
  assert.equal(change(draft, "in_progress", undefined, null).runs, undefined);
});

test("Geçmişten eklenen taslağın durumu değişince yıl ve geçmiş işareti temizlenir", () => {
  const draft = { ...newMediaItem("movie"), title: "Taslak", status: "completed", isHistorical: true, historicalYear: 2018 };
  for (const status of ["planned", "in_progress", "dropped"]) {
    const next = save(change(draft, status, undefined, null));
    assert.equal(next.isHistorical, undefined);
    assert.equal(next.historicalYear, undefined);
    assert.equal(collectionStats([next]).totals.total, 0);
    assert.equal(validMediaItem(next), true);
  }
});

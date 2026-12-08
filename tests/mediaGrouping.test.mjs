import test from "node:test";
import assert from "node:assert/strict";
import { setupModules } from "./helpers.mjs";

const plain = (v) => JSON.parse(JSON.stringify(v));
const { extractSeriesBaseTitle, groupMediaSeries, buildMediaSections, matchesMediaStatusFilter } = setupModules().load(
  "../shared/mediaGrouping"
);
const { applyMediaStatusChange } = setupModules().load("../shared/mediaForm");

test("extractSeriesBaseTitle normalizes franchise titles", () => {
  assert.equal(extractSeriesBaseTitle("The Hunger Games: Catching Fire"), "The Hunger Games");
  assert.equal(extractSeriesBaseTitle("The Hunger Games: Mockingjay - Part 2"), "The Hunger Games");
  assert.equal(extractSeriesBaseTitle("John Wick - Chapter 2"), "John Wick");
  assert.equal(extractSeriesBaseTitle("Safe"), "Safe");
});

test("groupMediaSeries groups multi-entry series chronologically and keeps singles separate", () => {
  const sample = [
    { id: "5", type: "movie", title: "The Hunger Games: The Ballad of Songbirds & Snakes", year: "2023", status: "planned", createdAt: 5, updatedAt: 5 },
    { id: "4", type: "movie", title: "The Hunger Games: Mockingjay - Part 2", year: "2015", status: "planned", createdAt: 4, updatedAt: 4 },
    { id: "1", type: "movie", title: "The Hunger Games", year: "2012", status: "planned", createdAt: 1, updatedAt: 1 },
    { id: "2", type: "movie", title: "The Hunger Games: Catching Fire", year: "2013", status: "planned", createdAt: 2, updatedAt: 2 },
    { id: "6", type: "game", title: "Kingdom Come: Deliverance II", year: "2025", status: "planned", createdAt: 6, updatedAt: 6 },
  ];

  const grouped = groupMediaSeries(sample);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].kind, "series");
  assert.equal(grouped[0].title, "The Hunger Games");
  assert.equal(grouped[0].yearRange, "2012–2023");
  assert.deepEqual(
    plain(grouped[0].items.map((i) => i.year)),
    ["2012", "2013", "2015", "2023"]
  );
  assert.equal(grouped[1].kind, "single");
  assert.equal(grouped[1].item.id, "6");
});

test("buildMediaSections orders sections Devam Ediyor -> Listemde -> Bitirildi and keeps mixed-status series together", () => {
  const sample = [
    { id: "1", type: "movie", title: "Safe", year: "2012", status: "completed", createdAt: 1, updatedAt: 1 },
    { id: "2", type: "series", title: "Gassal", year: "2024", status: "planned", createdAt: 2, updatedAt: 2 },
    { id: "3", type: "movie", title: "The Hunger Games", year: "2012", status: "completed", createdAt: 3, updatedAt: 3 },
    { id: "4", type: "movie", title: "The Hunger Games: Catching Fire", year: "2013", status: "in_progress", createdAt: 4, updatedAt: 4 },
    { id: "5", type: "movie", title: "The Hunger Games: Mockingjay - Part 1", year: "2014", status: "planned", createdAt: 5, updatedAt: 5 },
  ];

  const sections = buildMediaSections(sample, { groupSeries: true });
  assert.deepEqual(
    plain(sections.map((s) => s.status)),
    ["in_progress", "planned", "completed"]
  );
  assert.equal(sections[0].label, "Devam Ediyor");
  assert.equal(sections[0].entries.length, 1);
  assert.equal(sections[0].entries[0].kind, "series");
  assert.equal(sections[0].entries[0].items.length, 3);
  assert.equal(sections[0].totalItems, 3);
  assert.equal(sections[1].label, "Listemde");
  assert.equal(sections[2].label, "Bitirildi");
});

test("buildMediaSections places dropped items in a separate bottom section and matchesMediaStatusFilter filters them cleanly", () => {
  const dropped = {
    id: "d1",
    type: "series",
    title: "Lost",
    year: "2004",
    status: "in_progress",
    droppedAt: "2026-05-01",
    progress: "S3 B4",
    createdAt: 1,
    updatedAt: 1,
  };
  const active = {
    id: "a1",
    type: "series",
    title: "Severance",
    year: "2022",
    status: "in_progress",
    progress: "S2 B3",
    createdAt: 2,
    updatedAt: 2,
  };
  const done = {
    id: "c1",
    type: "movie",
    title: "Arrival",
    year: "2016",
    status: "completed",
    createdAt: 3,
    updatedAt: 3,
  };

  const sections = buildMediaSections([done, dropped, active], { groupSeries: true });
  assert.deepEqual(
    plain(sections.map((s) => s.status)),
    ["in_progress", "completed", "dropped"]
  );
  assert.equal(sections[2].label, "Yarım Bıraktım");
  assert.equal(sections[2].totalItems, 1);

  assert.equal(matchesMediaStatusFilter(dropped, "all"), true);
  assert.equal(matchesMediaStatusFilter(dropped, "dropped"), true);
  assert.equal(matchesMediaStatusFilter(dropped, "in_progress"), false);
  assert.equal(matchesMediaStatusFilter(active, "in_progress"), true);
  assert.equal(matchesMediaStatusFilter(active, "dropped"), false);
});

test("applyMediaStatusChange clears droppedAt when switching away from Yarım Bıraktım", () => {
  const dropped = {
    id: "d2",
    type: "series",
    title: "Lost",
    status: "in_progress",
    droppedAt: "2026-05-01",
    progress: "S3 B4",
    createdAt: 1,
    updatedAt: 1,
  };

  for (const nextStatus of ["in_progress", "planned", "completed"]) {
    const updated = applyMediaStatusChange(dropped, nextStatus, undefined, false);
    assert.equal(updated.status, nextStatus);
    assert.equal(updated.droppedAt, undefined);
  }
});

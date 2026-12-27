import test from "node:test";
import assert from "node:assert/strict";
import { setupModules } from "./helpers.mjs";

const env = setupModules();
const { buildDevFixtureBundle } = env.load("../shared/devFixtures");
const { validMediaItem } = env.load("../shared/media");
const { validSubscription } = env.load("../shared/subscriptions");
const { isTask } = env.load("../src/taskStore");
const { validStudyProgram, studyBlocks } = env.load("../shared/studyPrograms");
const { buildMediaSections } = env.load("../shared/mediaGrouping");

test("shared/devFixtures produces schema-valid records covering all major UI states", () => {
  const bundle = buildDevFixtureBundle();

  assert.ok(bundle.tasks.length >= 4);
  for (const task of bundle.tasks) {
    assert.equal(isTask(task), true, `invalid fixture task: ${task.id}`);
  }
  assert.ok(bundle.tasks.some((t) => Boolean(t.recurrence)), "should include recurring task");
  assert.ok(bundle.tasks.some((t) => Array.isArray(t.checklist) && t.checklist.length > 0), "should include checklist task");

  assert.ok(bundle.studyPrograms.every(validStudyProgram));
  const blocks = studyBlocks(bundle.studyPrograms, new Date(bundle.now), [bundle.today]);
  assert.ok(blocks.some(block => block.minutes === 180), "should include today's Pomodoro target");

  assert.ok(bundle.notes.length >= 2);
  for (const note of bundle.notes) {
    assert.equal(typeof note.id, "string");
    assert.ok(note.title.length > 0);
    assert.ok(note.content.length > 0);
  }

  assert.ok(bundle.mediaItems.length >= 6);
  for (const item of bundle.mediaItems) {
    assert.equal(validMediaItem(item), true, `invalid fixture media item: ${item.id}`);
  }
  const sections = buildMediaSections(bundle.mediaItems, { groupSeries: true });
  assert.deepEqual(
    JSON.parse(JSON.stringify(sections.map((s) => s.status))),
    ["in_progress", "planned", "completed", "dropped"],
    "media fixtures should exercise all 4 sections",
  );
  assert.ok(
    sections.some((s) => s.entries.some((e) => e.kind === "series")),
    "media fixtures should include a grouped series",
  );

  assert.ok(bundle.subscriptions.length >= 4);
  for (const sub of bundle.subscriptions) {
    assert.equal(validSubscription(sub), true, `invalid fixture subscription: ${sub.id}`);
  }

  assert.ok(bundle.aiMessages.length >= 2);
});

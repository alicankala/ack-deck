import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "..");
const nodeRequire = createRequire(import.meta.url);

function loadTs(relPath, mocks = {}) {
  const fullPath = path.join(root, relPath);
  const src = fs.readFileSync(fullPath, "utf8");
  const { outputText } = ts.transpileModule(src, {
    fileName: fullPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  const dir = path.dirname(fullPath);
  const req = (id) => {
    if (Object.prototype.hasOwnProperty.call(mocks, id)) return mocks[id];
    if (id.endsWith(".css")) return {};
    if (id.startsWith(".")) {
      const base = path.resolve(dir, id);
      for (const ext of ["", ".ts", ".tsx", ".js", ".json"]) {
        const candidate = base + ext;
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          if (candidate.endsWith(".json")) return JSON.parse(fs.readFileSync(candidate, "utf8"));
          return loadTs(path.relative(root, candidate), mocks);
        }
      }
    }
    return nodeRequire(id);
  };
  new Function("require", "module", "exports", outputText)(req, mod, mod.exports);
  return mod.exports;
}

test("extractSeriesBaseTitle handles Roman numerals cleanly without false trailing I stripping", () => {
  const { extractSeriesBaseTitle } = loadTs("shared/mediaGrouping.ts");
  assert.equal(extractSeriesBaseTitle("Rocky II"), "Rocky");
  assert.equal(extractSeriesBaseTitle("Rocky IV"), "Rocky");
  assert.equal(extractSeriesBaseTitle("Star Wars VI"), "Star Wars");
  assert.equal(extractSeriesBaseTitle("Final Fantasy IX"), "Final Fantasy");
  assert.equal(extractSeriesBaseTitle("Mega Man X"), "Mega Man");
  assert.equal(extractSeriesBaseTitle("WALL I"), "WALL I");
  assert.equal(extractSeriesBaseTitle("John Wick 2"), "John Wick");
});

test("prepareMediaSave rounds integer progress fields and trims director", () => {
  const { prepareMediaSave, validMediaItem } = loadTs("shared/media.ts");
  const saved = prepareMediaSave({
    id: "m1",
    type: "series",
    title: "Test Dizi",
    status: "completed",
    director: "  Nolan  ",
    currentSeason: 2.6,
    currentEpisode: 10.4,
    currentPage: 120.7,
    totalPages: 300.2,
    createdAt: 1000,
    updatedAt: 1000,
  });
  assert.equal(saved.director, "Nolan");
  assert.equal(saved.currentSeason, 3);
  assert.equal(saved.currentEpisode, 10);
  assert.equal(saved.currentPage, 121);
  assert.equal(saved.totalPages, 300);
  assert.equal(validMediaItem(saved), true);
});

test("applyMediaStatusChange with savedItem prevents ghost run when toggling historical on reopened item", () => {
  const { applyMediaStatusChange } = loadTs("shared/mediaForm.ts");
  const savedCompleted = {
    id: "m2",
    type: "movie",
    title: "Inception",
    status: "completed",
    completedDate: "2025-01-10",
    rating: 9,
    createdAt: 1000,
    updatedAt: 1000,
  };
  const reopened = applyMediaStatusChange(savedCompleted, "in_progress", undefined, savedCompleted);
  assert.equal(reopened.status, "in_progress");
  assert.equal(reopened.runs.length, 2);

  const backToHistorical = applyMediaStatusChange(reopened, "completed", undefined, savedCompleted);
  assert.equal(backToHistorical.status, "completed");
  assert.equal(backToHistorical.runs?.length ?? 1, 1);
});

test("studyConflicts detects conflicts on later weeks when days array is passed", () => {
  const { studyConflicts } = loadTs("shared/studyPrograms.ts");
  const p1 = {
    id: "prog-1",
    name: "Program 1",
    startDate: "2026-12-01",
    endDate: null,
    timezone: "Europe/Istanbul",
    active: true,
    updatedAt: 1000,
    sessions: [
      { id: "s1", subject: "Matematik", topic: "", weekdays: [1], time: "09:00", minutes: 120 },
    ],
  };
  const p2 = {
    id: "prog-2",
    name: "Program 2",
    startDate: "2026-12-21",
    endDate: null,
    timezone: "Europe/Istanbul",
    active: true,
    updatedAt: 1000,
    sessions: [
      { id: "s2", subject: "Fizik", topic: "", weekdays: [1], time: "10:00", minutes: 120 },
    ],
  };
  const earlyAnchor = new Date("2026-12-07T12:00:00Z");
  assert.deepEqual(studyConflicts([p1, p2], earlyAnchor), []);
  const monthDays = ["2026-12-07", "2026-12-14", "2026-12-21"];
  const conflicts = studyConflicts([p1, p2], earlyAnchor, monthDays);
  assert.ok(conflicts.length >= 2);
});

test("applyNoteOrderToList puts unranked new notes at the top sorted by updatedAt descending", () => {
  const { applyNoteOrderToList } = loadTs("shared/noteOrder.ts");
  const notes = [
    { id: "old-1", data: { updatedAt: 100 } },
    { id: "old-2", data: { updatedAt: 200 } },
    { id: "new-a", data: { updatedAt: 500 } },
    { id: "new-b", data: { updatedAt: 900 } },
  ];
  const ordered = applyNoteOrderToList(notes, ["old-2", "old-1"]);
  assert.deepEqual(
    ordered.map((n) => n.id),
    ["new-b", "new-a", "old-2", "old-1"],
  );
});

test("mergeAiThreads returns deleteRemoteIds when local delete is newer than remote", () => {
  const { mergeAiThreads } = loadTs("shared/aiThreads.ts");
  const result = mergeAiThreads(
    [],
    [
      {
        id: "t-del",
        title: "Silinen Sohbet",
        createdAt: 1000,
        updatedAt: 2000,
        messages: [{ id: "m1", role: "user", text: "selam", createdAt: 1500 }],
      },
    ],
    { "t-del": 3000 },
  );
  assert.deepEqual(result.deleteRemoteIds, ["t-del"]);
  assert.equal(result.saveLocal.length, 0);
});

test("shared/phone.ts RECORD_VALIDATORS covers every Kind identically in validMutation and validCloudRecord", () => {
  const phone = loadTs("shared/phone.ts");
  assert.ok(Array.isArray(phone.RECORD_KINDS) && phone.RECORD_KINDS.length === 10);
  for (const kind of phone.RECORD_KINDS) {
    assert.equal(typeof phone.RECORD_VALIDATORS[kind], "function", `missing validator for ${kind}`);
  }
  const mut = {
    mutationId: "m-1",
    kind: "scratches",
    id: "s-1",
    baseVersion: 0,
    deleted: false,
    data: { id: "s-1", text: "hello", updatedAt: 1000 },
  };
  assert.equal(phone.validMutation(mut), true);
  const picture = { ...mut.data, text: "", sender: "desktop", photo: true, createdAt: 999 };
  assert.equal(phone.validMutation({ ...mut, data: picture }), true);
  assert.equal(phone.validScratch({ ...picture, photo: false }), false);
  assert.equal(phone.validScratch({ ...picture, sender: "unknown" }), false);
  assert.equal(phone.validScratch({ ...picture, bytes: "unexpected" }), false);
  assert.equal(phone.validMutation({ ...mut, data: { id: "wrong", text: "hello", updatedAt: 1000 } }), false);
  assert.equal(
    phone.validCloudRecord({ kind: "scratches", id: "s-1", version: 1, updatedAt: 1000, deleted: false, data: { id: "s-1", text: "hello", updatedAt: 1000 } }),
    true,
  );
  assert.equal(
    phone.validCloudRecord({ kind: "unknown", id: "s-1", version: 1, updatedAt: 1000, deleted: true, data: null }),
    false,
  );
});

test("weeklyPlan and monthlyPlan emit multiple weekly subscription reminders and task daily reminders", () => {
  const { monthlyPlan } = loadTs("shared/weeklyPlan.ts");
  const tasks = [
    {
      id: "t1",
      text: "[Vize] Matematik",
      completed: false,
      dueDate: "2026-12-10",
      dueTime: "10:00",
      dueAt: new Date("2026-12-10T07:00:00Z").getTime(),
      timezone: "Europe/Istanbul",
      reminder: true,
      reminderDaily: true,
      reminderLeadMinutes: 2880,
      reminderTime: "08:30",
    },
  ];
  const subs = [
    {
      id: "s1",
      name: "Haftalık",
      category: "",
      amount: 10,
      currency: "TRY",
      cycle: "weekly",
      periodDays: 7,
      nextPayment: "2026-12-03",
      autoRenew: true,
      status: "active",
      website: "",
      note: "",
      icon: "",
      reminderDays: 1,
      reminderTime: "09:15",
      timezone: "Europe/Istanbul",
      createdAt: 1000,
      updatedAt: 1000,
    },
  ];
  const events = monthlyPlan(tasks, subs, new Date("2026-12-10T12:00:00Z"));
  const taskReminders = events.filter((e) => e.source === "tasks" && e.reminder);
  assert.ok(taskReminders.length >= 2, "daily reminder should emit multiple days");
  assert.ok(taskReminders.every((e) => e.time === "08:30"), "daily reminder should honor reminderTime");
  const subReminders = events.filter((e) => e.source === "subscriptions" && e.reminder);
  assert.ok(subReminders.length >= 2, "weekly subscription should emit multiple reminders in a month");
});

test("buildExamTaskPayload and parseExamTask round-trip cleanly", () => {
  const { buildExamTaskPayload, parseExamTask } = loadTs("shared/ExamDialog.tsx");
  const draft = {
    type: "Vize",
    course: "Algoritmalar",
    date: "2026-12-22",
    time: "14:00",
    room: "B204",
    notes: "İlk 5 konu",
    reminder: true,
    leadMinutes: 1440,
    reminderDaily: true,
    reminderTime: "09:00",
  };
  const payload = buildExamTaskPayload(draft);
  const parsed = parseExamTask(payload);
  assert.equal(parsed?.type, "Vize");
  assert.equal(parsed?.course, "Algoritmalar");
  assert.equal(parsed?.room, "B204");
  assert.equal(parsed?.notes, "İlk 5 konu");
  assert.equal(parsed?.reminderDaily, true);
  assert.equal(parsed?.reminderTime, "09:00");
});

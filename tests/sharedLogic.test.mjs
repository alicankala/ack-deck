import test from "node:test";
import assert from "node:assert/strict";
import { setupModules } from "./helpers.mjs";

const env = setupModules();
const { prepareTaskSave, computeNextTaskReminder, defaultTodayTaskTime, canEnableTaskReminder } = env.load("../shared/taskReminders");
const { deriveTaskTabView, deriveTaskCardSummary, deriveTaskRowState, filterTaskItems } = env.load("../shared/taskFilters");
const { matchesNoteSearch, countNoteMetrics, prepareNoteSave, resolveNoteTitle, NOTE_TITLE_LIMIT, NOTE_UNTITLED_FALLBACK } = env.load("../shared/noteOrder");
const { completeOccurrence, scheduleDate, zonedAt } = env.load("../shared/recurrence");
const { validTask, validNote } = env.load("../shared/phone");
const { isTask } = env.load("taskStore");
const { phoneTask } = env.load("phoneSync");
const { updateMediaSeason, updateMediaEpisode, updateMediaCurrentPage, updateMediaTotalPages } = env.load("../shared/mediaForm");
const { validateMediaSave } = env.load("../shared/mediaIdentity");
const { startMediaItem, newMediaItem } = env.load("../shared/media");
const { summarizeSubscriptions, isPaymentSoon } = env.load("../shared/subscriptions");
const {
  buildTodayStudyTargets,
  derivePomodoroTodayStats,
  resolvePomodoroTargetAction,
  derivePomodoroDisplay,
} = env.load("../shared/pomodoroState");
const { shiftPrayerDate, formatPrayerDayLabel, togglePrayerStatus } = env.load("../shared/prayerTimes");

test("prepareTaskSave validates text/reminder/recurrence, avoids empty-string false changes, and omits priority", () => {
  assert.equal(prepareTaskSave({ text: "   " }).ok, false);
  assert.equal(prepareTaskSave({ text: "Ödev", reminder: true, dueDate: "2027-01-10", dueTime: "" }).ok, false);
  const dailyRule = {
    frequency: "daily",
    interval: 1,
    weekdays: [],
    dayOfMonth: 10,
    start: "2027-01-10",
    time: "09:00",
    timezone: "Europe/Istanbul",
    endDate: null,
    count: null,
  };
  assert.equal(
    prepareTaskSave({ text: "Koşu", dueDate: "2027-01-10", dueTime: "", recurrence: dailyRule }).ok,
    false,
  );

  // Dateless task saved with "" vs null should not be marked scheduleChanged
  const unchanged = prepareTaskSave(
    { text: "Not al", dueDate: "", dueTime: "", recurrence: null, reminder: false },
    { dueDate: null, dueTime: null, snoozedUntil: null },
  );
  assert.equal(unchanged.ok, true);
  assert.equal(unchanged.value.scheduleChanged, false);
  assert.equal("priority" in unchanged.value, false);
  assert.equal(unchanged.value.dueDate, null);

  // Recurring task computes first occurrence and strips non-recurring daily reminder fields
  const recurring = prepareTaskSave({
    text: "  İlaç  ",
    dueDate: "2027-01-10",
    dueTime: "09:00",
    reminder: true,
    reminderLeadMinutes: 1440,
    reminderDaily: true,
    reminderTime: "08:00",
    recurrence: dailyRule,
  });
  assert.equal(recurring.ok, true);
  assert.equal(recurring.value.text, "İlaç");
  assert.equal(recurring.value.dueDate, "2027-01-10");
  assert.equal(typeof recurring.value.occurrenceAt, "number");
  assert.equal(recurring.value.reminderDaily, undefined);
  assert.equal(recurring.value.reminderTime, undefined);
  assert.equal(recurring.value.clearRemindedFor, true);

  assert.equal(canEnableTaskReminder("2027-01-10", "09:00"), true);
  assert.equal(canEnableTaskReminder("2027-01-10", ""), false);
  assert.equal(defaultTodayTaskTime(new Date("2027-01-10T23:30:00")), "23:00");
  assert.equal(defaultTodayTaskTime(new Date("2027-01-10T08:15:00")), "09:00");
});

test("deriveTaskRowState, deriveTaskCardSummary, and deriveTaskTabView unify task display and counts", () => {
  const today = "2027-01-10";
  const overdueTask = { id: "t1", text: "Geçmiş", completed: false, dueDate: "2027-01-08", dueTime: "10:00", reminder: true, reminderLeadMinutes: 15 };
  const doneTask = { id: "t2", text: "Bitti", completed: true, dueDate: "2027-01-10", lastCompletedAt: Date.parse("2027-01-10T09:00:00Z") };
  const recurringTask = {
    id: "t3",
    text: "Tekrar",
    completed: false,
    dueDate: "2027-01-10",
    dueTime: "14:00",
    recurrence: { kind: "daily", start: "2027-01-01", time: "14:00", timezone: "Europe/Istanbul" },
  };
  const blocks = [
    { id: "b1", programId: "p1", label: "Matematik", date: today, time: "11:00", endTime: "12:00", minutes: 60 },
    { id: "b2", programId: "p1", label: "Fizik", date: today, time: "15:00", endTime: "16:00", minutes: 60 },
  ];
  const attendance = { b2: { status: "attended", at: 1000 } };

  const overdueRow = deriveTaskRowState(overdueTask, today);
  assert.equal(overdueRow.isOverdue, true);
  assert.equal(overdueRow.isDone, false);
  assert.equal(overdueRow.canReopen, false);
  assert.equal(overdueRow.canFinishSeries, false);

  const recRow = deriveTaskRowState(recurringTask, today);
  assert.equal(recRow.canFinishSeries, true);

  const summary = deriveTaskCardSummary([overdueTask, doneTask, recurringTask], blocks, attendance);
  assert.equal(summary.remainingTasksCount, 2);
  assert.equal(summary.totalCompletedTasksCount, 1);
  assert.equal(summary.remainingLessonsCount, 1);
  assert.equal(summary.totalRemainingCount, 3);
  assert.equal(summary.todayAttendedLessonsCount, 1);

  const tabView = deriveTaskTabView([overdueTask, doneTask, recurringTask], "all", today, blocks, blocks, [], attendance);
  assert.equal(tabView.sortedTasks.length, 2);
  assert.equal(tabView.pendingLessons.length, 1);
  assert.equal(tabView.feedItems.length, 3);
});

test("matchesNoteSearch and countNoteMetrics handle Turkish case folding and line/word counts", () => {
  assert.equal(matchesNoteSearch({ title: "İstanbul Notu", content: "Işık ve ılık çay" }, "istanbul"), true);
  assert.equal(matchesNoteSearch({ title: "İstanbul Notu", content: "Işık" }, "ankara"), false);
  assert.equal(matchesNoteSearch({ title: "Boş", content: "" }, "   "), true);

  assert.deepEqual({ ...countNoteMetrics("") }, { words: 0, chars: 0, lines: 0 });
  assert.deepEqual({ ...countNoteMetrics("Bir iki\nüç") }, { words: 3, chars: 10, lines: 2 });
});

test("media progress updaters, startMediaItem, and validateMediaSave enforce shared collection rules", () => {
  const series = newMediaItem("series");
  const s1 = updateMediaSeason(series, "2");
  assert.equal(s1.currentSeason, 2);
  assert.equal(s1.progress, "S2 B1");
  const s2 = updateMediaEpisode(s1, "5");
  assert.equal(s2.currentEpisode, 5);
  assert.equal(s2.progress, "S2 B5");

  const book = newMediaItem("book");
  const b1 = updateMediaCurrentPage(book, "40");
  assert.equal(b1.progress, "40. sayfa");
  const b2 = updateMediaTotalPages(b1, "200");
  assert.equal(b2.progress, "40 / 200 s.");

  const started = startMediaItem({ ...series, title: "Dark", status: "planned", progress: "Başlandı" }, 5000);
  assert.equal(started.status, "in_progress");
  assert.equal(started.progress, undefined);
  assert.equal(started.updatedAt, 5000);

  const existing = { ...newMediaItem("movie"), id: "m1", title: "Dune", year: "2021", imdbId: "tt1160419" };
  const dupRes = validateMediaSave({ ...newMediaItem("movie"), id: "m2", title: "Dune", year: "2021", imdbId: "tt1160419" }, [existing]);
  assert.equal(dupRes.ok, false);
  assert.match(dupRes.error, /zaten var/);
  assert.equal(validateMediaSave({ ...newMediaItem("movie"), title: "   " }, []).ok, false);
});

test("summarizeSubscriptions and isPaymentSoon compute totals, shares, and next payment consistently", () => {
  const now = Date.parse("2027-01-10T10:00:00Z");
  const subs = [
    { id: "s1", name: "Spotify", amount: 60, currency: "TRY", cycle: "monthly", nextPayment: "2027-01-15", status: "active" },
    { id: "s2", name: "Netflix", amount: 180, currency: "TRY", cycle: "monthly", nextPayment: "2027-01-25", status: "active" },
    { id: "s3", name: "Eski", amount: 100, currency: "TRY", cycle: "monthly", nextPayment: "2027-01-12", status: "paused" },
  ];
  const summary = summarizeSubscriptions(subs, 4, now);
  assert.equal(summary.active.length, 2);
  assert.equal(summary.inactiveCount, 1);
  assert.equal(summary.nextUpcoming?.id, "s1");
  assert.equal(isPaymentSoon(summary.nextDays), true);
  assert.equal(isPaymentSoon(10), false);
  assert.equal(isPaymentSoon(null), false);
  assert.equal(summary.totals[0][1], 240);
});

test("Pomodoro shared helpers build targets, resolve sync actions, and derive live display", () => {
  const blocks = [
    { id: "p1:2027-01-10", programId: "p1", label: "Algoritma", topic: "Graf", date: "2027-01-10", time: "10:00", endTime: "11:30", minutes: 90 },
    { id: "p2:2027-01-10", programId: "p2", label: "Veritabanı", date: "2027-01-10", time: "12:00", endTime: "13:00", minutes: 60 },
  ];
  const targets = buildTodayStudyTargets(blocks, { "p2:2027-01-10": { status: "attended", at: 1 } });
  assert.equal(targets.length, 1);
  assert.equal(targets[0].label, "Algoritma · Graf");

  const stats = derivePomodoroTodayStats([], "2027-01-10", 2, 50, 1000);
  assert.equal(stats.displaySessions, 2);
  assert.equal(stats.displayFocusMinutes, 50);

  // Regression: persisted deviceCounts log must not be double-counted against live counters
  const deviceLog = {
    id: "2027-01-10",
    date: "2027-01-10",
    sessions: 1,
    minutes: 58,
    updatedAt: 2000,
    legacySessions: 0,
    legacyMinutes: 0,
    deviceCounts: {
      "desktop-dev-1": { sessions: 1, minutes: 58, targetMinutes: { "p1:2027-01-10": 58 } },
    },
    targetMinutes: { "p1:2027-01-10": 58 },
  };
  const sameDayStats = derivePomodoroTodayStats([deviceLog], "2027-01-10", 1, 58, 3000);
  assert.equal(sameDayStats.displaySessions, 1);
  assert.equal(sameDayStats.displayFocusMinutes, 58);
  assert.equal(sameDayStats.effectiveLogs[0].sessions, 1);
  assert.equal(sameDayStats.effectiveLogs[0].minutes, 58);
  assert.equal(sameDayStats.todayTargetMinutes["p1:2027-01-10"], 58);

  // Multi-device persisted total stays intact when local live counter is smaller
  const multiDeviceLog = {
    id: "2027-01-10",
    date: "2027-01-10",
    sessions: 2,
    minutes: 83,
    updatedAt: 2500,
    legacySessions: 0,
    legacyMinutes: 0,
    deviceCounts: {
      "desktop-dev-1": { sessions: 1, minutes: 58, targetMinutes: { "p1:2027-01-10": 58 } },
      "mobile-dev-1": { sessions: 1, minutes: 25, targetMinutes: { "p1:2027-01-10": 25 } },
    },
    targetMinutes: { "p1:2027-01-10": 83 },
  };
  const multiStats = derivePomodoroTodayStats([multiDeviceLog], "2027-01-10", 1, 58, 3000);
  assert.equal(multiStats.displaySessions, 2);
  assert.equal(multiStats.displayFocusMinutes, 83);
  assert.equal(multiStats.effectiveLogs[0].minutes, 83);

  // Live counter ahead of persisted log still reflects the higher live value
  const liveAheadStats = derivePomodoroTodayStats([deviceLog], "2027-01-10", 2, 83, 3000);
  assert.equal(liveAheadStats.displaySessions, 2);
  assert.equal(liveAheadStats.displayFocusMinutes, 83);
  assert.equal(liveAheadStats.effectiveLogs[0].minutes, 83);

  const autoSelect = resolvePomodoroTargetAction({
    isRunning: false,
    targetIsAttended: false,
    mode: "pomodoro",
    timeLeft: 1500,
    totalSeconds: 1500,
    studies: targets,
    todayTargetMinutes: { "p1:2027-01-10": 25 },
  });
  assert.equal(autoSelect.kind, "autoSelect");
  assert.equal(autoSelect.workedMinutes, 25);

  const clear = resolvePomodoroTargetAction({
    target: targets[0],
    isRunning: false,
    targetIsAttended: true,
    mode: "pomodoro",
    timeLeft: 1500,
    totalSeconds: 1500,
    studies: [],
    todayTargetMinutes: {},
  });
  assert.equal(clear.kind, "clear");

  const display = derivePomodoroDisplay({
    mode: "pomodoro",
    timeLeft: 900,
    totalSeconds: 1500,
    isRunning: false,
    target: targets[0],
    targetRemainingSeconds: 3600,
  });
  assert.equal(display.isPausedMidway, true);
  assert.equal(display.timeFormatted, "15:00");
  assert.equal(display.progressTitle, "Algoritma · Graf");
  assert.equal(display.progressRatioLabel, "40 / 90 dk");
});

test("Prayer date shift, day label, and status toggle work consistently", () => {
  assert.equal(shiftPrayerDate("2027-01-10", -1), "2027-01-09");
  assert.equal(shiftPrayerDate("2027-01-10", 1), "2027-01-11");
  assert.equal(formatPrayerDayLabel("2027-01-10", "2027-01-10"), "Bugün");
  assert.equal(formatPrayerDayLabel("2027-01-09", "2027-01-10"), "Dün");
  assert.equal(togglePrayerStatus("prayed"), "missed");
  assert.equal(togglePrayerStatus("missed"), "prayed");
  assert.equal(togglePrayerStatus(undefined), "prayed");
});

test("legacy snoozedUntil tasks keep scheduled reminder timing and recurrence compatibility", () => {
  const tz = "Europe/Istanbul";
  const today = "2027-01-10";
  const now = new Date("2027-01-10T10:15:30+03:00").getTime();
  const snoozedAt = zonedAt("2027-01-11", "09:00", tz);
  const firstOcc = zonedAt(today, "09:00", tz);
  const rule = {
    frequency: "daily",
    interval: 1,
    weekdays: [],
    dayOfMonth: 10,
    start: today,
    time: "09:00",
    timezone: tz,
    endDate: null,
    count: null,
  };
  const legacySnoozedRec = {
    id: "legacy-snooze-rec",
    text: "İlaç",
    completed: false,
    dueDate: today,
    dueTime: "09:00",
    dueAt: snoozedAt,
    timezone: tz,
    reminder: true,
    recurrence: rule,
    occurrenceAt: firstOcc,
    snoozedUntil: snoozedAt,
  };
  assert.equal(isTask(legacySnoozedRec), true);
  assert.equal(validTask(phoneTask(legacySnoozedRec)), true);
  assert.equal(computeNextTaskReminder(legacySnoozedRec, now)?.at, snoozedAt);
  assert.equal(scheduleDate(legacySnoozedRec, now), "2027-01-11");
  const afterComplete = completeOccurrence(legacySnoozedRec);
  assert.equal(afterComplete.snoozedUntil, null);
  assert.equal(afterComplete.dueDate, "2027-01-11");
});

test("non-recurring occurrenceAt=null contract stays compatible with legacy numeric occurrenceAt across sync and reminders", () => {
  const tz = "Europe/Istanbul";
  const dueAt = zonedAt("2027-01-12", "15:00", tz);
  const prepared = prepareTaskSave({
    text: "Tek seferlik görev",
    dueDate: "2027-01-12",
    dueTime: "15:00",
    recurrence: null,
    reminder: true,
    timezone: tz,
  });
  assert.equal(prepared.ok, true);
  assert.equal(prepared.value.occurrenceAt, null);

  const modernTask = {
    id: "occ-new",
    text: prepared.value.text,
    completed: false,
    dueDate: "2027-01-12",
    dueTime: "15:00",
    dueAt,
    timezone: tz,
    reminder: true,
    recurrence: null,
    occurrenceAt: null,
    snoozedUntil: null,
  };
  const legacyTask = { ...modernTask, id: "occ-old", priority: "important", occurrenceAt: dueAt };

  assert.equal(isTask(modernTask), true);
  assert.equal(isTask(legacyTask), true);
  assert.equal(validTask(phoneTask(modernTask)), true);
  assert.equal(validTask(phoneTask(legacyTask)), true);

  const checkNow = zonedAt("2027-01-12", "12:00", tz);
  assert.equal(computeNextTaskReminder(modernTask, checkNow)?.at, dueAt);
  assert.equal(computeNextTaskReminder(legacyTask, checkNow)?.at, dueAt);
});

test("prepareNoteSave and resolveNoteTitle unify 200-char limit, 60-char auto-title, untitled fallback, and body formatting preservation", () => {
  assert.equal(NOTE_TITLE_LIMIT, 200);
  assert.equal(prepareNoteSave("   ", "\n  \t ").ok, false);

  // Blank title derives clean 60-char title while keeping exact content whitespace/newlines
  const formattedBody = "  \n  Birinci   satır\n\tİkinci satır   ve   uzun bir açıklama metni devam ediyor burada  \n";
  const auto = prepareNoteSave("   ", formattedBody);
  assert.equal(auto.ok, true);
  assert.equal(auto.value.title.length <= 60, true);
  assert.equal(auto.value.title, "Birinci satır İkinci satır ve uzun bir açıklama metni devam");
  assert.equal(auto.value.content, formattedBody);

  // Explicit title preserved up to 200 chars; 200-char title passes cloud validNote
  const longTitle = "A".repeat(220);
  const clamped = prepareNoteSave(longTitle, "  içerik  ");
  assert.equal(clamped.ok, true);
  assert.equal(clamped.value.title.length, 200);
  assert.equal(clamped.value.content, "  içerik  ");
  assert.equal(validNote({ title: clamped.value.title, content: clamped.value.content, updatedAt: Date.now() }), true);

  // Fallback when no readable title can be derived
  assert.equal(resolveNoteTitle("", "   \n  "), NOTE_UNTITLED_FALLBACK);
});

test("task priority removal keeps legacy records readable while omitting priority from new saves", () => {
  const isolated = setupModules();
  const taskStore = isolated.load("taskStore");
  const syncMod = isolated.load("phoneSync");

  const basePhoneTask = {
    text: "Yeni görev",
    completed: false,
    dueDate: null,
    dueTime: null,
    reminder: false,
    dueAt: null,
    timezone: "Europe/Istanbul",
  };
  assert.equal(validTask(basePhoneTask), true);
  assert.equal(validTask({ ...basePhoneTask, priority: "important" }), true);
  assert.equal(validTask({ ...basePhoneTask, priority: "normal" }), true);
  assert.equal(validTask({ ...basePhoneTask, priority: "urgent" }), false);

  // Legacy localStorage task with priority loads cleanly and drops priority in memory
  isolated.storage.setItem("ack-deck.tasks.v1", JSON.stringify([
    { id: "legacy-p1", text: "Eski önemli görev", completed: false, priority: "important", reminder: false },
  ]));
  const loaded = taskStore.loadTasks();
  assert.equal(loaded.locked, false);
  assert.equal(loaded.entries.length, 1);
  assert.equal("priority" in loaded.entries[0], false);
  assert.equal(taskStore.isTask(loaded.entries[0]), true);
  assert.equal("priority" in syncMod.phoneTask(loaded.entries[0]), false);
});

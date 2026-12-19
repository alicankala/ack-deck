import {
  completedTaskSortTime,
  formatCompletedTime,
  isOccurrenceCompleted,
  isRecurrenceExpired,
  scheduleDate,
  type RecurringFields,
} from "./recurrence";
import type { AttendanceEntry } from "./studyAttendance";
import { studyBlocksInRange, type StudyBlock, type StudyProgram } from "./studyPrograms";
import { formatTaskReminderBadge } from "./taskReminders";

export type SharedTaskFilter = "all" | "today" | "upcoming" | "undated" | "completed" | "lessons";

export const SHARED_TASK_FILTERS: [SharedTaskFilter, string][] = [
  ["all", "Aktif"],
  ["completed", "Tamamlanan"],
  ["lessons", "Dersler"],
];

export type FilterableTask = RecurringFields & {
  text: string;
  dueTime?: string | null;
};

/** Filters task-like records by the active tab relative to a YYYY-MM-DD local date. */
export function filterTaskItems<T extends FilterableTask>(
  tasks: T[],
  filter: SharedTaskFilter,
  today: string,
): T[] {
  const dayAnchor = new Date(today + "T12:00:00").getTime();
  return tasks.filter((task) => {
    if (filter === "lessons") return false;
    const isCompleted = isOccurrenceCompleted(task, dayAnchor);
    if (filter === "completed") return isCompleted;
    if (isCompleted) return false;
    const date = task.recurrence ? scheduleDate(task, dayAnchor) : task.dueDate;
    if (filter === "all") return true;
    if (filter === "today") return !!date && date <= today;
    if (filter === "upcoming") return !!date && date > today;
    return !date;
  });
}

export type TaskFeedItem<T extends FilterableTask> =
  | { kind: "lesson"; lesson: StudyBlock }
  | { kind: "task"; task: T };

function normalizeTimeKey(time?: string | null): string {
  if (!time) return "99:99";
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!match) return time.trim() || "99:99";
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

/** Filters and sorts task-like records consistently across desktop and mobile. */
export function filterAndSortTaskItems<T extends FilterableTask>(
  tasks: T[],
  filter: SharedTaskFilter,
  today: string,
): T[] {
  const filtered = filterTaskItems(tasks, filter, today);
  if (filter === "completed") {
    return [...filtered].sort((a, b) => completedTaskSortTime(b) - completedTaskSortTime(a));
  }
  const dayAnchor = new Date(today + "T12:00:00").getTime();
  const taskDate = (t: T) => (t.recurrence ? scheduleDate(t, dayAnchor) : t.dueDate) || "9999-99-99";
  const taskTime = (t: T) => normalizeTimeKey(t.dueTime);
  return [...filtered].sort((a, b) => {
    const dateDiff = taskDate(a).localeCompare(taskDate(b));
    if (dateDiff !== 0) return dateDiff;
    const timeDiff = taskTime(a).localeCompare(taskTime(b));
    if (timeDiff !== 0) return timeDiff;
    return a.text.localeCompare(b.text, "tr");
  });
}

/**
 * Merges tasks and pending study blocks into a single chronological list ordered
 * by date, time, then title. Preserves tab-specific ordering for "completed" and "lessons".
 */
export function buildTaskFeedItems<T extends FilterableTask>(
  tasks: T[],
  lessons: StudyBlock[],
  filter: SharedTaskFilter,
  today: string,
): TaskFeedItem<T>[] {
  if (filter === "lessons") {
    return lessons.map((lesson) => ({ kind: "lesson" as const, lesson }));
  }
  if (filter === "completed") {
    return tasks.map((task) => ({ kind: "task" as const, task }));
  }
  const dayAnchor = new Date(today + "T12:00:00").getTime();
  const itemDate = (item: TaskFeedItem<T>) =>
    item.kind === "lesson"
      ? item.lesson.date || "9999-99-99"
      : (item.task.recurrence ? scheduleDate(item.task, dayAnchor) : item.task.dueDate) || "9999-99-99";
  const itemTime = (item: TaskFeedItem<T>) =>
    item.kind === "lesson"
      ? normalizeTimeKey(item.lesson.time)
      : normalizeTimeKey(item.task.dueTime);
  const itemTitle = (item: TaskFeedItem<T>) =>
    item.kind === "lesson" ? item.lesson.label : item.task.text;

  const combined: TaskFeedItem<T>[] = [
    ...lessons.map((lesson) => ({ kind: "lesson" as const, lesson })),
    ...tasks.map((task) => ({ kind: "task" as const, task })),
  ];
  return combined.sort((a, b) => {
    const dateDiff = itemDate(a).localeCompare(itemDate(b));
    if (dateDiff !== 0) return dateDiff;
    const timeDiff = itemTime(a).localeCompare(itemTime(b));
    if (timeDiff !== 0) return timeDiff;
    return itemTitle(a).localeCompare(itemTitle(b), "tr");
  });
}

/** Filters study blocks for the active task tab across desktop and mobile. */
export function filterLessonsForTaskTab(
  filter: SharedTaskFilter,
  todayLessons: StudyBlock[],
  weekLessons: StudyBlock[],
  attendance: Record<string, AttendanceEntry>,
  today: string,
): StudyBlock[] {
  if (filter === "all" || filter === "today") {
    return todayLessons.filter((b) => !attendance[b.id]?.status);
  }
  if (filter === "upcoming") return weekLessons.filter((b) => b.date > today);
  if (filter === "lessons") {
    return weekLessons
      .filter((b) => b.date <= today || Boolean(attendance[b.id]?.status))
      .sort((a, b) => {
        const dateDiff = b.date.localeCompare(a.date);
        if (dateDiff !== 0) return dateDiff;
        const atDiff = (attendance[b.id]?.at ?? 0) - (attendance[a.id]?.at ?? 0);
        if (atDiff !== 0) return atDiff;
        return b.time.localeCompare(a.time);
      });
  }
  return [];
}

const TR_MONTHS_LONG = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];
const TR_MONTHS_SHORT = [
  "Oca", "Şub", "Mar", "Nis", "May", "Haz",
  "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara",
];

export type CompletedMonthGroup<T extends FilterableTask> = {
  key: string;
  label: string;
  tasks: T[];
  defaultOpen: boolean;
};

/** Groups already-sorted completed tasks by completion month (current month open, older months collapsed). */
export function groupCompletedTasksByMonth<T extends FilterableTask>(
  tasks: T[],
  today: string,
): CompletedMonthGroup<T>[] {
  const currentMonthKey = today.slice(0, 7);
  const buckets = new Map<string, { label: string; tasks: T[] }>();
  for (const task of tasks) {
    const ts = completedTaskSortTime(task);
    let key = "older";
    let label = "Daha Eski";
    if (ts > 0) {
      const d = new Date(ts);
      const y = d.getFullYear();
      const m = d.getMonth();
      key = `${y}-${String(m + 1).padStart(2, "0")}`;
      label = key === currentMonthKey ? "Bu Ay" : `${TR_MONTHS_LONG[m]} ${y}`;
    }
    const bucket = buckets.get(key);
    if (bucket) bucket.tasks.push(task);
    else buckets.set(key, { label, tasks: [task] });
  }
  const orderedKeys = [...buckets.keys()].sort((a, b) => {
    if (a === "older") return 1;
    if (b === "older") return -1;
    return b.localeCompare(a);
  });
  return orderedKeys.map((key, index) => {
    const bucket = buckets.get(key)!;
    return {
      key,
      label: bucket.label,
      tasks: bucket.tasks,
      defaultOpen: index === 0,
    };
  });
}

function mondayOfDateKey(key: string): string {
  const ms = Date.parse(key + "T12:00:00Z");
  if (!Number.isFinite(ms)) return key;
  const d = new Date(ms);
  const offset = (d.getUTCDay() + 6) % 7;
  return new Date(ms - offset * 86400000).toISOString().slice(0, 10);
}

function addDaysToDateKey(key: string, days: number): string {
  const ms = Date.parse(key + "T12:00:00Z");
  if (!Number.isFinite(ms)) return key;
  return new Date(ms + days * 86400000).toISOString().slice(0, 10);
}

function formatWeekSpanLabel(monday: string, today: string): string {
  const currentMonday = mondayOfDateKey(today);
  if (monday === currentMonday) return "Bu Hafta";
  const sunday = addDaysToDateKey(monday, 6);
  const [sy, sm, sd] = monday.split("-").map(Number);
  const [ey, em, ed] = sunday.split("-").map(Number);
  const currentYear = Number(today.slice(0, 4));
  const yearSuffix = sy !== currentYear || ey !== currentYear ? ` ${ey}` : "";
  if (sm === em) {
    return `${sd}–${ed} ${TR_MONTHS_SHORT[em - 1]}${yearSuffix}`;
  }
  return `${sd} ${TR_MONTHS_SHORT[sm - 1]}–${ed} ${TR_MONTHS_SHORT[em - 1]}${yearSuffix}`;
}

export type LessonWeekGroup = {
  key: string;
  label: string;
  lessons: StudyBlock[];
  attendedCount: number;
  skippedCount: number;
  totalCount: number;
  defaultOpen: boolean;
};

/** Groups sorted lesson blocks into Monday–Sunday week accordions (latest week open, older weeks collapsed). */
export function groupLessonsByWeek(
  lessons: StudyBlock[],
  attendance: Record<string, AttendanceEntry>,
  today: string,
): LessonWeekGroup[] {
  const buckets = new Map<string, StudyBlock[]>();
  for (const lesson of lessons) {
    const weekKey = mondayOfDateKey(lesson.date);
    const list = buckets.get(weekKey);
    if (list) list.push(lesson);
    else buckets.set(weekKey, [lesson]);
  }
  const orderedKeys = [...buckets.keys()].sort((a, b) => b.localeCompare(a));
  return orderedKeys.map((key, index) => {
    const items = buckets.get(key)!;
    let attendedCount = 0;
    let skippedCount = 0;
    for (const b of items) {
      const status = attendance[b.id]?.status;
      if (status === "attended") attendedCount++;
      else if (status === "skipped") skippedCount++;
    }
    return {
      key,
      label: formatWeekSpanLabel(key, today),
      lessons: items,
      attendedCount,
      skippedCount,
      totalCount: items.length,
      defaultOpen: index === 0,
    };
  });
}

/** Merges full-range study blocks with current-week blocks (deduped by id) for the Lessons tab. */
export function mergeLessonBlockLists(rangeBlocks: StudyBlock[], weekBlocks: StudyBlock[]): StudyBlock[] {
  const byId = new Map<string, StudyBlock>();
  for (const block of rangeBlocks) byId.set(block.id, block);
  for (const block of weekBlocks) if (!byId.has(block.id)) byId.set(block.id, block);
  return [...byId.values()];
}

/** Derives filtered/sorted tasks, lesson pools, and chronological feed for a task card tab. */
export function deriveTaskTabView<T extends FilterableTask>(
  tasks: T[],
  filter: SharedTaskFilter,
  today: string,
  todayStudyBlocks: StudyBlock[],
  allWeekStudyBlocks: StudyBlock[],
  studyPrograms: StudyProgram[],
  attendance: Record<string, AttendanceEntry>,
) {
  const sortedTasks = filterAndSortTaskItems(tasks, filter, today);
  const isLessonsTab = filter === "lessons";
  const isCompletedTab = filter === "completed";
  const lessonPool = isLessonsTab
    ? mergeLessonBlockLists(studyBlocksInRange(studyPrograms, today), allWeekStudyBlocks)
    : allWeekStudyBlocks;
  const shownLessons = filterLessonsForTaskTab(filter, todayStudyBlocks, lessonPool, attendance, today);
  const pendingLessons = isLessonsTab ? shownLessons : shownLessons.filter((b) => !attendance[b.id]?.status);
  const markedLessons = isLessonsTab ? [] : shownLessons.filter((b) => Boolean(attendance[b.id]?.status));
  const feedItems = buildTaskFeedItems(sortedTasks, pendingLessons, filter, today);
  return {
    sortedTasks,
    isLessonsTab,
    isCompletedTab,
    shownLessons,
    pendingLessons,
    markedLessons,
    feedItems,
  };
}

/** Computes shared remaining/completed task and today-lesson counters for task cards. */
export function deriveTaskCardSummary(
  tasks: RecurringFields[],
  todayStudyBlocks: StudyBlock[],
  attendance: Record<string, AttendanceEntry>,
) {
  const remainingTasksCount = tasks.filter((t) => !isOccurrenceCompleted(t)).length;
  const remainingLessonsCount = todayStudyBlocks.filter((b) => !attendance[b.id]?.status).length;
  const totalRemainingCount = remainingTasksCount + remainingLessonsCount;
  const totalCompletedTasksCount = tasks.length - remainingTasksCount;
  const todayAttendedLessonsCount = todayStudyBlocks.filter((b) => attendance[b.id]?.status === "attended").length;
  return {
    remainingTasksCount,
    remainingLessonsCount,
    totalRemainingCount,
    totalCompletedTasksCount,
    todayAttendedLessonsCount,
  };
}

export type TaskRowLike = RecurringFields & {
  reminder?: boolean;
  reminderLeadMinutes?: number;
  reminderDaily?: boolean;
  reminderTime?: string | null;
};

/** Derives shared display flags and action visibility for a single task row. */
export function deriveTaskRowState(task: TaskRowLike, today: string) {
  const isDone = isOccurrenceCompleted(task);
  const isOverdue = !isDone && !task.recurrence && Boolean(task.dueDate) && task.dueDate! < today;
  const isExpired = isRecurrenceExpired(task);
  const effectiveDate = task.recurrence ? scheduleDate(task) : task.dueDate;
  const reminderBadge = formatTaskReminderBadge(task);
  const completedTime = formatCompletedTime(task.lastCompletedAt);
  return {
    isDone,
    isOverdue,
    isExpired,
    effectiveDate,
    reminderBadge,
    completedTimeLabel: completedTime ? `✓ ${completedTime} · ` : "✓ Tamamlandı · ",
    canFinishSeries: Boolean(task.recurrence && !task.completed),
    canReopen: isDone,
  };
}

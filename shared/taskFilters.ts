import {
  completedTaskSortTime,
  isOccurrenceCompleted,
  scheduleDate,
  type RecurringFields,
} from "./recurrence";
import type { AttendanceEntry } from "./studyAttendance";
import type { StudyBlock } from "./studyPrograms";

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

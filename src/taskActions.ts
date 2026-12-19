import {
  completeOccurrence,
  finishRecurringSeries,
  isOccurrenceCompleted,
  uncompleteOccurrence,
} from "../shared/recurrence";
import { prepareTaskSave } from "../shared/taskReminders";
import {
  SHARED_TASK_FILTERS,
  buildTaskFeedItems,
  filterAndSortTaskItems,
  filterLessonsForTaskTab as sharedFilterLessonsForTaskTab,
  type TaskFeedItem,
} from "../shared/taskFilters";
import type { StudyBlock } from "../shared/studyPrograms";
import type { AttendanceEntry } from "../shared/studyAttendance";
import { offerUndo } from "./recordUndo";
import { loadTasks, localDateKey, saveTasks, taskDueAt, type Task, type TaskFilter } from "./taskStore";

export const TASK_FILTERS = SHARED_TASK_FILTERS;

/** Filters and sorts desktop tasks consistently across Tasks page and Dashboard card. */
export function filterAndSortTasks(tasks: Task[], filter: TaskFilter, today = localDateKey()): Task[] {
  return filterAndSortTaskItems(tasks, filter, today);
}

/** Filters study blocks for the active task tab. */
export function filterLessonsForTaskTab(
  filter: TaskFilter,
  todayLessons: StudyBlock[],
  weekLessons: StudyBlock[],
  attendance: Record<string, AttendanceEntry>,
  today = localDateKey()
): StudyBlock[] {
  return sharedFilterLessonsForTaskTab(filter, todayLessons, weekLessons, attendance, today);
}

/** Merges filtered desktop tasks and pending study blocks chronologically. */
export function buildTaskFeed(
  tasks: Task[],
  lessons: StudyBlock[],
  filter: TaskFilter,
  today = localDateKey()
): TaskFeedItem<Task>[] {
  return buildTaskFeedItems(tasks, lessons, filter, today);
}

/** Validates and persists a task editor draft, checking for cross-device conflicts and recurrence rules. */
export function saveTaskDraft(
  draft: Task,
  original: Task | null
): { ok: true; next: Task[] } | { ok: false; error: string } {
  const loaded = loadTasks();
  if (loaded.locked) {
    return { ok: false, error: "Görevler okunamadı. Mevcut veriler korunuyor." };
  }
  const current = loaded.entries;
  const previous = current.find(t => t.id === draft.id);
  const stable = (t: Task | null | undefined) => {
    if (!t) return null;
    const { remindedFor: _, ...value } = t;
    return JSON.stringify(value);
  };
  if (original && stable(previous) !== stable(original)) {
    return {
      ok: false,
      error: "Bu görev başka bir cihazda değişti veya silindi. Taslağın burada korunuyor; güncel görevi yeniden açmadan kaydetme.",
    };
  }
  const prepared = prepareTaskSave(
    {
      text: draft.text,
      dueDate: draft.dueDate,
      dueTime: draft.dueTime,
      recurrence: draft.recurrence ?? null,
      reminder: draft.reminder,
      reminderLeadMinutes: draft.reminderLeadMinutes,
      reminderDaily: draft.reminderDaily,
      reminderTime: draft.reminderTime,
      completed: draft.completed,
    },
    previous ? { ...previous, dueAt: taskDueAt(previous) } : null,
  );
  if (!prepared.ok) {
    return prepared;
  }
  const v = prepared.value;
  const { priority: _legacyPriority, ...cleanDraft } = draft as Task & { priority?: unknown };
  const updated: Task = {
    ...cleanDraft,
    text: v.text,
    completed: v.completed,
    dueDate: v.dueDate,
    dueTime: v.dueTime,
    recurrence: v.recurrence,
    occurrenceAt: v.occurrenceAt,
    snoozedUntil: v.snoozedUntil,
    reminder: v.reminder,
    reminderLeadMinutes: v.reminderLeadMinutes,
    reminderDaily: v.reminderDaily,
    reminderTime: v.reminderTime,
    ...(v.clearRemindedFor ? { remindedFor: null } : {}),
  };
  const next = current.some(task => task.id === draft.id)
    ? current.map(task => (task.id === draft.id ? updated : task))
    : [updated, ...current];
  if (!saveTasks(next, loaded)) {
    return { ok: false, error: "Görevler kaydedilemedi. Mevcut veriler korunuyor." };
  }
  return { ok: true, next };
}

/** Toggles completion status for a single-shot or recurring task. */
export function toggleTaskRecordCompletion(
  taskId: string
): { ok: true; next: Task[] } | { ok: false; error: string } {
  const loaded = loadTasks();
  if (loaded.locked) {
    return { ok: false, error: "Görevler okunamadı. Mevcut veriler korunuyor." };
  }
  const next = loaded.entries.map(item =>
    item.id === taskId ? (isOccurrenceCompleted(item) ? uncompleteOccurrence(item) : completeOccurrence(item)) : item
  );
  if (!saveTasks(next, loaded)) {
    return { ok: false, error: "Görev kaydedilemedi. Mevcut veriler korunuyor." };
  }
  return { ok: true, next };
}

/** Permanently finishes a recurring task and disables future recurrence. */
export function finishTaskSeriesRecord(
  taskId: string
): { ok: true; next: Task[] } | { ok: false; error: string } {
  const loaded = loadTasks();
  if (loaded.locked) {
    return { ok: false, error: "Görevler okunamadı. Mevcut veriler korunuyor." };
  }
  const next = loaded.entries.map(item =>
    item.id === taskId ? finishRecurringSeries(item) : item
  );
  if (!saveTasks(next, loaded)) {
    return { ok: false, error: "Görev kaydedilemedi. Mevcut veriler korunuyor." };
  }
  return { ok: true, next };
}


/** Deletes a task and registers an undo ticket. */
export function deleteTaskRecord(task: Task): { ok: true; next: Task[] } | { ok: false; error: string } {
  const loaded = loadTasks();
  if (loaded.locked) {
    return { ok: false, error: "Görevler okunamadı. Mevcut veriler korunuyor." };
  }
  const next = loaded.entries.filter(item => item.id !== task.id);
  if (!saveTasks(next, loaded)) {
    return { ok: false, error: "Görev silinemedi. Mevcut veriler korunuyor." };
  }
  offerUndo({ source: "tasks", record: task });
  return { ok: true, next };
}

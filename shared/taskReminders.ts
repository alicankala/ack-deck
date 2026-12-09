import { nextOccurrence, zonedAt, type Recurrence } from "./recurrence";
import { formatReminderLead } from "./productivity";

export const REMINDER_TIME_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function validReminderTime(value: unknown): value is string {
  return typeof value === "string" && REMINDER_TIME_RE.test(value);
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const d = new Date(dateKey + "T00:00:00Z");
  if (!Number.isFinite(d.getTime())) return dateKey;
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export type TaskReminderLike = {
  id?: string;
  text: string;
  completed?: boolean;
  dueDate?: string | null;
  dueTime?: string | null;
  dueAt?: number | null;
  timezone?: string;
  reminder?: boolean;
  reminderLeadMinutes?: number;
  reminderDaily?: boolean;
  reminderTime?: string | null;
  recurrence?: Recurrence | null;
  occurrenceAt?: number | null;
  snoozedUntil?: number | null;
};

export type ComputedTaskReminder = {
  at: number;
  body: string;
  daily?: boolean;
  daysLeft?: number;
};

export function computeNextTaskReminder(
  task: TaskReminderLike,
  now = Date.now(),
  deliveredAt?: number | null,
  graceMs = 15 * 60000,
): ComputedTaskReminder | null {
  if (!task.reminder || task.completed || !task.dueDate || !task.dueTime) return null;
  const tz =
    task.recurrence?.timezone ??
    task.timezone ??
    Intl.DateTimeFormat().resolvedOptions().timeZone ??
    "UTC";

  if (task.snoozedUntil != null) {
    const at = task.snoozedUntil;
    if (deliveredAt != null && deliveredAt >= at) return null;
    return { at, body: task.text };
  }

  const lead = (task.reminderLeadMinutes ?? 0) * 60000;

  if (task.recurrence != null) {
    const baseDue = task.occurrenceAt ?? task.dueAt ?? zonedAt(task.dueDate, task.dueTime, tz);
    if (baseDue == null) return null;
    let at = baseDue - lead;
    if (deliveredAt != null && deliveredAt >= at) {
      const next = nextOccurrence(task.recurrence, Math.max(deliveredAt + lead, now + lead - 1));
      if (!next) return null;
      at = next.at - lead;
    }
    return { at, body: task.text };
  }

  const baseDue = task.dueAt ?? zonedAt(task.dueDate, task.dueTime, tz);
  if (baseDue == null) return null;

  if (task.reminderDaily) {
    const daysBefore = Math.max(1, Math.min(7, Math.round((task.reminderLeadMinutes ?? 4320) / 1440)));
    const clockTime = validReminderTime(task.reminderTime) ? task.reminderTime : task.dueTime;
    for (let d = daysBefore; d >= 0; d -= 1) {
      const targetDate = shiftDateKey(task.dueDate, -d);
      const at = zonedAt(targetDate, clockTime, tz);
      if (at == null) continue;
      if (d === 0 && at > baseDue) continue;
      if (deliveredAt != null && deliveredAt >= at) continue;
      if (at < now - graceMs) continue;
      const suffix = d === 0 ? "Bugün!" : d === 1 ? "Yarın!" : `${d} gün kaldı`;
      return { at, body: `${task.text} — ${suffix}`, daily: true, daysLeft: d };
    }
    return null;
  }

  let at: number;
  if ((task.reminderLeadMinutes ?? 0) >= 1440 && validReminderTime(task.reminderTime)) {
    const daysBefore = Math.max(1, Math.round((task.reminderLeadMinutes ?? 1440) / 1440));
    const targetDate = shiftDateKey(task.dueDate, -daysBefore);
    at = zonedAt(targetDate, task.reminderTime, tz) ?? baseDue - lead;
  } else {
    at = baseDue - lead;
  }
  if (deliveredAt != null && deliveredAt >= at) return null;
  return { at, body: task.text };
}

export function formatReminderSummary(
  task: {
    reminder?: boolean;
    reminderLeadMinutes?: number;
    reminderDaily?: boolean;
    reminderTime?: string | null;
  },
  includeExact = false,
): string {
  if (!task.reminder) return "";
  if (task.reminderDaily) {
    const days = Math.max(1, Math.min(7, Math.round((task.reminderLeadMinutes ?? 4320) / 1440)));
    const label =
      days === 7
        ? "Son 1 hafta her gün"
        : days === 1
          ? "Son gün"
          : `Son ${days} gün boyunca`;
    const timePart = validReminderTime(task.reminderTime) ? ` · ${task.reminderTime}` : "";
    return `${label}${timePart}`;
  }
  const lead = task.reminderLeadMinutes ?? 0;
  if (lead > 0) {
    const timePart = lead >= 1440 && validReminderTime(task.reminderTime) ? ` · ${task.reminderTime}` : "";
    return `${formatReminderLead(lead)}${timePart}`;
  }
  return includeExact ? "Tam saatinde" : "";
}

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

const SHORT_MONTHS_TR = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const SHORT_DAYS_TR = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];

export function formatShortTaskDate(dateStr: string, todayStr: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  const tm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayStr);
  if (!m) return dateStr;
  if (dateStr === todayStr) return "Bugün";
  if (tm) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const t = new Date(Number(tm[1]), Number(tm[2]) - 1, Number(tm[3]));
    const diffDays = Math.round((d.getTime() - t.getTime()) / 86_400_000);
    if (diffDays === 1) return "Yarın";
    if (diffDays === -1) return "Dün";
    const day = Number(m[3]);
    const month = SHORT_MONTHS_TR[Number(m[2]) - 1] ?? m[2];
    const weekday = SHORT_DAYS_TR[d.getDay()] ?? "";
    if (m[1] === tm[1]) return `${day} ${month} ${weekday}`.trim();
    return `${day} ${month} ${m[1]}`;
  }
  return dateStr.split("-").reverse().join(".");
}

export function formatTaskReminderBadge(task: {
  reminder?: boolean;
  reminderLeadMinutes?: number;
  reminderDaily?: boolean;
  reminderTime?: string | null;
}): string {
  if (!task.reminder) return "";
  if (task.reminderDaily) {
    const days = Math.max(1, Math.min(7, Math.round((task.reminderLeadMinutes ?? 4320) / 1440)));
    const scope = days === 7 ? "son 1 hafta" : days === 1 ? "son gün" : `son ${days} gün`;
    return validReminderTime(task.reminderTime) ? `${task.reminderTime} (${scope})` : scope;
  }
  const lead = task.reminderLeadMinutes ?? 0;
  if (lead > 0) {
    if (lead >= 1440 && validReminderTime(task.reminderTime)) {
      const days = Math.round(lead / 1440);
      const scope = days === 7 ? "1 hafta önce" : `${days} gün önce`;
      return `${task.reminderTime} (${scope})`;
    }
    return formatReminderLead(lead);
  }
  return "";
}

/** Strip legacy leading graduation-cap emoji from exam/homework task titles (already tagged like [Quiz], [Ödev]). */
export function cleanTaskTitle(text: string): string {
  return text.replace(/^🎓\s+/, "");
}

/** Default HH:00 time when clicking the "Bugün" quick-date chip in task editors. */
export function defaultTodayTaskTime(now: Date = new Date()): string {
  const h = Math.min(23, now.getHours() + 1);
  return `${String(h).padStart(2, "0")}:00`;
}

/** Whether a task draft has both date and time so reminders can be enabled. */
export function canEnableTaskReminder(dueDate?: string | null, dueTime?: string | null): boolean {
  return Boolean(dueDate && dueTime);
}

export type TaskSaveInput = {
  text: string;
  dueDate?: string | null;
  dueTime?: string | null;
  recurrence?: Recurrence | null;
  reminder?: boolean;
  reminderLeadMinutes?: number;
  reminderDaily?: boolean;
  reminderTime?: string | null;
  completed?: boolean;
  timezone?: string;
};

export type TaskSavePrevious = {
  dueDate?: string | null;
  dueTime?: string | null;
  dueAt?: number | null;
  recurrence?: Recurrence | null;
  occurrenceAt?: number | null;
  snoozedUntil?: number | null;
  completed?: boolean;
  timezone?: string;
};

export type PreparedTaskSave = {
  text: string;
  completed: boolean;
  dueDate: string | null;
  dueTime: string | null;
  recurrence: Recurrence | null;
  occurrenceAt: number | null;
  snoozedUntil: number | null;
  dueAt: number | null;
  timezone: string;
  reminder: boolean;
  reminderLeadMinutes: number;
  reminderDaily?: boolean;
  reminderTime?: string;
  scheduleChanged: boolean;
  clearRemindedFor: boolean;
};

function parseLocalDueAt(date: string | null, time: string | null): number | null {
  if (!date || !time) return null;
  const ms = new Date(`${date}T${time}:00`).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Shared validation, normalization, and recurrence calculation for task saves
 * across desktop and mobile editors.
 */
export function prepareTaskSave(
  input: TaskSaveInput,
  previous?: TaskSavePrevious | null,
): { ok: true; value: PreparedTaskSave } | { ok: false; error: string } {
  const text = input.text.trim();
  if (!text) {
    return { ok: false, error: "Görev metni boş olamaz." };
  }

  const dueDate = input.dueDate ? input.dueDate : null;
  const dueTime = input.dueTime ? input.dueTime : null;
  const prevDueDate = previous?.dueDate ? previous.dueDate : null;
  const prevDueTime = previous?.dueTime ? previous.dueTime : null;
  const prevRecurrence = previous?.recurrence ?? null;
  const nextRecurrence = input.recurrence ?? null;

  const scheduleChanged =
    JSON.stringify(nextRecurrence) !== JSON.stringify(prevRecurrence) ||
    dueDate !== prevDueDate ||
    dueTime !== prevDueTime;

  const timezone =
    nextRecurrence?.timezone ??
    input.timezone ??
    previous?.timezone ??
    Intl.DateTimeFormat().resolvedOptions().timeZone;

  let finalRecurrence: Recurrence | null = null;
  let finalDueDate: string | null = dueDate;
  let finalDueTime: string | null = dueTime;
  let finalOccurrenceAt: number | null = null;
  let finalSnoozedUntil: number | null = previous?.snoozedUntil ?? null;
  let finalDueAt: number | null = null;
  let finalCompleted = Boolean(input.completed ?? previous?.completed ?? false);
  let clearRemindedFor = false;

  if (nextRecurrence) {
    if (scheduleChanged || !dueDate || !dueTime) {
      if (!dueDate || !dueTime) {
        return { ok: false, error: "Tekrar için tarih ve saat seçin." };
      }
      const rule: Recurrence = { ...nextRecurrence, start: dueDate, time: dueTime };
      const first = nextOccurrence(rule, Date.parse(rule.start + "T00:00:00Z") - 86400000);
      if (!first) {
        return { ok: false, error: "Tekrar günlerini ve bitişini kontrol edin." };
      }
      finalRecurrence = rule;
      finalDueDate = first.date;
      finalDueTime = rule.time;
      finalOccurrenceAt = first.at;
      finalDueAt = first.at;
      finalSnoozedUntil = null;
      finalCompleted = false;
      clearRemindedFor = true;
    } else {
      finalRecurrence = nextRecurrence;
      finalOccurrenceAt = previous?.occurrenceAt ?? parseLocalDueAt(dueDate, dueTime);
      finalDueAt = previous?.snoozedUntil ?? previous?.dueAt ?? finalOccurrenceAt;
    }
  } else {
    const resetTiming = Boolean(prevRecurrence) || dueDate !== prevDueDate || dueTime !== prevDueTime;
    finalOccurrenceAt = null;
    finalSnoozedUntil = resetTiming ? null : previous?.snoozedUntil ?? null;
    finalDueAt = !resetTiming && previous?.snoozedUntil
      ? previous.snoozedUntil
      : parseLocalDueAt(dueDate, dueTime);
    clearRemindedFor = resetTiming;
  }

  const reminder = Boolean(input.reminder);
  if (reminder && finalDueAt === null) {
    return { ok: false, error: "Hatırlatma için geçerli bir tarih ve saat seçin." };
  }

  const reminderLeadMinutes = input.reminderLeadMinutes ?? 0;
  const reminderDaily = !finalRecurrence && reminder && input.reminderDaily ? true : undefined;
  const reminderTime =
    !finalRecurrence && reminder && (Boolean(reminderDaily) || reminderLeadMinutes >= 1440) && input.reminderTime
      ? input.reminderTime
      : undefined;

  return {
    ok: true,
    value: {
      text,
      completed: finalCompleted,
      dueDate: finalDueDate,
      dueTime: finalDueTime,
      recurrence: finalRecurrence,
      occurrenceAt: finalOccurrenceAt,
      snoozedUntil: finalSnoozedUntil,
      dueAt: finalDueAt,
      timezone,
      reminder,
      reminderLeadMinutes,
      reminderDaily,
      reminderTime,
      scheduleChanged,
      clearRemindedFor,
    },
  };
}

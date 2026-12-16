export type Recurrence = { frequency: "daily" | "weekly" | "monthly"; interval: number; weekdays: number[]; dayOfMonth: number; start: string; time: string; timezone: string; endDate: string | null; count: number | null };
const DAY = 86400000;
export function validDate(value: unknown): value is string { return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value; }
export function validRecurrence(value: unknown): value is Recurrence {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const r = value as Recurrence;
  if (Object.keys(r).sort().join() !== ["frequency","interval","weekdays","dayOfMonth","start","time","timezone","endDate","count"].sort().join()) return false;
  try { new Intl.DateTimeFormat("en", {timeZone:r.timezone}); } catch { return false; }
  return ["daily","weekly","monthly"].includes(r.frequency) && Number.isInteger(r.interval) && r.interval >= 1 && r.interval <= (r.frequency==="daily"?3650:365) && Array.isArray(r.weekdays) && r.weekdays.length <= 7 && new Set(r.weekdays).size === r.weekdays.length && r.weekdays.every(d=>Number.isInteger(d)&&d>=0&&d<=6) && (r.frequency!=="weekly" || r.weekdays.length>0) && Number.isInteger(r.dayOfMonth) && r.dayOfMonth>=1 && r.dayOfMonth<=31 && validDate(r.start) && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(r.time) && typeof r.timezone === "string" && (r.endDate===null || validDate(r.endDate)&&r.endDate>=r.start) && (r.count===null || Number.isInteger(r.count)&&r.count>=1&&r.count<=100000);
}
export function zonedParts(at:number, timezone:string) {
  const parts = new Intl.DateTimeFormat("en-CA",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(at);
  const p = Object.fromEntries(parts.map(v=>[v.type,v.value]));
  return {date:`${p.year}-${p.month}-${p.day}`,time:`${p.hour}:${p.minute}`};
}
// Calendar arithmetic uses the rule's zone, never the host/Worker zone. On a DST
// gap the wall time moves forward by the gap; an ambiguous time uses the first
// deterministic matching instant. The rule itself retains the original time.
export function zonedAt(date:string,time:string,timezone:string):number {
  const wall = Date.parse(`${date}T${time}:00Z`);
  const offsets = new Set<number>();
  for (let hours = -36; hours <= 36; hours += 6) {
    const sample = wall + hours * 60 * 60 * 1000;
    const local = zonedParts(sample, timezone);
    const localAsUtc = Date.parse(`${local.date}T${local.time}:00Z`);
    offsets.add(localAsUtc - Math.floor(sample / 60000) * 60000);
  }
  const candidates = [...offsets].map((offset) => wall - offset);
  const exact = candidates.filter((candidate) => {
    const local = zonedParts(candidate, timezone);
    return local.date === date && local.time === time;
  });
  if (exact.length) return Math.min(...exact);

  // A nonexistent spring-forward time advances by the gap to the first matching wall time after it.
  const afterGap = candidates
    .map((candidate) => ({ candidate, local: zonedParts(candidate, timezone) }))
    .map(({ candidate, local }) => ({ candidate, delta: Date.parse(`${local.date}T${local.time}:00Z`) - wall }))
    .filter(({ delta }) => delta > 0)
    .sort((a, b) => a.delta - b.delta || a.candidate - b.candidate)[0];
  return afterGap?.candidate ?? candidates[0] ?? wall;
}
export type Occurrence = { date:string; at:number; index:number };
export function nextOccurrence(r:Recurrence,after:number):Occurrence|null {
  if(!validRecurrence(r)||!Number.isFinite(after))return null;
  const anchor=Date.parse(r.start), anchorDay=new Date(anchor).getUTCDay(), monday=anchor-((anchorDay+6)%7)*DAY;
  const localAfter=Date.parse(zonedParts(Math.max(after,anchor-2*DAY),r.timezone).date);
  const startMonth=new Date(anchor).getUTCFullYear()*12+new Date(anchor).getUTCMonth();
  const firstWeek=r.weekdays.filter(d=>((d+6)%7)>=((anchorDay+6)%7)).length;
  for(let day=Math.max(anchor,localAfter);day<=anchor+DAY*366*200;day+=DAY) {
    const d=new Date(day), date=d.toISOString().slice(0,10); if(r.endDate&&date>r.endDate)return null;
    let index=0;
    if(r.frequency==="daily") { const offset=Math.round((day-anchor)/DAY); if(offset%r.interval)continue; index=offset/r.interval+1; }
    else if(r.frequency==="weekly") { const week=Math.floor((day-monday)/(7*DAY)); if(week%r.interval||!r.weekdays.includes(d.getUTCDay()))continue; const pos=(d.getUTCDay()+6)%7; const before=r.weekdays.filter(v=>(v+6)%7<=pos && (week!==0||(v+6)%7>=(anchorDay+6)%7)).length; index=week===0?before:firstWeek+(week/r.interval-1)*r.weekdays.length+before; }
    else { const month=d.getUTCFullYear()*12+d.getUTCMonth()-startMonth; if(month%r.interval)continue; const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate(); if(d.getUTCDate()!==Math.min(r.dayOfMonth,last))continue; const anchorMatches=Math.min(r.dayOfMonth,new Date(Date.UTC(new Date(anchor).getUTCFullYear(),new Date(anchor).getUTCMonth()+1,0)).getUTCDate())>=new Date(anchor).getUTCDate(); index=month/r.interval+(anchorMatches?1:0); }
    if(r.count!==null&&index>r.count)return null;
    const at=zonedAt(date,r.time,r.timezone); if(at>after)return {date,at,index};
  }
  return null;
}
const SHORT_MONTHS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const UNTIL_MONTHS = [
  "Ocak'a",
  "Şubat'a",
  "Mart'a",
  "Nisan'a",
  "Mayıs'a",
  "Haziran'a",
  "Temmuz'a",
  "Ağustos'a",
  "Eylül'e",
  "Ekim'e",
  "Kasım'a",
  "Aralık'a",
];
const FULL_WEEKDAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
const SHORT_WEEKDAYS = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];

function formatShortDateRange(start: string, end: string): string {
  const [sY, sM, sD] = start.split("-").map(Number);
  const [eY, eM, eD] = end.split("-").map(Number);
  if (start === end) return `${sD} ${SHORT_MONTHS[sM - 1]}`;
  if (sY === eY && sM === eM) return `${sD}–${eD} ${SHORT_MONTHS[sM - 1]}`;
  if (sY === eY) return `${sD} ${SHORT_MONTHS[sM - 1]}–${eD} ${SHORT_MONTHS[eM - 1]}`;
  return `${sD} ${SHORT_MONTHS[sM - 1]} ${sY}–${eD} ${SHORT_MONTHS[eM - 1]} ${eY}`;
}

function formatUntilDate(endDate: string, startDate?: string): string {
  const [eY, eM, eD] = endDate.split("-").map(Number);
  const diffYear = Boolean(startDate && validDate(startDate) && startDate.slice(0, 4) !== endDate.slice(0, 4));
  if (diffYear) return `${eD} ${SHORT_MONTHS[eM - 1]} ${eY} bitiş`;
  return `${eD} ${UNTIL_MONTHS[eM - 1]} kadar`;
}

function turkishDayOfMonth(day: number): string {
  if (day === 20) return "20'si";
  if (day === 10 || day === 30) return `${day}'u`;
  const last = day % 10;
  if (last === 2 || last === 7) return `${day}'si`;
  if (last === 3 || last === 4) return `${day}'ü`;
  if (last === 6) return `${day}'sı`;
  if (last === 9) return `${day}'u`;
  return `${day}'i`;
}

export function recurrenceLabel(r: Recurrence | null | undefined, today?: string): string {
  if (!r) return "Tek sefer";
  const isLastDay = Boolean(today && r.endDate && validDate(r.endDate) && r.endDate === today);

  if (r.frequency === "daily" && r.interval === 1 && r.endDate && validDate(r.endDate) && r.count === null) {
    if (isLastDay) {
      return r.start === r.endDate ? "Bugün son gün" : `${formatShortDateRange(r.start, r.endDate)} · Bugün son gün`;
    }
    return `${formatShortDateRange(r.start, r.endDate)} · Her gün`;
  }

  let base: string;
  if (r.frequency === "daily") {
    base = r.interval === 1 ? "Her gün" : `Her ${r.interval} günde bir`;
  } else if (r.frequency === "monthly") {
    base = r.interval === 1 ? `Her ayın ${turkishDayOfMonth(r.dayOfMonth)}` : `Her ${r.interval} ayda bir`;
  } else {
    const isWeekdays = r.weekdays.length === 5 && [1, 2, 3, 4, 5].every((d) => r.weekdays.includes(d));
    const isWeekends = r.weekdays.length === 2 && [0, 6].every((d) => r.weekdays.includes(d));
    const isEveryDay = r.weekdays.length === 7;
    if (r.interval === 1 && isEveryDay) base = "Her gün";
    else if (r.interval === 1 && isWeekdays) base = "Hafta içi";
    else if (r.interval === 1 && isWeekends) base = "Hafta sonu";
    else if (r.interval === 1 && r.weekdays.length === 1) base = `Her ${FULL_WEEKDAYS[r.weekdays[0]]}`;
    else {
      const days = [...r.weekdays]
        .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
        .map((d) => SHORT_WEEKDAYS[d])
        .join(" · ");
      base = r.interval === 1 ? days : `Her ${r.interval} haftada · ${days}`;
    }
  }

  if (r.endDate && validDate(r.endDate)) {
    return `${base} · ${isLastDay ? "Bugün son gün" : formatUntilDate(r.endDate, r.start)}`;
  }
  if (r.count !== null) {
    return `${base} · ${r.count} kez`;
  }
  return base;
}

/** Returns true when an uncompleted recurring/date-range task's end date has already passed. */
export function isRecurrenceExpired(task: RecurringFields, now = Date.now()): boolean {
  if (task.completed || !task.recurrence) return false;
  const endDate = task.recurrence.endDate;
  if (!endDate || !validDate(endDate)) return false;
  const today = zonedParts(now, task.recurrence.timezone).date;
  return endDate < today;
}
export type RecurringFields = { completed:boolean; dueDate?:string|null; dueTime?:string|null; dueAt?:number|null; timezone?:string; recurrence?:Recurrence|null; occurrenceAt?:number|null; lastCompletedAt?:number|null; snoozedUntil?:number|null; remindedFor?:string|null };
// Presentation only: missed calendar days never become a pile of overdue tasks.
// The persisted notification cursor and completion history remain unchanged.
export function scheduleDate(task: RecurringFields, now = Date.now()): string | null {
  if (!task.recurrence || task.completed) return task.dueDate ?? null;
  const rule = task.recurrence;
  if (task.snoozedUntil != null) return zonedParts(task.snoozedUntil, rule.timezone).date;
  const today = zonedParts(now, rule.timezone).date;
  const dayStart = zonedAt(today, "00:00", rule.timezone);
  if (task.occurrenceAt != null && task.occurrenceAt >= dayStart && task.occurrenceAt > (task.lastCompletedAt ?? 0)) return zonedParts(task.occurrenceAt, rule.timezone).date;
  const after = Math.max(dayStart - 1, task.lastCompletedAt ?? 0);
  return nextOccurrence(rule, after)?.date ?? task.dueDate ?? null;
}
export function completeOccurrence<T extends RecurringFields>(task:T,now=Date.now()):T {
  if(!task.recurrence)return {...task,completed:!task.completed,lastCompletedAt:!task.completed?(task.lastCompletedAt??now):null};
  const current=task.occurrenceAt ?? task.dueAt ?? zonedAt(task.dueDate!,task.dueTime!,task.recurrence.timezone);
  const next=nextOccurrence(task.recurrence,Math.max(now,current));
  return {...task,completed:!next,lastCompletedAt:current,occurrenceAt:next?.at??current,dueDate:next?.date??task.dueDate,dueTime:task.recurrence.time,dueAt:next?.at??task.dueAt,snoozedUntil:null,...("remindedFor" in task?{remindedFor:null}:{})};
}

/** Permanently completes a recurring task while preserving its recurrence rule so reopening restores it. */
export function finishRecurringSeries<T extends RecurringFields>(task: T, now = Date.now()): T {
  const tz = task.recurrence?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const finalDate = task.recurrence ? zonedParts(now, tz).date : (task.dueDate ?? null);
  const finalTime = task.recurrence?.time ?? task.dueTime ?? null;
  const finalDueAt =
    "dueAt" in task
      ? finalDate && finalTime
        ? zonedAt(finalDate, finalTime, tz)
        : (task.dueAt ?? null)
      : undefined;
  return {
    ...task,
    completed: true,
    recurrence: task.recurrence ?? null,
    occurrenceAt: null,
    snoozedUntil: null,
    lastCompletedAt: now,
    dueDate: finalDate,
    dueTime: finalTime,
    ...(finalDueAt !== undefined ? { dueAt: finalDueAt } : {}),
    ...("remindedFor" in task ? { remindedFor: null } : {}),
  };
}

export function isOccurrenceCompleted(task: RecurringFields, _now = Date.now()): boolean {
  return Boolean(task.completed);
}

export function uncompleteOccurrence<T extends RecurringFields>(task: T, now = Date.now()): T {
  const tz = task.recurrence?.timezone ?? task.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = zonedParts(now, tz).date;
  if (!task.recurrence) {
    const isPastDue = Boolean(task.dueDate && task.dueDate < today);
    const nextDate = isPastDue ? today : (task.dueDate ?? null);
    const nextDueAt =
      "dueAt" in task
        ? isPastDue
          ? nextDate && task.dueTime
            ? zonedAt(nextDate, task.dueTime, tz)
            : null
          : (task.dueAt ?? null)
        : undefined;
    return {
      ...task,
      completed: false,
      lastCompletedAt: null,
      snoozedUntil: null,
      ...(isPastDue ? { dueDate: nextDate } : {}),
      ...(nextDueAt !== undefined ? { dueAt: nextDueAt } : {}),
      ...("remindedFor" in task ? { remindedFor: null } : {}),
    };
  }
  const prevTimestamp = task.lastCompletedAt;
  const prevDate = prevTimestamp ? zonedParts(prevTimestamp, tz).date : today;
  const targetDate = prevDate < today ? today : prevDate;
  const targetAt = zonedAt(targetDate, task.recurrence.time, tz);
  return {
    ...task,
    completed: false,
    lastCompletedAt: null,
    occurrenceAt: targetAt,
    dueDate: targetDate,
    dueTime: task.recurrence.time,
    ...("dueAt" in task ? { dueAt: targetAt } : {}),
    snoozedUntil: null,
    ...("remindedFor" in task ? { remindedFor: null } : {}),
  };
}

export function completedTaskSortTime(task: { dueDate?: string | null; dueTime?: string | null; recurrence?: unknown; lastCompletedAt?: number | null }): number {
  if (task.lastCompletedAt && Number.isFinite(task.lastCompletedAt)) {
    return task.lastCompletedAt;
  }
  if (task.dueDate) {
    const timeStr = task.dueTime || "00:00";
    const ts = new Date(`${task.dueDate}T${timeStr}:00`).getTime();
    if (Number.isFinite(ts)) return ts;
  }
  return 0;
}

export function formatCompletedTime(ts: number | null | undefined): string {
  if (!ts || !Number.isFinite(ts)) return "";
  const d = new Date(ts);
  const now = new Date();
  const timeStr = d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) {
    return `Bugün ${timeStr}`;
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) {
    return `Dün ${timeStr}`;
  }
  const dateStr = d.toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
  return `${dateStr} ${timeStr}`;
}

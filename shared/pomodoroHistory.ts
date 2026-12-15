export type PomodoroDeviceCount = {
  sessions: number;
  minutes: number;
  targetMinutes?: Record<string, number>;
};

export type PomodoroLogDay = {
  id: string; // YYYY-MM-DD
  date: string; // YYYY-MM-DD
  sessions: number;
  minutes: number;
  updatedAt: number;
  /** Stable counters make offline device merges additive without double-counting retries. */
  legacySessions?: number;
  legacyMinutes?: number;
  deviceCounts?: Record<string, PomodoroDeviceCount>;
  /** Per-target worked focus minutes for this day (synced additively across devices). */
  targetMinutes?: Record<string, number>;
};

export type RecordPomodoroSessionOptions = {
  targetId?: string;
  countSession?: boolean;
};

export const POMODORO_LOGS_STORAGE_KEY = "ack-deck.pomodoro-logs.v1";
const POMODORO_DEVICE_ID_KEY = "ack-deck.pomodoro-device-id.v1";

type StorageLike = { getItem(key: string): string | null; setItem(key: string, value: string): void };
type RuntimeGlobals = {
  window?: { localStorage?: StorageLike; dispatchEvent?: (event: unknown) => unknown };
  localStorage?: StorageLike;
  Event?: new (type: string) => unknown;
  crypto?: { randomUUID?: () => string };
};

function getStorage(): StorageLike | null {
  try {
    const globals = globalThis as RuntimeGlobals;
    if (globals.window?.localStorage) return globals.window.localStorage;
    if (globals.localStorage) return globals.localStorage;
  } catch {
    // Ignore restricted storage access
  }
  return null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SHORT_DAYS_TR = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"] as const;

export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validTargetMinutesMap(value: unknown): value is Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > 100) return false;
  for (const [targetId, mins] of entries) {
    if (!targetId || targetId.length > 160) return false;
    if (typeof mins !== "number" || !Number.isSafeInteger(mins) || mins < 0 || mins > 1440) return false;
  }
  return true;
}

function sumDeviceTargetMinutes(
  deviceCounts: Record<string, PomodoroDeviceCount>,
  fallbackTargets?: Record<string, number>,
): Record<string, number> | undefined {
  const result: Record<string, number> = {};
  const deviceIds = Object.keys(deviceCounts);
  for (const id of deviceIds) {
    const map = deviceCounts[id]?.targetMinutes;
    if (!map) continue;
    for (const [targetId, mins] of Object.entries(map)) {
      if (mins > 0) {
        result[targetId] = Math.min(1440, (result[targetId] ?? 0) + mins);
      }
    }
  }
  if (fallbackTargets) {
    for (const [targetId, mins] of Object.entries(fallbackTargets)) {
      if (mins > 0 && !(targetId in result)) {
        result[targetId] = Math.min(1440, mins);
      }
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

export function validPomodoroLog(value: unknown): value is PomodoroLogDay {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj);
  const required = ["id", "date", "sessions", "minutes", "updatedAt"];
  const allowed = [...required, "legacySessions", "legacyMinutes", "deviceCounts", "targetMinutes"];
  if (!keys.every(k => allowed.includes(k)) || !required.every(k => k in obj)) return false;
  if (!isValidDateKey(obj.id) || !isValidDateKey(obj.date) || obj.id !== obj.date) return false;
  if (typeof obj.sessions !== "number" || !Number.isSafeInteger(obj.sessions) || obj.sessions < 0 || obj.sessions > 1000) return false;
  if (typeof obj.minutes !== "number" || !Number.isSafeInteger(obj.minutes) || obj.minutes < 0 || obj.minutes > 5760) return false;
  if (typeof obj.updatedAt !== "number" || !Number.isSafeInteger(obj.updatedAt) || obj.updatedAt < 0 || obj.updatedAt > 8.64e15) return false;
  if ("targetMinutes" in obj && !validTargetMinutesMap(obj.targetMinutes)) return false;
  const hasDeviceData = "legacySessions" in obj || "legacyMinutes" in obj || "deviceCounts" in obj;
  if (hasDeviceData) {
    if (typeof obj.legacySessions !== "number" || !Number.isSafeInteger(obj.legacySessions) || obj.legacySessions < 0 || obj.legacySessions > 1000) return false;
    if (typeof obj.legacyMinutes !== "number" || !Number.isSafeInteger(obj.legacyMinutes) || obj.legacyMinutes < 0 || obj.legacyMinutes > 5760) return false;
    const counts = obj.deviceCounts;
    if (!counts || typeof counts !== "object" || Array.isArray(counts) || Object.keys(counts).length > 100) return false;
    for (const [deviceId, raw] of Object.entries(counts as Record<string, unknown>)) {
      if (!deviceId || deviceId.length > 128 || !raw || typeof raw !== "object" || Array.isArray(raw)) return false;
      const count = raw as Record<string, unknown>;
      if (Object.keys(count).some(key => key !== "sessions" && key !== "minutes" && key !== "targetMinutes") ||
          typeof count.sessions !== "number" || !Number.isSafeInteger(count.sessions) || count.sessions < 0 || count.sessions > 1000 ||
          typeof count.minutes !== "number" || !Number.isSafeInteger(count.minutes) || count.minutes < 0 || count.minutes > 5760) return false;
      if ("targetMinutes" in count && !validTargetMinutesMap(count.targetMinutes)) return false;
    }
  }
  return true;
}

export function mergePomodoroLogDay(a: PomodoroLogDay, b: PomodoroLogDay): PomodoroLogDay {
  const legacySessions = Math.max(a.legacySessions ?? (a.deviceCounts ? 0 : a.sessions), b.legacySessions ?? (b.deviceCounts ? 0 : b.sessions));
  const legacyMinutes = Math.max(a.legacyMinutes ?? (a.deviceCounts ? 0 : a.minutes), b.legacyMinutes ?? (b.deviceCounts ? 0 : b.minutes));
  const deviceCounts: NonNullable<PomodoroLogDay["deviceCounts"]> = {};
  for (const id of new Set([...Object.keys(a.deviceCounts ?? {}), ...Object.keys(b.deviceCounts ?? {})])) {
    const left = a.deviceCounts?.[id] ?? { sessions: 0, minutes: 0 };
    const right = b.deviceCounts?.[id] ?? { sessions: 0, minutes: 0 };
    const targetIds = new Set([...Object.keys(left.targetMinutes ?? {}), ...Object.keys(right.targetMinutes ?? {})]);
    const mergedDeviceTargets: Record<string, number> = {};
    for (const targetId of targetIds) {
      const val = Math.max(left.targetMinutes?.[targetId] ?? 0, right.targetMinutes?.[targetId] ?? 0);
      if (val > 0) mergedDeviceTargets[targetId] = Math.min(1440, val);
    }
    deviceCounts[id] = {
      sessions: Math.max(left.sessions, right.sessions),
      minutes: Math.max(left.minutes, right.minutes),
      ...(Object.keys(mergedDeviceTargets).length > 0 ? { targetMinutes: mergedDeviceTargets } : {}),
    };
  }
  const hasDeviceHistory = Boolean(a.deviceCounts || b.deviceCounts);
  const sessions = hasDeviceHistory
    ? Math.min(1000, legacySessions + Object.values(deviceCounts).reduce((sum, count) => sum + count.sessions, 0))
    : Math.min(1000, Math.max(a.sessions, b.sessions));
  const minutes = hasDeviceHistory
    ? Math.min(5760, legacyMinutes + Object.values(deviceCounts).reduce((sum, count) => sum + count.minutes, 0))
    : Math.min(5760, Math.max(a.minutes, b.minutes));
  const fallbackTargets: Record<string, number> = {};
  for (const targetId of new Set([...Object.keys(a.targetMinutes ?? {}), ...Object.keys(b.targetMinutes ?? {})])) {
    const val = Math.max(a.targetMinutes?.[targetId] ?? 0, b.targetMinutes?.[targetId] ?? 0);
    if (val > 0) fallbackTargets[targetId] = Math.min(1440, val);
  }
  const targetMinutes = hasDeviceHistory
    ? sumDeviceTargetMinutes(deviceCounts, fallbackTargets)
    : Object.keys(fallbackTargets).length > 0 ? fallbackTargets : undefined;
  return {
    id: a.id,
    date: a.date,
    sessions,
    minutes,
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
    ...(hasDeviceHistory ? { legacySessions, legacyMinutes, deviceCounts } : {}),
    ...(targetMinutes ? { targetMinutes } : {}),
  };
}

export function getSyncedTargetWorkedMinutes(logs: PomodoroLogDay[], dateStr: string, targetId: string): number {
  if (!targetId) return 0;
  const entry = logs.find(item => item.date === dateStr);
  return entry?.targetMinutes?.[targetId] ?? 0;
}

function getPomodoroDeviceId(storage: StorageLike | null): string | null {
  if (!storage) return null;
  try {
    const existing = storage.getItem(POMODORO_DEVICE_ID_KEY);
    if (existing && /^[\w-]{8,128}$/.test(existing)) return existing;
    const generated = (globalThis as RuntimeGlobals).crypto?.randomUUID?.();
    if (!generated) return null;
    storage.setItem(POMODORO_DEVICE_ID_KEY, generated);
    return generated;
  } catch {
    return null;
  }
}

export function mergePomodoroLogLists(primary: PomodoroLogDay[], secondary: PomodoroLogDay[]): PomodoroLogDay[] {
  const byDate = new Map<string, PomodoroLogDay>();
  for (const item of [...primary, ...secondary]) {
    if (!validPomodoroLog(item)) continue;
    const prev = byDate.get(item.id);
    byDate.set(item.id, prev ? mergePomodoroLogDay(prev, item) : item);
  }
  return [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
}

export function loadPomodoroLogs(storage: StorageLike | null = getStorage()): { entries: PomodoroLogDay[]; locked: boolean } {
  try {
    const raw = storage?.getItem(POMODORO_LOGS_STORAGE_KEY) ?? null;
    if (raw === null) return { entries: [], locked: false };
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.every(validPomodoroLog)) {
      return { entries: [], locked: true };
    }
    return { entries: parsed, locked: false };
  } catch {
    return { entries: [], locked: true };
  }
}

export function savePomodoroLogs(
  entries: PomodoroLogDay[],
  current?: { locked: boolean },
  storage: StorageLike | null = getStorage(),
): boolean {
  if (current?.locked) return false;
  if (!Array.isArray(entries) || !entries.every(validPomodoroLog)) return false;
  try {
    storage?.setItem(POMODORO_LOGS_STORAGE_KEY, JSON.stringify(entries));
    const globals = globalThis as RuntimeGlobals;
    if (globals.window?.dispatchEvent && globals.Event) {
      globals.window.dispatchEvent(new globals.Event("ack-pomodoro-logs-changed"));
      globals.window.dispatchEvent(new globals.Event("ack-data-changed"));
    }
    return true;
  } catch {
    return false;
  }
}

export function recordPomodoroSession(
  dateStr: string,
  addedMinutes: number,
  now = Date.now(),
  storage: StorageLike | null = getStorage(),
  options?: RecordPomodoroSessionOptions,
): PomodoroLogDay | null {
  if (!isValidDateKey(dateStr)) return null;
  const safeMinutes = Math.max(1, Math.min(240, Math.round(addedMinutes)));
  const countSession = options?.countSession !== false;
  const targetId = typeof options?.targetId === "string" && options.targetId.length > 0 && options.targetId.length <= 160
    ? options.targetId
    : undefined;
  const loaded = loadPomodoroLogs(storage);
  if (loaded.locked) return null;
  const existing = loaded.entries.find(e => e.id === dateStr);
  const deviceId = getPomodoroDeviceId(storage);
  if (!deviceId) return null;
  const base = existing ?? { id: dateStr, date: dateStr, sessions: 0, minutes: 0, updatedAt: 0 };
  const deviceCounts: Record<string, PomodoroDeviceCount> = { ...(base.deviceCounts ?? {}) };
  const current = deviceCounts[deviceId] ?? { sessions: 0, minutes: 0 };
  const nextDeviceTargets = current.targetMinutes ? { ...current.targetMinutes } : {};
  if (targetId) {
    nextDeviceTargets[targetId] = Math.min(1440, (nextDeviceTargets[targetId] ?? 0) + safeMinutes);
  }
  deviceCounts[deviceId] = {
    sessions: Math.min(1000, current.sessions + (countSession ? 1 : 0)),
    minutes: Math.min(5760, current.minutes + safeMinutes),
    ...(Object.keys(nextDeviceTargets).length > 0 ? { targetMinutes: nextDeviceTargets } : {}),
  };
  const legacySessions = base.legacySessions ?? (base.deviceCounts ? 0 : base.sessions);
  const legacyMinutes = base.legacyMinutes ?? (base.deviceCounts ? 0 : base.minutes);
  const targetMinutes = sumDeviceTargetMinutes(deviceCounts, base.targetMinutes);
  const nextEntry: PomodoroLogDay = {
    ...base,
    legacySessions,
    legacyMinutes,
    deviceCounts,
    sessions: Math.min(1000, legacySessions + Object.values(deviceCounts).reduce((sum, count) => sum + count.sessions, 0)),
    minutes: Math.min(5760, legacyMinutes + Object.values(deviceCounts).reduce((sum, count) => sum + count.minutes, 0)),
    updatedAt: Math.max(Math.floor(now), (base.updatedAt ?? 0) + 1),
    ...(targetMinutes ? { targetMinutes } : {}),
  };
  const nextEntries = existing
    ? loaded.entries.map(e => (e.id === dateStr ? nextEntry : e))
    : [nextEntry, ...loaded.entries];
  if (!savePomodoroLogs(nextEntries, loaded, storage)) return null;
  return nextEntry;
}

export function formatFocusDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  if (safe === 0) return "0 dk";
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h > 0 && m > 0) return `${h} sa ${m} dk`;
  if (h > 0) return `${h} sa`;
  return `${m} dk`;
}

export type PomodoroHistoryDayCell = {
  date: string;
  dayNum: number;
  shortLabel: string;
  fullLabel: string;
  sessions: number;
  minutes: number;
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
};

export type PomodoroHistorySummary = {
  weekDays: PomodoroHistoryDayCell[];
  days30: PomodoroHistoryDayCell[];
  weekMinutes: number;
  weekSessions: number;
  monthMinutes: number;
  monthSessions: number;
  maxWeekMinutes: number;
  streakDays: number;
  bestWeekDay: PomodoroHistoryDayCell | null;
};

function shiftDateKey(dateStr: string, deltaDays: number): string {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + deltaDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function intensityLevel(minutes: number): 0 | 1 | 2 | 3 | 4 {
  if (minutes <= 0) return 0;
  if (minutes <= 25) return 1;
  if (minutes <= 60) return 2;
  if (minutes <= 120) return 3;
  return 4;
}

export function buildPomodoroHistorySummary(
  logs: PomodoroLogDay[],
  todayDate: string,
): PomodoroHistorySummary {
  const map = new Map<string, PomodoroLogDay>();
  for (const entry of logs) {
    if (!validPomodoroLog(entry)) continue;
    const prev = map.get(entry.date);
    map.set(entry.date, prev ? mergePomodoroLogDay(prev, entry) : entry);
  }

  const makeCell = (dateStr: string): PomodoroHistoryDayCell => {
    const d = new Date(`${dateStr}T12:00:00`);
    const entry = map.get(dateStr);
    const minutes = entry?.minutes ?? 0;
    const sessions = entry?.sessions ?? 0;
    return {
      date: dateStr,
      dayNum: d.getDate(),
      shortLabel: SHORT_DAYS_TR[d.getDay()],
      fullLabel: d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "short" }),
      sessions,
      minutes,
      level: intensityLevel(minutes),
      isToday: dateStr === todayDate,
    };
  };

  const days30: PomodoroHistoryDayCell[] = [];
  for (let i = 29; i >= 0; i--) {
    days30.push(makeCell(shiftDateKey(todayDate, -i)));
  }

  const weekDays = days30.slice(-7);
  const weekMinutes = weekDays.reduce((acc, d) => acc + d.minutes, 0);
  const weekSessions = weekDays.reduce((acc, d) => acc + d.sessions, 0);
  const monthMinutes = days30.reduce((acc, d) => acc + d.minutes, 0);
  const monthSessions = days30.reduce((acc, d) => acc + d.sessions, 0);
  const maxWeekMinutes = Math.max(25, ...weekDays.map(d => d.minutes));

  let bestWeekDay: PomodoroHistoryDayCell | null = null;
  for (const d of weekDays) {
    if (d.minutes > 0 && (!bestWeekDay || d.minutes > bestWeekDay.minutes)) {
      bestWeekDay = d;
    }
  }

  // Consecutive focus days ending today (or yesterday if today hasn't started yet)
  let streakDays = 0;
  let cursor = todayDate;
  if ((map.get(cursor)?.minutes ?? 0) === 0) {
    cursor = shiftDateKey(todayDate, -1);
  }
  while ((map.get(cursor)?.minutes ?? 0) > 0 && streakDays < 365) {
    streakDays++;
    cursor = shiftDateKey(cursor, -1);
  }

  return {
    weekDays,
    days30,
    weekMinutes,
    weekSessions,
    monthMinutes,
    monthSessions,
    maxWeekMinutes,
    streakDays,
    bestWeekDay,
  };
}

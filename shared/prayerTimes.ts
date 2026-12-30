import { Coordinates, CalculationMethod, PrayerTimes } from "adhan";

export type PrayerTimesConfig = {
  city: string;
  latitude: number;
  longitude: number;
  notifyAtTime: boolean;
  notifyBeforeMinutes: number; // 0 for off, or 5, 10, 15, 20, 30, 45
  updatedAt?: number;
};

export type PrayerName = "fajr" | "sunrise" | "dhuhr" | "asr" | "maghrib" | "isha";

export type PrayerItem = {
  name: PrayerName;
  label: string;
  time: string; // "HH:MM"
  timestamp: number; // ms
};

export type KerahatStatus = {
  inKerahat: boolean;
  kind?: "sunrise" | "ishtiwa" | "isfar";
  label?: string;
  description?: string;
  remainingMs?: number;
};

export type PrayerDayInfo = {
  city: string;
  dateStr: string;
  items: PrayerItem[];
  currentPrayer: PrayerItem | null;
  nextPrayer: PrayerItem | null;
  timeToNextMs: number;
  kerahat: KerahatStatus;
};

export const PRAYER_NAMES_TR: Record<PrayerName, string> = {
  fajr: "İmsak",
  sunrise: "Güneş",
  dhuhr: "Öğle",
  asr: "İkindi",
  maghrib: "Akşam",
  isha: "Yatsı",
};

export function isFridayDate(dateOrStr: Date | string = new Date()): boolean {
  if (typeof dateOrStr === "string") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOrStr)) return false;
    const parsed = new Date(`${dateOrStr}T12:00:00Z`);
    return Number.isFinite(parsed.getTime()) && parsed.getUTCDay() === 5;
  }
  if (!Number.isFinite(dateOrStr.getTime())) return false;
  try {
    const weekday = new Intl.DateTimeFormat("en-US", {
      timeZone: "Europe/Istanbul",
      weekday: "short",
    }).format(dateOrStr);
    return weekday === "Fri";
  } catch {
    const shifted = new Date(dateOrStr.getTime() + 3 * 60 * 60 * 1000);
    return shifted.getUTCDay() === 5;
  }
}

export function getPrayerLabel(name: PrayerName, dateOrStr: Date | string = new Date()): string {
  if (name === "dhuhr" && isFridayDate(dateOrStr)) return "Cuma";
  return PRAYER_NAMES_TR[name];
}

export const KERAHAT_DURATION_MINUTES = 45;
export const ISHTIWA_KERAHAT_MINUTES = 10;

export const DEFAULT_PRAYER_CONFIG: PrayerTimesConfig = {
  city: "Ankara",
  latitude: 39.91987,
  longitude: 32.85427,
  notifyAtTime: true,
  notifyBeforeMinutes: 15,
};

function formatHHMM(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Istanbul",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const p = Object.fromEntries(parts.map(v => [v.type, v.value]));
  return `${p.hour}:${p.minute}`;
}

function getIstanbulYMD(date: Date): { year: number; month: number; day: number } {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Istanbul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const p = Object.fromEntries(parts.map(v => [v.type, v.value]));
    return {
      year: Number(p.year),
      month: Number(p.month),
      day: Number(p.day),
    };
  } catch {
    const shifted = new Date(date.getTime() + 3 * 60 * 60 * 1000);
    return {
      year: shifted.getUTCFullYear(),
      month: shifted.getUTCMonth() + 1,
      day: shifted.getUTCDate(),
    };
  }
}

function istanbulDayDate(date: Date, dayOffset = 0): Date {
  const { year, month, day } = getIstanbulYMD(date);
  return new Date(year, month - 1, day + dayOffset, 12, 0, 0);
}

export function calculatePrayerTimes(
  lat: number,
  lng: number,
  date: Date = new Date(),
  cityName = "Ankara"
): PrayerDayInfo {
  const coords = new Coordinates(lat, lng);
  const params = CalculationMethod.Turkey();
  // Diyanet İşleri Başkanlığı takvimlerinde ikindi için Asr-ı Evvel (gölge boyu 1:1, varsayılan)
  // kullanılır. CalculationMethod.Turkey() temel temkinleri içerdiğinden yalnızca akşam vaktinde
  // erken gösterme riskini önlemek için +1 dakika ihtiyat uygulanır.
  params.adjustments = { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 1, isha: 0 };
  const pt = new PrayerTimes(coords, istanbulDayDate(date, 0), params);

  const friday = isFridayDate(date);
  const items: PrayerItem[] = [
    { name: "fajr", label: PRAYER_NAMES_TR.fajr, time: formatHHMM(pt.fajr), timestamp: pt.fajr.getTime() },
    { name: "sunrise", label: PRAYER_NAMES_TR.sunrise, time: formatHHMM(pt.sunrise), timestamp: pt.sunrise.getTime() },
    { name: "dhuhr", label: friday ? "Cuma" : PRAYER_NAMES_TR.dhuhr, time: formatHHMM(pt.dhuhr), timestamp: pt.dhuhr.getTime() },
    { name: "asr", label: PRAYER_NAMES_TR.asr, time: formatHHMM(pt.asr), timestamp: pt.asr.getTime() },
    { name: "maghrib", label: PRAYER_NAMES_TR.maghrib, time: formatHHMM(pt.maghrib), timestamp: pt.maghrib.getTime() },
    { name: "isha", label: PRAYER_NAMES_TR.isha, time: formatHHMM(pt.isha), timestamp: pt.isha.getTime() },
  ];

  const nowMs = date.getTime();

  // Find next prayer today or next day's fajr
  let nextPrayer: PrayerItem | null = null;
  let currentPrayer: PrayerItem | null = null;

  for (let i = 0; i < items.length; i++) {
    if (items[i].timestamp > nowMs) {
      nextPrayer = items[i];
      if (i > 0) {
        currentPrayer = items[i - 1];
      } else {
        // 00:00 ile İmsak arası bir önceki günün Yatsı vakti devam eder.
        const yesterdayPt = new PrayerTimes(coords, istanbulDayDate(date, -1), params);
        currentPrayer = {
          name: "isha",
          label: PRAYER_NAMES_TR.isha,
          time: formatHHMM(yesterdayPt.isha),
          timestamp: yesterdayPt.isha.getTime(),
        };
      }
      break;
    }
  }

  if (!nextPrayer) {
    // Past isha, next prayer is tomorrow's fajr
    currentPrayer = items[items.length - 1];
    const tomorrowPt = new PrayerTimes(coords, istanbulDayDate(date, 1), params);
    nextPrayer = {
      name: "fajr",
      label: PRAYER_NAMES_TR.fajr,
      time: formatHHMM(tomorrowPt.fajr),
      timestamp: tomorrowPt.fajr.getTime(),
    };
  }

  const timeToNextMs = Math.max(0, nextPrayer.timestamp - nowMs);

  // Kerahat Calculations (Diyanet Din İşleri Yüksek Kurulu):
  // 1. Sunrise kerahat: [sunrise, sunrise + 45 min]
  // 2. Ishtiwa (Zeval) kerahat: [dhuhr - 10 min, dhuhr]
  // 3. Sunset (Isfirar) kerahat: [maghrib - 45 min, maghrib]
  const kerahatMs = KERAHAT_DURATION_MINUTES * 60 * 1000;
  const ishtiwaMs = ISHTIWA_KERAHAT_MINUTES * 60 * 1000;
  let kerahat: KerahatStatus = { inKerahat: false };

  const sunriseStart = pt.sunrise.getTime();
  const sunriseEnd = sunriseStart + kerahatMs;

  const dhuhrEnd = pt.dhuhr.getTime();
  const dhuhrStart = dhuhrEnd - ishtiwaMs;

  const maghribEnd = pt.maghrib.getTime();
  const maghribStart = maghribEnd - kerahatMs;

  if (nowMs >= sunriseStart && nowMs < sunriseEnd) {
    kerahat = {
      inKerahat: true,
      kind: "sunrise",
      label: "Güneş Doğuş Kerahati",
      description: "Güneş doğduktan sonraki mekruh vakit",
      remainingMs: sunriseEnd - nowMs,
    };
  } else if (nowMs >= dhuhrStart && nowMs < dhuhrEnd) {
    kerahat = {
      inKerahat: true,
      kind: "ishtiwa",
      label: "İstiva (Zeval) Kerahati",
      description: friday ? "Cuma ezanından önceki mekruh vakit" : "Öğle ezanından önceki mekruh vakit",
      remainingMs: dhuhrEnd - nowMs,
    };
  } else if (nowMs >= maghribStart && nowMs < maghribEnd) {
    kerahat = {
      inKerahat: true,
      kind: "isfar",
      label: "Güneş Batış Kerahati",
      description: "Akşam ezanından önceki mekruh vakit (o günün ikindi farzı hariç)",
      remainingMs: maghribEnd - nowMs,
    };
  }

  const dateStr = date.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "long", weekday: "long" });

  return {
    city: cityName,
    dateStr,
    items,
    currentPrayer,
    nextPrayer,
    timeToNextMs,
    kerahat,
  };
}

export type TrackedPrayerName = "fajr" | "dhuhr" | "asr" | "maghrib" | "isha";
export type PrayerStatus = "prayed" | "missed";
export type DailyNoteItem = { id: string; text: string; done: boolean };

export type PrayerLogDay = {
  id: string; // YYYY-MM-DD
  date: string; // YYYY-MM-DD
  prayers: Partial<Record<TrackedPrayerName, PrayerStatus>>;
  notes: DailyNoteItem[];
  updatedAt: number;
};

export const TRACKED_PRAYERS: { name: TrackedPrayerName; label: string }[] = [
  { name: "fajr", label: "Sabah" },
  { name: "dhuhr", label: "Öğle" },
  { name: "asr", label: "İkindi" },
  { name: "maghrib", label: "Akşam" },
  { name: "isha", label: "Yatsı" },
];

export function getTrackedPrayerLabel(name: TrackedPrayerName, dateOrStr: Date | string = new Date()): string {
  if (name === "dhuhr" && isFridayDate(dateOrStr)) return "Cuma";
  return TRACKED_PRAYERS.find((p) => p.name === name)?.label ?? name;
}

export function getTrackedPrayersForDate(dateOrStr: Date | string = new Date()): { name: TrackedPrayerName; label: string }[] {
  if (!isFridayDate(dateOrStr)) return TRACKED_PRAYERS;
  return TRACKED_PRAYERS.map((p) => (p.name === "dhuhr" ? { ...p, label: "Cuma" } : p));
}

export function validPrayerLog(value: unknown): value is PrayerLogDay {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const keys = Object.keys(v);
  if (keys.length !== 5 || !["id", "date", "prayers", "notes", "updatedAt"].every(k => k in v)) return false;
  if (typeof v.id !== "string" || typeof v.date !== "string" || v.id !== v.date) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date)) return false;
  const parsed = new Date(v.date + "T12:00:00Z");
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== v.date) return false;
  if (typeof v.updatedAt !== "number" || !Number.isSafeInteger(v.updatedAt) || v.updatedAt < 0) return false;
  if (!v.prayers || typeof v.prayers !== "object" || Array.isArray(v.prayers)) return false;
  const p = v.prayers as Record<string, unknown>;
  const validPrayerKeys = ["fajr", "dhuhr", "asr", "maghrib", "isha"];
  if (!Object.entries(p).every(([k, status]) => validPrayerKeys.includes(k) && (status === "prayed" || status === "missed"))) return false;
  if (!Array.isArray(v.notes) || v.notes.length > 30) return false;
  if (new Set(v.notes.map((n: any) => n?.id)).size !== v.notes.length) return false;
  return v.notes.every((n: unknown) => {
    if (!n || typeof n !== "object" || Array.isArray(n)) return false;
    const item = n as Record<string, unknown>;
    return (
      Object.keys(item).length === 3 &&
      typeof item.id === "string" &&
      /^[a-zA-Z0-9_.-]{1,128}$/.test(item.id) &&
      typeof item.text === "string" &&
      item.text.trim().length > 0 &&
      item.text.length <= 240 &&
      !/AIza[\w-]{30,}/.test(item.text) &&
      typeof item.done === "boolean"
    );
  });
}

export function createEmptyPrayerLog(dateStr: string): PrayerLogDay {
  return {
    id: dateStr,
    date: dateStr,
    prayers: {
      fajr: "missed",
      dhuhr: "missed",
      asr: "missed",
      maghrib: "missed",
      isha: "missed",
    },
    notes: [],
    updatedAt: Date.now(),
  };
}

export type PrayerMonthDayCell = {
  date: string;
  dayOfMonth: number;
  weekdayShort: string;
  fullLabel: string;
  isToday: boolean;
  isFuture: boolean;
  hasLog: boolean;
  prayedCount: number;
  missedCount: number;
  prayers: Record<TrackedPrayerName, PrayerStatus>;
};

export type PrayerMonthSummary = {
  yearMonth: string;
  year: number;
  month: number;
  monthLabel: string;
  leadingEmptyDays: number;
  days: PrayerMonthDayCell[];
  elapsedDaysCount: number;
  totalPrayed: number;
  totalExpected: number;
  totalMissed: number;
  fullDaysCount: number;
  incompleteDaysCount: number;
};

export function shiftYearMonth(yearMonth: string, deltaMonths: number): string {
  const [yRaw, mRaw] = yearMonth.split("-");
  const y = Number(yRaw) || 2026;
  const m = Number(mRaw) || 1;
  const shifted = new Date(y, m - 1 + deltaMonths, 1, 12, 0, 0);
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, "0")}`;
}

export function buildPrayerMonthSummary(
  yearMonth: string,
  logs: PrayerLogDay[],
  todayDate: string
): PrayerMonthSummary {
  const [yRaw, mRaw] = yearMonth.split("-");
  const year = Number(yRaw) || Number(todayDate.slice(0, 4)) || 2026;
  const month = Math.min(12, Math.max(1, Number(mRaw) || 1));
  const normalizedYm = `${year}-${String(month).padStart(2, "0")}`;

  const logByDate = new Map(logs.map(l => [l.date, l]));
  const firstDay = new Date(year, month - 1, 1, 12, 0, 0);
  const leadingEmptyDays = (firstDay.getDay() + 6) % 7; // Monday = 0 ... Sunday = 6
  const daysInMonth = new Date(year, month, 0, 12, 0, 0).getDate();
  const monthLabel = firstDay.toLocaleDateString("tr-TR", { month: "long", year: "numeric" });

  const days: PrayerMonthDayCell[] = [];
  let elapsedDaysCount = 0;
  let totalPrayed = 0;
  let fullDaysCount = 0;

  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${normalizedYm}-${String(d).padStart(2, "0")}`;
    const dt = new Date(year, month - 1, d, 12, 0, 0);
    const existing = logByDate.get(dateStr);
    const isFuture = dateStr > todayDate;
    const isToday = dateStr === todayDate;

    const prayers: Record<TrackedPrayerName, PrayerStatus> = {
      fajr: existing?.prayers.fajr ?? "missed",
      dhuhr: existing?.prayers.dhuhr ?? "missed",
      asr: existing?.prayers.asr ?? "missed",
      maghrib: existing?.prayers.maghrib ?? "missed",
      isha: existing?.prayers.isha ?? "missed",
    };

    let prayedCount = 0;
    for (const tp of TRACKED_PRAYERS) {
      if (prayers[tp.name] === "prayed") prayedCount++;
    }
    const missedCount = TRACKED_PRAYERS.length - prayedCount;

    if (!isFuture) {
      elapsedDaysCount++;
      totalPrayed += prayedCount;
      if (prayedCount === TRACKED_PRAYERS.length) {
        fullDaysCount++;
      }
    }

    days.push({
      date: dateStr,
      dayOfMonth: d,
      weekdayShort: dt.toLocaleDateString("tr-TR", { weekday: "short" }),
      fullLabel: dt.toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long" }),
      isToday,
      isFuture,
      hasLog: Boolean(existing),
      prayedCount,
      missedCount,
      prayers,
    });
  }

  const totalExpected = elapsedDaysCount * TRACKED_PRAYERS.length;
  const totalMissed = Math.max(0, totalExpected - totalPrayed);
  const incompleteDaysCount = Math.max(0, elapsedDaysCount - fullDaysCount);

  return {
    yearMonth: normalizedYm,
    year,
    month,
    monthLabel,
    leadingEmptyDays,
    days,
    elapsedDaysCount,
    totalPrayed,
    totalExpected,
    totalMissed,
    fullDaysCount,
    incompleteDaysCount,
  };
}

export function formatRemainingTime(ms: number): string {
  const totalMinutes = Math.floor(ms / (60 * 1000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return `${hours} sa ${minutes} dk`;
  }
  return `${minutes} dk`;
}

export const PRAYER_STORAGE_KEY = "ack-deck.prayer-config.v1";

type PrayerStorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

type PrayerBrowserTarget = {
  localStorage?: PrayerStorageLike;
  dispatchEvent?: (event: unknown) => unknown;
  window?: PrayerBrowserTarget;
  Event?: new (type: string) => unknown;
};

const getPrayerBrowserTarget = (): PrayerBrowserTarget => {
  const g = globalThis as unknown as PrayerBrowserTarget;
  return g.window ?? g;
};

export function loadPrayerConfig(): PrayerTimesConfig {
  try {
    const raw = getPrayerBrowserTarget().localStorage?.getItem(PRAYER_STORAGE_KEY) ?? null;
    if (!raw) return { ...DEFAULT_PRAYER_CONFIG };
    const parsed = JSON.parse(raw);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      typeof parsed.city === "string" &&
      typeof parsed.latitude === "number" &&
      typeof parsed.longitude === "number"
    ) {
      return {
        city: parsed.city.trim() || DEFAULT_PRAYER_CONFIG.city,
        latitude: parsed.latitude,
        longitude: parsed.longitude,
        notifyAtTime: parsed.notifyAtTime ?? DEFAULT_PRAYER_CONFIG.notifyAtTime,
        notifyBeforeMinutes: typeof parsed.notifyBeforeMinutes === "number" ? parsed.notifyBeforeMinutes : DEFAULT_PRAYER_CONFIG.notifyBeforeMinutes,
        ...(typeof parsed.updatedAt === "number" ? { updatedAt: parsed.updatedAt } : {}),
      };
    }
    return { ...DEFAULT_PRAYER_CONFIG };
  } catch {
    return { ...DEFAULT_PRAYER_CONFIG };
  }
}

export function isValidPrayerConfig(value: unknown): value is PrayerTimesConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.city === "string" &&
    v.city.trim().length > 0 &&
    typeof v.latitude === "number" &&
    Number.isFinite(v.latitude) &&
    typeof v.longitude === "number" &&
    Number.isFinite(v.longitude) &&
    typeof v.notifyAtTime === "boolean" &&
    typeof v.notifyBeforeMinutes === "number" &&
    Number.isFinite(v.notifyBeforeMinutes)
  );
}

export function shouldApplyRemotePrayerConfig(local: PrayerTimesConfig, remote: unknown): remote is PrayerTimesConfig {
  if (!isValidPrayerConfig(remote)) return false;
  const remoteTs = typeof remote.updatedAt === "number" ? remote.updatedAt : 0;
  const localTs = typeof local.updatedAt === "number" ? local.updatedAt : 0;
  if (remoteTs <= localTs) return false;
  return (
    remote.city !== local.city ||
    remote.latitude !== local.latitude ||
    remote.longitude !== local.longitude ||
    remote.notifyAtTime !== local.notifyAtTime ||
    remote.notifyBeforeMinutes !== local.notifyBeforeMinutes
  );
}

export function savePrayerConfig(config: PrayerTimesConfig): boolean {
  try {
    const target = getPrayerBrowserTarget();
    const toStore: PrayerTimesConfig = {
      ...config,
      updatedAt: typeof config.updatedAt === "number" ? config.updatedAt : Date.now(),
    };
    target.localStorage?.setItem(PRAYER_STORAGE_KEY, JSON.stringify(toStore));
    const EventCtor = (globalThis as unknown as PrayerBrowserTarget).Event;
    if (target.dispatchEvent && EventCtor) {
      target.dispatchEvent(new EventCtor("ack-prayer-config-changed"));
    }
    return true;
  } catch {
    return false;
  }
}

export function shiftPrayerDate(dateStr: string, deltaDays: number): string {
  const d = new Date(`${dateStr}T12:00:00`);
  if (!Number.isFinite(d.getTime())) return dateStr;
  d.setDate(d.getDate() + deltaDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function formatPrayerDayLabel(dateStr: string, todayStr: string): string {
  if (dateStr === todayStr) return "Bugün";
  if (dateStr === shiftPrayerDate(todayStr, -1)) return "Dün";
  const d = new Date(`${dateStr}T12:00:00`);
  return d.toLocaleDateString("tr-TR", { day: "numeric", month: "short", weekday: "short" });
}

export function togglePrayerStatus(current?: PrayerStatus): PrayerStatus {
  return current === "prayed" ? "missed" : "prayed";
}

export { TURKEY_CITIES, lookupTurkeyCity, geocodeCityWeb } from "./prayerCities.ts";

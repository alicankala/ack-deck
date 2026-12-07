import { localDateKey, validTaskDate } from "./taskStore";
import { redactSecrets } from "./privacy";
import type { NavigationTarget } from "./navigation";
import { loadMedia, saveMedia } from "./mediaStore";
import { MEDIA_STATUS_LABELS, validMediaItem, type MediaItem, type MediaStatus } from "../shared/media";
import { loadSubscriptions, saveSubscriptions } from "./subscriptionStore";
import { validSubscription, type Subscription } from "../shared/subscriptions";
import { loadPrayerLogs, savePrayerLogs } from "./prayerStore";
import { createEmptyPrayerLog, TRACKED_PRAYERS, type PrayerStatus, type TrackedPrayerName } from "../shared/prayerTimes";
import { setStudyBlockStatus, type AttendanceStatus } from "../shared/studyAttendance";
import {
  MODE_LABELS,
  resetPomodoro,
  startPomodoroFocus,
  switchPomodoroMode,
  togglePomodoroPause,
  type PomodoroMode,
} from "./pomodoroStore";

export type ExtendedAckAction =
  | {
      type: "update_media_item";
      mediaId: string;
      title?: string;
      mediaStatus?: MediaStatus;
      rating?: number;
      progress?: string;
      review?: string;
      year?: string;
      creator?: string;
    }
  | { type: "delete_media_item"; mediaId: string }
  | {
      type: "create_subscription";
      name: string;
      amount: number;
      currency?: "TRY" | "USD" | "EUR" | "GBP";
      cycle?: "monthly" | "yearly" | "weekly" | "custom";
      periodDays?: number;
      nextPayment: string;
      subCategory?: string;
      autoRenew?: boolean;
      reminderDays?: number | null;
      note?: string;
    }
  | {
      type: "update_subscription";
      subscriptionId: string;
      name?: string;
      amount?: number;
      currency?: "TRY" | "USD" | "EUR" | "GBP";
      cycle?: "monthly" | "yearly" | "weekly" | "custom";
      periodDays?: number;
      nextPayment?: string;
      subCategory?: string;
      subStatus?: "active" | "paused" | "cancelled";
      autoRenew?: boolean;
      reminderDays?: number | null;
      note?: string;
    }
  | { type: "delete_subscription"; subscriptionId: string }
  | { type: "mark_prayer"; prayerName: TrackedPrayerName; prayerStatus: PrayerStatus | "clear"; date?: string | null }
  | { type: "mark_study_attendance"; blockId: string; attendanceStatus: AttendanceStatus | "clear" }
  | { type: "control_pomodoro"; pomodoroAction: "start" | "pause" | "reset" | "switch_mode"; minutes?: number; pomodoroMode?: PomodoroMode };

export const EXTENDED_ACTION_SHAPES: Record<ExtendedAckAction["type"], string[]> = {
  update_media_item: ["mediaId", "title", "mediaStatus", "rating", "progress", "review", "year", "creator"],
  delete_media_item: ["mediaId"],
  create_subscription: ["name", "amount", "currency", "cycle", "periodDays", "nextPayment", "subCategory", "autoRenew", "reminderDays", "note"],
  update_subscription: ["subscriptionId", "name", "amount", "currency", "cycle", "periodDays", "nextPayment", "subCategory", "subStatus", "autoRenew", "reminderDays", "note"],
  delete_subscription: ["subscriptionId"],
  mark_prayer: ["prayerName", "prayerStatus", "date"],
  mark_study_attendance: ["blockId", "attendanceStatus"],
  control_pomodoro: ["pomodoroAction", "minutes", "pomodoroMode"],
};

export function isExtendedActionType(type: string): type is ExtendedAckAction["type"] {
  return Object.prototype.hasOwnProperty.call(EXTENDED_ACTION_SHAPES, type);
}

export function isExtendedAction(action: { type: string }): action is ExtendedAckAction {
  return isExtendedActionType(action.type);
}

const invalid = (): never => {
  throw new Error("AI işlem bilgileri geçersiz. Hiçbir değişiklik yapılmadı.");
};

const PRAYER_NAMES: TrackedPrayerName[] = ["fajr", "dhuhr", "asr", "maghrib", "isha"];

export function validateExtendedAction(item: Record<string, unknown>, type: ExtendedAckAction["type"]): void {
  const str = (key: string, max: number, required = false, nonempty = false) => {
    const v = item[key];
    if (v === undefined && !required) return;
    if (typeof v !== "string" || v.length > max || (nonempty && !v.trim()) || redactSecrets(v) !== v) invalid();
  };

  if (type === "update_media_item" || type === "delete_media_item") {
    str("mediaId", 128, true, true);
    if (type === "update_media_item") {
      str("title", 300, false, true);
      if (item.mediaStatus !== undefined && !["completed", "in_progress", "planned"].includes(String(item.mediaStatus))) invalid();
      if (item.rating !== undefined && (typeof item.rating !== "number" || !Number.isFinite(item.rating) || item.rating < 1 || item.rating > 10)) invalid();
      str("progress", 200);
      str("review", 5000);
      str("year", 24);
      str("creator", 160);
    }
    return;
  }

  if (type === "create_subscription" || type === "update_subscription" || type === "delete_subscription") {
    if (type !== "create_subscription") str("subscriptionId", 128, true, true);
    if (type === "delete_subscription") return;
    str("name", 160, type === "create_subscription", true);
    if (type === "create_subscription" || item.amount !== undefined) {
      if (typeof item.amount !== "number" || !Number.isFinite(item.amount) || item.amount < 0 || item.amount > 1e9) invalid();
    }
    if (item.currency !== undefined && !["TRY", "USD", "EUR", "GBP"].includes(String(item.currency))) invalid();
    if (item.cycle !== undefined && !["monthly", "yearly", "weekly", "custom"].includes(String(item.cycle))) invalid();
    if (item.periodDays !== undefined && (!Number.isInteger(item.periodDays) || Number(item.periodDays) < 1 || Number(item.periodDays) > 3650)) invalid();
    if (type === "create_subscription" || item.nextPayment !== undefined) {
      if (!validTaskDate(item.nextPayment)) invalid();
    }
    str("subCategory", 80);
    if (item.subStatus !== undefined && !["active", "paused", "cancelled"].includes(String(item.subStatus))) invalid();
    if (item.autoRenew !== undefined && typeof item.autoRenew !== "boolean") invalid();
    if (item.reminderDays !== undefined && item.reminderDays !== null && (!Number.isInteger(item.reminderDays) || Number(item.reminderDays) < 0 || Number(item.reminderDays) > 365)) invalid();
    str("note", 2000);
    return;
  }

  if (type === "mark_prayer") {
    if (!PRAYER_NAMES.includes(item.prayerName as TrackedPrayerName)) invalid();
    if (!["prayed", "missed", "clear"].includes(String(item.prayerStatus))) invalid();
    if (item.date !== undefined && item.date !== null && !validTaskDate(item.date)) invalid();
    return;
  }

  if (type === "mark_study_attendance") {
    str("blockId", 200, true, true);
    if (!["attended", "skipped", "clear"].includes(String(item.attendanceStatus))) invalid();
    return;
  }

  if (type === "control_pomodoro") {
    if (!["start", "pause", "reset", "switch_mode"].includes(String(item.pomodoroAction))) invalid();
    if (item.minutes !== undefined && (!Number.isInteger(item.minutes) || Number(item.minutes) < 1 || Number(item.minutes) > 180)) invalid();
    if (item.pomodoroMode !== undefined && !["pomodoro", "shortBreak", "longBreak"].includes(String(item.pomodoroMode))) invalid();
  }
}

export function currentExtendedRecord(action: ExtendedAckAction): unknown {
  if ("mediaId" in action) {
    const loaded = loadMedia();
    if (loaded.locked) throw new Error("Koleksiyon kayıtlarına şu anda erişemedim.");
    const item = loaded.entries.find((m) => m.id === action.mediaId);
    if (!item) throw new Error("Koleksiyon kaydı bulunamadı.");
    return item;
  }
  if ("subscriptionId" in action) {
    const loaded = loadSubscriptions();
    if (loaded.locked) throw new Error("Abonelik bilgilerine şu anda erişemedim.");
    const item = loaded.entries.find((s) => s.id === action.subscriptionId);
    if (!item) throw new Error("Abonelik kaydı bulunamadı.");
    return item;
  }
  return undefined;
}

export function formatExtendedProposal(action: ExtendedAckAction, current?: Record<string, unknown>): string {
  if (action.type === "update_media_item") {
    const title = action.title ?? String(current?.title ?? "Kayıt");
    const statusLabel = action.mediaStatus ? MEDIA_STATUS_LABELS[action.mediaStatus] : null;
    return `Koleksiyon kaydı güncellensin mi?\n${title}${statusLabel ? ` · ${statusLabel}` : ""}${action.rating !== undefined ? ` · ★ ${Math.round(action.rating)}/10` : ""}${action.progress ? `\nİlerleme: ${action.progress}` : ""}`;
  }
  if (action.type === "delete_media_item") {
    return `"${String(current?.title ?? "Kayıt")}" Koleksiyon'dan silinsin mi?`;
  }
  if (action.type === "create_subscription") {
    return `Yeni abonelik eklensin mi?\n${action.name} · ${action.amount} ${action.currency ?? "TRY"}\nSonraki ödeme: ${action.nextPayment}`;
  }
  if (action.type === "update_subscription") {
    const name = action.name ?? String(current?.name ?? "Abonelik");
    const amount = action.amount ?? current?.amount;
    const currency = action.currency ?? current?.currency ?? "TRY";
    return `Abonelik güncellensin mi?\n${name} · ${String(amount)} ${String(currency)}${action.nextPayment ? `\nSonraki ödeme: ${action.nextPayment}` : ""}${action.subStatus ? ` · Durum: ${action.subStatus}` : ""}`;
  }
  if (action.type === "delete_subscription") {
    return `"${String(current?.name ?? "Abonelik")}" aboneliği silinsin mi?`;
  }
  if (action.type === "mark_prayer") {
    const label = TRACKED_PRAYERS.find((p) => p.name === action.prayerName)?.label ?? action.prayerName;
    const statusText = action.prayerStatus === "prayed" ? "Kılındı" : action.prayerStatus === "missed" ? "Kaza / Kaçırıldı" : "İşareti kaldır";
    return `${action.date ?? localDateKey()} · ${label} namazı "${statusText}" olarak işaretlensin mi?`;
  }
  if (action.type === "mark_study_attendance") {
    const statusText = action.attendanceStatus === "attended" ? "Çalışıldı" : action.attendanceStatus === "skipped" ? "Çalışılmadı" : "İşareti kaldır";
    return `Ders oturumu (${action.blockId}) "${statusText}" olarak işaretlensin mi?`;
  }
  if (action.pomodoroAction === "start") {
    return `Pomodoro odaklanma${action.minutes ? ` (${action.minutes} dk)` : ""} başlatılsın mı?`;
  }
  if (action.pomodoroAction === "pause") return "Pomodoro zamanlayıcısı duraklatılsın/devam ettirilsin mi?";
  if (action.pomodoroAction === "reset") return "Pomodoro zamanlayıcısı sıfırlansın mı?";
  return `Pomodoro modu "${MODE_LABELS[action.pomodoroMode ?? "pomodoro"].title}" olarak değiştirilsin mi?`;
}

export function executeExtendedAction(
  action: ExtendedAckAction,
  navigate?: (target: NavigationTarget) => void,
): string {
  if (action.type === "update_media_item" || action.type === "delete_media_item") {
    const loaded = loadMedia();
    if (loaded.locked) throw new Error("Koleksiyon kayıtlarına şu anda erişemedim.");
    let entries: MediaItem[];
    if (action.type === "delete_media_item") {
      entries = loaded.entries.filter((m) => m.id !== action.mediaId);
    } else {
      entries = loaded.entries.map((m) => {
        if (m.id !== action.mediaId) return m;
        const nextStatus = action.mediaStatus ?? m.status;
        const updated: MediaItem = {
          ...m,
          ...(action.title !== undefined ? { title: action.title.trim() } : {}),
          status: nextStatus,
          ...(action.rating !== undefined ? { rating: Math.round(action.rating) } : {}),
          ...(action.progress !== undefined ? { progress: action.progress } : {}),
          ...(action.review !== undefined ? { review: action.review } : {}),
          ...(action.year !== undefined ? { year: action.year } : {}),
          ...(action.creator !== undefined ? { creator: action.creator } : {}),
          ...(nextStatus === "completed" && !m.completedDate ? { completedDate: localDateKey() } : {}),
          updatedAt: Date.now(),
        };
        if (!validMediaItem(updated)) invalid();
        return updated;
      });
    }
    if (!saveMedia(entries, loaded)) throw new Error("Koleksiyon kaydı kaydedilemedi.");
    if (action.type === "update_media_item") navigate?.({ page: "media" });
    return action.type === "delete_media_item" ? "Koleksiyon kaydı silindi." : "Koleksiyon kaydı güncellendi.";
  }

  if (action.type === "create_subscription" || action.type === "update_subscription" || action.type === "delete_subscription") {
    const loaded = loadSubscriptions();
    if (loaded.locked) throw new Error("Abonelik bilgilerine şu anda erişemedim.");
    const now = Date.now();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    let entries = loaded.entries;
    if (action.type === "create_subscription") {
      const sub: Subscription = {
        id: crypto.randomUUID(),
        name: action.name.trim(),
        category: action.subCategory?.trim() || "Genel",
        amount: action.amount,
        currency: action.currency ?? "TRY",
        cycle: action.cycle ?? "monthly",
        periodDays: action.periodDays ?? 30,
        nextPayment: action.nextPayment,
        autoRenew: action.autoRenew ?? true,
        status: "active",
        website: "",
        note: action.note ?? "",
        icon: "",
        reminderDays: action.reminderDays === undefined ? 3 : action.reminderDays,
        timezone: tz,
        createdAt: now,
        updatedAt: now,
      };
      if (!validSubscription(sub)) invalid();
      entries = [sub, ...entries];
    } else if (action.type === "update_subscription") {
      entries = entries.map((s) => {
        if (s.id !== action.subscriptionId) return s;
        const updated: Subscription = {
          ...s,
          ...(action.name !== undefined ? { name: action.name.trim() } : {}),
          ...(action.amount !== undefined ? { amount: action.amount } : {}),
          ...(action.currency !== undefined ? { currency: action.currency } : {}),
          ...(action.cycle !== undefined ? { cycle: action.cycle } : {}),
          ...(action.periodDays !== undefined ? { periodDays: action.periodDays } : {}),
          ...(action.nextPayment !== undefined ? { nextPayment: action.nextPayment } : {}),
          ...(action.subCategory !== undefined ? { category: action.subCategory.trim() || s.category } : {}),
          ...(action.subStatus !== undefined ? { status: action.subStatus } : {}),
          ...(action.autoRenew !== undefined ? { autoRenew: action.autoRenew } : {}),
          ...(action.reminderDays !== undefined ? { reminderDays: action.reminderDays } : {}),
          ...(action.note !== undefined ? { note: action.note } : {}),
          updatedAt: now,
        };
        if (!validSubscription(updated)) invalid();
        return updated;
      });
    } else {
      entries = entries.filter((s) => s.id !== action.subscriptionId);
    }
    if (!saveSubscriptions(entries, loaded)) throw new Error("Abonelik kaydedilemedi.");
    if (action.type !== "delete_subscription") navigate?.({ page: "subscriptions" });
    return action.type === "create_subscription"
      ? "Abonelik eklendi."
      : action.type === "update_subscription"
      ? "Abonelik güncellendi."
      : "Abonelik silindi.";
  }

  if (action.type === "mark_prayer") {
    const loaded = loadPrayerLogs();
    if (loaded.locked) throw new Error("Namaz takip kayıtlarına şu anda erişemedim.");
    const date = action.date ?? localDateKey();
    const existing = loaded.entries.find((l) => l.date === date) ?? createEmptyPrayerLog(date);
    const nextPrayers = { ...existing.prayers };
    if (action.prayerStatus === "clear") {
      delete nextPrayers[action.prayerName];
    } else {
      nextPrayers[action.prayerName] = action.prayerStatus;
    }
    const nextDay = { ...existing, prayers: nextPrayers, updatedAt: Date.now() };
    const entries = loaded.entries.some((l) => l.date === date)
      ? loaded.entries.map((l) => (l.date === date ? nextDay : l))
      : [nextDay, ...loaded.entries];
    if (!savePrayerLogs(entries, loaded)) throw new Error("Namaz kaydı kaydedilemedi.");
    const label = TRACKED_PRAYERS.find((p) => p.name === action.prayerName)?.label ?? action.prayerName;
    return `${label} namazı güncellendi.`;
  }

  if (action.type === "mark_study_attendance") {
    const nextStatus = action.attendanceStatus === "clear" ? null : action.attendanceStatus;
    setStudyBlockStatus(action.blockId, nextStatus);
    return nextStatus === "attended"
      ? "Ders oturumu çalışıldı olarak işaretlendi."
      : nextStatus === "skipped"
      ? "Ders oturumu çalışılmadı olarak işaretlendi."
      : "Ders oturumu işareti kaldırıldı.";
  }

  if (action.pomodoroAction === "start") {
    startPomodoroFocus(action.minutes ? { durationSeconds: action.minutes * 60 } : undefined);
    navigate?.({ page: "home" });
    return `Pomodoro odaklanma${action.minutes ? ` (${action.minutes} dk)` : ""} başlatıldı.`;
  }
  if (action.pomodoroAction === "pause") {
    togglePomodoroPause();
    return "Pomodoro duraklatıldı/devam ettirildi.";
  }
  if (action.pomodoroAction === "reset") {
    resetPomodoro();
    return "Pomodoro sıfırlandı.";
  }
  const targetMode: PomodoroMode = action.pomodoroMode ?? "pomodoro";
  switchPomodoroMode(targetMode);
  return `Pomodoro modu ${MODE_LABELS[targetMode].title} olarak ayarlandı.`;
}

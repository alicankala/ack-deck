import type { SharedAiAction } from "../../shared/aiActions";
import type { MediaItem, MediaStatus, MediaType } from "../../shared/media";
import type { CloudRecord, Mutation, PhoneNote, PhoneTask } from "../../shared/phone";
import { createEmptyPrayerLog, type PrayerLogDay, type PrayerStatus, type TrackedPrayerName } from "../../shared/prayerTimes";
import { completeOccurrence, zonedAt } from "../../shared/recurrence";
import { REMINDER_TIME_RE } from "../../shared/taskReminders";
import { newStudyProgram, validStudyProgram, type StudyProgram, type StudySession } from "../../shared/studyPrograms";
import type { Subscription } from "../../shared/subscriptions";

export type MobileAiExecContext = {
  records: CloudRecord[];
  saveMutation: (mutation: Mutation) => Promise<void>;
  toggleStudyBlock?: (blockId: string, desiredStatus?: "attended" | "skipped") => void;
  /** Media items created earlier in the same batch (ctx.records is a pre-batch snapshot). */
  createdMediaKeys?: Set<string>;
};

const mediaKey = (type: string, title: string) => `${type}|${title.trim().toLocaleLowerCase("tr-TR")}`;

const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const PRAYER_LABELS: Record<TrackedPrayerName, string> = {
  fajr: "Sabah",
  dhuhr: "Öğle",
  asr: "İkindi",
  maghrib: "Akşam",
  isha: "Yatsı",
};

export async function executeMobileAiAction(
  action: SharedAiAction,
  ctx: MobileAiExecContext,
): Promise<string> {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Istanbul";

  if (action.type === "batch") {
    const list = Array.isArray(action.actions) ? (action.actions as SharedAiAction[]) : [];
    let count = 0;
    const batchCtx: MobileAiExecContext = { ...ctx, createdMediaKeys: ctx.createdMediaKeys ?? new Set() };
    for (const child of list) {
      await executeMobileAiAction(child, batchCtx);
      count += 1;
    }
    return `${count} onaylanmış işlem uygulandı.`;
  }

  switch (action.type) {
    case "create_task": {
      const text = String(action.text ?? "").trim();
      if (!text) throw new Error("Görev başlığı boş olamaz.");
      const dueDate = typeof action.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(action.dueDate) ? action.dueDate : null;
      const dueTime = typeof action.dueTime === "string" && REMINDER_TIME_RE.test(action.dueTime) ? action.dueTime : null;
      const priority = action.priority === "important" ? "important" : "normal";
      const reminder = Boolean(action.reminder && dueDate && dueTime);
      const data: PhoneTask = {
        text: text.slice(0, 200),
        completed: false,
        dueDate,
        dueTime,
        priority,
        reminder,
        dueAt: dueDate && dueTime ? zonedAt(dueDate, dueTime, tz) : null,
        timezone: tz,
      };
      await ctx.saveMutation({
        mutationId: crypto.randomUUID(),
        kind: "tasks",
        id: crypto.randomUUID(),
        baseVersion: 0,
        deleted: false,
        data,
      });
      return `"${data.text}" görev olarak eklendi.`;
    }

    case "complete_task": {
      const taskId = String(action.taskId ?? "").trim();
      const row = ctx.records.find((r) => r.kind === "tasks" && r.id === taskId && !r.deleted && r.data);
      if (!row || !row.data) throw new Error("Görev bulunamadı.");
      const current = row.data as PhoneTask;
      if (current.completed) return `"${current.text}" zaten tamamlanmış.`;
      // Recurring tasks advance to the next occurrence instead of finishing the series.
      const next: PhoneTask = completeOccurrence(current);
      await ctx.saveMutation({
        mutationId: crypto.randomUUID(),
        kind: "tasks",
        id: row.id,
        baseVersion: row.version,
        deleted: false,
        data: next,
      });
      return `"${current.text}" tamamlandı olarak işaretlendi.`;
    }

    case "delete_task": {
      const taskId = String(action.taskId ?? "").trim();
      const row = ctx.records.find((r) => r.kind === "tasks" && r.id === taskId && !r.deleted);
      if (!row) throw new Error("Görev bulunamadı.");
      await ctx.saveMutation({
        mutationId: crypto.randomUUID(),
        kind: "tasks",
        id: row.id,
        baseVersion: row.version,
        deleted: true,
        data: null,
      });
      return "Görev silindi.";
    }

    case "create_note": {
      const title = String(action.title ?? "").trim() || "Yeni Not";
      const content = String(action.content ?? "");
      const data: PhoneNote = {
        title: title.slice(0, 160),
        content,
        updatedAt: Date.now(),
      };
      await ctx.saveMutation({
        mutationId: crypto.randomUUID(),
        kind: "notes",
        id: crypto.randomUUID(),
        baseVersion: 0,
        deleted: false,
        data,
      });
      return `"${data.title}" not olarak kaydedildi.`;
    }

    case "create_media_item": {
      const title = String(action.title ?? "").trim();
      const mediaType = String(action.mediaType ?? "") as MediaType;
      if (!title || !["movie", "series", "book", "game"].includes(mediaType)) {
        throw new Error("Koleksiyon kaydı bilgileri eksik.");
      }
      const existing = ctx.records.find(
        (r) =>
          r.kind === "mediaItems" &&
          !r.deleted &&
          r.data &&
          (r.data as MediaItem).type === mediaType &&
          (r.data as MediaItem).title.trim().toLocaleLowerCase("tr-TR") === title.toLocaleLowerCase("tr-TR"),
      );
      if (existing && existing.data) {
        return `"${(existing.data as MediaItem).title}" zaten Koleksiyon'da mevcut.`;
      }
      if (ctx.createdMediaKeys?.has(mediaKey(mediaType, title))) {
        return `"${title}" zaten Koleksiyon'a eklendi.`;
      }
      const now = Date.now();
      const status: MediaStatus = ["planned", "in_progress", "completed"].includes(String(action.mediaStatus))
        ? (action.mediaStatus as MediaStatus)
        : "planned";
      const id = crypto.randomUUID();
      const entry: MediaItem = {
        id,
        type: mediaType,
        title: title.slice(0, 160),
        status,
        ...(typeof action.rating === "number" && action.rating >= 1 && action.rating <= 10
          ? { rating: Math.round(action.rating) }
          : {}),
        ...(typeof action.year === "string" && action.year.trim() ? { year: action.year.trim().slice(0, 20) } : {}),
        ...(typeof action.creator === "string" && action.creator.trim()
          ? { creator: action.creator.trim().slice(0, 120) }
          : {}),
        ...(typeof action.review === "string" && action.review.trim()
          ? { review: action.review.trim().slice(0, 2000) }
          : {}),
        ...(status === "completed" ? { completedDate: todayKey() } : {}),
        createdAt: now,
        updatedAt: now,
      };
      await ctx.saveMutation({
        mutationId: crypto.randomUUID(),
        kind: "mediaItems",
        id,
        baseVersion: 0,
        deleted: false,
        data: entry,
      });
      ctx.createdMediaKeys?.add(mediaKey(mediaType, title));
      return `"${entry.title}" Koleksiyon'a eklendi.`;
    }

    case "update_media_item": {
      const mediaId = String(action.mediaId ?? "").trim();
      const row = ctx.records.find((r) => r.kind === "mediaItems" && r.id === mediaId && !r.deleted && r.data);
      if (!row || !row.data) throw new Error("Koleksiyon kaydı bulunamadı.");
      const cur = row.data as MediaItem;
      const next: MediaItem = {
        ...cur,
        ...(typeof action.mediaStatus === "string" && ["planned", "in_progress", "completed"].includes(action.mediaStatus)
          ? { status: action.mediaStatus as MediaStatus }
          : {}),
        ...(typeof action.rating === "number" && action.rating >= 1 && action.rating <= 10
          ? { rating: Math.round(action.rating) }
          : {}),
        ...(typeof action.review === "string" ? { review: action.review.trim().slice(0, 2000) } : {}),
        updatedAt: Date.now(),
      };
      await ctx.saveMutation({
        mutationId: crypto.randomUUID(),
        kind: "mediaItems",
        id: row.id,
        baseVersion: row.version,
        deleted: false,
        data: next,
      });
      return `"${next.title}" güncellendi.`;
    }

    case "create_study_program": {
      const base = newStudyProgram();
      const rawSessions = Array.isArray(action.sessions) ? action.sessions : [];
      const sessions: StudySession[] = rawSessions
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === "object"))
        .slice(0, 60)
        .map((s) => ({
          id: crypto.randomUUID(),
          subject: String(s.subject ?? "").trim().slice(0, 160),
          topic: String(s.topic ?? "").trim().slice(0, 500),
          weekdays: Array.isArray(s.weekdays)
            ? [...new Set(s.weekdays.map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))].sort()
            : [1],
          time: typeof s.time === "string" && REMINDER_TIME_RE.test(s.time) ? s.time : "14:00",
          minutes: Math.max(10, Math.min(240, Math.round(Number(s.minutes) || 60))),
        }));
      const program: StudyProgram = {
        ...base,
        name: String(action.name ?? "").trim().slice(0, 160) || "Ders Programı",
        startDate:
          typeof action.startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(action.startDate)
            ? action.startDate
            : todayKey(),
        endDate:
          typeof action.endDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(action.endDate)
            ? action.endDate
            : null,
        timezone: tz,
        sessions,
        updatedAt: Date.now(),
      };
      if (!validStudyProgram(program)) throw new Error("Ders programı bilgileri geçersiz.");
      await ctx.saveMutation({
        mutationId: crypto.randomUUID(),
        kind: "studyPrograms",
        id: program.id,
        baseVersion: 0,
        deleted: false,
        data: program,
      });
      return `"${program.name}" ders programı eklendi.`;
    }

    case "delete_study_program": {
      const programId = String(action.programId ?? "").trim();
      const row = ctx.records.find((r) => r.kind === "studyPrograms" && r.id === programId && !r.deleted);
      if (!row) throw new Error("Ders programı bulunamadı.");
      await ctx.saveMutation({
        mutationId: crypto.randomUUID(),
        kind: "studyPrograms",
        id: row.id,
        baseVersion: row.version,
        deleted: true,
        data: null,
      });
      return "Ders programı silindi.";
    }

    case "set_prayer_status": {
      const dateStr =
        typeof action.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(action.date) ? action.date : todayKey();
      const prayer = String(action.prayer ?? "") as TrackedPrayerName;
      const status = String(action.status ?? "") as PrayerStatus;
      if (!["fajr", "dhuhr", "asr", "maghrib", "isha"].includes(prayer)) {
        throw new Error("Geçersiz namaz vakti.");
      }
      if (!["prayed", "missed", "none"].includes(status)) {
        throw new Error("Geçersiz namaz durumu.");
      }
      const row = ctx.records.find((r) => r.kind === "prayerLogs" && r.id === dateStr && !r.deleted);
      const baseLog = (row?.data as PrayerLogDay | undefined) ?? createEmptyPrayerLog(dateStr);
      const nextLog: PrayerLogDay = {
        ...baseLog,
        prayers: { ...baseLog.prayers, [prayer]: status },
        updatedAt: Date.now(),
      };
      await ctx.saveMutation({
        mutationId: crypto.randomUUID(),
        kind: "prayerLogs",
        id: dateStr,
        baseVersion: row?.version ?? 0,
        deleted: false,
        data: nextLog,
      });
      return `${PRAYER_LABELS[prayer]} namazı güncellendi.`;
    }

    case "set_study_attendance": {
      const blockId = String(action.blockId ?? "").trim();
      if (!blockId || !ctx.toggleStudyBlock) throw new Error("Ders bloğu güncellenemedi.");
      const desired = action.status === "attended" ? "attended" : action.status === "skipped" ? "skipped" : undefined;
      ctx.toggleStudyBlock(blockId, desired);
      return "Ders yoklaması güncellendi.";
    }

    case "create_subscription": {
      const name = String(action.name ?? "").trim();
      const amount = Number(action.amount);
      const currency = ["TRY", "USD", "EUR"].includes(String(action.currency))
        ? (action.currency as Subscription["currency"])
        : "TRY";
      const cycle = ["monthly", "yearly", "weekly"].includes(String(action.cycle))
        ? (action.cycle as Subscription["cycle"])
        : "monthly";
      const nextPayment =
        typeof action.nextPayment === "string" && /^\d{4}-\d{2}-\d{2}$/.test(action.nextPayment)
          ? action.nextPayment
          : todayKey();
      if (!name || !Number.isFinite(amount) || amount < 0) throw new Error("Abonelik bilgileri geçersiz.");
      const now = Date.now();
      const id = crypto.randomUUID();
      const sub: Subscription = {
        id,
        name: name.slice(0, 120),
        category: "Diğer",
        amount,
        currency,
        cycle,
        periodDays: cycle === "yearly" ? 365 : cycle === "weekly" ? 7 : 30,
        nextPayment,
        autoRenew: true,
        status: "active",
        website: "",
        note: "",
        icon: "💳",
        reminderDays: 3,
        timezone: tz,
        createdAt: now,
        updatedAt: now,
      };
      await ctx.saveMutation({
        mutationId: crypto.randomUUID(),
        kind: "subscriptions",
        id,
        baseVersion: 0,
        deleted: false,
        data: sub,
      });
      return `"${sub.name}" aboneliği eklendi.`;
    }

    default:
      throw new Error("Bu işlem mobilde desteklenmiyor.");
  }
}

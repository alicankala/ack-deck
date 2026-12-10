import { isOccurrenceCompleted, scheduleDate, zonedParts } from "./recurrence";
import type { PhoneTask } from "./phone";
import type { StudyBlock } from "./studyPrograms";
import { paymentOccurrence, type Subscription } from "./subscriptions";

export const DAILY_BRIEFING_PROMPT_HINT =
  "Kullanıcı bugünün özetini veya günlük planını istediğinde, elindeki gerçek verileri kullanarak kısa ve taranabilir başlıklarla " +
  "(Öncelikli / Gecikmiş & Bugünkü Görevler, Bugünün Ders Programı, Namaz & Odak, Yurt Yemeği, Yaklaşan Ödeme / Maç ve Hava Durumu — yalnızca verisi olan bölümleri yaz, boş kategorileri uzatma) " +
  "verimli bir özet sun ve en kritik 1-2 adımı vurgula.";

export function normalizeTurkishAiText(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/ı/g, "i");
}

/** Detects daily summary / "bugünün özeti" / "bugün ne var" style prompts. */
export function isDailyBriefingQuery(text: string): boolean {
  const q = normalizeTurkishAiText(text);
  return (
    /(?:bugun\w*|gun\w*)\s+ozet|ozetini\s+cikar|gunluk\s+ozet|gunun\s+ozeti/.test(q) ||
    /\bbugun\s+(?:ne\s+var|neler\s+var|ne\s+yapmam\s+gerekiyor|ne\s+yapacagim|beni\s+neler\s+bekliyor|nasil\s+gorunuyor)/.test(q) ||
    /\b(?:bugunu|gunumu)\s+(?:ozetle|planla|toparla)/.test(q)
  );
}

/**
 * Determines whether a user message likely requests a state-changing action
 * (create/update/delete/complete/mark/plan). Keeping read-only questions
 * tool-free prevents lightweight models from emitting spurious or empty
 * function calls on simple queries like "görevlerim neler".
 */
export function isAiActionIntent(text: string): boolean {
  const q = normalizeTurkishAiText(text);
  return (
    /\b(ekle|olustur|kaydet|sil|kaldir|tamamla|bitir|isaretle|guncelle|degistir|duzenle|tasi|ertele|baslat|durdur|ac|git|kildim|kilindi|kaza|calistim|calismadim|izledim|bitirdim|okudum|oynadim|hazirla|yapalim)\b/.test(q) ||
    /ders\s*program\w*.*(?:olustur|hazirla|ekle|guncelle|duzenle|sil|yap)|calisma\s*(?:plan|program)\w*.*(?:olustur|hazirla|ekle|yap)|cizelge.*(?:olustur|hazirla|ekle|yap)/.test(q) ||
    /gorev.*cikar|arsiv.*taslak/.test(q)
  );
}

const WEEKDAY_NAMES_TR = [
  "Pazar",
  "Pazartesi",
  "Salı",
  "Çarşamba",
  "Perşembe",
  "Cuma",
  "Cumartesi",
];

export function formatIstanbulNow(nowMs = Date.now()): {
  date: string;
  time: string;
  weekday: string;
} {
  const parts = zonedParts(nowMs, "Europe/Istanbul");
  const dateObj = new Date(`${parts.date}T12:00:00Z`);
  const weekday = WEEKDAY_NAMES_TR[dateObj.getUTCDay()] ?? "";
  return {
    date: parts.date,
    time: parts.time,
    weekday,
  };
}

export type BriefingTaskLike = {
  id?: string;
  text: string;
  completed: boolean;
  dueDate?: string | null;
  dueTime?: string | null;
  priority?: "normal" | "important";
  recurrence?: PhoneTask["recurrence"];
  lastCompletedAt?: number | null;
  completedOccurrenceAt?: number | null;
  occurrenceAt?: number | null;
};

export function partitionTasksForBriefing<T extends BriefingTaskLike>(
  tasks: T[],
  today: string,
): {
  overdue: T[];
  todayOpen: T[];
  importantUndated: T[];
  otherOpen: T[];
  completedTodayCount: number;
} {
  const overdue: T[] = [];
  const todayOpen: T[] = [];
  const importantUndated: T[] = [];
  const otherOpen: T[] = [];
  let completedTodayCount = 0;

  for (const task of tasks) {
    const asPhone = task as unknown as PhoneTask;
    const due = scheduleDate(asPhone);
    const done = isOccurrenceCompleted(asPhone);
    if (done) {
      if (
        due === today ||
        (typeof task.lastCompletedAt === "number" &&
          zonedParts(task.lastCompletedAt, "Europe/Istanbul").date === today)
      ) {
        completedTodayCount += 1;
      }
      continue;
    }
    if (due && due < today) {
      overdue.push(task);
    } else if (due === today) {
      todayOpen.push(task);
    } else if (!due && task.priority === "important") {
      importantUndated.push(task);
    } else {
      otherOpen.push(task);
    }
  }

  const byTimeThenPriority = (a: T, b: T) => {
    const ta = a.dueTime ?? "99:99";
    const tb = b.dueTime ?? "99:99";
    if (ta !== tb) return ta.localeCompare(tb);
    return (b.priority === "important" ? 1 : 0) - (a.priority === "important" ? 1 : 0);
  };
  overdue.sort((a, b) => (scheduleDate(a as unknown as PhoneTask) ?? "").localeCompare(scheduleDate(b as unknown as PhoneTask) ?? ""));
  todayOpen.sort(byTimeThenPriority);

  return { overdue, todayOpen, importantUndated, otherOpen, completedTodayCount };
}

export function selectTodayStudyBlocks(
  blocks: StudyBlock[],
  today: string,
  attendanceMap: Record<string, { status: string } | undefined>,
) {
  return blocks
    .filter((b) => b.date === today)
    .map((b) => ({
      blockId: b.id,
      time: `${b.time}-${b.endTime}`,
      subject: b.label,
      topic: b.topic,
      status: attendanceMap[b.id]?.status ?? "pending",
    }));
}

export function selectUpcomingSubscriptions(
  subscriptions: Subscription[],
  nowMs: number,
  windowDays = 7,
) {
  const horizonMs = nowMs + windowDays * 86_400_000;
  return subscriptions
    .filter((s) => s.status === "active")
    .map((s) => {
      const occ = paymentOccurrence(s, nowMs - 1);
      return {
        name: s.name,
        amount: s.amount,
        currency: s.currency,
        nextPayment: occ?.date ?? s.nextPayment,
        paymentAt: occ?.at ?? null,
      };
    })
    .filter((s) => s.paymentAt !== null && s.paymentAt <= horizonMs)
    .sort((a, b) => (a.paymentAt ?? 0) - (b.paymentAt ?? 0))
    .map(({ name, amount, currency, nextPayment }) => ({
      name,
      amount,
      currency,
      nextPayment,
    }));
}

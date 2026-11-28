import { monthlyTotals, money, paymentLabel, paymentOccurrence, type Subscription } from "../shared/subscriptions";
import { studyBlocks, WEEKDAY_SHORT, type StudyBlock, type StudyProgram } from "../shared/studyPrograms";
import { MEDIA_STATUS_LABELS, MEDIA_TYPE_ICONS, MEDIA_TYPE_LABELS, type MediaItem } from "../shared/media";
import { buildMediaSections, seriesCountLabel } from "../shared/mediaGrouping";
import type { AttendanceEntry } from "../shared/studyAttendance";
import { relativeUseTime } from "./dashboardData";
import type { Task } from "./taskStore";
import type { Note } from "./notesStore";
import type { NavigationTarget } from "./navigation";
import type { IconName } from "./components/Icon";

function parseTimeMinutes(hhmm?: string | null): number | null {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

function formatCountdown(mins: number): string {
  const safe = Math.max(1, mins);
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h > 0 && m > 0) return `${h} sa ${m} dk`;
  if (h > 0) return `${h} sa`;
  return `${m} dk`;
}

export type OverviewNextCard = {
  eyebrow: string;
  badge: string;
  title: string;
  meta: string;
  tone: "live" | "accent" | "warn";
  icon: IconName;
  target: NavigationTarget;
};

export type OverviewRecentCard = {
  eyebrow: string;
  badge: string;
  title: string;
  meta: string;
  icon: IconName;
  target: NavigationTarget;
};

export function buildNextSessionCard(params: {
  now: Date;
  todayDateStr: string;
  todayStudyBlocks: StudyBlock[];
  allBlocks: StudyBlock[];
  studyPrograms: StudyProgram[];
  todayTasksForDate: Task[];
  daily: { task: Task; label: string }[];
  attendance: Record<string, AttendanceEntry>;
}): OverviewNextCard {
  const { now, todayDateStr, todayStudyBlocks, allBlocks, studyPrograms, todayTasksForDate, daily, attendance } = params;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const activeBlock = todayStudyBlocks.find(b => {
    if (attendance[b.id]?.status) return false;
    const start = parseTimeMinutes(b.time);
    const end = parseTimeMinutes(b.endTime);
    return start !== null && end !== null && start <= nowMinutes && end > nowMinutes;
  });
  if (activeBlock) {
    const end = parseTimeMinutes(activeBlock.endTime)!;
    return {
      eyebrow: "Şu an derstesin",
      badge: `${formatCountdown(end - nowMinutes)} kaldı`,
      title: `${activeBlock.label}${activeBlock.topic ? ` · ${activeBlock.topic}` : ""}`,
      meta: `${activeBlock.time} – ${activeBlock.endTime} · İşaretlemek için tıkla`,
      tone: "live",
      icon: "spark",
      target: { page: "tasks" },
    };
  }

  const upcomingToday: {
    startMins: number;
    eyebrow: string;
    title: string;
    meta: string;
    target: NavigationTarget;
  }[] = [];

  for (const b of todayStudyBlocks) {
    if (attendance[b.id]?.status) continue;
    const start = parseTimeMinutes(b.time);
    if (start !== null && start > nowMinutes) {
      upcomingToday.push({
        startMins: start,
        eyebrow: "Sıradaki ders",
        title: `${b.label}${b.topic ? ` · ${b.topic}` : ""}`,
        meta: `Bugün · ${b.time} – ${b.endTime}`,
        target: { page: "tasks" },
      });
    }
  }

  for (const t of todayTasksForDate) {
    const start = parseTimeMinutes(t.dueTime);
    if (start !== null && start > nowMinutes) {
      upcomingToday.push({
        startMins: start,
        eyebrow: "Sıradaki görev",
        title: t.text,
        meta: `Bugün · Saat ${t.dueTime}`,
        target: { page: "tasks", id: t.id },
      });
    }
  }

  upcomingToday.sort((a, b) => a.startMins - b.startMins);
  if (upcomingToday.length > 0) {
    const first = upcomingToday[0];
    return {
      eyebrow: first.eyebrow,
      badge: `${formatCountdown(first.startMins - nowMinutes)} sonra`,
      title: first.title,
      meta: first.meta,
      tone: "accent",
      icon: "check",
      target: first.target,
    };
  }

  const unmarkedEarlierBlock = todayStudyBlocks.find(b => !attendance[b.id]?.status);
  if (unmarkedEarlierBlock) {
    return {
      eyebrow: "Bekleyen ders kaydı",
      badge: `Bugün ${unmarkedEarlierBlock.time}`,
      title: `${unmarkedEarlierBlock.label}${unmarkedEarlierBlock.topic ? ` · ${unmarkedEarlierBlock.topic}` : ""}`,
      meta: "Çalışıldı (✓) veya çalışılmadı (✕) işaretle",
      tone: "warn",
      icon: "check",
      target: { page: "tasks" },
    };
  }

  if (daily.length > 0) {
    const firstTask = daily[0];
    const isOverdue = firstTask.label === "Zamanı geçti";
    return {
      eyebrow: isOverdue ? "Geciken görev" : firstTask.label === "Bugün" ? "Bugünkü görev" : "Yaklaşan görev",
      badge:
        firstTask.task.dueTime ||
        (firstTask.label.startsWith("Sıradaki · ")
          ? firstTask.label.slice(11)
          : firstTask.label === "Yarın"
            ? "Yarın"
            : "Bugün"),
      title: firstTask.task.text,
      meta: isOverdue ? "Tamamlanmayı bekliyor" : "Görev detayını aç",
      tone: isOverdue ? "warn" : "accent",
      icon: "check",
      target: { page: "tasks", id: firstTask.task.id },
    };
  }

  const nextWeekStudyBlocks = studyBlocks(studyPrograms, new Date(now.getTime() + 7 * 86400000));
  const futureBlocks = [...allBlocks, ...nextWeekStudyBlocks]
    .filter(b => b.date > todayDateStr && !attendance[b.id]?.status)
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));

  if (futureBlocks.length > 0) {
    const nextBlock = futureBlocks[0];
    const dayIdx = (new Date(nextBlock.date + "T12:00:00").getDay() + 6) % 7;
    return {
      eyebrow: "Sıradaki ders",
      badge: `${WEEKDAY_SHORT[dayIdx]} ${nextBlock.time}`,
      title: `${nextBlock.label}${nextBlock.topic ? ` · ${nextBlock.topic}` : ""}`,
      meta: `${nextBlock.time} – ${nextBlock.endTime} oturumu`,
      tone: "accent",
      icon: "grid",
      target: { page: "calendar" },
    };
  }

  return {
    eyebrow: "Sıradaki plan",
    badge: "Açık",
    title: "Bekleyen ders veya görev yok",
    meta: "+ Yeni görev eklemek için tıkla",
    tone: "accent",
    icon: "plus",
    target: { page: "tasks", intent: "new-task" },
  };
}

export function buildRecentContentCard(media: MediaItem[], notes: Note[], nowMs: number): OverviewRecentCard {
  const mediaSections = buildMediaSections(media, { groupSeries: true });
  const inProgressSection = mediaSections.find(s => s.status === "in_progress");
  const activeEntry = inProgressSection?.entries[0];

  if (activeEntry) {
    if (activeEntry.kind === "series") {
      const nextItem =
        activeEntry.items.find(i => i.status === "in_progress") ??
        activeEntry.items.find(i => i.status === "planned");
      return {
        eyebrow: `Devam Eden ${MEDIA_TYPE_LABELS[activeEntry.type]} Serisi`,
        badge: seriesCountLabel(activeEntry.items),
        title: `${MEDIA_TYPE_ICONS[activeEntry.type]} ${activeEntry.title}`,
        meta: nextItem ? `Sıradaki: ${nextItem.title}` : "Koleksiyonu açmak için tıkla",
        icon: "archive",
        target: { page: "media" },
      };
    }
    const item = activeEntry.item;
    const detailParts = [MEDIA_STATUS_LABELS[item.status]];
    if (item.progress?.trim()) detailParts.push(item.progress.trim());
    return {
      eyebrow: `Devam Ediyor · ${MEDIA_TYPE_LABELS[item.type]}`,
      badge: relativeUseTime(item.updatedAt, nowMs),
      title: `${MEDIA_TYPE_ICONS[item.type]} ${item.title}`,
      meta: detailParts.join(" · "),
      icon: "archive",
      target: { page: "media" },
    };
  }

  const latestNote = notes.slice().sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (latestNote) {
    const snippet = latestNote.content.replace(/\s+/g, " ").trim().slice(0, 68);
    return {
      eyebrow: "Son düzenlenen not",
      badge: relativeUseTime(latestNote.updatedAt, nowMs),
      title: latestNote.title.trim() || "Başlıksız not",
      meta: snippet || "Notu açmak için tıkla",
      icon: "note",
      target: { page: "notes", id: latestNote.id },
    };
  }

  const latestMedia = media.slice().sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (latestMedia) {
    const detailParts = [MEDIA_STATUS_LABELS[latestMedia.status]];
    if (latestMedia.rating) detailParts.push(`★ ${latestMedia.rating}/10`);
    return {
      eyebrow: `Koleksiyon · ${MEDIA_TYPE_LABELS[latestMedia.type]}`,
      badge: relativeUseTime(latestMedia.updatedAt, nowMs),
      title: `${MEDIA_TYPE_ICONS[latestMedia.type]} ${latestMedia.title}`,
      meta: detailParts.join(" · "),
      icon: "archive",
      target: { page: "media" },
    };
  }

  return {
    eyebrow: "Not & Koleksiyon",
    badge: "Yeni",
    title: "İlk notunu veya koleksiyonunu ekle",
    meta: "Notlar sekmesini açmak için tıkla",
    icon: "note",
    target: { page: "notes", intent: "new-note" },
  };
}

export function buildSubscriptionsSummary(entries: Subscription[]) {
  const activeSubs = entries.filter(s => s.status === "active");
  const upcomingSub = activeSubs
    .filter(s => paymentOccurrence(s))
    .sort((a, b) => paymentOccurrence(a)!.at - paymentOccurrence(b)!.at)[0];
  const subTotals = monthlyTotals(entries);
  const subMonthlyBadge = subTotals.length > 0
    ? `${subTotals.map(([currency, amount]) => money(amount, currency)).join(" + ")} / ay`
    : activeSubs.length > 0
      ? `${activeSubs.length} aktif`
      : "Aktif yok";
  const subCardTitle = upcomingSub
    ? `${upcomingSub.name} · ${paymentLabel(upcomingSub)}`
    : activeSubs[0]
      ? activeSubs.slice(0, 2).map(s => s.name).join(", ")
      : "Abonelik eklenmedi";
  const subCardMeta = activeSubs.length > 0
    ? `${activeSubs.length} aktif abonelik`
    : "Abonelikleri yönetmek için tıkla";
  return { subMonthlyBadge, subCardTitle, subCardMeta };
}

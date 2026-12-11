import { loadStudyPrograms } from "./studyProgramStore";
import { loadStudyReminders, pendingStudyReminders } from "./studyReminderStore";
import { loadPrayerConfig, pendingPrayerReminders } from "./prayerStore";
import { computeNextTaskReminder } from "../shared/taskReminders";
import { subscriptionReminder } from "../shared/subscriptions";
import { loadSubscriptions } from "./subscriptionStore";
import { loadNotificationPreferences } from "./notificationStore";
import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { loadTasks, reminderKey, saveTasks, taskDueAt, type Task } from "./taskStore";
const MAX_REMINDER_TEXT_CHARS = 160;
export function clampReminderText(value: string, maxChars = MAX_REMINDER_TEXT_CHARS): string {
  const trimmed = value.trim();
  if (maxChars <= 0) return "";
  const chars = Array.from(trimmed);
  if (chars.length <= maxChars) return trimmed;
  if (maxChars === 1) return chars[0] ?? "";
  return chars.slice(0, maxChars - 1).join("").trimEnd() + "…";
}
function clampReminderItems<T extends { text: string }>(items: T[]): T[] {
  return items.flatMap((item) => {
    const text = clampReminderText(item.text);
    return text ? [{ ...item, text }] : [];
  });
}
export function pendingReminders(tasks: Task[]) {
  const now = Date.now();
  return tasks.filter(t=>!t.completed&&t.reminder&&taskDueAt(t)!==null).flatMap(task=>{
    const deliveredRaw = Number(task.remindedFor?.split("|")[1]);
    const delivered = Number.isFinite(deliveredRaw) ? deliveredRaw : null;
    const computed = computeNextTaskReminder({ ...task, dueAt: taskDueAt(task) }, now, delivered);
    if (!computed) return [];
    if (task.remindedFor === task.id + "|" + computed.at) return [];
    if (computed.at < now - 15 * 60000) return [];
    const text = clampReminderText(computed.body);
    if (!text) return [];
    return [{ id: task.id, text, dueAt: computed.at }];
  });
}
export function useReminders(onError: (message: string) => void) {
  useEffect(() => {
    let studyDelivered: string[] = [];
    let active = true, running = false, dirty = false, paused = false; const cleanups: (() => void)[] = [];
    async function sync() {
      dirty = true; if (running || paused) return; running = true;
      try { while (dirty && active && !paused) {
        dirty = false; const loaded = loadTasks();
        const notif = loadNotificationPreferences();
        const studyItems = notif.desktopMaster && notif.desktopStudy ? clampReminderItems(pendingStudyReminders(loadStudyPrograms().entries, loadStudyReminders().entries, studyDelivered)) : [];
        const taskItems = notif.desktopMaster && notif.desktopTasks ? pendingReminders(loaded.entries) : [];
        const prayerItems = notif.desktopMaster && notif.desktopPrayers ? clampReminderItems(pendingPrayerReminders(loadPrayerConfig())) : [];
        const subItems = notif.desktopMaster && notif.desktopSubscriptions ? clampReminderItems(loadSubscriptions().entries.flatMap(s => { const next = subscriptionReminder(s); return next ? [{ id: "subscription:" + s.id, text: s.name + " ödeme hatırlatması", dueAt: next.at }] : []; })) : [];
        const allReminders = loaded.locked || !notif.desktopMaster ? [] : [...studyItems, ...taskItems, ...prayerItems, ...subItems];
        const delivered = await invoke<string[]>("sync_task_reminders", { reminders: allReminders });
        if (!active) return;
        const nextStudyDelivered = delivered.filter(k => k.startsWith("study:"));
        if (nextStudyDelivered.some(k => !studyDelivered.includes(k))) dirty = true;
        studyDelivered = nextStudyDelivered;
        if (paused) { dirty = true; continue; }
        if (loaded.locked) { onError("Görevler okunamadığı için hatırlatmalar yüklenemedi."); continue; }
        const latest = loadTasks();
        const updated = latest.entries.map((task) => { const key = delivered.filter(key=>key.startsWith(task.id+"|")).sort((a,b)=>Number(b.split("|")[1])-Number(a.split("|")[1]))[0] ?? reminderKey(task); return key && delivered.includes(key) && task.remindedFor !== key ? { ...task, remindedFor: key } : task; });
        if (updated.some((task, i) => task !== latest.entries[i]) && !saveTasks(updated, latest)) onError("Hatırlatma durumu yerel kayıtlara yazılamadı.");
      } } catch { if (active) onError("Windows hatırlatmaları yüklenemedi. Görev kayıtları korunuyor."); } finally { running = false; }
    }
    const refresh = () => { void sync(); }; window.addEventListener("ack-data-changed", refresh);
    window.addEventListener("ack-notification-preferences-changed", refresh);
    window.addEventListener("ack-prayer-config-changed", refresh);
    const restoreActive = (event: Event) => { paused = (event as CustomEvent).detail === true; if (!paused) refresh(); }; window.addEventListener("ack-restore-active", restoreActive);
    const subscriptions = [listen<{ id: string; key: string }>("ack-reminder-delivered", () => { if (active) refresh(); }), listen<string>("ack-reminder-error", () => { if (active) onError("Windows hatırlatması hazırlanamadı."); })];
    void Promise.all(subscriptions.map(async (promise) => { try { const cleanup = await promise; if (active) cleanups.push(cleanup); else cleanup(); } catch {} })).then(() => { if (active) refresh(); });
    return () => { active = false; window.removeEventListener("ack-data-changed", refresh); window.removeEventListener("ack-notification-preferences-changed", refresh); window.removeEventListener("ack-prayer-config-changed", refresh); window.removeEventListener("ack-restore-active", restoreActive); cleanups.forEach((cleanup) => cleanup()); };
  }, [onError]);
}

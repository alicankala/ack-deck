import { coerceLegacyMedia } from "./mediaStore";
import { TRASH_KEY, validTrashItem } from "./trashStore";
import { NOTE_ORDER_STORAGE_KEY } from "./noteOrderStore";
import { validNoteOrder } from "../shared/noteOrder";
import { emptyPhoneSync, PHONE_SYNC_KEY, RESTORE_REVIEW_KEY } from "./phoneSyncKeys";
import { validScratch } from "../shared/phone";
import { validStudyReminder } from "./studyReminderStore";
import { flushStorage } from "./unlimitedStorage";
import { validGeminiModels, type GeminiModels } from "../shared/geminiModels";
import { validStudyProgram } from "../shared/studyPrograms";
import { validPrayerLog } from "../shared/prayerTimes";
import { validMediaItem } from "../shared/media";
import { validAttendanceEntry } from "../shared/studyAttendance";
import { validPomodoroLog } from "../shared/pomodoroHistory";
import { hasCredentials, redactSecretsDeep } from "../shared/privacy";
import { validActivity,ACTIVITY_LIMIT } from "./activityStore";
import { validTemplate } from "./templateStore";
import { isProject } from "./projectStore";
import { validLinks } from "../shared/productivity";
import { validSubscription } from "../shared/subscriptions";
import { validNoteAttachments } from "./notesStore";
import { isRecentItem } from "./recentStore";
import { beginConversationRestore, recoverConversationRestore, flushConversationWrites, loadConversations, isConversation } from "./conversationStore";
import { invoke } from "@tauri-apps/api/core";
import { isTask } from "./taskStore";
import { isArchiveEntry } from "./archiveStore";
import { isFileEntry } from "./fileStore";
import { isSpeedResult } from "./speedTestStore";
import { DEFAULT_PREFERENCES, PC_REFRESH_INTERVALS, validStartPageInput } from "./preferences";
import { isDisplayScale } from "./displayScaleStore";
import { DEFAULT_NOTIFICATION_PREFERENCES, validNotificationPreferences } from "../shared/notificationPreferences";
import type { DesktopPreferences } from "./desktopClient";
import { isWorkspace, isShortcutData } from "./workHubStore";
import { isUsage } from "./usageStore";
export type BackupDesktop = DesktopPreferences & { autoStart: boolean };
export const BACKUP_KEYS = { tasks: "ack-deck.tasks.v1", projects: "ack-deck.projects.v1", notes: "ack-deck.notes.v1", files: "ack-deck.files.v1", speedTest: "ack-deck.speed-test.v1", archive: "ack-deck.archive.v1", preferences: "ack-deck.preferences.v1", aiModel: "ack-deck.ai-model.v1" } as const;
export const HUB_BACKUP_KEYS = {
  noteOrder: NOTE_ORDER_STORAGE_KEY,
  trash: TRASH_KEY,
  recoveryRows: "ack-deck.backup-recovery.v1",
  studyReminders: "ack-deck.study-reminders.v1",
  studyPrograms: "ack-deck.study-programs.v1",
  prayerLogs: "ack-deck.prayer-logs.v1",
  scratches: "ack-deck.scratches.v1",
  mediaItems: "ack-deck.media-entries.v1",
  studyAttendance: "ack-deck.study-attendance.v1",
  activity: "ack-deck.activity.v1",
  templates: "ack-deck.templates.v1",
  subscriptions: "ack-deck.subscriptions.v1",
  workspaces: "ack-deck.workspaces.v1",
  shortcuts: "ack-deck.shortcuts.v1",
  usage: "ack-deck.usage.v1",
  hiddenLegacy: "ack-deck.shortcuts-legacy-hidden.v1",
  recent: "ack-deck.recent-items.v1",
  prayerConfig: "ack-deck.prayer-config.v1",
  notificationPreferences: "ack-deck.notification-preferences.v1",
  displayScale: "ack-deck.display-scale.v1",
  weatherCity: "ack-deck.weather-city.v1",
  pomodoro: "ack-deck.pomodoro.v1",
  pomodoroLogs: "ack-deck.pomodoro-logs.v1",
} as const;
const JOURNAL_KEY = "ack-deck.restore-journal.v1";
export type Backup = {
  formatVersion: 1 | 2;
  appVersion: string;
  createdAt: string;
  data: Record<keyof typeof BACKUP_KEYS, unknown> &
    Partial<Record<keyof typeof HUB_BACKUP_KEYS, unknown>> & {
      desktop: BackupDesktop;
      conversations?: import("./conversationStore").Conversation[];
      paletteShortcut?: string | null;
      paletteRegistered?: boolean;
      geminiModels?: GeminiModels;
      pomodoroHistory?: unknown;
    };
};
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const fields = (value: unknown, allowed: string[]) => object(value) && Object.keys(value).every((key) => allowed.includes(key));
const dateNumber = (value: unknown) => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 8.64e15;
const validWeatherCity = (value: unknown): value is string => typeof value === "string" && !!value.trim() && [...value.trim()].length <= 80 && !/[\u0000-\u001f\u007f]/.test(value);
function validPrayerConfig(value: unknown): boolean {
  if (!fields(value, ["city", "latitude", "longitude", "notifyAtTime", "notifyBeforeMinutes", "updatedAt"]) || !object(value)) return false;
  return (
    validWeatherCity(value.city) &&
    typeof value.latitude === "number" && Number.isFinite(value.latitude) && value.latitude >= -90 && value.latitude <= 90 &&
    typeof value.longitude === "number" && Number.isFinite(value.longitude) && value.longitude >= -180 && value.longitude <= 180 &&
    (value.notifyAtTime === undefined || typeof value.notifyAtTime === "boolean") &&
    (value.notifyBeforeMinutes === undefined || (typeof value.notifyBeforeMinutes === "number" && Number.isFinite(value.notifyBeforeMinutes) && value.notifyBeforeMinutes >= 0 && value.notifyBeforeMinutes <= 180)) &&
    (value.updatedAt === undefined || (typeof value.updatedAt === "number" && Number.isFinite(value.updatedAt)))
  );
}
function validDisplayScale(value: unknown): boolean {
  if (!fields(value, ["defaultScale", "monitors"]) || !object(value)) return false;
  if (!isDisplayScale(value.defaultScale) || !object(value.monitors)) return false;
  const entries = Object.entries(value.monitors);
  return entries.length <= 100 && entries.every(([key, scale]) =>
    (key.startsWith("name:") || key.startsWith("geometry:")) &&
    key !== "name:" && key !== "geometry:" &&
    key.length <= 512 &&
    !/[\u0000-\u001f\u007f]/.test(key) &&
    isDisplayScale(scale),
  );
}
function validPomodoroTarget(value: unknown): boolean {
  if (!fields(value, ["kind", "id", "label", "durationMinutes"]) || !object(value)) return false;
  return (
    ["study", "task"].includes(value.kind as string) &&
    typeof value.id === "string" && value.id.length > 0 && value.id.length <= 300 &&
    typeof value.label === "string" && value.label.length > 0 && value.label.length <= 500 &&
    (value.durationMinutes === undefined || (typeof value.durationMinutes === "number" && Number.isFinite(value.durationMinutes) && value.durationMinutes >= 0 && value.durationMinutes <= 1440))
  );
}
function validPomodoroState(value: unknown): boolean {
  if (!fields(value, ["mode", "timeLeft", "totalSeconds", "completedSessions", "completedFocusMinutes", "sessionDate", "autoStartBreaks", "isRunning", "endTimeMs", "target", "targetRemainingSeconds", "pendingConfirm", "manualFreeFocus"]) || !object(value)) return false;
  return (
    ["pomodoro", "shortBreak", "longBreak"].includes(value.mode as string) &&
    typeof value.timeLeft === "number" && Number.isFinite(value.timeLeft) && value.timeLeft >= 0 && value.timeLeft <= 86400 &&
    (value.totalSeconds === undefined || (typeof value.totalSeconds === "number" && Number.isFinite(value.totalSeconds) && value.totalSeconds >= 0 && value.totalSeconds <= 86400)) &&
    typeof value.completedSessions === "number" && Number.isSafeInteger(value.completedSessions) && value.completedSessions >= 0 && value.completedSessions <= 1000000 &&
    (value.completedFocusMinutes === undefined || (typeof value.completedFocusMinutes === "number" && Number.isFinite(value.completedFocusMinutes) && value.completedFocusMinutes >= 0 && value.completedFocusMinutes <= 10000000)) &&
    (value.sessionDate === undefined || (typeof value.sessionDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.sessionDate))) &&
    typeof value.autoStartBreaks === "boolean" &&
    typeof value.isRunning === "boolean" &&
    (value.endTimeMs === null || value.endTimeMs === undefined || (dateNumber(value.endTimeMs) && (value.endTimeMs as number) >= 0)) &&
    (value.target === undefined || value.target === null || validPomodoroTarget(value.target)) &&
    (value.targetRemainingSeconds === undefined || value.targetRemainingSeconds === null || (typeof value.targetRemainingSeconds === "number" && Number.isFinite(value.targetRemainingSeconds) && value.targetRemainingSeconds >= 0 && value.targetRemainingSeconds <= 86400)) &&
    (value.pendingConfirm === undefined || value.pendingConfirm === null || validPomodoroTarget(value.pendingConfirm)) &&
    (value.manualFreeFocus === undefined || typeof value.manualFreeFocus === "boolean")
  );
}
function array(value: unknown, validator: (value: unknown) => boolean): boolean { return Array.isArray(value) && value.length <= 100000 && value.every(validator) && new Set(value.map((item) => item.id)).size === value.length; }
function validDesktop(value: unknown): value is BackupDesktop { return fields(value, ["closeToTray", "startInTray", "autoStart"]) && object(value) && [value.closeToTray, value.startInTray, value.autoStart].every((entry) => typeof entry === "boolean"); }
// Only local exports may isolate unreadable rows. Imported live records stay strictly validated.
const rowChecks: Record<string, (item: unknown) => boolean> = {
  tasks: (item) => isTask(item) && fields(item, ["id", "text", "completed", "dueDate", "dueTime", "priority", "reminder", "remindedFor", "recurrence", "dueAt", "occurrenceAt", "lastCompletedAt", "snoozedUntil", "timezone", "checklist", "projectId", "workspaceId", "sourceInboxId", "reminderLeadMinutes", "reminderDaily", "reminderTime"]),
  projects: (item) => isProject(item) && fields(item, ["id", "name", "description", "folderPath", "nextStep", "workspaceId", "inboxIds", "shortcutIds", "fileIds"]) && object(item) && typeof item.id === "string" && !!item.id && [item.name, item.description, item.folderPath].every((value) => typeof value === "string"),
  files: (item) => isFileEntry(item) && fields(item, ["id", "name", "path", "fileName", "kind", "extension", "sizeBytes", "modifiedAt"]),
  archive: (item) => isArchiveEntry(item) && fields(item, ["id", "title", "category", "description", "date", "tags", "file", "createdAt", "updatedAt", "attachments", "sourceInboxId"]) && object(item) && (item.file === null || fields(item.file, ["path", "fileName"])),
  mediaItems: validMediaItem,
  subscriptions: validSubscription,
  studyPrograms: validStudyProgram,
  prayerLogs: validPrayerLog,
  trash: validTrashItem,
};

function isolateUnreadableRows(data: Record<string, unknown>) {
  const recovery: unknown[] = Array.isArray(data.recoveryRows) ? [...data.recoveryRows] : [];
  if (data.recoveryRows !== undefined && !Array.isArray(data.recoveryRows)) throw new Error("Kurtarma verisi okunamadı.");
  for (const [source, check] of Object.entries(rowChecks)) {
    const rows = data[source];
    if (!Array.isArray(rows)) continue;
    const ids = new Set<string>();
    const valid: unknown[] = [];
    for (const original of rows) {
      const row = source === "mediaItems" ? coerceLegacyMedia(original) : original;
      if (object(row) && typeof row.id === "string" && !ids.has(row.id) && check(row)) {
        ids.add(row.id);
        valid.push(row);
      } else {
        recovery.push({ source, record: original });
      }
    }
    data[source] = valid;
  }
  if (recovery.length) data.recoveryRows = recovery;
}

function validData(data: unknown): boolean {
  if (!fields(data, [...Object.keys(BACKUP_KEYS), ...Object.keys(HUB_BACKUP_KEYS), "desktop", "conversations", "paletteShortcut", "paletteRegistered", "geminiModels", "pomodoroHistory"]) || !object(data) || ![...Object.keys(BACKUP_KEYS), "desktop"].every(key => key in data)) return false;
  if (data.noteOrder !== undefined && data.noteOrder !== null && !validNoteOrder(data.noteOrder)) return false;
  if (data.trash !== undefined && !array(data.trash, validTrashItem)) return false;
  if (data.recoveryRows !== undefined && (!Array.isArray(data.recoveryRows) || !data.recoveryRows.every(row =>
    fields(row, ["source", "record"]) && object(row) && typeof row.source === "string" &&
    Object.prototype.hasOwnProperty.call(rowChecks, row.source) && "record" in row))) return false;
  if (data.geminiModels !== undefined && !validGeminiModels(data.geminiModels)) return false;
  if (data.conversations !== undefined && !array(data.conversations, isConversation) || data.paletteShortcut !== undefined && data.paletteShortcut !== null && (typeof data.paletteShortcut !== "string" || data.paletteShortcut.length > 80 || !/^(?=.*(?:Ctrl|Control|Alt)\+)[a-z0-9+]+$/i.test(data.paletteShortcut)) || (data.paletteRegistered !== undefined && typeof data.paletteRegistered !== "boolean") || data.recent !== undefined && (!Array.isArray(data.recent) || data.recent.length > 20 || !data.recent.every(isRecentItem))) return false;
  if(data.activity!==undefined&&(!array(data.activity,validActivity)||(data.activity as unknown[]).length>ACTIVITY_LIMIT)||data.templates!==undefined&&(!array(data.templates,validTemplate)||(data.templates as unknown[]).length>100))return false;
  if(data.studyReminders!==undefined&&!array(data.studyReminders,validStudyReminder))return false;
  if(data.studyPrograms!==undefined&&(!array(data.studyPrograms,validStudyProgram)||(data.studyPrograms as unknown[]).length>100))return false;
  if(data.prayerLogs!==undefined&&(!array(data.prayerLogs,validPrayerLog)||(data.prayerLogs as unknown[]).length>50000))return false;
  if(data.scratches !== undefined && !array(data.scratches, validScratch)) return false;
  if(data.mediaItems!==undefined&&(!array(data.mediaItems,validMediaItem)||(data.mediaItems as unknown[]).length>10000))return false;
  if(data.studyAttendance!==undefined&&(!object(data.studyAttendance)||Object.entries(data.studyAttendance).length>100000||!Object.entries(data.studyAttendance).every(([k,v])=>/^[a-zA-Z0-9_.:-]{1,300}$/.test(k)&&validAttendanceEntry(v))))return false;
  if(data.subscriptions!==undefined&&!array(data.subscriptions,validSubscription))return false;
  if (data.workspaces !== undefined && !array(data.workspaces, isWorkspace) || data.shortcuts !== undefined && !isShortcutData(data.shortcuts) || data.usage !== undefined && (!Array.isArray(data.usage) || data.usage.length > 500 || !data.usage.every(isUsage)) || data.hiddenLegacy !== undefined && (!Array.isArray(data.hiddenLegacy) || !data.hiddenLegacy.every(v => typeof v === "string" && v.length <= 512))) return false;
  if (data.prayerConfig !== undefined && !validPrayerConfig(data.prayerConfig)) return false;
  if (data.notificationPreferences !== undefined && (!fields(data.notificationPreferences, Object.keys(DEFAULT_NOTIFICATION_PREFERENCES)) || !validNotificationPreferences(data.notificationPreferences))) return false;
  if (data.displayScale !== undefined && !validDisplayScale(data.displayScale)) return false;
  if (data.weatherCity !== undefined && !validWeatherCity(data.weatherCity)) return false;
  if (data.pomodoro !== undefined && !validPomodoroState(data.pomodoro)) return false;
  if (data.pomodoroLogs !== undefined && (!array(data.pomodoroLogs, validPomodoroLog) || (data.pomodoroLogs as unknown[]).length > 50000)) return false;
  return array(data.tasks, rowChecks.tasks) &&
    array(data.projects, rowChecks.projects) &&
    array(data.notes, (item) => fields(item, ["id", "title", "content", "updatedAt", "attachments", "projectId", "workspaceId", "sourceInboxId"]) && object(item) && typeof item.id === "string" && !!item.id && typeof item.title === "string" && typeof item.content === "string" && validLinks(item) && dateNumber(item.updatedAt) && (item.attachments === undefined || validNoteAttachments(item.attachments))) &&
    array(data.files, rowChecks.files) &&
    array(data.archive, rowChecks.archive) &&
    (data.speedTest === null || (isSpeedResult(data.speedTest) && fields(data.speedTest, ["downloadMbps", "uploadMbps", "latencyMs", "jitterMs", "testedAt"]))) &&
    fields(data.preferences, ["startPage", "pcRefreshMs", "theme"]) && object(data.preferences) && validStartPageInput(data.preferences.startPage) && (PC_REFRESH_INTERVALS as readonly number[]).includes(data.preferences.pcRefreshMs as number) && (data.preferences.theme === undefined || ["dark", "light"].includes(data.preferences.theme as string)) &&
    ["fast", "powerful"].includes(data.aiModel as string) && validDesktop(data.desktop);
}
export function parseBackup(text: string): Backup {
  if (typeof text !== "string" || new TextEncoder().encode(text).byteLength > 100 * 1024 * 1024 || hasCredentials(text)) throw new Error("Yedek çok büyük veya gizli anahtar içeriyor.");
  let value: unknown; try { value = JSON.parse(text); } catch { throw new Error("Yedek dosyası geçerli JSON değil."); }
  if (!fields(value, ["formatVersion", "appVersion", "createdAt", "data"]) || !object(value) || ![1, 2].includes(value.formatVersion as number) || typeof value.appVersion !== "string" || typeof value.createdAt !== "string" || !Number.isFinite(Date.parse(value.createdAt)) || !validData(value.data)) throw new Error("Yedek biçimi veya kayıtları geçersiz. Mevcut veriler değiştirilmedi.");
  return value as Backup;
}
export function createBackup(desktop: BackupDesktop, appVersion: string, storage: Store = window.localStorage): Backup {
  const data: Record<string, unknown> = { desktop };
  for (const [name, key] of Object.entries(BACKUP_KEYS)) {
    const raw = storage.getItem(key) ?? (name === "tasks" ? storage.getItem("kontrol-merkezi.tasks.v1") : null);
    if (name === "aiModel") data[name] = raw ?? "fast";
    else data[name] = raw === null ? (name === "preferences" ? DEFAULT_PREFERENCES : name === "speedTest" ? null : []) : JSON.parse(raw);
  }
  for (const [name, key] of Object.entries(HUB_BACKUP_KEYS)) { const raw = storage.getItem(key); if (raw !== null) data[name] = JSON.parse(raw); }
  // An empty collection in a new snapshot must replace newer rows on restore.
  // Older backups without these fields still leave the corresponding stores alone.
  for (const name of ["studyReminders", "studyPrograms", "prayerLogs", "scratches", "mediaItems",
    "activity", "templates", "subscriptions", "pomodoroLogs", "trash"]) {
    if (!(name in data)) data[name] = [];
  }
  if (!("studyAttendance" in data)) data.studyAttendance = {};
  if (!("noteOrder" in data)) data.noteOrder = null;
  isolateUnreadableRows(data);
  // Credentials typed into notes/chats are masked instead of failing the entire backup.
  return parseBackup(JSON.stringify(redactSecretsDeep({ formatVersion: 1, appVersion, createdAt: new Date().toISOString(), data })));
}
function signalRestored(outcome: "success" | "rollback") { if (typeof Event !== "undefined") { window.dispatchEvent?.(new Event("ack-data-changed")); window.dispatchEvent?.(typeof CustomEvent !== "undefined" ? new CustomEvent("ack-data-restored", { detail: outcome }) : new Event("ack-data-restored")); } }
function signalRestoreActive(active: boolean) { if (typeof CustomEvent !== "undefined") window.dispatchEvent?.(new CustomEvent("ack-restore-active", { detail: active })); }
type Journal = { formatVersion: 1; snapshot: Record<string, string | null>; desktop: BackupDesktop; conversations?: boolean; paletteShortcut?: string | null; paletteRegistered?: boolean; geminiModels?: GeminiModels };
function parseJournal(raw: string): Journal {
  const value = JSON.parse(raw), keys = Object.values(BACKUP_KEYS), allowed: string[] = [PHONE_SYNC_KEY, RESTORE_REVIEW_KEY, ...keys, ...Object.values(HUB_BACKUP_KEYS)];
  if (!fields(value, ["formatVersion", "snapshot", "desktop", "conversations", "paletteShortcut", "paletteRegistered", "geminiModels"]) || (value.geminiModels !== undefined && !validGeminiModels(value.geminiModels)) || value.formatVersion !== 1 || !object(value.snapshot) || !keys.every((key) => key in value.snapshot) || !Object.entries(value.snapshot).every(([key, v]) => allowed.includes(key) && (v === null || typeof v === "string")) || !validDesktop(value.desktop) || (value.paletteRegistered !== undefined && typeof value.paletteRegistered !== "boolean") || (value.conversations !== undefined && typeof value.conversations !== "boolean") || (value.paletteShortcut !== undefined && value.paletteShortcut !== null && (typeof value.paletteShortcut !== "string" || value.paletteShortcut.length > 80))) throw new Error("Geri yükleme kurtarma kaydı okunamadı.");
  return value;
}
async function finishJournal(storage: Store) {
  const raw = storage.getItem(JOURNAL_KEY);
  if (raw === null) throw new Error("Kurtarma kaydı bulunamadı.");
  await flushStorage(storage);
  storage.removeItem(JOURNAL_KEY);
  try {
    await flushStorage(storage);
    if (storage.getItem(JOURNAL_KEY) !== null) throw new Error("Kurtarma kaydı kapatılamadı.");
  } catch (error) {
    if (storage.getItem(JOURNAL_KEY) === null) storage.setItem(JOURNAL_KEY, raw);
    throw error;
  }
}
async function rollback(journal: Journal, storage: Store, native: typeof invoke) {
  if (journal.geminiModels) await native("save_gemini_models", { settings: journal.geminiModels });
  if (journal.conversations) await recoverConversationRestore(true);
  await native("save_desktop_preferences", { preferences: { closeToTray: journal.desktop.closeToTray, startInTray: journal.desktop.startInTray }, autoStart: journal.desktop.autoStart });
  for (const key of Object.keys(journal.snapshot)) storage.removeItem(key);
  for (const [key, value] of Object.entries(journal.snapshot)) if (value !== null) storage.setItem(key, value);
  await finishJournal(storage);
  signalRestored("rollback");
}
export async function recoverPendingRestore(storage: Store = window.localStorage, native: typeof invoke = invoke): Promise<void> {
  const raw = storage.getItem(JOURNAL_KEY); if (raw !== null) await rollback(parseJournal(raw), storage, native);
  else if (typeof indexedDB !== "undefined") await recoverConversationRestore(false);
}
let restoring = false;
export function restoreInProgress() { return restoring; }
export async function restoreBackup(input: Backup, confirmed: boolean, previousDesktop: BackupDesktop, storage: Store = window.localStorage, native: typeof invoke = invoke): Promise<void> {
  if (restoring) throw new Error("Geri yükleme zaten sürüyor.");
  restoring = true;
  try { await applyBackup(input, confirmed, previousDesktop, storage, native); }
  finally { restoring = false; }
}
async function applyBackup(input: Backup, confirmed: boolean, previousDesktop: BackupDesktop, storage: Store, native: typeof invoke) {
  if (confirmed !== true) throw new Error("Geri yükleme için açık onay gerekli.");
  const backup = parseBackup(JSON.stringify(input));
  if (!validDesktop(previousDesktop) || storage.getItem(JOURNAL_KEY) !== null) throw new Error("Önce bekleyen geri yükleme kurtarılmalı.");
  if (backup.data.conversations) await recoverConversationRestore(false);
  const restoredKeys = [PHONE_SYNC_KEY, RESTORE_REVIEW_KEY, ...Object.values(BACKUP_KEYS), ...Object.entries(HUB_BACKUP_KEYS).filter(([name]) => name in backup.data).map(([, key]) => key)];
  const models = backup.data.geminiModels ? await native<GeminiModels>("get_gemini_models") : undefined;
  if (models !== undefined && !validGeminiModels(models)) throw new Error("Model kurtarma bilgisi alınamadı. Mevcut veriler değişmedi.");
  const journal: Journal = { formatVersion: 1, ...(models ? { geminiModels: models } : {}), snapshot: Object.fromEntries(restoredKeys.map((key) => [key, storage.getItem(key)])), desktop: previousDesktop, ...(backup.data.conversations ? { conversations: true } : {}) };
  signalRestoreActive(true);
  try {
    const raw = JSON.stringify(journal);
    storage.setItem(JOURNAL_KEY, raw);
    await flushStorage(storage);
    if (storage.getItem(JOURNAL_KEY) !== raw) throw new Error();
  } catch {
    if (storage.getItem(JOURNAL_KEY) === null) signalRestoreActive(false);
    else window.dispatchEvent?.(new Event("ack-restore-blocked"));
    throw new Error("Kurtarma kaydı doğrulanamadı. Geri yükleme başlatılmadı. Uygulamayı yeniden açın.");
  }
  let safeToUnlock = false;
  try {
    if (backup.data.geminiModels) await native("save_gemini_models", { settings: backup.data.geminiModels });
    if (backup.data.conversations) await beginConversationRestore(backup.data.conversations);
    await native("sync_task_reminders", { reminders: [] });
    await native("save_desktop_preferences", { preferences: { closeToTray: backup.data.desktop.closeToTray, startInTray: backup.data.desktop.startInTray }, autoStart: backup.data.desktop.autoStart });
    for (const [name, key] of Object.entries(BACKUP_KEYS)) storage.setItem(key, name === "aiModel" ? backup.data.aiModel as string : JSON.stringify(backup.data[name as keyof typeof BACKUP_KEYS]));
    for (const [name, key] of Object.entries(HUB_BACKUP_KEYS)) if (name in backup.data) storage.setItem(key, JSON.stringify(backup.data[name as keyof typeof HUB_BACKUP_KEYS]));
    // Commit the pause and a fresh download cursor before releasing the recovery journal.
    storage.setItem(RESTORE_REVIEW_KEY, "true");
    storage.setItem(PHONE_SYNC_KEY, JSON.stringify({
      ...emptyPhoneSync(), restorePull: true,
    }));
    await finishJournal(storage);
    safeToUnlock = true;
    if (backup.data.conversations) await recoverConversationRestore(false).catch(() => {});
    signalRestored("success");
  } catch {
    try { await rollback(journal, storage, native); safeToUnlock = true; } catch { throw new Error("Geri yükleme kurtarılamadı. Kurtarma kaydı korunuyor; uygulamayı yeniden açın."); }
    throw new Error("Geri yükleme tamamlanamadı. Önceki veriler geri getirildi.");
  } finally { if (safeToUnlock) signalRestoreActive(false); else if (typeof Event !== "undefined") window.dispatchEvent?.(new Event("ack-restore-blocked")); }
}

export async function createFullBackup(desktop: BackupDesktop, appVersion: string): Promise<Backup> { await flushConversationWrites(); const backup = createBackup(desktop, appVersion); backup.formatVersion = 2; backup.data.conversations = await loadConversations(); backup.data.geminiModels = await invoke<GeminiModels>("get_gemini_models"); return parseBackup(JSON.stringify(redactSecretsDeep(backup))); }

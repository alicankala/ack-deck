import { validStudyProgram, type StudyProgram } from "./studyPrograms";
import { validPrayerLog, type PrayerLogDay } from "./prayerTimes";
import { validMediaItem, type MediaItem } from "./media";
import { validStudyAttendanceDay, type StudyAttendanceDay } from "./studyAttendance";
import { validPomodoroLog, type PomodoroLogDay } from "./pomodoroHistory";
import { validLinks, validChecklist, validAttachments, type AttachmentReference, type ChecklistItem, type RecordLinks } from "./productivity";
import { validRecurrence, type Recurrence } from "./recurrence";
import { validSubscription, type Subscription } from "./subscriptions";
export const MAX_ATTACHMENT = 10 * 1024 * 1024;
export type Scratch = {
  id: string;
  text: string;
  updatedAt: number;
  sender?: "desktop" | "mobile";
  createdAt?: number;
  photo?: true;
};
export function validScratch(v: unknown): v is Scratch {
  return object(v) && Object.keys(v).every(k => ["id", "text", "updatedAt", "sender", "createdAt", "photo"].includes(k))
    && id(v.id) && timestamp(v.updatedAt) && text(v.text, 500, v.photo !== true)
    && (v.createdAt === undefined || timestamp(v.createdAt))
    && (v.sender === undefined || v.sender === "mobile" || v.sender === "desktop")
    && (v.photo === undefined || (v.photo === true && v.id !== "." && v.id !== ".."));
}
export type Kind = "scratches" | "tasks" | "notes" | "subscriptions" | "projects" | "studyPrograms" | "prayerLogs" | "mediaItems" | "studyAttendance" | "pomodoroLogs";
export type PhoneTask = RecordLinks & { checklist?:ChecklistItem[]; reminderLeadMinutes?:number; reminderDaily?:boolean; reminderTime?:string | null; text: string; completed: boolean; dueDate: string | null; dueTime: string | null; reminder: boolean; dueAt: number | null; timezone: string; recurrence?: Recurrence | null; occurrenceAt?: number | null; lastCompletedAt?: number | null; snoozedUntil?: number | null };
export type PhoneNote = RecordLinks & { attachments?:AttachmentReference[]; title: string; content: string; updatedAt: number };
export type PhoneProject = {name:string;description:string;nextStep:string;workspaceId:string|null;inboxIds:string[]};
export function validProject(v:unknown):v is PhoneProject{return object(v)&&exact(v,["name","description","nextStep","workspaceId","inboxIds"])&&text(v.name,160,true)&&text(v.description,2000)&&text(v.nextStep,500)&&(v.workspaceId===null||id(v.workspaceId))&&Array.isArray(v.inboxIds)&&v.inboxIds.length<=200&&v.inboxIds.every(id)&&new Set(v.inboxIds).size===v.inboxIds.length&&![v.name,v.description,nextStepCheck(v.nextStep)].some(s=>/[A-Za-z]:[\\/]|\\\\/.test(String(s)));}
const nextStepCheck = (s: unknown) => s;
export type RecordData = Scratch | PhoneTask | PhoneNote | Subscription | PhoneProject | StudyProgram | PrayerLogDay | MediaItem | StudyAttendanceDay | PomodoroLogDay;
export type CloudRecord = { kind: Kind; id: string; version: number; data: RecordData | null; deleted: boolean; updatedAt: number };
export type Mutation = { mutationId: string; kind: Kind; id: string; baseVersion: number; data: RecordData | null; deleted: boolean };
export const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
export const exact = (value: Record<string, unknown>, fields: string[]) => Object.keys(value).every(key => fields.includes(key)) && fields.every(key => key in value);
export const id = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9_.-]{1,128}$/.test(value);
export const text = (value: unknown, max: number, required = false): value is string => typeof value === "string" && value.length <= max && (!required || !!value.trim()) && !/AIza[\w-]{30,}/.test(value);
export const timestamp = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15;
export function validTask(value: unknown): value is PhoneTask {
  // Legacy "priority" field is ignored for backward compatibility with older synced tasks and backups.
  if (!object(value) || !exact(Object.fromEntries(Object.entries(value).filter(([key])=>!["priority","recurrence","occurrenceAt","lastCompletedAt","snoozedUntil","checklist","projectId","workspaceId","sourceInboxId","reminderLeadMinutes","reminderDaily","reminderTime"].includes(key))), ["text", "completed", "dueDate", "dueTime", "reminder", "dueAt", "timezone"])) return false;
  if (!validLinks(value) || value.checklist!==undefined&&!validChecklist(value.checklist) || value.reminderLeadMinutes!==undefined&&(!Number.isInteger(value.reminderLeadMinutes)||Number(value.reminderLeadMinutes)<0||Number(value.reminderLeadMinutes)>10080))return false;
  if (value.reminderDaily!==undefined&&typeof value.reminderDaily!=="boolean") return false;
  if (value.reminderTime!==undefined&&value.reminderTime!==null&&(typeof value.reminderTime!=="string"||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value.reminderTime))) return false;
  if (!text(value.text, 2000, true) || typeof value.completed !== "boolean" || (value.priority !== undefined && !["normal", "important"].includes(String(value.priority))) || typeof value.reminder !== "boolean" || !text(value.timezone, 100, true)) return false;
  try { new Intl.DateTimeFormat("tr", { timeZone: value.timezone }); } catch { return false; }
  if (value.dueDate !== null) {
    if (typeof value.dueDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.dueDate)) return false;
    const parsed = new Date(value.dueDate + "T00:00:00Z");
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== value.dueDate) return false;
  }
  if (value.dueTime !== null && (typeof value.dueTime !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value.dueTime))) return false;
  if(value.recurrence != null && (!validRecurrence(value.recurrence) || !value.dueDate || !value.dueTime))return false;
  if([value.occurrenceAt,value.lastCompletedAt,value.snoozedUntil].some(v=>v!=null&&!timestamp(v)))return false;
  return (value.dueAt === null || timestamp(value.dueAt)) && (!value.reminder || (!!value.dueDate && !!value.dueTime && timestamp(value.dueAt)));
}
export const NOTE_CONTENT_LIMIT = 30000;
export function validNote(value: unknown): value is PhoneNote { return object(value) && validLinks(value) && (value.attachments===undefined||validAttachments(value.attachments)) && exact(Object.fromEntries(Object.entries(value).filter(([key])=>!["projectId","workspaceId","sourceInboxId","attachments"].includes(key))), ["title", "content", "updatedAt"]) && text(value.title, 200, true) && text(value.content, NOTE_CONTENT_LIMIT) && timestamp(value.updatedAt); }
export const RECORD_VALIDATORS: Record<Kind, (data: unknown, recordId: string) => boolean> = {
  scratches: (data, recordId) => validScratch(data) && data.id === recordId,
  tasks: (data) => validTask(data),
  notes: (data) => validNote(data),
  subscriptions: (data) => validSubscription(data),
  projects: (data) => validProject(data),
  studyPrograms: (data) => validStudyProgram(data),
  prayerLogs: (data) => validPrayerLog(data),
  mediaItems: (data) => validMediaItem(data),
  studyAttendance: (data) => validStudyAttendanceDay(data),
  pomodoroLogs: (data) => validPomodoroLog(data),
};
export const RECORD_KINDS = Object.keys(RECORD_VALIDATORS) as Kind[];
function isValidKind(kind: unknown): kind is Kind {
  return typeof kind === "string" && Object.prototype.hasOwnProperty.call(RECORD_VALIDATORS, kind);
}
export function validMutation(value: unknown): value is Mutation {
  return object(value) && exact(value, ["mutationId", "kind", "id", "baseVersion", "data", "deleted"]) && id(value.mutationId) && id(value.id) && isValidKind(value.kind) && timestamp(value.baseVersion) && typeof value.deleted === "boolean" && (value.deleted ? value.data === null : RECORD_VALIDATORS[value.kind](value.data, value.id));
}
export function validCloudRecord(value: unknown): value is CloudRecord {
  return object(value) && exact(value, ["kind", "id", "version", "data", "deleted", "updatedAt"]) && isValidKind(value.kind) && id(value.id) && timestamp(value.version) && value.version > 0 && timestamp(value.updatedAt) && typeof value.deleted === "boolean" && (value.deleted ? value.data === null : RECORD_VALIDATORS[value.kind](value.data, value.id));
}
export const attachmentMimes = new Set(["image/png", "image/jpeg", "image/webp", "image/heic", "application/pdf", "audio/mp4", "audio/mpeg", "audio/ogg", "audio/webm", "audio/wav", "text/plain"]);

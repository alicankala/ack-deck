import { loadTasks, saveTasks, isTask, type Task } from "./taskStore";
import { loadNotes, saveNotes, validNoteAttachments, type Note } from "./notesStore";
import { loadArchive, saveArchive, isArchiveEntry, type ArchiveEntry } from "./archiveStore";
import {
  loadWorkspaces,
  saveWorkspaces,
  loadShortcuts,
  saveShortcuts,
  isWorkspace,
  isShortcut,
  type Workspace,
  type Shortcut,
} from "./workHubStore";
import { loadSubscriptions, saveSubscriptions } from "./subscriptionStore";
import { loadMedia, saveMedia } from "./mediaStore";
import { loadStudyPrograms, saveStudyPrograms } from "./studyProgramStore";
import { loadProjectSnapshot, saveProjects, isProject, type Project } from "./projectStore";
import { validSubscription, type Subscription } from "../shared/subscriptions";
import { validMediaItem, type MediaItem } from "../shared/media";
import { validStudyProgram, type StudyProgram } from "../shared/studyPrograms";
import { validLinks } from "../shared/productivity";
import {
  TRASH_KEY,
  TRASH_RETENTION,
  isTrashEnvelope,
  writeTrash,
  type TrashSource,
} from "./trashCapture";

export { TRASH_KEY, TRASH_RETENTION, type TrashSource };

export type TrashItem = {
  id: string;
  source: TrashSource;
  deletedAt: number;
  record:
    | Task
    | Note
    | ArchiveEntry
    | Workspace
    | Shortcut
    | Subscription
    | MediaItem
    | StudyProgram
    | Project;
};

export function validTrashItem(v: unknown): v is TrashItem {
  if (!isTrashEnvelope(v)) return false;
  const t = v as TrashItem;
  const r = t.record as Note;
  if (t.source === "tasks") return isTask(r);
  if (t.source === "archive") return isArchiveEntry(r);
  if (t.source === "workspaces") return isWorkspace(r);
  if (t.source === "shortcuts") return isShortcut(r);
  if (t.source === "subscriptions") return validSubscription(r);
  if (t.source === "mediaItems") return validMediaItem(r);
  if (t.source === "studyPrograms") return validStudyProgram(r);
  if (t.source === "projects") return isProject(r);
  return (
    t.source === "notes" &&
    !!r &&
    typeof r.id === "string" &&
    !!r.id &&
    typeof r.title === "string" &&
    typeof r.content === "string" &&
    Number.isFinite(r.updatedAt) &&
    Math.abs(r.updatedAt) <= 8.64e15 &&
    validLinks(r) &&
    (r.attachments === undefined || validNoteAttachments(r.attachments))
  );
}

export function loadTrash(): { entries: TrashItem[]; locked: boolean } {
  try {
    const raw = window.localStorage.getItem(TRASH_KEY);
    const rows: unknown = raw === null ? [] : JSON.parse(raw);
    if (
      !Array.isArray(rows) ||
      !rows.every(validTrashItem) ||
      new Set(rows.map((r) => r.id)).size !== rows.length
    ) {
      throw Error();
    }
    return { entries: rows, locked: false };
  } catch {
    return { entries: [], locked: true };
  }
}

export function trashRecordExists(t: TrashItem): boolean {
  if (t.source === "tasks") return loadTasks().entries.some((r) => r.id === t.record.id);
  if (t.source === "notes") return loadNotes().notes.some((r) => r.id === t.record.id);
  if (t.source === "archive") return loadArchive().entries.some((r) => r.id === t.record.id);
  if (t.source === "workspaces") return loadWorkspaces().entries.some((r) => r.id === t.record.id);
  if (t.source === "shortcuts") return loadShortcuts().entries.some((r) => r.id === t.record.id);
  if (t.source === "mediaItems") return loadMedia().entries.some((r) => r.id === t.record.id);
  if (t.source === "studyPrograms") return loadStudyPrograms().entries.some((r) => r.id === t.record.id);
  if (t.source === "projects") return loadProjectSnapshot().entries.some((r) => r.id === t.record.id);
  return loadSubscriptions().entries.some((r) => r.id === t.record.id);
}

export function removeTrash(id: string): boolean {
  const loaded = loadTrash();
  return !loaded.locked && writeTrash(loaded.entries.filter((t) => t.id !== id));
}

export function clearTrash(): boolean {
  const loaded = loadTrash();
  return !loaded.locked && writeTrash([]);
}

export function restoreTrash(id: string, now = Date.now()): boolean {
  const loaded = loadTrash();
  const t = loaded.entries.find((item) => item.id === id);
  if (
    loaded.locked ||
    !t ||
    t.deletedAt <= now - TRASH_RETENTION ||
    trashRecordExists(t) ||
    window.localStorage.getItem("ack-deck.restore-journal.v1") !== null
  ) {
    return false;
  }
  let ok = false;
  if (t.source === "tasks") {
    const s = loadTasks();
    ok = saveTasks([...s.entries, t.record as Task], s);
  }
  if (t.source === "notes") {
    const s = loadNotes();
    ok = !s.error && saveNotes([...s.notes, { ...(t.record as Note), updatedAt: now }]);
  }
  if (t.source === "archive") {
    const s = loadArchive();
    ok = saveArchive([...s.entries, { ...(t.record as ArchiveEntry), updatedAt: now }], s);
  }
  if (t.source === "workspaces") ok = saveWorkspaces([...loadWorkspaces().entries, t.record as Workspace]);
  if (t.source === "shortcuts") ok = saveShortcuts([...loadShortcuts().entries, t.record as Shortcut]);
  if (t.source === "subscriptions") {
    const s = loadSubscriptions();
    ok = saveSubscriptions([...s.entries, t.record as Subscription], s);
  }
  if (t.source === "mediaItems") {
    const s = loadMedia();
    ok = saveMedia([...s.entries, { ...(t.record as MediaItem), updatedAt: now }], s);
  }
  if (t.source === "studyPrograms") {
    const s = loadStudyPrograms();
    ok = saveStudyPrograms([...s.entries, { ...(t.record as StudyProgram), updatedAt: now }], s);
  }
  if (t.source === "projects") {
    const s = loadProjectSnapshot();
    ok = saveProjects([...s.entries, t.record as Project], s);
  }
  if (ok) {
    removeTrash(id);
    window.dispatchEvent(new Event("ack-data-changed"));
  }
  return ok;
}

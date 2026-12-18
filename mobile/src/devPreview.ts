import { buildDevFixtureBundle } from "../../shared/devFixtures";
import type { MobileState } from "./store";

/**
 * Local-only DEV preview helper (?preview=1&theme=light|dark&page=today|tasks|notes|subscriptions|ai|send|media|settings).
 * Guarded by `import.meta.env.DEV` at every call site so Vite tree-shakes it completely out of production builds.
 * Backed by the single shared fixture source (`shared/devFixtures.ts`) and never touches IndexedDB.
 */
export function isDevPreviewEnabled(): boolean {
  if (!import.meta.env.DEV || typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("preview") === "1";
}

export function getMobileDevPreviewAiMessages() {
  return buildDevFixtureBundle().aiMessages;
}

export function buildDevPreviewState(): MobileState {
  const bundle = buildDevFixtureBundle();
  const { now } = bundle;

  return {
    token: "dev-preview-local-only",
    name: "iPhone 11 (Önizleme)",
    cursor: 1,
    syncSchema: 7,
    queue: [],
    conflicts: [],
    records: [
      { kind: "scratches", id: bundle.scratch.id, version: 1, deleted: false, updatedAt: now, data: bundle.scratch },
      ...bundle.tasks.map((task) => ({
        kind: "tasks" as const,
        id: task.id,
        version: 1,
        deleted: false,
        updatedAt: now,
        data: {
          text: task.text,
          completed: task.completed,
          dueDate: task.dueDate,
          dueTime: task.dueTime,
          priority: task.priority,
          reminder: task.reminder,
          ...(task.recurrence ? { recurrence: task.recurrence } : {}),
          ...(task.checklist ? { checklist: task.checklist } : {}),
          dueAt: task.dueAt,
          timezone: task.timezone,
        },
      })),
      ...bundle.notes.map((note) => ({
        kind: "notes" as const,
        id: note.id,
        version: 1,
        deleted: false,
        updatedAt: note.updatedAt,
        data: {
          title: note.title,
          content: note.content,
          updatedAt: note.updatedAt,
        },
      })),
      ...bundle.mediaItems.map((item) => ({
        kind: "mediaItems" as const,
        id: item.id,
        version: 1,
        deleted: false,
        updatedAt: item.updatedAt,
        data: item,
      })),
      ...bundle.subscriptions.map((sub) => ({
        kind: "subscriptions" as const,
        id: sub.id,
        version: 1,
        deleted: false,
        updatedAt: sub.updatedAt,
        data: sub,
      })),
    ],
  };
}

export function applyDevPreviewParams(
  setPage: (p: string) => void,
  setRoutineTab: (t: "daily" | "focus") => void,
  setNotesTab: (t: "notes" | "subscriptions" | "media") => void,
  setSendTab: (t: "deck" | "send" | "ai") => void,
): void {
  if (!isDevPreviewEnabled()) return;
  const params = new URLSearchParams(window.location.search);
  const theme = params.get("theme");
  if (theme === "light" || theme === "dark") {
    document.documentElement.dataset.theme = theme;
  }
  const page = params.get("page");
  if (!page) return;
  if (page === "routine") {
    setRoutineTab("daily");
    setPage("routine");
  } else if (page === "focus" || page === "pomodoro") {
    setRoutineTab("focus");
    setPage("routine");
  } else if (page === "subscriptions" || page === "media") {
    setNotesTab(page);
    setPage("notes");
  } else if (page === "deck") {
    setSendTab("deck");
    setPage("send");
  } else if (page === "ai") {
    setSendTab("ai");
    setPage("send");
  } else if (page === "send") {
    setSendTab("send");
    setPage("send");
  } else {
    setPage(page);
  }
}

import type { MobileState } from "./store";

/**
 * Local-only DEV preview helper (?preview=1&theme=light|dark&page=today|tasks|notes|subscriptions|ai|send|media|settings).
 * Guarded by `import.meta.env.DEV` at every call site so Vite tree-shakes it completely out of production builds.
 */
export function isDevPreviewEnabled(): boolean {
  if (!import.meta.env.DEV || typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("preview") === "1";
}

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function buildDevPreviewState(): MobileState {
  const now = Date.now();
  const today = todayIso();
  return {
    token: "dev-preview-local-only",
    name: "iPhone 11 (Önizleme)",
    cursor: 1,
    syncSchema: 6,
    queue: [],
    conflicts: [],
    records: [
      {
        kind: "tasks",
        id: "preview-task-1",
        version: 1,
        deleted: false,
        updatedAt: now,
        data: {
          text: "Sayısal Analiz ödevini tamamla",
          completed: false,
          dueDate: today,
          dueTime: "18:00",
          priority: "important",
          reminder: false,
          dueAt: null,
          timezone: "Europe/Istanbul",
        },
      },
      {
        kind: "tasks",
        id: "preview-task-2",
        version: 1,
        deleted: false,
        updatedAt: now,
        data: {
          text: "Kütüphaneden kitap iadesi",
          completed: true,
          dueDate: today,
          dueTime: null,
          priority: "normal",
          reminder: false,
          dueAt: null,
          timezone: "Europe/Istanbul",
        },
      },
      {
        kind: "notes",
        id: "preview-note-1",
        version: 1,
        deleted: false,
        updatedAt: now,
        data: {
          title: "Ders Notu Özeti",
          content: "Hafta 9: İnterpolasyon ve sayısal türev formülleri.",
          updatedAt: now,
        },
      },
    ],
  };
}

export function applyDevPreviewParams(
  setPage: (p: string) => void,
  setNotesTab: (t: "notes" | "subscriptions") => void,
  setSendTab: (t: "ai" | "send") => void,
): void {
  if (!isDevPreviewEnabled()) return;
  const params = new URLSearchParams(window.location.search);
  const theme = params.get("theme");
  if (theme === "light" || theme === "dark") {
    document.documentElement.dataset.theme = theme;
  }
  const page = params.get("page");
  if (!page) return;
  if (page === "subscriptions") {
    setNotesTab("subscriptions");
    setPage("notes");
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

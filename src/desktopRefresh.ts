import { syncDesktopAiThreads } from "./aiThreadSync";

export const DESKTOP_SYNC_REFRESH_EVENT = "ack-desktop-sync-refresh";
export const DESKTOP_WIDGETS_REFRESH_EVENT = "ack-desktop-widgets-refresh";

export type DesktopRefreshDetail = {
  register: (task: Promise<unknown>) => void;
  reportError?: (message: string) => void;
};

const MAX_REFRESH_MS = 9_000;
const PHASE1_BUDGET_MS = 6_000;
const MIN_SPIN_MS = 400;

let inFlight: Promise<void> | null = null;

function awaitWithBudget(tasks: Promise<unknown>[], deadlineMs: number): Promise<void> {
  if (tasks.length === 0) return Promise.resolve();
  const remaining = Math.max(0, deadlineMs - Date.now());
  if (remaining === 0) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, remaining);
    void Promise.allSettled(tasks).finally(() => {
      window.clearTimeout(timer);
      resolve();
    });
  });
}

export function runDesktopSoftRefresh(onNotice?: (message: string) => void): Promise<void> {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    const startedAt = Date.now();
    let cloudError = "";

    // 1. Phase: Cloud sync + config (prayer/city, inbox, commands) runs first
    const syncTasks: Promise<unknown>[] = [];
    const syncDetail: DesktopRefreshDetail = {
      register: (task) => {
        syncTasks.push(task);
      },
      reportError: (msg) => {
        if (!cloudError && msg) cloudError = msg;
      },
    };
    window.dispatchEvent(new CustomEvent<DesktopRefreshDetail>(DESKTOP_SYNC_REFRESH_EVENT, { detail: syncDetail }));
    await awaitWithBudget(syncTasks, startedAt + PHASE1_BUDGET_MS);

    // 2. Phase: Dependent widgets (weather, rates, matches, dorm menu, inbox view) + AI threads
    const widgetTasks: Promise<unknown>[] = [syncDesktopAiThreads().catch(() => {})];
    const widgetDetail: DesktopRefreshDetail = {
      register: (task) => {
        widgetTasks.push(task);
      },
    };
    window.dispatchEvent(new CustomEvent<DesktopRefreshDetail>(DESKTOP_WIDGETS_REFRESH_EVENT, { detail: widgetDetail }));
    await awaitWithBudget(widgetTasks, startedAt + MAX_REFRESH_MS);

    const elapsed = Date.now() - startedAt;
    if (elapsed < MIN_SPIN_MS) {
      await new Promise((r) => window.setTimeout(r, MIN_SPIN_MS - elapsed));
    }

    if (onNotice) {
      onNotice(cloudError || "Yenilendi");
    }
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

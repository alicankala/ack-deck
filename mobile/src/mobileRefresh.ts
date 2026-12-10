import { syncMobileAiThreads } from "./mobileAiClient";
import type { MobileState } from "./store";

export const MOBILE_FORCE_REFRESH_EVENT = "ack-mobile-force-refresh";
export type MobileRefreshDetail = {
  register: (task: Promise<unknown>) => void;
};

const MANUAL_REFRESH_BUDGET_MS = 8_500;

function awaitTasksWithTimeout(tasks: Promise<unknown>[], timeoutMs: number): Promise<void> {
  if (tasks.length === 0 || timeoutMs <= 0) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, timeoutMs);
    void Promise.allSettled(tasks).finally(() => {
      window.clearTimeout(timer);
      resolve();
    });
  });
}

/** Runs after cloud sync on manual refresh: AI threads, weather/rates/matches/dorm menu, and silent SW update check. */
export async function runMobilePostSyncRefresh(state: MobileState, startTime: number): Promise<void> {
  const widgetTasks: Promise<unknown>[] = [syncMobileAiThreads(state).catch(() => {})];
  if (typeof window !== "undefined") {
    const detail: MobileRefreshDetail = {
      register: (task) => {
        widgetTasks.push(task);
      },
    };
    window.dispatchEvent(new CustomEvent<MobileRefreshDetail>(MOBILE_FORCE_REFRESH_EVENT, { detail }));
  }
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    void navigator.serviceWorker.getRegistration?.().then((reg) => reg?.update()).catch(() => {});
  }
  const remainingBudget = Math.max(1500, MANUAL_REFRESH_BUDGET_MS - (Date.now() - startTime));
  await awaitTasksWithTimeout(widgetTasks, remainingBudget);
}

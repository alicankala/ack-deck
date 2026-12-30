import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { loadNotificationPreferences } from "./notificationStore";
import { setStudyBlockStatus } from "../shared/studyAttendance";
import { loadTasks, localDateKey } from "./taskStore";
import { isOccurrenceCompleted } from "../shared/recurrence";
import { toggleTaskRecordCompletion } from "./taskActions";
import {
  createPomodoroStore,
  MODE_DURATIONS,
  MODE_LABELS,
  playPomodoroBeep,
  type PomodoroMode,
  type PomodoroPhaseCompletedEvent,
  type PomodoroState,
  type PomodoroTarget,
} from "../shared/pomodoroStore";

export { MODE_DURATIONS, MODE_LABELS };
export type { PomodoroMode, PomodoroState, PomodoroTarget };

function notifyPomodoro(title: string, body: string) {
  try {
    const prefs = loadNotificationPreferences();
    if (prefs.desktopMaster && prefs.desktopPomodoro && isTauri()) {
      void invoke("notify_desktop", { title, body }).catch(() => {});
    }
  } catch {
    // Ignore notification errors
  }
}

function completeDesktopTarget(item: PomodoroTarget): boolean {
  if (item.kind === "study") {
    setStudyBlockStatus(item.id, "attended");
  } else {
    const loaded = loadTasks();
    const found = loaded.entries.find(t => t.id === item.id);
    if (found && !isOccurrenceCompleted(found)) {
      toggleTaskRecordCompletion(item.id);
    }
  }
  return true;
}

function handleDesktopPhaseCompleted(event: PomodoroPhaseCompletedEvent) {
  playPomodoroBeep(0.2);
  if (event.kind === "focus") {
    const { finishedTarget, hasMoreStudy, nextMode, nextRemainingSeconds, isLong } = event;
    notifyPomodoro(
      finishedTarget
        ? hasMoreStudy
          ? `Odak Bloğu Bitti: ${finishedTarget.label}`
          : finishedTarget.kind === "study"
            ? `Ders Hedefi Tamamlandı: ${finishedTarget.label}`
            : `Görev Tamamlandı: ${finishedTarget.label}`
        : "Pomodoro Tamamlandı!",
      finishedTarget
        ? hasMoreStudy
          ? `${nextMode === "longBreak" ? "Uzun mola" : "Kısa mola"} zamanı! Kalan hedef: ${Math.ceil(nextRemainingSeconds / 60)} dk.`
          : finishedTarget.kind === "study"
            ? `${finishedTarget.label} süresi doldu ve çalışıldı olarak işaretlendi.`
            : `${finishedTarget.label} süresi doldu ve tamamlandı olarak işaretlendi.`
        : isLong
          ? "Harika iş! 4 tur tamamlandı, 15 dakikalık uzun mola zamanı."
          : "Odak seansı bitti! 5 dakikalık kısa bir mola ver.",
    );
    return;
  }
  notifyPomodoro(
    "Mola Bitti!",
    event.target
      ? `${event.target.label} için sonraki ${Math.round(event.nextFocusDurationSeconds / 60)} dk odak hazır.`
      : "Mola süresi doldu. Yeni bir odak turuna başlamaya hazır mısın?",
  );
}

const store = createPomodoroStore({
  onPhaseCompleted: handleDesktopPhaseCompleted,
  onTargetCompleted: completeDesktopTarget,
});

export function loadInitialState(now = Date.now()): PomodoroState {
  return store.loadInitialState(now);
}

export function syncPomodoroDay(now = Date.now()): boolean {
  return store.syncDay(now);
}

export function getPomodoroSnapshot(): PomodoroState {
  return store.getSnapshot();
}

export function reloadPomodoroFromStorage(now = Date.now()): PomodoroState {
  return store.reloadFromStorage(now);
}

export function usePomodoroStore(): PomodoroState {
  const [snapshot, setSnapshot] = useState<PomodoroState>(() => {
    store.syncDay();
    return store.getSnapshot();
  });
  useEffect(() => {
    const update = () => setSnapshot(store.getSnapshot());
    const unsubscribe = store.subscribe(update);
    store.syncDay();
    update();
    const dayTimer = window.setInterval(() => {
      store.syncDay();
    }, 30_000);
    return () => {
      unsubscribe();
      window.clearInterval(dayTimer);
    };
  }, []);
  return snapshot;
}

export function startPomodoroFocus(options?: { target?: PomodoroTarget; durationSeconds?: number }) {
  store.startFocus(options);
}

export function togglePomodoroPause() {
  store.togglePause();
}

export const savePausedFocus = store.savePausedFocus;

export function resetPomodoro() {
  store.reset();
}

export function switchPomodoroMode(mode: PomodoroMode, now = Date.now()) {
  store.switchMode(mode, now);
}

export function setPomodoroTarget(
  target?: PomodoroTarget,
  manual = false,
  preservePhase = false,
  syncedWorkedMinutes = 0,
) {
  store.setTarget(target, manual, preservePhase, syncedWorkedMinutes);
}

export function syncPomodoroTargetWorkedMinutes(workedMinutesByTarget: Record<string, number>) {
  store.syncTargetWorkedMinutes(workedMinutesByTarget);
}

export function setPomodoroAutoBreaks(autoStartBreaks: boolean) {
  store.setAutoBreaks(autoStartBreaks);
}

export function clearPomodoroTargetAndReset() {
  store.clearTargetAndReset();
}

export function confirmPomodoroTargetDone(nowOrEvent?: number | unknown) {
  const now = typeof nowOrEvent === "number" ? nowOrEvent : Date.now();
  store.syncDay(now);
  const current = store.getSnapshot();
  const item = current.pendingConfirm ?? current.target;
  if (!item) return;

  let nextFocusMinutes = current.completedFocusMinutes;
  if (!current.pendingConfirm && current.mode === "pomodoro") {
    const workedMinutes = Math.floor(store.getCurrentFocusElapsedSeconds(now) / 60);
    if (workedMinutes >= 1) {
      nextFocusMinutes = (current.completedFocusMinutes ?? 0) + workedMinutes;
      store.recordPartialFocus(localDateKey(new Date(now)), workedMinutes, now, item.id);
    }
  }

  completeDesktopTarget(item);

  store.updateState(prev => ({
    ...prev,
    isRunning: false,
    endTimeMs: null,
    timeLeft: MODE_DURATIONS.pomodoro,
    totalSeconds: MODE_DURATIONS.pomodoro,
    mode: "pomodoro",
    completedFocusMinutes: nextFocusMinutes,
    sessionDate: localDateKey(new Date(now)),
    target: undefined,
    targetRemainingSeconds: undefined,
    pendingConfirm: undefined,
  }));
}

export function extendPomodoro(minutes = 15) {
  store.extend(minutes);
}

export function dismissPomodoroConfirm() {
  store.dismissConfirm();
}

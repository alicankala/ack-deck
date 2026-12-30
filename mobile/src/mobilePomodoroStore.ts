import { useEffect, useState } from "react";
import {
  createPomodoroStore,
  MODE_DURATIONS,
  MODE_LABELS,
  playPomodoroBeep,
  type PomodoroMode,
  type PomodoroPhaseCompletedEvent,
  type PomodoroState,
  type PomodoroTarget,
} from "../../shared/pomodoroStore";
import type { PomodoroLogDay } from "../../shared/pomodoroHistory";

export { MODE_DURATIONS, MODE_LABELS };
export type { PomodoroMode };
export type MobilePomodoroTarget = PomodoroTarget;
export type MobilePomodoroState = PomodoroState;

function triggerMobileAlert(title: string, body: string) {
  playPomodoroBeep(0.25);
  if (typeof navigator !== "undefined" && navigator.vibrate) {
    try {
      navigator.vibrate([200, 100, 200, 100, 400]);
    } catch {}
  }
  try {
    if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
      void navigator.serviceWorker.ready
        .then(reg =>
          reg.showNotification(title, {
            body,
            icon: "/icon-192.png",
            badge: "/icon-192.png",
            tag: "ack-pomodoro-alert",
          }),
        )
        .catch(() => {});
    } else if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      new Notification(title, { body, icon: "/icon-192.png" });
    }
  } catch {}
}

function emitMobileSessionCompleted(dateStr: string, addedMinutes: number, _now: number, entry: PomodoroLogDay | null) {
  try {
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function" && typeof CustomEvent !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("ack-mobile-pomodoro-session-completed", {
          detail: { date: dateStr, minutes: addedMinutes, entry },
        }),
      );
    }
  } catch {}
}

let targetCompletionHandler: ((target: PomodoroTarget) => boolean) | null = null;

function handleMobileTargetCompleted(target: PomodoroTarget): boolean {
  return targetCompletionHandler ? targetCompletionHandler(target) : false;
}

function handleMobilePhaseCompleted(event: PomodoroPhaseCompletedEvent) {
  if (event.kind === "focus") {
    const { finishedTarget, hasMoreStudy, nextMode, nextRemainingSeconds, isLong } = event;
    triggerMobileAlert(
      finishedTarget
        ? hasMoreStudy
          ? "Odak bloğu tamamlandı! 🍅"
          : finishedTarget.kind === "study"
            ? "Ders hedefi tamamlandı! 🍅"
            : "Görev tamamlandı! 🍅"
        : "Odak seansı tamamlandı! 🍅",
      finishedTarget
        ? hasMoreStudy
          ? `${nextMode === "longBreak" ? "Uzun mola" : "Kısa mola"} zamanı! Kalan: ${Math.ceil(nextRemainingSeconds / 60)} dk.`
          : finishedTarget.kind === "study"
            ? `${finishedTarget.label} süresi doldu ve çalışıldı olarak işaretlendi.`
            : `${finishedTarget.label} süresi doldu ve tamamlandı olarak işaretlendi.`
        : isLong
          ? "Harika iş! 15 dakika uzun mola zamanı."
          : "Tebrikler! 5 dakika kısa mola zamanı.",
    );
    return;
  }
  triggerMobileAlert(
    "Mola bitti! ☕",
    event.target
      ? `${event.target.label} için sonraki ${Math.round(event.nextFocusDurationSeconds / 60)} dk odak hazır.`
      : "Yeni bir odak seansına başlamaya hazırsın.",
  );
}

const store = createPomodoroStore({
  onSessionRecorded: emitMobileSessionCompleted,
  onPhaseCompleted: handleMobilePhaseCompleted,
  onTargetCompleted: handleMobileTargetCompleted,
  persistOnTick: true,
});

export function flushPendingMobileTargetCompletion() {
  const pending = store.getSnapshot().pendingConfirm;
  if (!pending || !targetCompletionHandler) return;
  if (targetCompletionHandler(pending)) {
    store.dismissConfirm();
  }
}

export function registerMobileTargetCompletionHandler(
  handler: ((target: PomodoroTarget) => boolean) | null,
) {
  targetCompletionHandler = handler;
  if (handler) flushPendingMobileTargetCompletion();
}

export function loadInitialMobilePomodoroState(now = Date.now()): MobilePomodoroState {
  return store.loadInitialState(now);
}

export function syncMobilePomodoroDay(now = Date.now()): boolean {
  return store.syncDay(now);
}

export function useMobilePomodoroStore(): MobilePomodoroState {
  const [snap, setSnap] = useState<MobilePomodoroState>(() => {
    store.syncDay();
    return store.getSnapshot();
  });
  useEffect(() => {
    const update = () => setSnap(store.getSnapshot());
    const unsubscribe = store.subscribe(update);
    store.syncDay();
    update();
    const dayTimer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      store.syncDay();
    }, 60_000);
    return () => {
      unsubscribe();
      clearInterval(dayTimer);
    };
  }, []);
  return snap;
}

export function startMobilePomodoroFocus(options?: {
  target?: MobilePomodoroTarget;
  durationSeconds?: number;
}) {
  store.startFocus(options);
}

export function toggleMobilePomodoroPause() {
  store.togglePause();
}

export const savePausedFocus = store.savePausedFocus;

export function resetMobilePomodoro() {
  store.reset();
}

export function switchMobilePomodoroMode(newMode: PomodoroMode, nowOrEvent?: number | unknown) {
  store.switchMode(newMode, nowOrEvent);
}

export function skipMobilePomodoroPhase() {
  store.skipPhase();
}

export function setMobilePomodoroTarget(
  target?: MobilePomodoroTarget,
  manual = false,
  preservePhase = false,
  syncedWorkedMinutes = 0,
) {
  store.setTarget(target, manual, preservePhase, syncedWorkedMinutes);
}

export function syncMobilePomodoroTargetWorkedMinutes(workedMinutesByTarget: Record<string, number>) {
  store.syncTargetWorkedMinutes(workedMinutesByTarget);
}

export function setMobilePomodoroAutoBreaks(autoStartBreaks: boolean) {
  store.setAutoBreaks(autoStartBreaks);
}

export function clearMobilePomodoroTargetAndReset() {
  store.clearTargetAndReset();
}

export function extendMobilePomodoro(extraMinutes = 15) {
  store.extend(extraMinutes);
}

export function dismissMobilePomodoroConfirm() {
  store.dismissConfirm();
}

export function requestMobilePomodoroConfirmDone() {
  const target = store.getSnapshot().pendingConfirm;
  if (!target) return;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("ack-mobile-pomodoro-confirm", { detail: target }));
  }
  store.updateState(prev => ({
    ...prev,
    isRunning: false,
    endTimeMs: null,
    timeLeft: MODE_DURATIONS.pomodoro,
    totalSeconds: MODE_DURATIONS.pomodoro,
    mode: "pomodoro",
    target: undefined,
    targetRemainingSeconds: undefined,
    pendingConfirm: undefined,
  }));
}

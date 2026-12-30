import {
  recordPomodoroSession,
  type PomodoroLogDay,
  type RecordPomodoroSessionOptions,
} from "./pomodoroHistory";
import { dateKey } from "./weeklyPlan";
import {
  MODE_DURATIONS,
  POMODORO_STORAGE_KEY,
  canSavePausedFocus,
  computeUpdatedTargetSeconds,
  getPomodoroStorage,
  isStaleStudyTarget,
  loadInitialPomodoroState,
  nextChunkSeconds,
  type PomodoroMode,
  type PomodoroState,
  type PomodoroStoreOptions,
  type PomodoroTarget,
} from "./pomodoroState";

export {
  MODE_DURATIONS,
  MODE_LABELS,
  POMODORO_STORAGE_KEY,
  playPomodoroBeep,
  type PomodoroMode,
  type PomodoroPhaseCompletedEvent,
  type PomodoroState,
  type PomodoroStoreOptions,
  type PomodoroTarget,
} from "./pomodoroState";

export function createPomodoroStore(options: PomodoroStoreOptions = {}) {
  const { onSessionRecorded, onPhaseCompleted, onTargetCompleted, persistOnTick = false } = options;

  function recordSession(
    dateStr: string,
    addedMinutes: number,
    now = Date.now(),
    sessionOptions?: RecordPomodoroSessionOptions,
  ): PomodoroLogDay | null {
    const entry = recordPomodoroSession(dateStr, addedMinutes, now, undefined, sessionOptions);
    onSessionRecorded?.(dateStr, addedMinutes, now, entry);
    return entry;
  }

  function loadInitialState(now = Date.now()): PomodoroState {
    return loadInitialPomodoroState(recordSession, now, onTargetCompleted);
  }

  let state: PomodoroState = loadInitialState();
  const listeners = new Set<() => void>();
  let intervalId: number | null = null;

  function persist(next: PomodoroState) {
    try {
      getPomodoroStorage()?.setItem(POMODORO_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }

  function notify() {
    for (const listener of listeners) listener();
  }

  function persistAndNotify() {
    persist(state);
    syncInterval();
    notify();
  }

  function syncDay(now = Date.now()): boolean {
    const today = dateKey(new Date(now));
    if (state.sessionDate === today) return false;
    const dropStale = !state.isRunning && isStaleStudyTarget(state.target, today);
    const nextTarget = dropStale ? undefined : state.target;
    const nextRemaining = dropStale ? undefined : state.targetRemainingSeconds;
    const nextPending = isStaleStudyTarget(state.pendingConfirm, today) ? undefined : state.pendingConfirm;
    const idleResetDur = !state.isRunning
      ? nextTarget
        ? nextChunkSeconds(
            nextRemaining ?? (nextTarget.durationMinutes ? nextTarget.durationMinutes * 60 : undefined),
          )
        : MODE_DURATIONS.pomodoro
      : undefined;
    state = {
      ...state,
      completedSessions: 0,
      completedFocusMinutes: 0,
      sessionDate: today,
      manualFreeFocus: false,
      target: nextTarget,
      targetRemainingSeconds: nextRemaining,
      pendingConfirm: nextPending,
      ...(idleResetDur
        ? { mode: "pomodoro" as PomodoroMode, timeLeft: idleResetDur, totalSeconds: idleResetDur }
        : {}),
    };
    persistAndNotify();
    return true;
  }

  function handleSessionComplete() {
    syncDay();
    const today = dateKey(new Date());
    if (state.mode === "pomodoro") {
      const nextSessions = state.completedSessions + 1;
      const addedMinutes = Math.max(1, Math.round(state.totalSeconds / 60));
      const finishedTarget = state.target;
      const recordedEntry = recordSession(today, addedMinutes, Date.now(), {
        targetId: finishedTarget?.id,
        countSession: true,
      });
      const nextFocusMinutes = (state.completedFocusMinutes ?? state.completedSessions * 25) + addedMinutes;
      const nextRemaining = finishedTarget
        ? Math.max(0, (state.targetRemainingSeconds ?? state.totalSeconds) - state.totalSeconds)
        : 0;
      const hasMoreStudy = Boolean(finishedTarget && nextRemaining > 0);
      const totalDaySessions = Math.max(nextSessions, recordedEntry?.sessions ?? nextSessions);
      const isLong = totalDaySessions > 0 && totalDaySessions % 4 === 0;
      const nextMode: PomodoroMode = isLong ? "longBreak" : "shortBreak";
      const nextDur = MODE_DURATIONS[nextMode];

      onPhaseCompleted?.({
        kind: "focus",
        nextMode,
        isLong,
        finishedTarget,
        hasMoreStudy,
        nextRemainingSeconds: nextRemaining,
      });

      if (hasMoreStudy) {
        const shouldStartBreak = state.autoStartBreaks;
        state = {
          ...state,
          mode: nextMode,
          timeLeft: nextDur,
          totalSeconds: nextDur,
          isRunning: shouldStartBreak,
          endTimeMs: shouldStartBreak ? Date.now() + nextDur * 1000 : null,
          completedSessions: nextSessions,
          completedFocusMinutes: nextFocusMinutes,
          sessionDate: today,
          target: finishedTarget,
          targetRemainingSeconds: nextRemaining,
          pendingConfirm: undefined,
        };
      } else {
        const targetHandled =
          finishedTarget && onTargetCompleted ? onTargetCompleted(finishedTarget) !== false : false;
        const shouldStartBreak = state.autoStartBreaks;
        state = {
          ...state,
          mode: nextMode,
          timeLeft: nextDur,
          totalSeconds: nextDur,
          isRunning: shouldStartBreak,
          endTimeMs: shouldStartBreak ? Date.now() + nextDur * 1000 : null,
          completedSessions: nextSessions,
          completedFocusMinutes: nextFocusMinutes,
          sessionDate: today,
          target: undefined,
          targetRemainingSeconds: undefined,
          pendingConfirm: targetHandled ? undefined : finishedTarget,
        };
      }
    } else {
      const nextFocusDur =
        state.target && state.targetRemainingSeconds && state.targetRemainingSeconds > 0
          ? nextChunkSeconds(state.targetRemainingSeconds)
          : MODE_DURATIONS.pomodoro;
      onPhaseCompleted?.({
        kind: "break",
        target: state.target,
        nextFocusDurationSeconds: nextFocusDur,
      });
      state = {
        ...state,
        mode: "pomodoro",
        timeLeft: nextFocusDur,
        totalSeconds: nextFocusDur,
        isRunning: false,
        endTimeMs: null,
        sessionDate: today,
      };
    }
    persistAndNotify();
  }

  function tick() {
    syncDay();
    if (!state.isRunning || !state.endTimeMs) return;
    const remaining = Math.ceil((state.endTimeMs - Date.now()) / 1000);
    if (remaining <= 0) {
      handleSessionComplete();
      return;
    }
    if (remaining !== state.timeLeft) {
      state = { ...state, timeLeft: remaining };
      if (persistOnTick) persist(state);
      notify();
    }
  }

  function syncInterval() {
    if (typeof window === "undefined" || typeof window.setInterval !== "function") return;
    if (state.isRunning && state.endTimeMs && intervalId === null) {
      intervalId = window.setInterval(tick, 500);
    } else if ((!state.isRunning || !state.endTimeMs) && intervalId !== null) {
      window.clearInterval(intervalId);
      intervalId = null;
    }
  }

  syncInterval();

  function getCurrentFocusElapsedSeconds(now = Date.now()): number {
    if (state.mode !== "pomodoro") return 0;
    const liveLeft =
      state.isRunning && state.endTimeMs
        ? Math.max(0, Math.ceil((state.endTimeMs - now) / 1000))
        : state.timeLeft;
    return Math.max(0, state.totalSeconds - liveLeft);
  }

  function getSnapshot(): PomodoroState {
    return state;
  }

  function reloadFromStorage(now = Date.now()): PomodoroState {
    state = loadInitialState(now);
    persistAndNotify();
    return state;
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function updateState(updater: (prev: PomodoroState) => PomodoroState) {
    state = updater(state);
    persistAndNotify();
  }

  function startFocus(opts?: { target?: PomodoroTarget; durationSeconds?: number }) {
    syncDay();
    const totalTargetSec =
      opts?.durationSeconds && opts.durationSeconds > 0
        ? Math.round(opts.durationSeconds)
        : opts?.target?.durationMinutes && opts.target.durationMinutes > 0
          ? Math.round(opts.target.durationMinutes * 60)
          : MODE_DURATIONS.pomodoro;
    const chunk = nextChunkSeconds(totalTargetSec);
    const nextTarget = opts?.target ?? state.target;
    state = {
      ...state,
      mode: "pomodoro",
      timeLeft: chunk,
      totalSeconds: chunk,
      isRunning: true,
      endTimeMs: Date.now() + chunk * 1000,
      sessionDate: dateKey(new Date()),
      target: nextTarget,
      targetRemainingSeconds: nextTarget ? totalTargetSec : undefined,
      pendingConfirm: undefined,
    };
    persistAndNotify();
  }

  function togglePause() {
    syncDay();
    if (state.isRunning) {
      const remaining = state.endTimeMs ? Math.max(1, Math.ceil((state.endTimeMs - Date.now()) / 1000)) : state.timeLeft;
      state = { ...state, timeLeft: remaining, isRunning: false, endTimeMs: null };
    } else {
      const dur = state.timeLeft > 0 ? state.timeLeft : MODE_DURATIONS[state.mode];
      state = {
        ...state,
        timeLeft: dur,
        totalSeconds: Math.max(state.totalSeconds, dur),
        isRunning: true,
        endTimeMs: Date.now() + dur * 1000,
        sessionDate: dateKey(new Date()),
        pendingConfirm: undefined,
      };
    }
    persistAndNotify();
  }

  function reset() {
    syncDay();
    const baseDur =
      state.mode === "pomodoro" && state.target
        ? nextChunkSeconds(
            state.targetRemainingSeconds ??
              (state.target.durationMinutes ? state.target.durationMinutes * 60 : undefined),
          )
        : MODE_DURATIONS[state.mode];
    state = {
      ...state,
      timeLeft: baseDur,
      totalSeconds: baseDur,
      isRunning: false,
      endTimeMs: null,
    };
    persistAndNotify();
  }

  function switchMode(mode: PomodoroMode, nowOrEvent?: number | unknown) {
    const now = typeof nowOrEvent === "number" ? nowOrEvent : Date.now();
    syncDay(now);
    transitionMode(mode, now, mode !== "pomodoro");
  }

  function savePausedFocus() {
    const now = Date.now();
    syncDay(now);
    if (canSavePausedFocus(state)) transitionMode("pomodoro", now, true);
  }

  function transitionMode(mode: PomodoroMode, now: number, saveElapsed: boolean) {
    let nextFocusMinutes = state.completedFocusMinutes;
    let nextTarget = state.target;
    let nextTargetRemaining = state.targetRemainingSeconds;
    let nextPendingConfirm = state.pendingConfirm;

    if (state.mode === "pomodoro" && saveElapsed) {
      const elapsed = getCurrentFocusElapsedSeconds(now);
      const workedMinutes = Math.floor(elapsed / 60);
      if (workedMinutes >= 1) {
        nextFocusMinutes = (state.completedFocusMinutes ?? 0) + workedMinutes;
        recordSession(dateKey(new Date(now)), workedMinutes, now, {
          targetId: state.target?.id,
          countSession: false,
        });
        if (state.target) {
          const baseRem =
            state.targetRemainingSeconds ??
            (state.target.durationMinutes ? state.target.durationMinutes * 60 : state.totalSeconds);
          const rem = Math.max(0, baseRem - workedMinutes * 60);
          if (rem > 0) {
            nextTargetRemaining = rem;
          } else {
            const targetHandled = onTargetCompleted ? onTargetCompleted(state.target) !== false : false;
            nextTarget = undefined;
            nextTargetRemaining = undefined;
            nextPendingConfirm = targetHandled ? undefined : state.target;
          }
        }
      }
    }

    const dur =
      mode === "pomodoro" && nextTarget
        ? nextChunkSeconds(
            nextTargetRemaining ?? (nextTarget.durationMinutes ? nextTarget.durationMinutes * 60 : undefined),
          )
        : MODE_DURATIONS[mode];
    state = {
      ...state,
      mode,
      timeLeft: dur,
      totalSeconds: dur,
      isRunning: false,
      endTimeMs: null,
      completedFocusMinutes: nextFocusMinutes,
      sessionDate: dateKey(new Date(now)),
      target: nextTarget,
      targetRemainingSeconds: nextTargetRemaining,
      pendingConfirm: nextPendingConfirm,
    };
    persistAndNotify();
  }

  function skipPhase() {
    if (state.mode === "pomodoro") {
      const nextMode: PomodoroMode = (state.completedSessions + 1) % 4 === 0 ? "longBreak" : "shortBreak";
      switchMode(nextMode);
    } else {
      switchMode("pomodoro");
    }
  }

  function setTarget(target?: PomodoroTarget, manual = false, preservePhase = false, syncedWorkedMinutes = 0) {
    syncDay();
    const totalTargetSec = computeUpdatedTargetSeconds(
      state.target,
      state.targetRemainingSeconds,
      target,
      syncedWorkedMinutes,
    );
    const nextChunk =
      typeof totalTargetSec === "number" && totalTargetSec > 0
        ? nextChunkSeconds(totalTargetSec)
        : MODE_DURATIONS.pomodoro;
    const shouldUpdateRing =
      !state.isRunning &&
      (!preservePhase || (state.mode === "pomodoro" && state.timeLeft === state.totalSeconds));
    state = {
      ...state,
      target,
      targetRemainingSeconds: totalTargetSec,
      manualFreeFocus: target ? false : manual,
      ...(shouldUpdateRing
        ? { mode: "pomodoro" as PomodoroMode, timeLeft: nextChunk, totalSeconds: nextChunk }
        : {}),
    };
    persistAndNotify();
  }

  function syncTargetWorkedMinutes(workedMinutesByTarget: Record<string, number>) {
    syncDay();
    if (state.isRunning || !state.target?.id || !state.target.durationMinutes) return;
    const worked = workedMinutesByTarget[state.target.id] ?? 0;
    if (worked <= 0) return;
    const totalSec = Math.round(state.target.durationMinutes * 60);
    const syncedRem = Math.max(0, totalSec - Math.round(worked * 60));
    if (typeof state.targetRemainingSeconds === "number" && syncedRem >= state.targetRemainingSeconds) return;
    const idleAtChunkStart = state.mode === "pomodoro" && state.timeLeft === state.totalSeconds;
    const nextChunk = syncedRem > 0 ? nextChunkSeconds(syncedRem) : MODE_DURATIONS.pomodoro;
    state = {
      ...state,
      targetRemainingSeconds: syncedRem,
      ...(idleAtChunkStart ? { timeLeft: nextChunk, totalSeconds: nextChunk } : {}),
    };
    persistAndNotify();
  }

  function recordPartialFocus(dateStr: string, addedMinutes: number, now = Date.now(), targetId?: string) {
    if (addedMinutes < 1) return null;
    return recordSession(dateStr, addedMinutes, now, { targetId, countSession: false });
  }

  function setAutoBreaks(autoStartBreaks: boolean) {
    state = { ...state, autoStartBreaks };
    persistAndNotify();
  }

  function clearTargetAndReset() {
    syncDay();
    state = {
      ...state,
      mode: "pomodoro",
      timeLeft: MODE_DURATIONS.pomodoro,
      totalSeconds: MODE_DURATIONS.pomodoro,
      isRunning: false,
      endTimeMs: null,
      target: undefined,
      targetRemainingSeconds: undefined,
      pendingConfirm: undefined,
      manualFreeFocus: false,
    };
    persistAndNotify();
  }

  function extend(minutes = 15) {
    const extraSec = Math.max(60, Math.round(minutes * 60));
    const target = state.pendingConfirm ?? state.target;
    state = {
      ...state,
      mode: "pomodoro",
      timeLeft: extraSec,
      totalSeconds: extraSec,
      isRunning: true,
      endTimeMs: Date.now() + extraSec * 1000,
      target,
      targetRemainingSeconds: target ? extraSec : undefined,
      pendingConfirm: undefined,
    };
    persistAndNotify();
  }

  function dismissConfirm() {
    state = { ...state, pendingConfirm: undefined };
    persistAndNotify();
  }

  return {
    loadInitialState,
    getSnapshot,
    reloadFromStorage,
    syncDay,
    subscribe,
    updateState,
    getCurrentFocusElapsedSeconds,
    startFocus,
    togglePause,
    reset,
    savePausedFocus,
    switchMode,
    skipPhase,
    setTarget,
    syncTargetWorkedMinutes,
    recordPartialFocus,
    setAutoBreaks,
    clearTargetAndReset,
    extend,
    dismissConfirm,
  };
}

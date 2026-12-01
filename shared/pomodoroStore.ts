import { recordPomodoroSession, type PomodoroLogDay } from "./pomodoroHistory";
import { dateKey } from "./weeklyPlan";

export type PomodoroMode = "pomodoro" | "shortBreak" | "longBreak";

export type PomodoroTarget = {
  kind: "study" | "task";
  id: string;
  label: string;
  durationMinutes?: number;
};

export type PomodoroState = {
  mode: PomodoroMode;
  timeLeft: number;
  totalSeconds: number;
  isRunning: boolean;
  endTimeMs: number | null;
  completedSessions: number;
  completedFocusMinutes: number;
  sessionDate?: string;
  autoStartBreaks: boolean;
  target?: PomodoroTarget;
  targetRemainingSeconds?: number;
  pendingConfirm?: PomodoroTarget;
  manualFreeFocus?: boolean;
};

export type PomodoroPhaseCompletedEvent =
  | {
      kind: "focus";
      nextMode: PomodoroMode;
      isLong: boolean;
      finishedTarget?: PomodoroTarget;
      hasMoreStudy: boolean;
      nextRemainingSeconds: number;
    }
  | {
      kind: "break";
      target?: PomodoroTarget;
      nextFocusDurationSeconds: number;
    };

export type PomodoroStoreOptions = {
  onSessionRecorded?: (dateStr: string, addedMinutes: number, now: number, entry: PomodoroLogDay | null) => void;
  onPhaseCompleted?: (event: PomodoroPhaseCompletedEvent) => void;
  persistOnTick?: boolean;
};

export const MODE_DURATIONS: Record<PomodoroMode, number> = {
  pomodoro: 25 * 60,
  shortBreak: 5 * 60,
  longBreak: 15 * 60,
};

export const MODE_LABELS: Record<PomodoroMode, { title: string; icon: string }> = {
  pomodoro: { title: "Odak", icon: "🍅" },
  shortBreak: { title: "Kısa Mola", icon: "☕" },
  longBreak: { title: "Uzun Mola", icon: "🌴" },
};

export const POMODORO_STORAGE_KEY = "ack-deck.pomodoro.v1";

function getStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    // Ignore restricted storage access
  }
  return null;
}

function isStaleStudyTarget(target: PomodoroTarget | undefined, today: string): boolean {
  return Boolean(target && target.kind === "study" && !target.id.endsWith(`:${today}`));
}

function nextChunkSeconds(remainingSeconds?: number): number {
  if (!remainingSeconds || remainingSeconds <= 0) return MODE_DURATIONS.pomodoro;
  return Math.min(MODE_DURATIONS.pomodoro, remainingSeconds);
}

function defaultState(today: string): PomodoroState {
  return {
    mode: "pomodoro",
    timeLeft: MODE_DURATIONS.pomodoro,
    totalSeconds: MODE_DURATIONS.pomodoro,
    isRunning: false,
    endTimeMs: null,
    completedSessions: 0,
    completedFocusMinutes: 0,
    sessionDate: today,
    autoStartBreaks: true,
  };
}

function computeUpdatedTargetSeconds(
  prevTarget: PomodoroTarget | undefined,
  prevRemaining: number | undefined,
  nextTarget: PomodoroTarget | undefined,
): number | undefined {
  if (!nextTarget) return undefined;
  const newTotalSec =
    nextTarget.durationMinutes && nextTarget.durationMinutes > 0
      ? Math.round(nextTarget.durationMinutes * 60)
      : MODE_DURATIONS.pomodoro;
  if (prevTarget?.id === nextTarget.id && typeof prevRemaining === "number" && prevRemaining > 0) {
    const oldTotalSec =
      prevTarget.durationMinutes && prevTarget.durationMinutes > 0
        ? Math.round(prevTarget.durationMinutes * 60)
        : MODE_DURATIONS.pomodoro;
    const workedSec = Math.max(0, oldTotalSec - prevRemaining);
    return Math.max(60, newTotalSec - workedSec);
  }
  return newTotalSec;
}

export function playPomodoroBeep(gainValue = 0.2): void {
  try {
    if (typeof window === "undefined") return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(587.33, ctx.currentTime);
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.15);
    gain.gain.setValueAtTime(gainValue, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.6);
  } catch {
    // Ignore audio context errors in restricted environments
  }
}

export function createPomodoroStore(options: PomodoroStoreOptions = {}) {
  const { onSessionRecorded, onPhaseCompleted, persistOnTick = false } = options;

  function recordSession(dateStr: string, addedMinutes: number, now = Date.now()) {
    const entry = recordPomodoroSession(dateStr, addedMinutes, now);
    onSessionRecorded?.(dateStr, addedMinutes, now, entry);
  }

  function loadInitialState(now = Date.now()): PomodoroState {
    const today = dateKey(new Date(now));
    const fallback = defaultState(today);
    try {
      const raw = getStorage()?.getItem(POMODORO_STORAGE_KEY) ?? null;
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<PomodoroState>;
      const mode: PomodoroMode = parsed.mode && MODE_DURATIONS[parsed.mode] ? parsed.mode : "pomodoro";
      const isSameDay = parsed.sessionDate === today;
      const completedSessions =
        isSameDay && typeof parsed.completedSessions === "number" ? parsed.completedSessions : 0;
      const completedFocusMinutes = isSameDay
        ? typeof parsed.completedFocusMinutes === "number"
          ? parsed.completedFocusMinutes
          : completedSessions * 25
        : 0;
      const autoStartBreaks = typeof parsed.autoStartBreaks === "boolean" ? parsed.autoStartBreaks : true;
      const rawTarget = parsed.target && typeof parsed.target.id === "string" ? parsed.target : undefined;
      const dropStaleTarget = !parsed.isRunning && isStaleStudyTarget(rawTarget, today);
      const target = dropStaleTarget ? undefined : rawTarget;
      const targetRemainingSeconds =
        !dropStaleTarget && typeof parsed.targetRemainingSeconds === "number" && parsed.targetRemainingSeconds > 0
          ? parsed.targetRemainingSeconds
          : undefined;
      const rawPending =
        parsed.pendingConfirm && typeof parsed.pendingConfirm.id === "string" ? parsed.pendingConfirm : undefined;
      const pendingConfirm = isStaleStudyTarget(rawPending, today) ? undefined : rawPending;
      const manualFreeFocus =
        isSameDay && typeof parsed.manualFreeFocus === "boolean" ? parsed.manualFreeFocus : undefined;
      const fallbackTotal =
        mode === "pomodoro" && target?.durationMinutes
          ? nextChunkSeconds(target.durationMinutes * 60)
          : MODE_DURATIONS[mode];
      const totalSeconds =
        typeof parsed.totalSeconds === "number" && parsed.totalSeconds > 0 ? parsed.totalSeconds : fallbackTotal;

      if (parsed.isRunning && typeof parsed.endTimeMs === "number") {
        if (now >= parsed.endTimeMs) {
          if (mode === "pomodoro") {
            const finishedDate = dateKey(new Date(parsed.endTimeMs));
            const finishedToday = finishedDate === today;
            const nextSessions = finishedToday ? completedSessions + 1 : 0;
            const addedMin = Math.max(1, Math.round(totalSeconds / 60));
            recordSession(finishedDate, addedMin, parsed.endTimeMs);
            const nextFocusMinutes = finishedToday ? completedFocusMinutes + addedMin : 0;
            const activeTarget = isStaleStudyTarget(target, today) ? undefined : target;
            const nextRemaining = activeTarget
              ? Math.max(0, (targetRemainingSeconds ?? totalSeconds) - totalSeconds)
              : 0;
            const hasMoreStudy = Boolean(activeTarget && nextRemaining > 0);
            const nextMode: PomodoroMode = nextSessions > 0 && nextSessions % 4 === 0 ? "longBreak" : "shortBreak";
            const breakDur = MODE_DURATIONS[nextMode];
            const breakAlsoElapsed = now >= parsed.endTimeMs + breakDur * 1000;
            const nextFocusDur = hasMoreStudy ? nextChunkSeconds(nextRemaining) : MODE_DURATIONS.pomodoro;
            return {
              mode: breakAlsoElapsed ? "pomodoro" : nextMode,
              timeLeft: breakAlsoElapsed ? nextFocusDur : breakDur,
              totalSeconds: breakAlsoElapsed ? nextFocusDur : breakDur,
              isRunning: false,
              endTimeMs: null,
              completedSessions: nextSessions,
              completedFocusMinutes: nextFocusMinutes,
              sessionDate: today,
              autoStartBreaks,
              target: hasMoreStudy ? activeTarget : undefined,
              targetRemainingSeconds: hasMoreStudy ? nextRemaining : undefined,
              pendingConfirm: hasMoreStudy ? undefined : (activeTarget ?? pendingConfirm),
              manualFreeFocus,
            };
          }
          const activeTarget = isStaleStudyTarget(target, today) ? undefined : target;
          const activeRemaining = activeTarget ? targetRemainingSeconds : undefined;
          const nextFocusDur =
            activeTarget && activeRemaining && activeRemaining > 0
              ? nextChunkSeconds(activeRemaining)
              : MODE_DURATIONS.pomodoro;
          return {
            mode: "pomodoro",
            timeLeft: nextFocusDur,
            totalSeconds: nextFocusDur,
            isRunning: false,
            endTimeMs: null,
            completedSessions,
            completedFocusMinutes,
            sessionDate: today,
            autoStartBreaks,
            target: activeTarget,
            targetRemainingSeconds: activeRemaining,
            pendingConfirm,
            manualFreeFocus,
          };
        }
        const remaining = Math.max(1, Math.round((parsed.endTimeMs - now) / 1000));
        return {
          mode,
          timeLeft: remaining,
          totalSeconds: Math.max(totalSeconds, remaining),
          isRunning: true,
          endTimeMs: parsed.endTimeMs,
          completedSessions,
          completedFocusMinutes,
          sessionDate: today,
          autoStartBreaks,
          target,
          targetRemainingSeconds,
          pendingConfirm,
          manualFreeFocus,
        };
      }

      const defaultIdleDur = MODE_DURATIONS[mode];
      const timeLeft = dropStaleTarget
        ? defaultIdleDur
        : typeof parsed.timeLeft === "number" && parsed.timeLeft > 0
          ? parsed.timeLeft
          : defaultIdleDur;
      const effectiveTotal = dropStaleTarget ? defaultIdleDur : Math.max(totalSeconds, timeLeft);
      return {
        mode,
        timeLeft,
        totalSeconds: effectiveTotal,
        isRunning: false,
        endTimeMs: null,
        completedSessions,
        completedFocusMinutes,
        sessionDate: today,
        autoStartBreaks,
        target,
        targetRemainingSeconds,
        pendingConfirm,
        manualFreeFocus,
      };
    } catch {
      return fallback;
    }
  }

  let state: PomodoroState = loadInitialState();
  const listeners = new Set<() => void>();
  let intervalId: number | null = null;

  function persist(next: PomodoroState) {
    try {
      getStorage()?.setItem(POMODORO_STORAGE_KEY, JSON.stringify(next));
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
    const resetDur = dropStale && state.mode === "pomodoro" ? MODE_DURATIONS.pomodoro : undefined;
    state = {
      ...state,
      completedSessions: 0,
      completedFocusMinutes: 0,
      sessionDate: today,
      manualFreeFocus: false,
      target: nextTarget,
      targetRemainingSeconds: nextRemaining,
      pendingConfirm: nextPending,
      ...(resetDur ? { timeLeft: resetDur, totalSeconds: resetDur } : {}),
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
      recordSession(today, addedMinutes);
      const nextFocusMinutes = (state.completedFocusMinutes ?? state.completedSessions * 25) + addedMinutes;
      const finishedTarget = state.target;
      const nextRemaining = finishedTarget
        ? Math.max(0, (state.targetRemainingSeconds ?? state.totalSeconds) - state.totalSeconds)
        : 0;
      const hasMoreStudy = Boolean(finishedTarget && nextRemaining > 0);
      const isLong = nextSessions % 4 === 0;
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
      } else if (state.autoStartBreaks && !finishedTarget) {
        state = {
          ...state,
          mode: nextMode,
          timeLeft: nextDur,
          totalSeconds: nextDur,
          isRunning: true,
          endTimeMs: Date.now() + nextDur * 1000,
          completedSessions: nextSessions,
          completedFocusMinutes: nextFocusMinutes,
          sessionDate: today,
          target: undefined,
          targetRemainingSeconds: undefined,
          pendingConfirm: undefined,
        };
      } else {
        state = {
          ...state,
          mode: nextMode,
          timeLeft: nextDur,
          totalSeconds: nextDur,
          isRunning: false,
          endTimeMs: null,
          completedSessions: nextSessions,
          completedFocusMinutes: nextFocusMinutes,
          sessionDate: today,
          target: undefined,
          targetRemainingSeconds: undefined,
          pendingConfirm: finishedTarget,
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
    let nextFocusMinutes = state.completedFocusMinutes;
    let nextTarget = state.target;
    let nextTargetRemaining = state.targetRemainingSeconds;
    let nextPendingConfirm = state.pendingConfirm;

    if (state.mode === "pomodoro" && mode !== "pomodoro") {
      const elapsed = getCurrentFocusElapsedSeconds(now);
      const workedMinutes = Math.floor(elapsed / 60);
      if (workedMinutes >= 1) {
        nextFocusMinutes = (state.completedFocusMinutes ?? 0) + workedMinutes;
        if (state.target) {
          const baseRem =
            state.targetRemainingSeconds ??
            (state.target.durationMinutes ? state.target.durationMinutes * 60 : state.totalSeconds);
          const rem = Math.max(0, baseRem - workedMinutes * 60);
          if (rem > 0) {
            nextTargetRemaining = rem;
          } else {
            nextTarget = undefined;
            nextTargetRemaining = undefined;
            nextPendingConfirm = state.target;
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

  function setTarget(target?: PomodoroTarget, manual = false, preservePhase = false) {
    syncDay();
    const totalTargetSec = computeUpdatedTargetSeconds(state.target, state.targetRemainingSeconds, target);
    const nextChunk = totalTargetSec ? nextChunkSeconds(totalTargetSec) : MODE_DURATIONS.pomodoro;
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
    switchMode,
    skipPhase,
    setTarget,
    setAutoBreaks,
    clearTargetAndReset,
    extend,
    dismissConfirm,
  };
}

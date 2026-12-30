import { mergePomodoroLogLists, type PomodoroLogDay, type RecordPomodoroSessionOptions } from "./pomodoroHistory";
import type { AttendanceEntry } from "./studyAttendance";
import type { StudyBlock } from "./studyPrograms";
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
  onTargetCompleted?: (target: PomodoroTarget) => boolean | void;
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

export function getPomodoroStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    // Ignore restricted storage access
  }
  return null;
}

export function isStaleStudyTarget(target: PomodoroTarget | undefined, today: string): boolean {
  return Boolean(target && target.kind === "study" && !target.id.endsWith(`:${today}`));
}

export function nextChunkSeconds(remainingSeconds?: number): number {
  if (!remainingSeconds || remainingSeconds <= 0) return MODE_DURATIONS.pomodoro;
  return Math.min(MODE_DURATIONS.pomodoro, remainingSeconds);
}

export function defaultPomodoroState(today: string): PomodoroState {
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

export function computeUpdatedTargetSeconds(
  prevTarget: PomodoroTarget | undefined,
  prevRemaining: number | undefined,
  nextTarget: PomodoroTarget | undefined,
  syncedWorkedMinutes = 0,
): number | undefined {
  if (!nextTarget) return undefined;
  const newTotalSec =
    nextTarget.durationMinutes && nextTarget.durationMinutes > 0
      ? Math.round(nextTarget.durationMinutes * 60)
      : MODE_DURATIONS.pomodoro;
  const syncedWorkedSec = Math.max(0, Math.round(syncedWorkedMinutes * 60));
  const syncedRemainingSec = Math.max(0, newTotalSec - syncedWorkedSec);
  if (prevTarget?.id === nextTarget.id && typeof prevRemaining === "number" && prevRemaining >= 0) {
    const oldTotalSec =
      prevTarget.durationMinutes && prevTarget.durationMinutes > 0
        ? Math.round(prevTarget.durationMinutes * 60)
        : MODE_DURATIONS.pomodoro;
    const localWorkedSec = Math.max(0, oldTotalSec - prevRemaining);
    const localRemainingSec = Math.max(0, newTotalSec - localWorkedSec);
    return Math.min(localRemainingSec, syncedRemainingSec);
  }
  return syncedRemainingSec;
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

export function loadInitialPomodoroState(
  recordSession: (
    dateStr: string,
    addedMinutes: number,
    now?: number,
    options?: RecordPomodoroSessionOptions,
  ) => PomodoroLogDay | null,
  now = Date.now(),
  onTargetCompleted?: (target: PomodoroTarget) => boolean | void,
): PomodoroState {
  const today = dateKey(new Date(now));
  const fallback = defaultPomodoroState(today);
  try {
    const raw = getPomodoroStorage()?.getItem(POMODORO_STORAGE_KEY) ?? null;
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
      !dropStaleTarget && typeof parsed.targetRemainingSeconds === "number" && parsed.targetRemainingSeconds >= 0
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
          const activeTarget = isStaleStudyTarget(target, today) ? undefined : target;
          const recordedEntry = recordSession(finishedDate, addedMin, parsed.endTimeMs, {
            targetId: target?.id,
            countSession: true,
          });
          const nextFocusMinutes = finishedToday ? completedFocusMinutes + addedMin : 0;
          const nextRemaining = activeTarget
            ? Math.max(0, (targetRemainingSeconds ?? totalSeconds) - totalSeconds)
            : 0;
          const hasMoreStudy = Boolean(activeTarget && nextRemaining > 0);
          const totalDaySessions = finishedToday
            ? Math.max(nextSessions, recordedEntry?.sessions ?? nextSessions)
            : 0;
          const nextMode: PomodoroMode = totalDaySessions > 0 && totalDaySessions % 4 === 0 ? "longBreak" : "shortBreak";
          const breakDur = MODE_DURATIONS[nextMode];
          const breakAlsoElapsed = now >= parsed.endTimeMs + breakDur * 1000;
          const nextFocusDur = hasMoreStudy ? nextChunkSeconds(nextRemaining) : MODE_DURATIONS.pomodoro;
          const completedTarget = !hasMoreStudy ? (activeTarget ?? pendingConfirm) : undefined;
          const targetHandled =
            completedTarget && onTargetCompleted ? onTargetCompleted(completedTarget) !== false : false;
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
            pendingConfirm: targetHandled ? undefined : completedTarget,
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

    const resetIdleForNewDay = !isSameDay;
    const effectiveMode: PomodoroMode = resetIdleForNewDay ? "pomodoro" : mode;
    const defaultIdleDur =
      effectiveMode === "pomodoro" && target
        ? nextChunkSeconds(
            targetRemainingSeconds ?? (target.durationMinutes ? target.durationMinutes * 60 : undefined),
          )
        : MODE_DURATIONS[effectiveMode];
    const timeLeft =
      dropStaleTarget || resetIdleForNewDay
        ? defaultIdleDur
        : typeof parsed.timeLeft === "number" && parsed.timeLeft > 0
          ? parsed.timeLeft
          : defaultIdleDur;
    const effectiveTotal =
      dropStaleTarget || resetIdleForNewDay ? defaultIdleDur : Math.max(totalSeconds, timeLeft);
    const idlePendingHandled =
      pendingConfirm && onTargetCompleted ? onTargetCompleted(pendingConfirm) !== false : false;
    return {
      mode: effectiveMode,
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
      pendingConfirm: idlePendingHandled ? undefined : pendingConfirm,
      manualFreeFocus,
    };
  } catch {
    return fallback;
  }
}

/** Converts unattended today study blocks into Pomodoro study targets. */
export function buildTodayStudyTargets(
  blocks: readonly StudyBlock[],
  attendance: Record<string, AttendanceEntry>,
): PomodoroTarget[] {
  return blocks
    .filter((b) => attendance[b.id]?.status !== "attended")
    .map((b) => ({
      kind: "study" as const,
      id: b.id,
      label: `${b.label}${b.topic ? ` · ${b.topic}` : ""}`,
      durationMinutes: b.minutes,
    }));
}

/** Merges persisted Pomodoro logs with live session counters for today without double-counting device logs. */
export function derivePomodoroTodayStats(
  logs: readonly PomodoroLogDay[],
  todayKey: string,
  completedSessions: number,
  completedFocusMinutes: number | undefined,
  now = Date.now(),
) {
  const safeSessions = Math.max(0, Math.min(1000, Math.round(completedSessions || 0)));
  const focusMinutes = Math.max(0, Math.min(5760, Math.round(completedFocusMinutes ?? safeSessions * 25)));
  const mergedLogs = mergePomodoroLogLists([...logs], []);
  const existingToday = mergedLogs.find((l) => l.date === todayKey);

  let effectiveLogs: PomodoroLogDay[];
  if (existingToday) {
    const nextSessions = Math.max(existingToday.sessions, safeSessions);
    const nextMinutes = Math.max(existingToday.minutes, focusMinutes);
    if (nextSessions !== existingToday.sessions || nextMinutes !== existingToday.minutes) {
      const updatedToday: PomodoroLogDay = {
        ...existingToday,
        sessions: nextSessions,
        minutes: nextMinutes,
        updatedAt: Math.max(existingToday.updatedAt, Math.floor(now)),
      };
      effectiveLogs = mergedLogs.map((l) => (l.date === todayKey ? updatedToday : l));
    } else {
      effectiveLogs = mergedLogs;
    }
  } else if (safeSessions > 0 || focusMinutes > 0) {
    effectiveLogs = mergePomodoroLogLists(mergedLogs, [
      { id: todayKey, date: todayKey, sessions: safeSessions, minutes: focusMinutes, updatedAt: Math.floor(now) },
    ]);
  } else {
    effectiveLogs = mergedLogs;
  }

  const todayLog = effectiveLogs.find((l) => l.date === todayKey);
  return {
    effectiveLogs,
    displaySessions: todayLog?.sessions ?? safeSessions,
    displayFocusMinutes: todayLog?.minutes ?? focusMinutes,
    todayTargetMinutes: todayLog?.targetMinutes ?? {},
  };
}

export type PomodoroTargetAction =
  | { kind: "none" }
  | { kind: "clear" }
  | { kind: "update"; target: PomodoroTarget; workedMinutes: number }
  | { kind: "autoSelect"; target: PomodoroTarget; workedMinutes: number };

/** Decides whether an idle Pomodoro timer should clear, update, or auto-select a study target. */
export function resolvePomodoroTargetAction(params: {
  pendingConfirm?: PomodoroTarget;
  target?: PomodoroTarget;
  isRunning: boolean;
  targetIsAttended: boolean;
  mode: PomodoroMode;
  timeLeft: number;
  totalSeconds: number;
  manualFreeFocus?: boolean;
  studies: readonly PomodoroTarget[];
  todayTargetMinutes: Record<string, number>;
  today?: string;
}): PomodoroTargetAction {
  if (params.pendingConfirm) return { kind: "none" };
  const today = params.today ?? dateKey(new Date());
  if (params.target) {
    if (
      !params.isRunning &&
      params.target.kind === "study" &&
      (params.targetIsAttended || isStaleStudyTarget(params.target, today))
    ) {
      return { kind: "clear" };
    }
    const updated = params.studies.find((s) => s.id === params.target!.id);
    if (updated && (updated.durationMinutes !== params.target.durationMinutes || updated.label !== params.target.label)) {
      return { kind: "update", target: updated, workedMinutes: params.todayTargetMinutes[updated.id] ?? 0 };
    }
    return { kind: "none" };
  }
  if (
    !params.isRunning &&
    params.mode === "pomodoro" &&
    params.timeLeft === params.totalSeconds &&
    !params.manualFreeFocus &&
    params.studies.length > 0
  ) {
    const first = params.studies[0]!;
    return { kind: "autoSelect", target: first, workedMinutes: params.todayTargetMinutes[first.id] ?? 0 };
  }
  return { kind: "none" };
}

export function canSavePausedFocus(state: Pick<PomodoroState, "mode" | "isRunning" | "totalSeconds" | "timeLeft">) {
  return state.mode === "pomodoro" && !state.isRunning && state.timeLeft > 0 && state.totalSeconds - state.timeLeft >= 60;
}

/** Derives shared timer display labels, progress percentages, and target remaining time. */
export function derivePomodoroDisplay(state: {
  mode: PomodoroMode;
  timeLeft: number;
  totalSeconds: number;
  isRunning: boolean;
  target?: PomodoroTarget;
  targetRemainingSeconds?: number;
}) {
  const { mode, timeLeft, totalSeconds, isRunning, target, targetRemainingSeconds } = state;
  const isFocusMode = mode === "pomodoro";
  const elapsed = Math.max(0, totalSeconds - timeLeft);
  const progressPercent = Math.min(100, Math.max(0, (elapsed / Math.max(1, totalSeconds)) * 100));
  const timeFormatted = `${String(Math.floor(timeLeft / 60)).padStart(2, "0")}:${String(timeLeft % 60).padStart(2, "0")}`;

  const targetTotalSeconds = target?.durationMinutes ? target.durationMinutes * 60 : 0;
  const hasTarget = isFocusMode && Boolean(target) && typeof targetRemainingSeconds === "number" && targetRemainingSeconds >= 0 && targetTotalSeconds > 0;
  const liveTargetRemaining = hasTarget ? Math.max(0, targetRemainingSeconds! - elapsed) : 0;
  const targetWorkedMinutes = hasTarget ? Math.max(0, Math.floor((targetTotalSeconds - liveTargetRemaining) / 60)) : 0;

  return {
    isFocusMode,
    canSaveFocus: canSavePausedFocus(state),
    isPausedMidway: !isRunning && timeLeft < totalSeconds && timeLeft > 0,
    progressPercent,
    timeFormatted,
    targetProgressPercent: hasTarget
      ? Math.min(100, Math.max(0, ((targetTotalSeconds - liveTargetRemaining) / targetTotalSeconds) * 100))
      : progressPercent,
    progressTitle: isFocusMode ? (target ? target.label : "Serbest Odak") : MODE_LABELS[mode].title,
    progressRatioLabel:
      isFocusMode && target?.durationMinutes
        ? `${targetWorkedMinutes} / ${target.durationMinutes} dk`
        : `${Math.floor(elapsed / 60)} / ${Math.max(1, Math.round(totalSeconds / 60))} dk`,
  };
}

import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import {
  MODE_LABELS,
  clearPomodoroTargetAndReset,
  confirmPomodoroTargetDone,
  dismissPomodoroConfirm,
  extendPomodoro,
  resetPomodoro,
  setPomodoroAutoBreaks,
  setPomodoroTarget,
  switchPomodoroMode,
  syncPomodoroDay,
  syncPomodoroTargetWorkedMinutes,
  togglePomodoroPause,
  usePomodoroStore,
  type PomodoroMode,
  type PomodoroTarget,
} from "../pomodoroStore";
import { loadStudyPrograms } from "../studyProgramStore";
import { loadStudyAttendance } from "../../shared/studyAttendance";
import { loadPomodoroLogs, mergePomodoroLogLists, type PomodoroLogDay } from "../../shared/pomodoroHistory";
import { PomodoroHistoryModal } from "../../shared/PomodoroHistoryModal";
import { studyBlocks } from "../../shared/studyPrograms";
import { localDateKey } from "../taskStore";

export type { PomodoroMode, PomodoroTarget };

function useTodayStudyTargets(): { studies: PomodoroTarget[]; attendedIds: Set<string> } {
  const [state, setState] = useState<{ studies: PomodoroTarget[]; attendedIds: Set<string> }>({
    studies: [],
    attendedIds: new Set(),
  });

  useEffect(() => {
    function refresh() {
      syncPomodoroDay();
      const today = localDateKey();
      const programs = loadStudyPrograms().entries;
      const attendance = loadStudyAttendance();
      const blocks = studyBlocks(programs, new Date(), [today]);
      const attendedIds = new Set(
        blocks.filter(b => attendance[b.id]?.status === "attended").map(b => b.id),
      );
      setState({
        attendedIds,
        studies: blocks
          .filter(b => attendance[b.id]?.status !== "attended")
          .map(b => ({
            kind: "study",
            id: b.id,
            label: `${b.label}${b.topic ? ` · ${b.topic}` : ""}`,
            durationMinutes: b.minutes,
          })),
      });
    }

    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    refresh();
    window.addEventListener("ack-data-changed", refresh);
    window.addEventListener("ack-study-attendance-changed", refresh);
    window.addEventListener("ack-study-programs-changed", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    const timer = window.setInterval(refresh, 60000);
    return () => {
      window.removeEventListener("ack-data-changed", refresh);
      window.removeEventListener("ack-study-attendance-changed", refresh);
      window.removeEventListener("ack-study-programs-changed", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(timer);
    };
  }, []);

  return state;
}

export function PomodoroTimer() {
  const {
    mode,
    timeLeft,
    totalSeconds,
    isRunning,
    completedSessions,
    completedFocusMinutes,
    autoStartBreaks,
    target,
    targetRemainingSeconds,
    pendingConfirm,
    manualFreeFocus,
  } = usePomodoroStore();
  const { studies, attendedIds } = useTodayStudyTargets();
  const [logs, setLogs] = useState<PomodoroLogDay[]>(() => loadPomodoroLogs().entries);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    const refreshLogs = () => setLogs(loadPomodoroLogs().entries);
    window.addEventListener("ack-pomodoro-logs-changed", refreshLogs);
    window.addEventListener("ack-data-changed", refreshLogs);
    return () => {
      window.removeEventListener("ack-pomodoro-logs-changed", refreshLogs);
      window.removeEventListener("ack-data-changed", refreshLogs);
    };
  }, []);

  const todayKey = localDateKey();
  const todayLiveLogs: PomodoroLogDay[] = completedSessions > 0 || completedFocusMinutes > 0
    ? [{ id: todayKey, date: todayKey, sessions: completedSessions, minutes: completedFocusMinutes ?? completedSessions * 25, updatedAt: Date.now() }]
    : [];
  const effectiveLogs = mergePomodoroLogLists(logs, todayLiveLogs);
  const todayLog = effectiveLogs.find(l => l.date === todayKey);
  const displaySessions = todayLog?.sessions ?? completedSessions;
  const displayFocusMinutes = todayLog?.minutes ?? (completedFocusMinutes ?? completedSessions * 25);
  const todayTargetMinutes = todayLog?.targetMinutes ?? {};
  const todayTargetMinutesSig = JSON.stringify(todayTargetMinutes);

  useEffect(() => {
    if (pendingConfirm) return;
    if (target) {
      if (!isRunning && target.kind === "study" && attendedIds.has(target.id)) {
        clearPomodoroTargetAndReset();
        return;
      }
      const updated = studies.find(s => s.id === target.id);
      if (updated && (updated.durationMinutes !== target.durationMinutes || updated.label !== target.label)) {
        setPomodoroTarget(updated, false, true, todayTargetMinutes[updated.id] ?? 0);
      }
      return;
    }
    if (!isRunning && mode === "pomodoro" && timeLeft === totalSeconds && !manualFreeFocus && studies.length > 0) {
      setPomodoroTarget(studies[0], false, false, todayTargetMinutes[studies[0].id] ?? 0);
    }
  }, [isRunning, mode, timeLeft, totalSeconds, target, pendingConfirm, manualFreeFocus, studies, attendedIds, todayTargetMinutesSig]);

  useEffect(() => {
    if (!isRunning && target?.id && todayTargetMinutes[target.id]) {
      syncPomodoroTargetWorkedMinutes(todayTargetMinutes);
    }
  }, [isRunning, target?.id, todayTargetMinutesSig]);

  const isFocusMode = mode === "pomodoro";
  const isPausedMidway = !isRunning && timeLeft < totalSeconds && timeLeft > 0;
  const progressPercent = Math.min(100, Math.max(0, ((totalSeconds - timeLeft) / Math.max(1, totalSeconds)) * 100));
  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;
  const timeFormatted = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  const elapsedInCurrentFocus = isFocusMode ? Math.max(0, totalSeconds - timeLeft) : 0;
  const hasTargetRemaining = Boolean(
    isFocusMode && target && typeof targetRemainingSeconds === "number" && targetRemainingSeconds >= 0,
  );
  const liveTargetRemainingSeconds = hasTargetRemaining
    ? Math.max(0, (targetRemainingSeconds ?? 0) - elapsedInCurrentFocus)
    : 0;

  const targetTotalSeconds = target?.durationMinutes ? target.durationMinutes * 60 : 0;
  const targetProgressPercent = hasTargetRemaining && targetTotalSeconds > 0
    ? Math.min(100, Math.max(0, ((targetTotalSeconds - liveTargetRemainingSeconds) / targetTotalSeconds) * 100))
    : progressPercent;
  const targetWorkedMinutes = hasTargetRemaining && targetTotalSeconds > 0
    ? Math.max(0, Math.floor((targetTotalSeconds - liveTargetRemainingSeconds) / 60))
    : 0;
  const sessionWorkedMinutes = Math.max(0, Math.floor((totalSeconds - timeLeft) / 60));
  const sessionTotalMinutes = Math.max(1, Math.round(totalSeconds / 60));
  const progressTitle = isFocusMode
    ? target
      ? target.label
      : "Serbest Odak"
    : MODE_LABELS[mode].title;
  const progressRatioLabel = isFocusMode && target && target.durationMinutes
    ? `${targetWorkedMinutes} / ${target.durationMinutes} dk`
    : `${sessionWorkedMinutes} / ${sessionTotalMinutes} dk`;

  const ringRadius = 72;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (progressPercent / 100);

  return (
    <section className="dashboard-pomodoro surface" aria-labelledby="pomodoro-heading">
      {pendingConfirm && (
        <div className="pomodoro-confirm-banner" role="status">
          <span>
            <strong>{pendingConfirm.label}</strong> seansı bitti.
          </span>
          <div className="pomodoro-confirm-actions">
            <button
              type="button"
              className="button button-primary"
              onClick={confirmPomodoroTargetDone}
            >
              ✓ {pendingConfirm.kind === "study" ? "Çalıştım İşaretle" : "Tamamlandı İşaretle"}
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => extendPomodoro(15)}
            >
              +15 dk Uzat
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={dismissPomodoroConfirm}
            >
              Kapat
            </button>
          </div>
        </div>
      )}

      <div className="dashboard-section-top">
        <div className="pomodoro-title-wrap">
          <span className="overview-icon-small">
            <Icon name="spark" size={17} />
          </span>
          <h2 id="pomodoro-heading">Pomodoro Sayacı</h2>
        </div>

        {/* Mode Selector Tabs */}
        <div className="pomodoro-modes" role="tablist" aria-label="Pomodoro modları">
          {(["pomodoro", "shortBreak", "longBreak"] as PomodoroMode[]).map(m => (
            <button
              type="button"
              key={m}
              className={`pomodoro-mode-btn ${mode === m ? "is-active" : ""}`}
              onClick={() => switchPomodoroMode(m)}
              role="tab"
              aria-selected={mode === m}
            >
              <span>{MODE_LABELS[m].icon}</span>
              <span>{MODE_LABELS[m].title}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="pomodoro-cockpit">
        {/* Left: Circular SVG Progress Ring (fixed slot prevents layout shift) */}
        <div className="pomodoro-ring-slot">
          <div
            className={`pomodoro-ring-wrap ${isRunning ? "is-running" : ""}`}
            role="progressbar"
            aria-valuenow={Math.round(progressPercent)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Pomodoro ilerleme durumu"
          >
            <svg className="pomodoro-ring-svg" viewBox="0 0 160 160" aria-hidden="true">
              <circle className="pomodoro-ring-track" cx="80" cy="80" r={ringRadius} />
              <circle className="pomodoro-ring-inner-dial" cx="80" cy="80" r={ringRadius - 11} />
              <circle
                className={`pomodoro-ring-arc mode-${mode}`}
                cx="80"
                cy="80"
                r={ringRadius}
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringDashOffset}
              />
            </svg>
            <div className="pomodoro-ring-center">
              <span className="pomodoro-digits">{timeFormatted}</span>
              <span className={`pomodoro-mode-badge mode-${mode}`}>{MODE_LABELS[mode].title}</span>
            </div>
          </div>
        </div>

        {/* Center: Target Selector + Progress + Action Controls */}
        <div className="pomodoro-center-col">
          <div className="pomodoro-center-targets">
            <span className="pomodoro-center-eyebrow">Aktif Hedef</span>
            <div className="pomodoro-target-pills" role="group" aria-label="Odak seçimi">
              <button
                type="button"
                className={`pomodoro-target-pill ${!target ? "is-active" : ""}`}
                onClick={() => setPomodoroTarget(undefined, true)}
                disabled={isRunning}
              >
                Serbest · 25 dk
              </button>
              {studies.map(s => (
                <button
                  type="button"
                  key={s.id}
                  className={`pomodoro-target-pill ${target?.id === s.id ? "is-active" : ""}`}
                  onClick={() => setPomodoroTarget(s, false, false, todayTargetMinutes[s.id] ?? 0)}
                  disabled={isRunning}
                >
                  {s.label}{s.durationMinutes ? ` · ${s.durationMinutes} dk` : ""}
                </button>
              ))}
              {target && !studies.some(s => s.id === target.id) && (target.kind !== "study" || target.id.endsWith(`:${todayKey}`)) && (
                <button
                  type="button"
                  className="pomodoro-target-pill is-active"
                  disabled={isRunning}
                >
                  {target.label}
                </button>
              )}
            </div>
          </div>

          <div className="pomodoro-target-progress">
            <div className="pomodoro-target-progress-meta">
              <strong className="pomodoro-target-name">{progressTitle}</strong>
              <span className="pomodoro-target-ratio">{progressRatioLabel}</span>
            </div>
            <div className="pomodoro-target-bar" aria-hidden="true">
              <div
                className={`pomodoro-target-bar-fill mode-${mode}`}
                style={{ width: `${Math.round(targetProgressPercent)}%` }}
              />
            </div>
          </div>

          <div className="pomodoro-controls">
            <button
              type="button"
              className={`button ${isRunning ? "button-secondary" : "button-primary"} pomodoro-action-btn`}
              onClick={togglePomodoroPause}
              aria-label={isRunning ? "Sayacı duraklat" : isPausedMidway ? "Sayaca devam et" : "Sayacı başlat"}
            >
              {isRunning ? "Duraklat" : isPausedMidway ? "Devam Et" : "Başlat"}
            </button>
            <button
              type="button"
              className="button button-secondary pomodoro-reset-btn"
              onClick={resetPomodoro}
              title="Sayacı sıfırla"
            >
              Sıfırla
            </button>
          </div>
        </div>

        {/* Right: Compact Cycle & Stats Card */}
        <div className="pomodoro-stats-box">
          <div className="pomodoro-stat-row" title={`${displaySessions} seans tamamlandı (Her 4 seansta bir uzun mola)`}>
            <span className="pomodoro-stat-key">Döngü</span>
            <div className="pomodoro-sessions-track">
              {Array.from({ length: 4 }).map((_, i) => (
                <span
                  key={i}
                  className={`pomodoro-dot ${i < (displaySessions % 4) ? "is-done" : ""}`}
                  aria-hidden="true"
                >
                  {i < (displaySessions % 4) ? "🍅" : "○"}
                </span>
              ))}
            </div>
          </div>

          <div className="pomodoro-stat-row">
            <span className="pomodoro-stat-key">Bugün</span>
            <span className="pomodoro-stat-val">
              {displaySessions} seans · {displayFocusMinutes} dk
            </span>
          </div>

          <label className="pomodoro-autobreak-label" title="25 dakika bittiğinde 5 dakikalık molayı otomatik başlatır">
            <input
              type="checkbox"
              checked={autoStartBreaks}
              onChange={e => setPomodoroAutoBreaks(e.target.checked)}
            />
            <span>Otomatik molaya geç</span>
          </label>

          <button
            type="button"
            className="pomodoro-history-btn"
            onClick={() => setShowHistory(true)}
          >
            <span>Odak Geçmişi</span>
            <Icon name="arrowRight" size={13} />
          </button>
        </div>
      </div>

      {showHistory && (
        <PomodoroHistoryModal
          logs={effectiveLogs}
          todayDate={todayKey}
          onClose={() => setShowHistory(false)}
        />
      )}
    </section>
  );
}

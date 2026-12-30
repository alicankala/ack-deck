import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import { PomodoroIcon } from "../../shared/PomodoroIcon";
import {
  MODE_LABELS,
  clearPomodoroTargetAndReset,
  resetPomodoro,
  savePausedFocus,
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
import { loadPomodoroLogs, type PomodoroLogDay } from "../../shared/pomodoroHistory";
import {
  buildTodayStudyTargets,
  derivePomodoroDisplay,
  derivePomodoroTodayStats,
  resolvePomodoroTargetAction,
} from "../../shared/pomodoroState";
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
        studies: buildTodayStudyTargets(blocks, attendance),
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
  const focusDialog = useRef<HTMLDialogElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [historyTrigger, setHistoryTrigger] = useState<HTMLButtonElement | null>(null);

  useLayoutEffect(() => {
    const dialog = focusDialog.current;
    if (!expanded || !dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [expanded]);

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
  const {
    effectiveLogs,
    displaySessions,
    displayFocusMinutes,
    todayTargetMinutes,
  } = derivePomodoroTodayStats(logs, todayKey, completedSessions, completedFocusMinutes);
  const todayTargetMinutesSig = JSON.stringify(todayTargetMinutes);

  useEffect(() => {
    const action = resolvePomodoroTargetAction({
      pendingConfirm,
      target,
      isRunning,
      targetIsAttended: Boolean(target?.kind === "study" && attendedIds.has(target.id)),
      mode,
      timeLeft,
      totalSeconds,
      manualFreeFocus,
      studies,
      todayTargetMinutes,
    });
    if (action.kind === "clear") clearPomodoroTargetAndReset();
    else if (action.kind === "update") setPomodoroTarget(action.target, false, true, action.workedMinutes);
    else if (action.kind === "autoSelect") setPomodoroTarget(action.target, false, false, action.workedMinutes);
  }, [isRunning, mode, timeLeft, totalSeconds, target, pendingConfirm, manualFreeFocus, studies, attendedIds, todayTargetMinutesSig]);

  useEffect(() => {
    if (!isRunning && target?.id && todayTargetMinutes[target.id]) {
      syncPomodoroTargetWorkedMinutes(todayTargetMinutes);
    }
  }, [isRunning, target?.id, todayTargetMinutesSig]);

  const {
    isPausedMidway,
    canSaveFocus,
    progressPercent,
    timeFormatted,
    targetProgressPercent,
    progressTitle,
    progressRatioLabel,
  } = derivePomodoroDisplay({ mode, timeLeft, totalSeconds, isRunning, target, targetRemainingSeconds });

  const ringRadius = 72;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (progressPercent / 100);

  const renderPanel = (isDialog: boolean) => (
    <>
      <div className="dashboard-section-top">
        <div className="pomodoro-title-wrap">
          {isDialog ? (
            <span className="overview-icon-small"><PomodoroIcon size={20} desktopScale /></span>
          ) : (
            <button
              type="button"
              className="overview-icon-small pomodoro-expand"
              aria-haspopup="dialog"
              aria-label="Pomodoro sayacını büyüt"
              title="Pomodoro sayacını büyüt"
              onClick={() => setExpanded(true)}
            >
              <PomodoroIcon size={17} desktopScale />
            </button>
          )}
          <h2 id={isDialog ? "pomodoro-focus-heading" : "pomodoro-heading"}>Pomodoro Sayacı</h2>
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
              <span>{MODE_LABELS[m].title}</span>
            </button>
          ))}
        </div>
        {isDialog && (
          <button
            type="button"
            className="editor-close pomodoro-close"
            aria-label="Büyük sayacı kapat"
            title="Kapat (Esc)"
            onClick={() => setExpanded(false)}
          >
            <Icon name="close" size={16} />
          </button>
        )}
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
            {canSaveFocus && (
              <button type="button" className="button button-secondary pomodoro-reset-btn pomodoro-save" onClick={savePausedFocus}>
                Kaydet
              </button>
            )}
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
                  {i < (displaySessions % 4) ? "●" : "○"}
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
              className="ack-switch is-compact"
              checked={autoStartBreaks}
              onChange={e => setPomodoroAutoBreaks(e.target.checked)}
            />
            <span>Otomatik molaya geç</span>
          </label>

          <button
            type="button"
            className="pomodoro-history-btn"
            onClick={event => setHistoryTrigger(event.currentTarget)}
          >
            <span>Odak Geçmişi</span>
            <Icon name="arrowRight" size={13} />
          </button>
        </div>
      </div>
    </>
  );

  return (
    <>
      <section className="dashboard-pomodoro surface" aria-labelledby="pomodoro-heading">
        {renderPanel(false)}
      </section>
      <dialog
        ref={focusDialog}
        className="pomodoro-focus surface"
        aria-labelledby="pomodoro-focus-heading"
        onClick={event => {
          if (event.target === event.currentTarget && !historyTrigger) setExpanded(false);
        }}
        onCancel={event => {
          event.preventDefault();
          if (!historyTrigger) setExpanded(false);
        }}
      >
        {expanded && (
          <div className="dashboard-pomodoro" inert={!!historyTrigger}>
            {renderPanel(true)}
          </div>
        )}
      </dialog>
      {historyTrigger && (
        <PomodoroHistoryModal
          logs={effectiveLogs}
          todayDate={todayKey}
          portalTarget={historyTrigger.closest("dialog") ?? undefined}
          onClose={() => {
            setHistoryTrigger(null);
            requestAnimationFrame(() => historyTrigger.focus({ preventScroll: true }));
          }}
        />
      )}
    </>
  );
}

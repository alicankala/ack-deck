import { useEffect, useMemo, useState } from "react";
import {
  MODE_LABELS,
  clearMobilePomodoroTargetAndReset,
  resetMobilePomodoro,
  savePausedFocus,
  setMobilePomodoroAutoBreaks,
  setMobilePomodoroTarget,
  switchMobilePomodoroMode,
  syncMobilePomodoroDay,
  syncMobilePomodoroTargetWorkedMinutes,
  toggleMobilePomodoroPause,
  useMobilePomodoroStore,
  type MobilePomodoroTarget,
  type PomodoroMode,
} from "./mobilePomodoroStore";
import type { CloudRecord, Mutation } from "../../shared/phone";
import type { StudyBlock } from "../../shared/studyPrograms";
import type { AttendanceEntry } from "../../shared/studyAttendance";
import {
  loadPomodoroLogs,
  mergePomodoroLogLists,
  type PomodoroLogDay,
} from "../../shared/pomodoroHistory";
import {
  buildTodayStudyTargets,
  derivePomodoroDisplay,
  derivePomodoroTodayStats,
  resolvePomodoroTargetAction,
} from "../../shared/pomodoroState";
import { PomodoroHistoryModal } from "../../shared/PomodoroHistoryModal";

export type { PomodoroMode, MobilePomodoroTarget };

function localTodayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function MobilePomodoroCard({
  todayStudyBlocks = [],
  attendance = {},
  records = [],
}: {
  todayStudyBlocks?: StudyBlock[];
  attendance?: Record<string, AttendanceEntry>;
  records?: CloudRecord[];
  onSave?: (mutation: Mutation) => Promise<void>;
} = {}) {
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
  } = useMobilePomodoroStore();
  const [showHistory, setShowHistory] = useState(false);
  const [localLogs, setLocalLogs] = useState<PomodoroLogDay[]>(() => loadPomodoroLogs().entries);

  useEffect(() => {
    const refreshLocal = () => setLocalLogs(loadPomodoroLogs().entries);
    const onFocusOrVisible = () => {
      if (document.visibilityState === "hidden") return;
      syncMobilePomodoroDay();
      refreshLocal();
    };
    syncMobilePomodoroDay();
    window.addEventListener("ack-pomodoro-logs-changed", refreshLocal);
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      window.removeEventListener("ack-pomodoro-logs-changed", refreshLocal);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, []);

  const cloudLogs = useMemo(
    () =>
      records
        .filter(r => r.kind === "pomodoroLogs" && !r.deleted && r.data)
        .map(r => r.data as PomodoroLogDay),
    [records],
  );
  const todayKey = localTodayKey();
  const baseLogs = useMemo(
    () => mergePomodoroLogLists(cloudLogs, localLogs),
    [cloudLogs, localLogs],
  );
  const {
    effectiveLogs: mergedLogs,
    displaySessions,
    displayFocusMinutes,
    todayTargetMinutes,
  } = useMemo(
    () => derivePomodoroTodayStats(baseLogs, todayKey, completedSessions, completedFocusMinutes),
    [baseLogs, todayKey, completedSessions, completedFocusMinutes],
  );
  const todayTargetMinutesSig = JSON.stringify(todayTargetMinutes);

  const studyTargets: MobilePomodoroTarget[] = buildTodayStudyTargets(todayStudyBlocks, attendance);

  const studySignature = studyTargets.map(s => `${s.id}:${s.durationMinutes}:${s.label}`).join("|");
  const targetIsAttended = Boolean(target?.kind === "study" && attendance[target.id]?.status === "attended");
  useEffect(() => {
    const action = resolvePomodoroTargetAction({
      pendingConfirm,
      target,
      isRunning,
      targetIsAttended,
      mode,
      timeLeft,
      totalSeconds,
      manualFreeFocus,
      studies: studyTargets,
      todayTargetMinutes,
    });
    if (action.kind === "clear") clearMobilePomodoroTargetAndReset();
    else if (action.kind === "update") setMobilePomodoroTarget(action.target, false, true, action.workedMinutes);
    else if (action.kind === "autoSelect") setMobilePomodoroTarget(action.target, false, false, action.workedMinutes);
  }, [isRunning, mode, timeLeft, totalSeconds, target, targetIsAttended, pendingConfirm, manualFreeFocus, studySignature, todayTargetMinutesSig]);

  useEffect(() => {
    if (!isRunning && target?.id && todayTargetMinutes[target.id]) {
      syncMobilePomodoroTargetWorkedMinutes(todayTargetMinutes);
    }
  }, [isRunning, target?.id, todayTargetMinutesSig]);

  const {
    isPausedMidway,
    canSaveFocus,
    timeFormatted,
    targetProgressPercent,
    progressTitle,
    progressRatioLabel,
  } = derivePomodoroDisplay({ mode, timeLeft, totalSeconds, isRunning, target, targetRemainingSeconds });

  const ringRadius = 96;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const remainingRatio = totalSeconds > 0 ? Math.min(1, Math.max(0, timeLeft / totalSeconds)) : 1;
  const ringDashOffset = ringCircumference * (1 - remainingRatio);

  return (
    <article className="mobile-pomodoro-card mobile-pomodoro-page" aria-label="Pomodoro Sayacı">
      <header className="notebook-heading">
        <div>
          <h1>Pomodoro</h1>
          <p>
            {isRunning
              ? `${MODE_LABELS[mode].title} sürüyor`
              : displaySessions > 0 || displayFocusMinutes > 0
              ? `Bugün ${displaySessions} seans · ${displayFocusMinutes} dk`
              : "Odaklanmaya hazır"}
          </p>
        </div>
        {isRunning && (
          <span className="mobile-card-meta-pill is-live">Canlı</span>
        )}
      </header>

      {/* Mod Seçici */}
      <div className="mobile-pomodoro-modes" role="tablist" aria-label="Pomodoro modları">
        {(["pomodoro", "shortBreak", "longBreak"] as PomodoroMode[]).map(m => (
          <button
            type="button"
            key={m}
            className={`mobile-pomodoro-mode-btn ${mode === m ? "is-active" : ""}`}
            onClick={() => switchMobilePomodoroMode(m)}
            role="tab"
            aria-selected={mode === m}
          >
            <span>{MODE_LABELS[m].title}</span>
          </button>
        ))}
      </div>

      {/* Ana Odak Sahnesi */}
      <section className={`mobile-pomodoro-stage mode-${mode} ${isRunning ? "is-running" : ""}`}>
        {/* Dairesel SVG Sayaç Halkası */}
        <div className="mobile-pomodoro-ring-wrap">
          <svg className="mobile-pomodoro-ring-svg" viewBox="0 0 220 220" aria-hidden="true">
            <circle
              className="mobile-pomodoro-ring-track"
              cx="110"
              cy="110"
              r={ringRadius}
            />
            <circle
              className="mobile-pomodoro-ring-inner"
              cx="110"
              cy="110"
              r="82"
            />
            <circle
              className={`mobile-pomodoro-ring-arc mode-${mode}`}
              cx="110"
              cy="110"
              r={ringRadius}
              strokeDasharray={ringCircumference}
              strokeDashoffset={ringDashOffset}
            />
          </svg>
          <div className="mobile-pomodoro-ring-center">
            <span className="mobile-pomodoro-digits">{timeFormatted}</span>
            <span className={`mobile-pomodoro-badge mode-${mode}`}>{MODE_LABELS[mode].title}</span>
          </div>
        </div>

        {/* Bugünün Ders Programı / Serbest Odak Hapları */}
        {(studyTargets.length > 0 || target) && (
          <div className="mobile-pomodoro-target-pills" role="group" aria-label="Odak seçimi">
            <button
              type="button"
              className={`mobile-pomodoro-target-pill ${!target ? "is-active" : ""}`}
              onClick={() => setMobilePomodoroTarget(undefined, true)}
              disabled={isRunning}
            >
              Serbest · 25 dk
            </button>
            {studyTargets.map(s => (
              <button
                type="button"
                key={s.id}
                className={`mobile-pomodoro-target-pill ${target?.id === s.id ? "is-active" : ""}`}
                onClick={() => setMobilePomodoroTarget(s, false, false, todayTargetMinutes[s.id] ?? 0)}
                disabled={isRunning}
              >
                {s.label}{s.durationMinutes ? ` · ${s.durationMinutes} dk` : ""}
              </button>
            ))}
            {target && !studyTargets.some(s => s.id === target.id) && (target.kind !== "study" || target.id.endsWith(`:${todayKey}`)) && (
              <button
                type="button"
                className="mobile-pomodoro-target-pill is-active"
                disabled={isRunning}
              >
                {target.label}
              </button>
            )}
          </div>
        )}

        {/* Aktif Hedef İlerleme Barı */}
        <div className="mobile-pomodoro-target-progress">
          <div className="mobile-pomodoro-target-progress-meta">
            <strong className="mobile-pomodoro-target-name">{progressTitle}</strong>
            <span className="mobile-pomodoro-target-ratio">{progressRatioLabel}</span>
          </div>
          <div
            className="mobile-pomodoro-target-bar"
            role="progressbar"
            aria-valuenow={Math.round(targetProgressPercent)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Pomodoro ilerleme durumu"
          >
            <div
              className={`mobile-pomodoro-target-bar-fill mode-${mode}`}
              style={{ width: `${Math.round(targetProgressPercent)}%` }}
            />
          </div>
        </div>

        {/* Ana Kontroller */}
        <div className="mobile-pomodoro-controls">
          <button
            type="button"
            className={`mobile-pomodoro-action-btn ${isRunning ? "is-running" : ""}`}
            onClick={toggleMobilePomodoroPause}
            aria-label={isRunning ? "Sayacı duraklat" : isPausedMidway ? "Sayaca devam et" : "Sayacı başlat"}
          >
            {isRunning ? "Duraklat" : isPausedMidway ? "Devam Et" : "Başlat"}
          </button>
          {canSaveFocus && (
            <button type="button" className="mobile-pomodoro-sec-btn pomodoro-save" onClick={savePausedFocus}>
              Kaydet
            </button>
          )}
          <button
            type="button"
            className="mobile-pomodoro-sec-btn"
            onClick={resetMobilePomodoro}
            title="Sıfırla"
          >
            Sıfırla
          </button>
        </div>
      </section>

      {/* Alt Özet & Geçmiş Kutusu */}
      <section className="mobile-pomodoro-summary-card">
        <div className="mobile-pomodoro-footer">
          <div className="mobile-pomodoro-track">
            <span className="mobile-pomodoro-track-label">Döngü</span>
            {Array.from({ length: 4 }).map((_, i) => (
              <span
                key={i}
                className={`mobile-pomodoro-dot ${i < (displaySessions % 4) ? "is-done" : ""}`}
                aria-hidden="true"
              >
                {i < (displaySessions % 4) ? "●" : "○"}
              </span>
            ))}
            <span className="mobile-pomodoro-total-badge">Toplam {displaySessions}</span>
          </div>

          <label className="mobile-pomodoro-autobreak">
            <input
              type="checkbox"
              className="mobile-pomodoro-switch"
              checked={autoStartBreaks}
              onChange={e => setMobilePomodoroAutoBreaks(e.target.checked)}
            />
            <span>Oto mola</span>
          </label>
        </div>

        <button
          type="button"
          className="mobile-pomodoro-history-btn"
          onClick={() => setShowHistory(true)}
        >
          <span>Odak Geçmişi</span>
          <span aria-hidden="true">→</span>
        </button>
      </section>

      {showHistory && (
        <PomodoroHistoryModal
          logs={mergedLogs}
          todayDate={todayKey}
          onClose={() => setShowHistory(false)}
        />
      )}
    </article>
  );
}

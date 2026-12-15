import { useEffect, useMemo, useState } from "react";
import {
  MODE_LABELS,
  clearMobilePomodoroTargetAndReset,
  dismissMobilePomodoroConfirm,
  extendMobilePomodoro,
  requestMobilePomodoroConfirmDone,
  resetMobilePomodoro,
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
  const todayLiveLogs: PomodoroLogDay[] = useMemo(
    () =>
      completedSessions > 0 || completedFocusMinutes > 0
        ? [{ id: todayKey, date: todayKey, sessions: completedSessions, minutes: completedFocusMinutes ?? completedSessions * 25, updatedAt: Date.now() }]
        : [],
    [todayKey, completedSessions, completedFocusMinutes],
  );
  const mergedLogs = useMemo(
    () => mergePomodoroLogLists(mergePomodoroLogLists(cloudLogs, localLogs), todayLiveLogs),
    [cloudLogs, localLogs, todayLiveLogs],
  );
  const todayLog = mergedLogs.find(l => l.date === todayKey);
  const displaySessions = todayLog?.sessions ?? completedSessions;
  const displayFocusMinutes = todayLog?.minutes ?? (completedFocusMinutes ?? completedSessions * 25);
  const todayTargetMinutes = todayLog?.targetMinutes ?? {};
  const todayTargetMinutesSig = JSON.stringify(todayTargetMinutes);

  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;
  const timeFormatted = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  const isPausedMidway = !isRunning && timeLeft < totalSeconds && timeLeft > 0;
  const progressPercent =
    totalSeconds > 0 ? Math.min(100, Math.round(((totalSeconds - timeLeft) / totalSeconds) * 100)) : 0;

  const studyTargets: MobilePomodoroTarget[] = todayStudyBlocks
    .filter(b => attendance[b.id]?.status !== "attended")
    .map(b => ({
      kind: "study",
      id: b.id,
      label: `${b.label}${b.topic ? ` · ${b.topic}` : ""}`,
      durationMinutes: b.minutes,
    }));

  const studySignature = studyTargets.map(s => `${s.id}:${s.durationMinutes}:${s.label}`).join("|");
  const targetIsAttended = Boolean(target?.kind === "study" && attendance[target.id]?.status === "attended");
  useEffect(() => {
    if (pendingConfirm) return;
    if (target) {
      if (!isRunning && targetIsAttended) {
        clearMobilePomodoroTargetAndReset();
        return;
      }
      const updated = studyTargets.find(s => s.id === target.id);
      if (updated && (updated.durationMinutes !== target.durationMinutes || updated.label !== target.label)) {
        setMobilePomodoroTarget(updated, false, true, todayTargetMinutes[updated.id] ?? 0);
      }
      return;
    }
    if (!isRunning && mode === "pomodoro" && timeLeft === totalSeconds && !manualFreeFocus && studyTargets.length > 0) {
      setMobilePomodoroTarget(studyTargets[0], false, false, todayTargetMinutes[studyTargets[0].id] ?? 0);
    }
  }, [isRunning, mode, timeLeft, totalSeconds, target, targetIsAttended, pendingConfirm, manualFreeFocus, studySignature, todayTargetMinutesSig]);

  useEffect(() => {
    if (!isRunning && target?.id && todayTargetMinutes[target.id]) {
      syncMobilePomodoroTargetWorkedMinutes(todayTargetMinutes);
    }
  }, [isRunning, target?.id, todayTargetMinutesSig]);

  const isFocusMode = mode === "pomodoro";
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

  return (
    <article className="mobile-pomodoro-card" aria-label="Pomodoro Sayacı">
      <div className="mobile-pomodoro-header">
        <div className="mobile-pomodoro-title-group">
          <span className="mobile-pomodoro-icon" aria-hidden="true">🍅</span>
          <h3>Pomodoro Sayacı</h3>
        </div>
        <span className={`mobile-card-meta-pill ${isRunning ? "is-live" : ""}`}>
          {isRunning
            ? `${MODE_LABELS[mode].title} · ${timeFormatted}`
            : displaySessions > 0 || displayFocusMinutes > 0
            ? `Bugün ${displaySessions} seans · ${displayFocusMinutes} dk`
            : "Hazır"}
        </span>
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

      {/* Süre Bitimi Onay Şeridi */}
      {pendingConfirm && (
        <div className="mobile-pomodoro-confirm-banner" role="status">
          <span>
            <strong>{pendingConfirm.label}</strong> süresi doldu.
          </span>
          <div className="mobile-pomodoro-confirm-actions">
            <button
              type="button"
              className="mobile-pomodoro-confirm-btn"
              onClick={requestMobilePomodoroConfirmDone}
            >
              {pendingConfirm.kind === "study" ? "✓ Çalıştım İşaretle" : "✓ Tamamlandı"}
            </button>
            <button
              type="button"
              className="mobile-pomodoro-extend-btn"
              onClick={() => extendMobilePomodoro(15)}
            >
              +15 dk
            </button>
            <button
              type="button"
              className="mobile-pomodoro-dismiss-btn"
              onClick={dismissMobilePomodoroConfirm}
              aria-label="Kapat"
            >
              ✕
            </button>
          </div>
        </div>
      )}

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
            <span>{MODE_LABELS[m].icon}</span>
            <span>{MODE_LABELS[m].title}</span>
          </button>
        ))}
      </div>

      {/* Sayaç Göstergesi */}
      <div className="mobile-pomodoro-display">
        <span className="mobile-pomodoro-digits">{timeFormatted}</span>
        <span className={`mobile-pomodoro-badge mode-${mode}`}>{MODE_LABELS[mode].title}</span>
      </div>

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
        <button
          type="button"
          className="mobile-pomodoro-sec-btn"
          onClick={resetMobilePomodoro}
          title="Sıfırla"
        >
          Sıfırla
        </button>
      </div>

      {/* Döngü ve Oto Mola */}
      <div className="mobile-pomodoro-footer">
        <div className="mobile-pomodoro-track">
          <span className="mobile-pomodoro-track-label">Döngü:</span>
          {Array.from({ length: 4 }).map((_, i) => (
            <span
              key={i}
              className={`mobile-pomodoro-dot ${i < (displaySessions % 4) ? "is-done" : ""}`}
              aria-hidden="true"
            >
              {i < (displaySessions % 4) ? "🍅" : "○"}
            </span>
          ))}
          <span className="mobile-pomodoro-total-badge">Toplam {displaySessions}</span>
        </div>

        <label className="mobile-pomodoro-autobreak">
          <input
            type="checkbox"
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

import { useEffect, useMemo, useRef, useState } from "react";
import { CollapseChevron } from "./MobileShellParts";
import {
  MODE_LABELS,
  dismissMobilePomodoroConfirm,
  extendMobilePomodoro,
  requestMobilePomodoroConfirmDone,
  resetMobilePomodoro,
  setMobilePomodoroAutoBreaks,
  setMobilePomodoroTarget,
  switchMobilePomodoroMode,
  syncMobilePomodoroDay,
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
  mergePomodoroLogDay,
  mergePomodoroLogLists,
  type PomodoroLogDay,
} from "../../shared/pomodoroHistory";
import { PomodoroHistoryModal } from "../../shared/PomodoroHistoryModal";

export type { PomodoroMode, MobilePomodoroTarget };

function localTodayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function MobilePomodoroCard({
  isCollapsed,
  onToggleCollapse,
  todayStudyBlocks = [],
  attendance = {},
  records = [],
  onSave,
}: {
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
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
    autoStartBreaks,
    target,
    targetRemainingSeconds,
    pendingConfirm,
    manualFreeFocus,
  } = useMobilePomodoroStore();
  const [showHistory, setShowHistory] = useState(false);
  const [localLogs, setLocalLogs] = useState<PomodoroLogDay[]>(() => loadPomodoroLogs().entries);
  const recordsRef = useRef(records);
  recordsRef.current = records;
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  useEffect(() => {
    const refreshLocal = () => setLocalLogs(loadPomodoroLogs().entries);
    const onSessionCompleted = (event: Event) => {
      refreshLocal();
      const detail = (event as CustomEvent<{ date?: string; minutes?: number; entry?: PomodoroLogDay | null }>).detail;
      const saveFn = onSaveRef.current;
      if (!saveFn || !detail?.date || typeof detail.minutes !== "number") return;
      const dateStr = detail.date;
      const existingRow = recordsRef.current.find(r => r.kind === "pomodoroLogs" && r.id === dateStr && !r.deleted);
      const existingData = existingRow?.data as PomodoroLogDay | undefined;
      const addedMinutes = Math.max(1, Math.min(240, Math.round(detail.minutes)));
      const incremented: PomodoroLogDay = {
        id: dateStr,
        date: dateStr,
        sessions: Math.min(1000, (existingData?.sessions ?? 0) + 1),
        minutes: Math.min(5760, (existingData?.minutes ?? 0) + addedMinutes),
        updatedAt: Date.now(),
      };
      const merged = detail.entry ? mergePomodoroLogDay(incremented, detail.entry) : incremented;
      void saveFn({
        mutationId: crypto.randomUUID(),
        kind: "pomodoroLogs",
        id: dateStr,
        baseVersion: existingRow?.version ?? 0,
        data: merged,
        deleted: false,
      });
    };
    const onFocusOrVisible = () => {
      if (document.visibilityState === "hidden") return;
      syncMobilePomodoroDay();
    };
    syncMobilePomodoroDay();
    window.addEventListener("ack-pomodoro-logs-changed", refreshLocal);
    window.addEventListener("ack-mobile-pomodoro-session-completed", onSessionCompleted);
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      window.removeEventListener("ack-pomodoro-logs-changed", refreshLocal);
      window.removeEventListener("ack-mobile-pomodoro-session-completed", onSessionCompleted);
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
      completedSessions > 0
        ? [{ id: todayKey, date: todayKey, sessions: completedSessions, minutes: completedSessions * 25, updatedAt: Date.now() }]
        : [],
    [todayKey, completedSessions],
  );
  const mergedLogs = useMemo(
    () => mergePomodoroLogLists(mergePomodoroLogLists(cloudLogs, localLogs), todayLiveLogs),
    [cloudLogs, localLogs, todayLiveLogs],
  );
  const todayLog = mergedLogs.find(l => l.date === todayKey);
  const displaySessions = todayLog?.sessions ?? completedSessions;

  // Catch up any local mobile sessions completed while on another tab or while closed
  const pushedLocalRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const saveFn = onSaveRef.current;
    if (!saveFn || localLogs.length === 0) return;
    for (const local of localLogs) {
      const existingRow = records.find(r => r.kind === "pomodoroLogs" && r.id === local.id && !r.deleted);
      const cloud = existingRow?.data as PomodoroLogDay | undefined;
      if (!cloud || local.sessions > cloud.sessions || local.minutes > cloud.minutes) {
        const merged = cloud ? mergePomodoroLogDay(local, cloud) : local;
        const sig = `${merged.id}:${merged.sessions}:${merged.minutes}`;
        if (pushedLocalRef.current.has(sig)) continue;
        pushedLocalRef.current.add(sig);
        void saveFn({
          mutationId: crypto.randomUUID(),
          kind: "pomodoroLogs",
          id: merged.id,
          baseVersion: existingRow?.version ?? 0,
          data: merged,
          deleted: false,
        });
      }
    }
  }, [localLogs, records]);

  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;
  const timeFormatted = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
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
  useEffect(() => {
    if (pendingConfirm) return;
    if (target) {
      const updated = studyTargets.find(s => s.id === target.id);
      if (updated && (updated.durationMinutes !== target.durationMinutes || updated.label !== target.label)) {
        setMobilePomodoroTarget(updated, false, true);
      }
      return;
    }
    if (!isRunning && mode === "pomodoro" && timeLeft === totalSeconds && !manualFreeFocus && studyTargets.length > 0) {
      setMobilePomodoroTarget(studyTargets[0]);
    }
  }, [isRunning, mode, timeLeft, totalSeconds, target, pendingConfirm, manualFreeFocus, studySignature]);

  if (isCollapsed) {
    const collapsedTarget = target ?? studyTargets[0] ?? null;
    const collapsedSummary = isRunning
      ? `${timeFormatted} · ${target ? target.label : MODE_LABELS[mode].title}`
      : collapsedTarget
      ? `${collapsedTarget.label}${collapsedTarget.durationMinutes ? ` · ${collapsedTarget.durationMinutes} dk` : ""}`
      : displaySessions > 0
      ? `${displaySessions} seans tamamlandı`
      : "25 dk odak";
    return (
      <div
        className="mobile-collapsed-card"
        onClick={onToggleCollapse}
        role="button"
        tabIndex={0}
        aria-expanded={false}
        title="Pomodoro kartını genişletmek için tıkla"
      >
        <div className="mobile-collapsed-left">
          <span className="mobile-collapsed-icon" aria-hidden="true">🍅</span>
          <span className="mobile-collapsed-title">Pomodoro:</span>
          <span className="mobile-collapsed-text">{collapsedSummary}</span>
        </div>
        <span className="mobile-collapsed-arrow" aria-hidden="true"><CollapseChevron direction="down" /></span>
      </div>
    );
  }

  const isFocusMode = mode === "pomodoro";
  const elapsedInCurrentFocus = isFocusMode ? Math.max(0, totalSeconds - timeLeft) : 0;
  const hasTargetRemaining = Boolean(isFocusMode && target && targetRemainingSeconds && targetRemainingSeconds > 0);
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
        {onToggleCollapse && (
          <button
            type="button"
            className="mobile-card-collapse-btn"
            onClick={onToggleCollapse}
            title="Kartı daralt"
            aria-label="Pomodoro kartını daralt"
          >
            <CollapseChevron direction="up" />
          </button>
        )}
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
              onClick={() => setMobilePomodoroTarget(s)}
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
        >
          {isRunning ? "Duraklat" : "Başlat"}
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

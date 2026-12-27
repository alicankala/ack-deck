import { useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "./ConfirmDialog";
import {
  newStudyProgram,
  programToday,
  studyBlocks,
  type StudyProgram,
} from "./studyPrograms";
import { weekDates } from "./weeklyPlan";
import "./studyPrograms.css";
import { StudyProgramDialog } from "./StudyProgramEditor";
import "./studyProgramsEditor.css";

const WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"] as const;

function formatDurationTotal(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return `${h} sa ${m} dk`;
  if (h > 0) return `${h} sa`;
  return `${m} dk`;
}

function summarizeWeekdays(days: number[]): { summary: string | null; pills: string[] } {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  if (sorted.length === 7) return { summary: "Her gün", pills: [] };
  if (sorted.length === 5 && sorted[0] === 1 && sorted[4] === 5) {
    return { summary: "Hafta içi", pills: [] };
  }
  if (sorted.length === 2 && sorted[0] === 6 && sorted[1] === 7) {
    return { summary: "Hafta sonu", pills: [] };
  }
  return {
    summary: null,
    pills: sorted.map((d) => WEEKDAYS[d - 1] ?? String(d)),
  };
}

function formatEndDate(endDate: string | null): string {
  if (!endDate) return "Her hafta";
  const parsed = new Date(endDate + "T12:00:00");
  if (!Number.isFinite(parsed.getTime())) return endDate;
  return `${parsed.toLocaleDateString("tr-TR")} tarihine kadar`;
}

export function StudyPrograms({
  programs,
  onSave,
  onDelete,
  disabled = false,
  selectedId,
  onSelectionHandled,
  getReminder,
  onReminderChange,
  embedded = false,
  createSignal = 0,
}: {
  programs: StudyProgram[];
  onSave: (program: StudyProgram) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  disabled?: boolean;
  selectedId?: string | null;
  onSelectionHandled?: () => void;
  getReminder?: (id: string) => number | null;
  onReminderChange?: (id: string, lead: number | null) => void;
  embedded?: boolean;
  createSignal?: number;
}) {
  const [draft, setDraft] = useState<StudyProgram | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [gridViewIds, setGridViewIds] = useState<Record<string, boolean>>({});
  const lastCreateSignal = useRef(createSignal);

  useEffect(() => {
    if (createSignal !== lastCreateSignal.current) {
      lastCreateSignal.current = createSignal;
      if (!disabled && !busy && programs.length < 100) {
        setError("");
        setDraft(newStudyProgram());
      }
    }
  }, [createSignal, disabled, busy, programs.length]);

  useEffect(() => {
    if (selectedId) {
      const program = programs.find((p) => p.id === selectedId);
      if (program) {
        setDraft(structuredClone(program));
        setError("");
      }
      onSelectionHandled?.();
    }
  }, [selectedId, programs, onSelectionHandled]);

  async function action(run: () => Promise<void>, close = false) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await run();
      if (close) setDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Program kaydedilemedi; taslağın korunuyor.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const active = programs.filter((p) => p.active);
  const blocks = studyBlocks(active);
  const minutes = blocks.reduce((n, b) => n + b.minutes, 0);

  return (
    <section className={`sp-section${embedded ? " is-embedded" : ""}`} aria-label="Ders Programları">
      {!embedded && (
        <header className="sp-section-header">
          <div className="sp-section-title">
            <h2>Ders Programları</h2>
            <p className="sp-summary-text">
              {programs.length > 0
                ? `${active.length} aktif Â· Haftada ${formatDurationTotal(minutes)}`
                : "Haftalık çalışma düzenini tek yerde yönet."}
            </p>
          </div>
          <button
            type="button"
            className="sp-btn-primary"
            disabled={disabled || busy || programs.length >= 100}
            onClick={() => {
              setError("");
              setDraft(newStudyProgram());
            }}
          >
            + Yeni Program
          </button>
        </header>
      )}

      {!programs.length ? (
        <div className="sp-empty">
          <div className="sp-empty-icon" aria-hidden="true">
            ▦
          </div>
          <div className="sp-empty-copy">
            <strong>Henüz ders programı yok</strong>
            <p>Derslerini gün ve saatleriyle ekle; takvimine ve hatırlatıcılarına otomatik yerleşsin.</p>
          </div>
        </div>
      ) : (
        <div className="sp-list">
          {programs.map((p) => {
            const isGrid = Boolean(gridViewIds[p.id]);
            const canToggleGrid = p.sessions.length > 1;
            const sortedSessions = [...p.sessions].sort(
              (a, b) => (a.time || "99:99").localeCompare(b.time || "99:99") || a.subject.localeCompare(b.subject, "tr"),
            );
            return (
              <article className={`sp-card${p.active ? "" : " is-paused"}`} key={p.id}>
                <div className="sp-card-top">
                  <button
                    type="button"
                    className="sp-card-heading"
                    disabled={disabled || busy}
                    onClick={() => {
                      setDraft(structuredClone(p));
                      setError("");
                    }}
                  >
                    <span className={`sp-status-dot${p.active ? " is-active" : ""}`} aria-hidden="true" />
                    <div className="sp-card-title-wrap">
                      <h3>{p.name}</h3>
                      <span className="sp-card-meta">
                        {p.active ? formatEndDate(p.endDate) : "Duraklatıldı"}
                      </span>
                    </div>
                  </button>

                  <div className="sp-card-actions">
                    {canToggleGrid && (
                      <button
                        type="button"
                        className={`sp-btn-ghost${isGrid ? " is-active" : ""}`}
                        disabled={disabled || busy}
                        onClick={() =>
                          setGridViewIds((prev) => ({ ...prev, [p.id]: !prev[p.id] }))
                        }
                      >
                        {isGrid ? "Liste" : "Çizelge"}
                      </button>
                    )}
                    <button
                      type="button"
                      className="sp-btn-ghost"
                      disabled={disabled || busy}
                      onClick={() =>
                        void action(() => {
                          const nowMs = Date.now();
                          const today = programToday(p, nowMs);
                          const weekStart = weekDates(new Date(nowMs))[0];
                          const pausedBeforeWeek = programToday(p, p.updatedAt) < weekStart;
                          const nextStart =
                            !p.active &&
                            pausedBeforeWeek &&
                            p.startDate < today &&
                            (!p.endDate || p.endDate >= today)
                              ? today
                              : p.startDate;
                          return onSave({ ...p, active: !p.active, startDate: nextStart, updatedAt: nowMs });
                        })
                      }
                    >
                      {p.active ? "Duraklat" : "Başlat"}
                    </button>
                    <button
                      type="button"
                      className="sp-btn-ghost"
                      disabled={disabled || busy}
                      onClick={() => {
                        setDraft(structuredClone(p));
                        setError("");
                      }}
                    >
                      Düzenle
                    </button>
                    <button
                      type="button"
                      className="sp-btn-danger-ghost"
                      disabled={disabled || busy}
                      onClick={() => setDeleteConfirmId(deleteConfirmId === p.id ? null : p.id)}
                    >
                      Sil
                    </button>
                  </div>
                </div>

                {!isGrid ? (
                  <div className="sp-session-list" aria-label={`${p.name} dersleri`}>
                    {sortedSessions.map((s) => {
                      const days = summarizeWeekdays(s.weekdays);
                      return (
                        <div className="sp-session-row" key={s.id}>
                          <div className="sp-session-main">
                            <div className="sp-session-title">
                              <strong>{s.subject}</strong>
                              <span className="sp-session-time">
                                {s.time || "Gün içi"} · {s.minutes} dk
                              </span>
                            </div>
                            {s.topic && <span className="sp-session-topic">{s.topic}</span>}
                          </div>
                          <div className="sp-session-days">
                            {days.summary ? (
                              <span className="sp-day-pill is-summary">{days.summary}</span>
                            ) : (
                              days.pills.map((label) => (
                                <span className="sp-day-pill" key={label}>
                                  {label}
                                </span>
                              ))
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="sp-timetable" aria-label={`${p.name} haftalık ders çizelgesi`}>
                    {WEEKDAYS.map((dayName, idx) => {
                      const daySessions = p.sessions
                        .filter((s) => s.weekdays.includes(idx + 1))
                        .sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99"));
                      return (
                        <div
                          className={`sp-timetable-day${daySessions.length ? " has-sessions" : ""}`}
                          key={dayName}
                        >
                          <span className="sp-timetable-day-label">{dayName}</span>
                          {daySessions.length ? (
                            daySessions.map((s) => (
                              <div className="sp-timetable-slot" key={s.id}>
                                <small>
                                  {s.time || "Gün içi"} · {s.minutes} dk
                                </small>
                                <strong>{s.subject}</strong>
                                {s.topic && <span>{s.topic}</span>}
                              </div>
                            ))
                          ) : (
                            <small className="sp-timetable-free">—</small>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {error && !draft && (
        <p role="alert" className="sp-alert is-error">
          {error}
        </p>
      )}

      {draft && (
        <StudyProgramDialog
          key={draft.id}
          initial={draft}
          programs={programs}
          busy={busy || disabled}
          error={error}
          initialReminder={getReminder ? getReminder(draft.id) : null}
          onClose={() => setDraft(null)}
          onSave={(p, lead) =>
            void action(async () => {
              await onSave(p);
              onReminderChange?.(p.id, lead);
            }, true)
          }
          onDelete={
            programs.some((p) => p.id === draft.id)
              ? () => void action(() => onDelete(draft.id), true)
              : undefined
          }
        />
      )}
      {(() => {
        const pendingProgram = deleteConfirmId ? programs.find((p) => p.id === deleteConfirmId) : null;
        return (
          <ConfirmDialog
            open={Boolean(pendingProgram)}
            title="Ders programını sil"
            itemName={pendingProgram?.name}
            description="programı ve tüm çalışma blokları silinecek."
            busy={busy || disabled}
            onConfirm={() => {
              if (!pendingProgram) return;
              setDeleteConfirmId(null);
              void action(() => onDelete(pendingProgram.id));
            }}
            onCancel={() => setDeleteConfirmId(null)}
          />
        );
      })()}
    </section>
  );
}

export function StudyProgramsModal({
  programs,
  onSave,
  onDelete,
  disabled = false,
  selectedId,
  getReminder,
  onReminderChange,
  onClose,
}: {
  programs: StudyProgram[];
  onSave: (program: StudyProgram) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  disabled?: boolean;
  selectedId?: string | null;
  getReminder?: (id: string) => number | null;
  onReminderChange?: (id: string, lead: number | null) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [createSignal, setCreateSignal] = useState(0);

  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => {
      if (el?.open) el.close();
    };
  }, []);

  const active = programs.filter((p) => p.active);
  const blocks = studyBlocks(active);
  const minutes = blocks.reduce((n, b) => n + b.minutes, 0);
  const subtitle =
    programs.length > 0
      ? `${active.length} aktif Â· Haftada ${formatDurationTotal(minutes)}`
      : "Derslerini gün ve saatleriyle planla; takvimine otomatik yerleşsin.";

  return (
    <dialog
      ref={dialog}
      className="sp-dialog sp-modal-list"
      aria-labelledby="sp-modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        if (e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
          onClose();
        }
      }}
    >
      <header className="sp-dialog-header">
        <div className="sp-dialog-title">
          <h2 id="sp-modal-title">Ders Programları</h2>
          <p>{subtitle}</p>
        </div>
        <div className="sp-dialog-header-actions">
          <button
            type="button"
            className="sp-btn-primary"
            disabled={disabled || programs.length >= 100}
            onClick={() => setCreateSignal((n) => n + 1)}
          >
            + Yeni Program
          </button>
          <button type="button" className="sp-close-btn" aria-label="Kapat" onClick={onClose}>
            ×
          </button>
        </div>
      </header>
      <div className="sp-dialog-body">
        <StudyPrograms
          programs={programs}
          disabled={disabled}
          selectedId={selectedId}
          getReminder={getReminder}
          onReminderChange={onReminderChange}
          onSave={onSave}
          onDelete={onDelete}
          embedded
          createSignal={createSignal}
        />
      </div>
    </dialog>
  );
}


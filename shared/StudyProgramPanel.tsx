import { useEffect, useId, useRef, useState } from "react";
import {
  newStudyProgram,
  newStudySession,
  programToday,
  validStudyProgram,
  studyBlocks,
  studyConflicts,
  type StudyProgram,
  type StudySession,
} from "./studyPrograms";
import { weekDates } from "./weeklyPlan";
import "./studyPrograms.css";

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
                ? `${active.length} aktif · Haftada ${formatDurationTotal(minutes)}`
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
              (a, b) => a.time.localeCompare(b.time) || a.subject.localeCompare(b.subject, "tr"),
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

                {deleteConfirmId === p.id && (
                  <div className="sp-delete-confirm" role="alert">
                    <span>&ldquo;{p.name}&rdquo; silinsin mi?</span>
                    <div className="sp-delete-confirm-actions">
                      <button
                        type="button"
                        className="sp-btn-danger"
                        disabled={disabled || busy}
                        onClick={() => {
                          setDeleteConfirmId(null);
                          void action(() => onDelete(p.id));
                        }}
                      >
                        Evet, Sil
                      </button>
                      <button
                        type="button"
                        className="sp-btn-ghost"
                        disabled={disabled || busy}
                        onClick={() => setDeleteConfirmId(null)}
                      >
                        Vazgeç
                      </button>
                    </div>
                  </div>
                )}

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
                                {s.time} · {s.minutes} dk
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
                        .sort((a, b) => a.time.localeCompare(b.time));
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
                                  {s.time} · {s.minutes} dk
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
      ? `${active.length} aktif · Haftada ${formatDurationTotal(minutes)}`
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

function StudyProgramDialog({
  initial,
  programs,
  busy,
  error,
  initialReminder = null,
  onClose,
  onSave,
  onDelete,
}: {
  initial: StudyProgram;
  programs: StudyProgram[];
  busy: boolean;
  error: string;
  initialReminder?: number | null;
  onClose: () => void;
  onSave: (p: StudyProgram, reminderLead: number | null) => void;
  onDelete?: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [reminderLead, setReminderLead] = useState<number | null>(initialReminder);
  const [validation, setValidation] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();

  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => {
      if (el?.open) el.close();
    };
  }, []);

  const patch = (id: string, changes: Partial<StudySession>) =>
    setValue((v) => ({
      ...v,
      sessions: v.sessions.map((s) => (s.id === id ? { ...s, ...changes } : s)),
    }));

  const candidate = {
    ...value,
    name: value.name.trim(),
    sessions: value.sessions.map((s) => ({
      ...s,
      subject: s.subject.trim(),
      topic: s.topic.trim(),
    })),
    updatedAt: Date.now(),
  };

  const valid = validStudyProgram(candidate);
  const overlap =
    valid &&
    studyConflicts(
      [...programs.filter((p) => p.id !== value.id), { ...candidate, active: true }],
      new Date(value.startDate + "T12:00:00"),
    ).length > 0;

  return (
    <dialog
      ref={dialog}
      className="sp-dialog sp-modal-editor"
      aria-labelledby={heading}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onMouseDown={(e) => {
        if (busy || e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
          onClose();
        }
      }}
    >
      <header className="sp-dialog-header">
        <div className="sp-dialog-title">
          <h2 id={heading}>{onDelete ? "Programı Düzenle" : "Yeni Ders Programı"}</h2>
          <p>Haftalık ders bloklarını ekle; takvimine otomatik yerleşsin.</p>
        </div>
        <button
          type="button"
          className="sp-close-btn"
          aria-label="Program düzenleyicisini kapat"
          disabled={busy}
          onClick={onClose}
        >
          ×
        </button>
      </header>

      <form
        className="sp-editor-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          if (!valid) {
            setValidation(
              "Program adını, dersleri ve en az bir günü doldur. Süre 10–240 dakika olmalı ve blok aynı gün bitmeli.",
            );
            return;
          }
          onSave(candidate, reminderLead);
        }}
      >
        <div className="sp-dialog-body">
          <fieldset disabled={busy} className="sp-fields">
            <label className="sp-field">
              <span className="sp-label">Program Adı</span>
              <input
                autoFocus={
                  typeof window !== "undefined" && !window.matchMedia?.("(pointer: coarse)").matches
                }
                value={value.name}
                required
                maxLength={160}
                placeholder="Örn. Güz Dönemi Çalışma"
                onChange={(e) => setValue({ ...value, name: e.target.value })}
              />
            </label>

            <div className="sp-row-2">
              <label className="sp-field">
                <span className="sp-label">Başlangıç</span>
                <input
                  type="date"
                  required
                  value={value.startDate}
                  onChange={(e) => setValue({ ...value, startDate: e.target.value })}
                />
              </label>
              <label className="sp-field">
                <span className="sp-label">
                  Bitiş <small>· İsteğe bağlı</small>
                </span>
                <input
                  type="date"
                  min={value.startDate}
                  value={value.endDate ?? ""}
                  onChange={(e) => setValue({ ...value, endDate: e.target.value || null })}
                />
              </label>
            </div>

            <label className="sp-field">
              <span className="sp-label">Hatırlatma Bildirimi</span>
              <select
                value={reminderLead ?? "off"}
                onChange={(e) =>
                  setReminderLead(e.target.value === "off" ? null : Number(e.target.value))
                }
              >
                <option value="off">Bildirim yok</option>
                <option value="0">Ders vaktinde</option>
                <option value="15">15 dakika önce</option>
                <option value="30">30 dakika önce</option>
                <option value="60">1 saat önce</option>
              </select>
            </label>

            <div className="sp-editor-sessions">
              {value.sessions.map((s, index) => (
                <section className="sp-editor-session" key={s.id}>
                  <header className="sp-editor-session-head">
                    <strong>Ders {index + 1}</strong>
                    {value.sessions.length > 1 && (
                      <button
                        type="button"
                        className="sp-btn-danger-ghost"
                        onClick={() =>
                          setValue({
                            ...value,
                            sessions: value.sessions.filter((row) => row.id !== s.id),
                          })
                        }
                      >
                        Kaldır
                      </button>
                    )}
                  </header>

                  <label className="sp-field">
                    <span className="sp-label">Ders Adı</span>
                    <input
                      value={s.subject}
                      required
                      maxLength={160}
                      placeholder="Örn. Elektronik II"
                      onChange={(e) => patch(s.id, { subject: e.target.value })}
                    />
                  </label>

                  <div className="sp-field">
                    <div className="sp-label-row">
                      <span className="sp-label">Günler</span>
                      <div className="sp-quick-days">
                        <button
                          type="button"
                          className="sp-quick-day-chip"
                          onClick={() => patch(s.id, { weekdays: [1, 2, 3, 4, 5] })}
                        >
                          Hafta içi
                        </button>
                        <button
                          type="button"
                          className="sp-quick-day-chip"
                          onClick={() => patch(s.id, { weekdays: [1, 2, 3, 4, 5, 6, 7] })}
                        >
                          Her gün
                        </button>
                      </div>
                    </div>
                    <div className="sp-weekdays" role="group" aria-label={`Ders ${index + 1} günleri`}>
                      {WEEKDAYS.map((day, i) => {
                        const activeDay = s.weekdays.includes(i + 1);
                        return (
                          <button
                            type="button"
                            aria-pressed={activeDay}
                            key={day}
                            onClick={() =>
                              patch(s.id, {
                                weekdays: activeDay
                                  ? s.weekdays.filter((d) => d !== i + 1)
                                  : [...s.weekdays, i + 1].sort(),
                              })
                            }
                          >
                            {day}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="sp-row-2">
                    <label className="sp-field">
                      <span className="sp-label">Başlangıç Saati</span>
                      <input
                        type="time"
                        required
                        value={s.time}
                        onChange={(e) => patch(s.id, { time: e.target.value })}
                      />
                    </label>
                    <label className="sp-field">
                      <span className="sp-label">Süre (dk)</span>
                      <input
                        type="number"
                        required
                        min={10}
                        max={240}
                        step={5}
                        value={s.minutes}
                        onChange={(e) => patch(s.id, { minutes: Number(e.target.value) })}
                      />
                    </label>
                  </div>

                  <label className="sp-field">
                    <span className="sp-label">
                      Konu / Hedef <small>· İsteğe bağlı</small>
                    </span>
                    <input
                      value={s.topic}
                      maxLength={500}
                      placeholder="Örn. Türev konu tekrarı ve 20 soru"
                      onChange={(e) => patch(s.id, { topic: e.target.value })}
                    />
                  </label>
                </section>
              ))}
            </div>

            <button
              type="button"
              className="sp-add-session-btn"
              disabled={value.sessions.length >= 60}
              onClick={() => setValue({ ...value, sessions: [...value.sessions, newStudySession()] })}
            >
              + Ders bloğu ekle
            </button>
          </fieldset>

          {overlap && (
            <p className="sp-alert is-warning" role="status">
              Bazı çalışma saatleri çakışıyor. Kaydedebilirsin; takvimde çakışan bloklar işaretlenir.
            </p>
          )}
          {(error || validation) && (
            <p role="alert" className="sp-alert is-error">
              {error || validation}
            </p>
          )}
          {confirmDelete && (
            <div className="sp-delete-confirm" role="alert">
              <span>Bu program ve çalışma blokları silinsin mi?</span>
              <div className="sp-delete-confirm-actions">
                <button type="button" className="sp-btn-danger" disabled={busy} onClick={onDelete}>
                  Evet, Sil
                </button>
                <button
                  type="button"
                  className="sp-btn-ghost"
                  disabled={busy}
                  onClick={() => setConfirmDelete(false)}
                >
                  Vazgeç
                </button>
              </div>
            </div>
          )}
        </div>

        <footer className="sp-dialog-footer">
          {onDelete && (
            <button
              type="button"
              className="sp-btn-danger-ghost sp-footer-delete"
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
            >
              Programı Sil
            </button>
          )}
          <button type="button" className="sp-btn-ghost" disabled={busy} onClick={onClose}>
            Vazgeç
          </button>
          <button type="submit" className="sp-btn-primary" disabled={busy}>
            {busy ? "Kaydediliyor…" : "Kaydet"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

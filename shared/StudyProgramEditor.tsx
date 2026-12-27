import { useEffect, useId, useRef, useState } from "react";
import { ConfirmDialog } from "./ConfirmDialog";
import {
  newStudySession,
  validStudyProgram,
  studyConflicts,
  type StudyProgram,
  type StudySession,
} from "./studyPrograms";

const WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"] as const;

export function StudyProgramDialog({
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
              "Program adını, çalışma adını ve en az bir günü doldur. Süre 10–480 dakika olmalı; saat girildiyse blok aynı gün bitmeli.",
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
                    <strong>Çalışma {index + 1}</strong>
                    <div className="sp-quick-days">
                      <button
                        type="button"
                        className="sp-quick-day-chip"
                        onClick={() =>
                          patch(s.id, {
                            subject: "Genel Çalışma",
                            time: "",
                            weekdays: [1, 2, 3, 4, 5, 6, 7],
                          })
                        }
                      >
                        Genel Çalışma
                      </button>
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
                    </div>
                  </header>

                  <label className="sp-field">
                    <span className="sp-label">Ders / Çalışma Adı</span>
                    <input
                      value={s.subject}
                      required
                      maxLength={160}
                      placeholder="Örn. Elektronik II veya Genel Çalışma"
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
                      <div className="sp-label-row">
                        <span className="sp-label">
                          Başlangıç Saati <small>· İsteğe bağlı</small>
                        </span>
                        {s.time && (
                          <button
                            type="button"
                            className="sp-quick-day-chip"
                            onClick={() => patch(s.id, { time: "" })}
                          >
                            Gün içi
                          </button>
                        )}
                      </div>
                      <input
                        type="time"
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
                        max={480}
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
              + Çalışma bloğu ekle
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
      <ConfirmDialog
        open={confirmDelete}
        title="Ders programını sil"
        itemName={value.name.trim() || undefined}
        description="programı ve tüm çalışma blokları silinecek."
        busy={busy}
        onConfirm={() => {
          setConfirmDelete(false);
          onDelete?.();
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </dialog>
  );
}

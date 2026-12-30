import { useState, type FormEvent, type MutableRefObject, type ReactNode } from "react";
import { ExamDialog, buildExamTaskPayload, parseExamTask } from "../../shared/ExamDialog";
import { ReminderFields } from "../../shared/ReminderFields";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import { canEnableTaskReminder, defaultTodayTaskTime } from "../../shared/taskReminders";
import "../../shared/taskEditor.css";
import type { CloudRecord, PhoneTask } from "../../shared/phone";
import { useMobileSyncContext } from "./MobileSyncContext";


export type MobileFormDraftProps = {
  title: string;
  setTitle: (value: string) => void;
  date: string;
  setDate: (value: string) => void;
  time: string;
  setTime: (value: string) => void;
  reminder: boolean;
  setReminder: (value: boolean) => void;
  reminderLead: number;
  setReminderLead: (value: number) => void;
  reminderDaily: boolean;
  setReminderDaily: (value: boolean) => void;
  reminderTime: string | null;
  setReminderTime: (value: string | null) => void;
  hasRecurrence: boolean;
  recurrenceSection: ReactNode;
};

type MobileFormModalProps = {
  editorRef: MutableRefObject<HTMLElement | null>;
  editing: CloudRecord | null;
  draft: MobileFormDraftProps;
  onSubmit: (event: FormEvent) => void;
  onClose: () => void;
  onDeleted: (row: CloudRecord) => void;
};

function mobileDateKey(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toLocaleDateString("en-CA");
}

/** Bottom-sheet/modal editor for tasks. */
export function MobileFormModal({
  editorRef,
  editing,
  draft,
  onSubmit,
  onClose,
  onDeleted,
}: MobileFormModalProps) {
  const { busy, error, saveMutation: onSaveMutation, onError } = useMobileSyncContext();
  const {
    title,
    setTitle,
    date,
    setDate,
    time,
    setTime,
    reminder,
    setReminder,
    reminderLead,
    setReminderLead,
    reminderDaily,
    setReminderDaily,
    reminderTime,
    setReminderTime,
    hasRecurrence,
    recurrenceSection,
  } = draft;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const todayKey = mobileDateKey(0);
  const tomorrowKey = mobileDateKey(1);
  const canRemind = canEnableTaskReminder(date, time);
  const defaultTodayTime = () => defaultTodayTaskTime();

  const parsedExam = editing?.kind === "tasks" ? parseExamTask(editing.data as PhoneTask) : null;
  if (parsedExam && editing) {
    const prevTask = editing.data as PhoneTask;
    return (
      <ExamDialog
        key={editing.id}
        open
        initialExam={parsedExam}
        onClose={onClose}
        onSave={async (exam) => {
          const nextData = buildExamTaskPayload(exam, prevTask as unknown as Record<string, unknown>) as PhoneTask;
          await onSaveMutation({
            mutationId: crypto.randomUUID(),
            kind: "tasks",
            id: editing.id,
            baseVersion: editing.version,
            deleted: false,
            data: nextData,
          });
        }}
      />
    );
  }

  return (
    <section
      ref={editorRef}
      className="editor is-task-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="editor-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div>
        <div className="editor-heading">
          <h2 id="editor-title">{editing ? "Görevi Düzenle" : "Yeni Görev"}
          </h2>
          <button type="button" aria-label="Düzenleyiciyi kapat" disabled={busy} onClick={onClose}>
            ×
          </button>
        </div>

        <form className="ack-task-form" onSubmit={onSubmit}>
              <label className="ack-task-field">
                <span className="ack-task-label">Görev</span>
                <input
                  placeholder="Ne yapılacak?"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  maxLength={160}
                />
              </label>

              <div className="ack-task-field">
                <div className="ack-task-label-row">
                  <span className="ack-task-label">{hasRecurrence ? "Başlangıç & Saat" : "Tarih & Saat"}</span>
                  <span className="ack-task-quick-chips">
                    <button
                      type="button"
                      className={`ack-task-chip${date === todayKey ? " is-active" : ""}`}
                      onClick={() => {
                        setDate(todayKey);
                        if (!time) setTime(defaultTodayTime());
                      }}
                    >
                      Bugün
                    </button>
                    <button
                      type="button"
                      className={`ack-task-chip${date === tomorrowKey ? " is-active" : ""}`}
                      onClick={() => {
                        setDate(tomorrowKey);
                        if (!time) setTime("09:00");
                      }}
                    >
                      Yarın
                    </button>
                    {date && !hasRecurrence && (
                      <button
                        type="button"
                        className="ack-task-chip"
                        onClick={() => {
                          setDate("");
                          setReminder(false);
                        }}
                      >
                        Temizle
                      </button>
                    )}
                  </span>
                </div>
                <div className="ack-task-row-2">
                  <input
                    id="mobile-task-date"
                    aria-label={hasRecurrence ? "Başlangıç günü" : "Tarih"}
                    type="date"
                    value={date}
                    onChange={(e) => {
                      setDate(e.target.value);
                      if (!e.target.value) setReminder(false);
                    }}
                  />
                  <input
                    aria-label="Saat"
                    type="time"
                    value={time}
                    onChange={(e) => {
                      setTime(e.target.value);
                      if (!e.target.value) setReminder(false);
                    }}
                  />
                </div>
              </div>

              {recurrenceSection}

              <ReminderFields
                value={{
                  reminder,
                  reminderLeadMinutes: reminderLead,
                  reminderDaily,
                  reminderTime,
                }}
                canRemind={canRemind}
                allowDaily={false}
                isRecurring={hasRecurrence}
                defaultLeadMinutes={0}
                defaultTime={time || undefined}
                disabled={busy}
                onChange={(next) => {
                  setReminder(next.reminder);
                  setReminderLead(next.reminderLeadMinutes);
                  setReminderDaily(next.reminderDaily);
                  setReminderTime(next.reminderTime);
                }}
              />

              <div className={`ack-task-actions${editing ? " has-delete" : ""}`}>
                <button
                  type="button"
                  className="ack-task-btn ack-task-btn-secondary"
                  disabled={busy}
                  onClick={onClose}
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  className="ack-task-btn ack-task-btn-primary"
                  disabled={busy}
                >
                  Kaydet
                </button>
                {editing && (
                  <button
                    type="button"
                    className="ack-task-btn ack-task-btn-danger"
                    disabled={busy}
                    onClick={() => setConfirmDelete(true)}
                  >
                    Görevi Sil
                  </button>
                )}
              </div>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </form>
      </div>
      <ConfirmDialog
        open={Boolean(editing && confirmDelete)}
        title="Görevi sil"
        itemName={title.trim() || undefined}
        description="silinecek."
        busy={busy}
        onConfirm={() => {
          if (!editing) return;
          setConfirmDelete(false);
          void onSaveMutation({
            mutationId: crypto.randomUUID(),
            kind: editing.kind,
            id: editing.id,
            baseVersion: editing.version,
            data: null,
            deleted: true,
          })
            .then(() => onDeleted(editing))
            .catch((e) => onError(e.message));
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </section>
  );
}

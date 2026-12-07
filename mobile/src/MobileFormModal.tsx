import { useState, type FormEvent, type MutableRefObject, type ReactNode } from "react";
import { ExamDialog, formatExamTaskText, parseExamTask } from "../../shared/ExamDialog";
import { ReminderFields } from "../../shared/ReminderFields";
import { DeleteConfirmBar } from "../../shared/DeleteConfirmBar";
import { zonedAt } from "../../shared/recurrence";
import "../../shared/taskEditor.css";
import type { CloudRecord, Mutation, PhoneTask } from "../../shared/phone";

export type MobileFormKind = "task" | "link" | "ai_prompt" | "text";

type MobileFormModalProps = {
  editorRef: MutableRefObject<HTMLElement | null>;
  form: MobileFormKind;
  editing: CloudRecord | null;
  busy: boolean;
  sending: boolean;
  error: string;
  title: string;
  setTitle: (value: string) => void;
  content: string;
  setContent: (value: string) => void;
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
  onResetFormRequestId: () => void;
  onSubmit: (event: FormEvent) => void;
  onClose: () => void;
  onSaveMutation: (mutation: Mutation) => Promise<void>;
  onDeleted: (row: CloudRecord) => void;
  onError: (message: string) => void;
};

function mobileDateKey(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toLocaleDateString("en-CA");
}

/** Bottom-sheet/modal editor for tasks, links, text drops, and ACK AI quick messages. */
export function MobileFormModal({
  editorRef,
  form,
  editing,
  busy,
  sending,
  error,
  title,
  setTitle,
  content,
  setContent,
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
  onResetFormRequestId,
  onSubmit,
  onClose,
  onSaveMutation,
  onDeleted,
  onError,
}: MobileFormModalProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isTask = form === "task";
  const todayKey = mobileDateKey(0);
  const tomorrowKey = mobileDateKey(1);
  const canRemind = Boolean(date && time);
  const defaultTodayTime = () => {
    const h = Math.min(23, new Date().getHours() + 1);
    return `${String(h).padStart(2, "0")}:00`;
  };

  const parsedExam = isTask && editing?.kind === "tasks" ? parseExamTask(editing.data as PhoneTask) : null;
  if (parsedExam && editing) {
    const prevTask = editing.data as PhoneTask;
    return (
      <ExamDialog
        key={editing.id}
        open
        initialExam={parsedExam}
        onClose={onClose}
        onSave={async (exam) => {
          const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Istanbul";
          const dueTime = exam.time || "10:00";
          const nextData: PhoneTask = {
            ...prevTask,
            text: formatExamTaskText(exam),
            dueDate: exam.date,
            dueTime,
            reminder: exam.reminder,
            reminderLeadMinutes: exam.leadMinutes,
            timezone,
            dueAt: zonedAt(exam.date, dueTime, timezone),
          };
          if (exam.reminderDaily) nextData.reminderDaily = true;
          else delete nextData.reminderDaily;
          if (exam.reminderTime) nextData.reminderTime = exam.reminderTime;
          else delete nextData.reminderTime;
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
      className={`editor${isTask ? " is-task-modal" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="editor-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div>
        <div className="editor-heading">
          <h2 id="editor-title">
            {isTask
              ? editing
                ? "Görevi Düzenle"
                : "Yeni Görev"
              : form === "link"
              ? "Link Gönder"
              : form === "ai_prompt"
              ? "ACK AI'a Mesaj Bırak"
              : "Metin Gönder"}
          </h2>
          <button type="button" aria-label="Düzenleyiciyi kapat" disabled={busy} onClick={onClose}>
            ×
          </button>
        </div>

        <form className={isTask ? "ack-task-form" : undefined} onSubmit={onSubmit}>
          {isTask ? (
            <>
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
                  <span className="ack-task-label">Tarih & Saat</span>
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

              {editing && confirmDelete && (
                <DeleteConfirmBar
                  label="Bu görev silinsin mi?"
                  busy={busy}
                  onConfirm={() => {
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
              )}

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
                {editing && !confirmDelete && (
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
            </>
          ) : (
            <>
              <label>
                {form === "link" ? "Web adresi" : "İçerik"}
                <textarea
                  disabled={busy || sending}
                  value={content}
                  onChange={(e) => {
                    setContent(e.target.value);
                    onResetFormRequestId();
                  }}
                  required
                  maxLength={20000}
                />
              </label>
              <div className="actions">
                <button disabled={busy}>Gönder</button>
                <button type="button" disabled={busy} onClick={onClose}>
                  İptal
                </button>
              </div>
            </>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </form>
      </div>
    </section>
  );
}

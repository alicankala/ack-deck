import { useEffect, useRef, useState, type FormEvent } from "react";
import { EditorDialog } from "./EditorDialog";
import { ExamDialog, formatExamTaskText, parseExamTask } from "../../shared/ExamDialog";
import { ReminderFields } from "../../shared/ReminderFields";
import { RecurrenceFields } from "../../shared/RecurrenceFields";
import "../../shared/taskEditor.css";
import { saveTaskDraft } from "../taskActions";
import { loadTasks, localDateKey, type Task } from "../taskStore";

type TaskEditorDialogProps = {
  task: Task;
  isExisting: boolean;
  locked?: boolean;
  onClose: () => void;
  onSaved: (nextTasks: Task[]) => void;
};

/** Shared modal editor for creating or editing a desktop task record. */
export function TaskEditorDialog({
  task,
  isExisting,
  locked = false,
  onClose,
  onSaved,
}: TaskEditorDialogProps) {
  const [draft, setDraft] = useState<Task>(() => ({ ...task }));
  const [error, setError] = useState("");
  const editorOriginal = useRef<Task | null>(null);

  useEffect(() => {
    setDraft({ ...task });
    setError("");
    editorOriginal.current = loadTasks().entries.find((t) => t.id === task.id) ?? null;
  }, [task.id]);

  const todayKey = localDateKey();
  const tomorrowKey = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return localDateKey(d);
  })();
  const defaultTodayTime = () => {
    const h = Math.min(23, new Date().getHours() + 1);
    return `${String(h).padStart(2, "0")}:00`;
  };

  const canRemind = Boolean(draft.dueDate && draft.dueTime);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    const result = saveTaskDraft(draft, editorOriginal.current);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onSaved(result.next);
    onClose();
  }

  const parsedExam = isExisting ? parseExamTask(task) : null;

  if (parsedExam) {
    return (
      <ExamDialog
        open
        initialExam={parsedExam}
        onClose={onClose}
        onSave={async (exam) => {
          if (locked) return;
          const nextDraft: Task = {
            ...draft,
            text: formatExamTaskText(exam),
            dueDate: exam.date,
            dueTime: exam.time,
            reminder: exam.reminder,
            reminderLeadMinutes: exam.leadMinutes,
            reminderDaily: exam.reminderDaily ? true : undefined,
            reminderTime: exam.reminderTime,
          };
          const result = saveTaskDraft(nextDraft, editorOriginal.current);
          if (!result.ok) throw new Error(result.error);
          onSaved(result.next);
        }}
      />
    );
  }

  return (
    <EditorDialog
      title={isExisting ? "Görevi Düzenle" : "Yeni Görev"}
      className="task-editor-dialog"
      onClose={onClose}
      error={error}
    >
      <form
        className="task-editor ack-task-form"
        onSubmit={handleSubmit}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
        }}
        aria-label="Görev düzenleyici"
      >
        <label className="ack-task-field">
          <span className="ack-task-label">Görev</span>
          <input
            autoFocus
            placeholder="Ne yapılacak?"
            value={draft.text}
            onChange={(event) => setDraft({ ...draft, text: event.target.value })}
            maxLength={160}
            required
          />
        </label>

        <div className="ack-task-row-2">
          <div className="ack-task-field">
            <div className="ack-task-label-row">
              <label className="ack-task-label" htmlFor="desktop-task-date">
                {draft.recurrence ? "Başlangıç günü" : "Tarih"}
              </label>
              <span className="ack-task-quick-chips">
                <button
                  type="button"
                  className={`ack-task-chip${draft.dueDate === todayKey ? " is-active" : ""}`}
                  onClick={() =>
                    setDraft({ ...draft, dueDate: todayKey, dueTime: draft.dueTime || defaultTodayTime() })
                  }
                >
                  Bugün
                </button>
                <button
                  type="button"
                  className={`ack-task-chip${draft.dueDate === tomorrowKey ? " is-active" : ""}`}
                  onClick={() =>
                    setDraft({ ...draft, dueDate: tomorrowKey, dueTime: draft.dueTime || "09:00" })
                  }
                >
                  Yarın
                </button>
                {draft.dueDate && !draft.recurrence && (
                  <button
                    type="button"
                    className="ack-task-chip"
                    onClick={() => setDraft({ ...draft, dueDate: null, reminder: false })}
                  >
                    Temizle
                  </button>
                )}
              </span>
            </div>
            <input
              id="desktop-task-date"
              type="date"
              value={draft.dueDate ?? ""}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  dueDate: event.target.value || null,
                  reminder: event.target.value ? draft.reminder : false,
                })
              }
            />
          </div>

          <div className="ack-task-field">
            <div className="ack-task-label-row">
              <label className="ack-task-label" htmlFor="desktop-task-time">
                Saat
              </label>
            </div>
            <input
              id="desktop-task-time"
              type="time"
              value={draft.dueTime ?? ""}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  dueTime: event.target.value || null,
                  reminder: event.target.value ? draft.reminder : false,
                })
              }
            />
          </div>
        </div>

        <RecurrenceFields
          key={draft.id}
          value={draft.recurrence ?? null}
          date={draft.dueDate ?? ""}
          time={draft.dueTime ?? ""}
          onChange={(recurrence) => {
            const normalizeReminder =
              Boolean(recurrence) && (Boolean(draft.reminderDaily) || (draft.reminderLeadMinutes ?? 0) >= 1440);
            setDraft({
              ...draft,
              recurrence,
              ...(recurrence
                ? {
                    dueDate: draft.dueDate || recurrence.start,
                    dueTime: draft.dueTime || recurrence.time,
                  }
                : {}),
              ...(normalizeReminder
                ? {
                    reminderDaily: undefined,
                    reminderLeadMinutes: 0,
                    reminderTime: undefined,
                  }
                : {}),
            });
          }}
        />

        <ReminderFields
          value={{
            reminder: draft.reminder ?? false,
            reminderLeadMinutes: draft.reminderLeadMinutes ?? 0,
            reminderDaily: draft.reminderDaily ?? false,
            reminderTime: draft.reminderTime ?? null,
          }}
          canRemind={canRemind}
          allowDaily={false}
          isRecurring={Boolean(draft.recurrence)}
          defaultLeadMinutes={0}
          defaultTime={draft.dueTime ?? undefined}
          onChange={(next) =>
            setDraft({
              ...draft,
              reminder: next.reminder,
              reminderLeadMinutes: next.reminderLeadMinutes,
              reminderDaily: next.reminderDaily || undefined,
              reminderTime: next.reminderTime ?? undefined,
            })
          }
        />

        <div className="ack-task-actions">
          <button className="ack-task-btn ack-task-btn-secondary" type="button" onClick={onClose}>
            Vazgeç
          </button>
          <button className="ack-task-btn ack-task-btn-primary" type="submit" disabled={locked}>
            Kaydet
          </button>
        </div>
      </form>
    </EditorDialog>
  );
}

import { useEffect, useRef, useState, type FormEvent } from "react";
import { EditorDialog } from "./EditorDialog";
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
                  onClick={() => setDraft({ ...draft, dueDate: todayKey })}
                >
                  Bugün
                </button>
                <button
                  type="button"
                  className={`ack-task-chip${draft.dueDate === tomorrowKey ? " is-active" : ""}`}
                  onClick={() => setDraft({ ...draft, dueDate: tomorrowKey })}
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

          <label className="ack-task-field">
            <span className="ack-task-label">Saat</span>
            <input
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
          </label>
        </div>

        <RecurrenceFields
          key={draft.id}
          value={draft.recurrence ?? null}
          date={draft.dueDate ?? ""}
          time={draft.dueTime ?? ""}
          onChange={(recurrence) =>
            setDraft({
              ...draft,
              recurrence,
              ...(recurrence
                ? {
                    dueDate: draft.dueDate || recurrence.start,
                    dueTime: draft.dueTime || recurrence.time,
                  }
                : {}),
            })
          }
        />

        <div className={`ack-reminder-card${draft.reminder ? " is-enabled" : ""}`}>
          <label className={`ack-reminder-row${!canRemind ? " is-disabled" : ""}`}>
            <span className="ack-reminder-copy">
              <span className="ack-reminder-title">Hatırlatma</span>
              {!canRemind && (
                <span className="ack-reminder-sub">Hatırlatma için tarih ve saat seç</span>
              )}
            </span>
            <span className="ack-switch">
              <input
                type="checkbox"
                checked={draft.reminder ?? false}
                disabled={!canRemind}
                onChange={(event) => setDraft({ ...draft, reminder: event.target.checked })}
              />
              <span className="ack-switch-track" aria-hidden="true" />
            </span>
          </label>

          {draft.reminder && (
            <label className="ack-task-field ack-reminder-lead">
              <span className="ack-task-label">Ne zaman hatırlat?</span>
              <select
                value={draft.reminderLeadMinutes ?? 0}
                onChange={(e) => setDraft({ ...draft, reminderLeadMinutes: Number(e.target.value) })}
              >
                <option value="0">Görev saatinde</option>
                <option value="15">15 dakika önce</option>
                <option value="60">1 saat önce</option>
                <option value="1440">1 gün önce</option>
                {draft.reminderLeadMinutes &&
                  ![0, 15, 60, 1440].includes(draft.reminderLeadMinutes) && (
                    <option value={draft.reminderLeadMinutes}>
                      {draft.reminderLeadMinutes} dakika önce
                    </option>
                  )}
              </select>
            </label>
          )}
        </div>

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

import { zonedAt } from "./recurrence";
import { useState, useRef, useEffect, type FormEvent } from "react";
import { ReminderFields, type ReminderConfig } from "./ReminderFields";
import "./planner.css";

export type ExamType = "Vize" | "Final" | "Büt" | "Quiz" | "Ödev";

export type ExamDraft = {
  type: ExamType;
  course: string;
  date: string;
  time: string;
  room: string;
  notes: string;
  reminder: boolean;
  leadMinutes: number;
  reminderDaily: boolean;
  reminderTime: string | null;
};

export function formatExamTaskText(exam: Pick<ExamDraft, "type" | "course" | "room" | "notes">): string {
  return `[${exam.type}] ${exam.course}${exam.room ? ` (${exam.room})` : ""}${exam.notes ? ` - ${exam.notes}` : ""}`;
}

export function buildExamTaskPayload(exam: ExamDraft, existing?: Record<string, unknown>) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Istanbul";
  const dueTime = exam.time || (exam.type === "Ödev" ? "23:59" : "10:00");
  const base = existing ? { ...existing } : {};
  delete base.reminderDaily;
  delete base.reminderTime;
  return {
    ...base,
    text: formatExamTaskText(exam),
    completed: existing ? Boolean(existing.completed) : false,
    dueDate: exam.date,
    dueTime,
    priority: (existing?.priority === "normal" ? "normal" : "important") as "normal" | "important",
    reminder: exam.reminder,
    reminderLeadMinutes: exam.leadMinutes,
    ...(exam.reminderDaily ? { reminderDaily: true } : {}),
    ...(exam.reminderTime ? { reminderTime: exam.reminderTime } : {}),
    dueAt: zonedAt(exam.date, dueTime, timezone),
    timezone,
  };
}

export function examTaskData(exam: ExamDraft) {
  return buildExamTaskPayload(exam);
}

export function parseExamTask(task: {
  text?: string | null;
  dueDate?: string | null;
  dueTime?: string | null;
  reminder?: boolean;
  reminderLeadMinutes?: number;
  reminderDaily?: boolean;
  reminderTime?: string | null;
}): ExamDraft | null {
  const raw = (task.text ?? "").trim();
  const match = raw.match(/^(?:🎓\s*)?\[(Vize|Final|Büt|Quiz|Ödev|Sınav)\]\s*(.+)$/);
  if (!match) return null;
  const rawType = match[1];
  const type: ExamType = rawType === "Sınav" ? "Vize" : (rawType as ExamType);
  let rest = match[2].trim();
  let notes = "";
  const noteIdx = rest.lastIndexOf(" - ");
  if (noteIdx > 0) {
    notes = rest.slice(noteIdx + 3).trim();
    rest = rest.slice(0, noteIdx).trim();
  }
  let room = "";
  const roomMatch = rest.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  if (roomMatch && roomMatch[1].trim()) {
    rest = roomMatch[1].trim();
    room = roomMatch[2].trim();
  }
  const defaultTime = type === "Ödev" ? "23:59" : "10:00";
  const time = task.dueTime || defaultTime;
  return {
    type,
    course: rest,
    date: task.dueDate || new Date().toISOString().slice(0, 10),
    time,
    room,
    notes,
    reminder: Boolean(task.reminder),
    leadMinutes: typeof task.reminderLeadMinutes === "number" ? task.reminderLeadMinutes : 1440,
    reminderDaily: Boolean(task.reminderDaily),
    reminderTime: task.reminderTime ?? time,
  };
}

export function ExamDialog({
  open,
  initialDate,
  initialExam,
  onClose,
  onSave,
}: {
  open: boolean;
  initialDate?: string;
  initialExam?: ExamDraft | null;
  onClose: () => void;
  onSave: (exam: ExamDraft) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [examType, setExamType] = useState<ExamType>(() => initialExam?.type ?? "Vize");
  const [course, setCourse] = useState(() => initialExam?.course ?? "");
  const [date, setDate] = useState(() => initialExam?.date || initialDate || new Date().toISOString().slice(0, 10));
  const [time, setTime] = useState(() => initialExam?.time || "10:00");
  const [room, setRoom] = useState(() => initialExam?.room ?? "");
  const [notes, setNotes] = useState(() => initialExam?.notes ?? "");
  const [reminderCfg, setReminderCfg] = useState<ReminderConfig>(() =>
    initialExam
      ? {
          reminder: initialExam.reminder,
          reminderLeadMinutes: initialExam.leadMinutes,
          reminderDaily: initialExam.reminderDaily,
          reminderTime: initialExam.reminderTime,
        }
      : {
          reminder: true,
          reminderLeadMinutes: 1440,
          reminderDaily: false,
          reminderTime: "10:00",
        },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const isEditing = Boolean(initialExam);

  useEffect(() => {
    if (!open) return;
    const el = dialog.current;
    if (el && !el.open) el.showModal();

    const body = document.body;
    const alreadyLocked = body.style.position === "fixed";
    const scrollY = window.scrollY;
    const prev = {
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      overflow: body.style.overflow,
    };

    if (!alreadyLocked) {
      body.style.position = "fixed";
      body.style.top = `-${scrollY}px`;
      body.style.left = "0";
      body.style.right = "0";
      body.style.width = "100%";
      body.style.overflow = "hidden";
    }

    return () => {
      if (el?.open) el.close();
      if (!alreadyLocked) {
        body.style.position = prev.position;
        body.style.top = prev.top;
        body.style.left = prev.left;
        body.style.right = prev.right;
        body.style.width = prev.width;
        body.style.overflow = prev.overflow;
        if (scrollY > 0) window.scrollTo(0, scrollY);
      }
    };
  }, [open]);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!course.trim()) {
      setError("Lütfen ders adını girin.");
      return;
    }
    if (!date) {
      setError("Lütfen sınav tarihini seçin.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onSave({
        type: examType,
        course: course.trim(),
        date,
        time,
        room: room.trim(),
        notes: notes.trim(),
        reminder: reminderCfg.reminder,
        leadMinutes: reminderCfg.reminderLeadMinutes,
        reminderDaily: reminderCfg.reminderDaily,
        reminderTime: reminderCfg.reminderTime,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sınav kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="study-dialog exam-dialog-modal"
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
      <header className="study-dialog-heading">
        <div>
          <h2>{isEditing ? `🎓 ${examType} Düzenle` : "🎓 Sınav Tarihi Ekle"}</h2>
          <p>Takvime ve bildirimlere eklenir; sınav günlerinde mor rozetle öne çıkar.</p>
        </div>
        <button type="button" aria-label="Kapat" onClick={onClose}>
          ×
        </button>
      </header>

      <form onSubmit={handleSubmit}>
        <div className="study-modal-body">
          {error && <p className="planner-error">{error}</p>}

          <div className="exam-type-selector">
            {(["Vize", "Final", "Büt", "Quiz", "Ödev"] as const).map((t) => (
              <button
                type="button"
                key={t}
                className={`exam-type-pill ${examType === t ? "is-active" : ""}`}
                onClick={() => {
                  setExamType(t);
                  if (t === "Ödev" && time === "10:00") setTime("23:59");
                  else if (t !== "Ödev" && time === "23:59") setTime("10:00");
                }}
              >
                {t}
              </button>
            ))}
          </div>

          <fieldset className="study-fields">
            <label>
              <span>Ders Adı *</span>
              <input
                type="text"
                required
                value={course}
                onChange={(e) => setCourse(e.target.value)}
                placeholder="Örn. Matematik 1, Algoritmalar"
                maxLength={120}
              />
            </label>

            <div className="study-date-fields">
              <label>
                <span>{examType === "Ödev" ? "Son Teslim Tarihi *" : "Sınav Tarihi *"}</span>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              <label>
                <span>Saat *</span>
                <input
                  type="time"
                  required
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                />
              </label>
            </div>

            <label>
              <span>{examType === "Ödev" ? "Teslim Yeri / Platform" : "Sınav Salonu / Konum"}</span>
              <input
                type="text"
                value={room}
                onChange={(e) => setRoom(e.target.value)}
                placeholder={examType === "Ödev" ? "örn. Teams, OYS, Moodle" : "örn. D204, Amfi 1"}
                maxLength={60}
              />
            </label>

            <ReminderFields
              value={reminderCfg}
              canRemind={Boolean(date && time)}
              allowDaily={true}
              defaultTime={time}
              disabled={busy}
              onChange={setReminderCfg}
            />

            <label>
              <span>Notlar / Gereksinimler</span>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Örn. Formül kağıdı serbest"
                maxLength={200}
              />
            </label>
          </fieldset>
        </div>

        <footer className="study-dialog-actions">
          <button type="button" disabled={busy} onClick={onClose} className="planner-secondary">
            Vazgeç
          </button>
          <button type="submit" disabled={busy} className="planner-primary">
            {busy ? "Kaydediliyor…" : isEditing ? "Kaydet" : `🎓 ${examType} Ekle`}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

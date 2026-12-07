import { useState, useRef, useEffect, type FormEvent } from "react";
import { ReminderFields, type ReminderConfig } from "./ReminderFields";

export type ExamDraft = {
  type: string;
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

export function ExamDialog({
  open,
  initialDate,
  onClose,
  onSave,
}: {
  open: boolean;
  initialDate?: string;
  onClose: () => void;
  onSave: (exam: ExamDraft) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [examType, setExamType] = useState<"Vize" | "Final" | "Büt" | "Quiz" | "Ödev">("Vize");
  const [course, setCourse] = useState("");
  const [date, setDate] = useState(() => initialDate || new Date().toISOString().slice(0, 10));
  const [time, setTime] = useState("10:00");
  const [room, setRoom] = useState("");
  const [notes, setNotes] = useState("");
  const [reminderCfg, setReminderCfg] = useState<ReminderConfig>({
    reminder: true,
    reminderLeadMinutes: 1440,
    reminderDaily: false,
    reminderTime: "10:00",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      const el = dialog.current;
      el?.showModal();
    } else {
      dialog.current?.close();
    }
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
          <h2>🎓 Sınav Tarihi Ekle</h2>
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
            {busy ? "Kaydediliyor…" : `🎓 ${examType} Ekle`}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

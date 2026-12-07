import { formatReminderLead } from "./productivity";
import { validReminderTime } from "./taskReminders";
import "./taskEditor.css";

export type ReminderConfig = {
  reminder: boolean;
  reminderLeadMinutes: number;
  reminderDaily: boolean;
  reminderTime: string | null;
};

const ONCE_OPTIONS = [
  { value: 0, label: "Tam saatinde" },
  { value: 15, label: "15 dakika önce" },
  { value: 60, label: "1 saat önce" },
  { value: 120, label: "2 saat önce" },
  { value: 1440, label: "1 gün önce" },
  { value: 4320, label: "3 gün önce" },
  { value: 10080, label: "1 hafta önce" },
] as const;

const RECURRING_OPTIONS = [
  { value: 0, label: "Tam saatinde" },
  { value: 15, label: "15 dakika önce" },
  { value: 60, label: "1 saat önce" },
  { value: 120, label: "2 saat önce" },
] as const;

const DAILY_OPTIONS = [
  { value: 10080, label: "Son 1 hafta" },
  { value: 7200, label: "Son 5 gün" },
  { value: 4320, label: "Son 3 gün" },
  { value: 2880, label: "Son 2 gün" },
] as const;

function pickDefaultClock(defaultTime?: string): string {
  if (validReminderTime(defaultTime) && defaultTime !== "23:59") return defaultTime;
  return "10:00";
}

export function ReminderFields({
  value,
  canRemind,
  allowDaily = true,
  isRecurring = false,
  defaultLeadMinutes,
  defaultTime,
  disabled = false,
  onChange,
}: {
  value: ReminderConfig;
  canRemind: boolean;
  allowDaily?: boolean;
  isRecurring?: boolean;
  defaultLeadMinutes?: number;
  defaultTime?: string;
  disabled?: boolean;
  onChange: (next: ReminderConfig) => void;
}) {
  const mode: "none" | "once" | "daily" = !value.reminder
    ? "none"
    : value.reminderDaily && allowDaily
      ? "daily"
      : "once";

  const isDisabled = disabled || !canRemind;
  const fallbackClock = pickDefaultClock(defaultTime);
  const effectiveClock = validReminderTime(value.reminderTime) ? value.reminderTime : fallbackClock;
  const onceOptions = isRecurring ? RECURRING_OPTIONS : ONCE_OPTIONS;
  const onceNeedsClock = !isRecurring && mode === "once" && value.reminderLeadMinutes >= 1440;
  const onceModeLabel = isRecurring ? "Her tekrarda hatırlat" : allowDaily ? "Tek sefer" : "Hatırlat";

  function setMode(nextMode: "none" | "once" | "daily") {
    if (isDisabled) return;
    if (nextMode === "none") {
      onChange({
        reminder: false,
        reminderLeadMinutes: 0,
        reminderDaily: false,
        reminderTime: null,
      });
      return;
    }
    if (nextMode === "once") {
      const fallbackLead = defaultLeadMinutes ?? (allowDaily ? 1440 : 0);
      const keepExisting =
        value.reminder &&
        !value.reminderDaily &&
        (!isRecurring || value.reminderLeadMinutes < 1440);
      const lead = keepExisting ? value.reminderLeadMinutes : fallbackLead;
      onChange({
        reminder: true,
        reminderDaily: false,
        reminderLeadMinutes: lead,
        reminderTime: !isRecurring && lead >= 1440 ? effectiveClock : null,
      });
      return;
    }
    const dailyLead = [2880, 4320, 7200, 10080].includes(value.reminderLeadMinutes)
      ? value.reminderLeadMinutes
      : 10080;
    onChange({
      reminder: true,
      reminderDaily: true,
      reminderLeadMinutes: dailyLead,
      reminderTime: effectiveClock,
    });
  }

  return (
    <div className={`ack-reminder-card${value.reminder ? " is-enabled" : ""}`}>
      <div className="ack-reminder-header">
        <span className="ack-reminder-title">Hatırlatma</span>
        {!canRemind && <span className="ack-reminder-sub">Tarih ve saat seç</span>}
      </div>

      <div
        className={`ack-reminder-modes${allowDaily ? "" : " is-two-col"}${isDisabled ? " is-disabled" : ""}`}
        role="group"
        aria-label="Hatırlatma modu"
      >
        <button
          type="button"
          className={`ack-reminder-mode-btn${mode === "none" ? " is-active" : ""}`}
          aria-pressed={mode === "none"}
          disabled={isDisabled}
          onClick={() => setMode("none")}
        >
          Hatırlatma yok
        </button>
        <button
          type="button"
          className={`ack-reminder-mode-btn${mode === "once" ? " is-active" : ""}`}
          aria-pressed={mode === "once"}
          disabled={isDisabled}
          onClick={() => setMode("once")}
        >
          {onceModeLabel}
        </button>
        {allowDaily && (
          <button
            type="button"
            className={`ack-reminder-mode-btn${mode === "daily" ? " is-active" : ""}`}
            aria-pressed={mode === "daily"}
            disabled={isDisabled}
            onClick={() => setMode("daily")}
          >
            Her gün hatırlat
          </button>
        )}
      </div>

      {mode === "once" && (
        <div className={`ack-reminder-controls${onceNeedsClock ? " has-clock" : ""}`}>
          <label className="ack-task-field">
            <span className="ack-task-label">Ne zaman?</span>
            <select
              value={value.reminderLeadMinutes}
              disabled={isDisabled}
              onChange={(e) => {
                const lead = Number(e.target.value);
                onChange({
                  reminder: true,
                  reminderDaily: false,
                  reminderLeadMinutes: lead,
                  reminderTime: lead >= 1440 ? effectiveClock : null,
                });
              }}
            >
              {onceOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
              {!onceOptions.some((o) => o.value === value.reminderLeadMinutes) && (
                <option value={value.reminderLeadMinutes}>
                  {formatReminderLead(value.reminderLeadMinutes)}
                </option>
              )}
            </select>
          </label>
          {onceNeedsClock && (
            <label className="ack-task-field">
              <span className="ack-task-label">Bildirim Saati</span>
              <input
                type="time"
                value={effectiveClock}
                disabled={isDisabled}
                onChange={(e) =>
                  onChange({
                    ...value,
                    reminder: true,
                    reminderDaily: false,
                    reminderTime: e.target.value || fallbackClock,
                  })
                }
              />
            </label>
          )}
        </div>
      )}

      {mode === "daily" && (
        <>
          <div className="ack-reminder-controls has-clock">
            <label className="ack-task-field">
              <span className="ack-task-label">Ne zaman başlasın?</span>
              <select
                value={
                  DAILY_OPTIONS.some((o) => o.value === value.reminderLeadMinutes)
                    ? value.reminderLeadMinutes
                    : 10080
                }
                disabled={isDisabled}
                onChange={(e) =>
                  onChange({
                    reminder: true,
                    reminderDaily: true,
                    reminderLeadMinutes: Number(e.target.value),
                    reminderTime: effectiveClock,
                  })
                }
              >
                {DAILY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="ack-task-field">
              <span className="ack-task-label">Bildirim Saati</span>
              <input
                type="time"
                value={effectiveClock}
                disabled={isDisabled}
                onChange={(e) =>
                  onChange({
                    ...value,
                    reminder: true,
                    reminderDaily: true,
                    reminderTime: e.target.value || fallbackClock,
                  })
                }
              />
            </label>
          </div>
          <p className="ack-reminder-hint">
            Seçtiğin saatte her gün geri sayım bildirimi gelir; tamamladığında otomatik durur.
          </p>
        </>
      )}
    </div>
  );
}

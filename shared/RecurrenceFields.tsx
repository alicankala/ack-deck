import { useEffect, useState } from "react";
import { recurrenceLabel, validDate, type Recurrence } from "./recurrence";
import "./taskEditor.css";

const DAYS = [
  [1, "Pzt"],
  [2, "Sal"],
  [3, "Çar"],
  [4, "Per"],
  [5, "Cum"],
  [6, "Cmt"],
  [0, "Paz"],
] as const;

type RecurrenceMode = "none" | "range" | "daily" | "weekdays" | "weekly" | "monthly";

function localTodayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function weekdayOf(dateStr: string): number {
  return new Date(`${dateStr}T12:00:00`).getDay();
}

function addDays(dateStr: string, offset: number): string {
  const base = Date.parse(`${dateStr}T12:00:00Z`);
  if (!Number.isFinite(base)) return dateStr;
  return new Date(base + offset * 86400000).toISOString().slice(0, 10);
}

function spanDays(start: string, end: string | null): number {
  if (!end || !validDate(start) || !validDate(end) || end < start) return 2;
  return Math.round((Date.parse(`${end}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / 86400000);
}

function detectMode(value: Recurrence | null): RecurrenceMode {
  if (!value) return "none";
  if (value.frequency === "daily") {
    return value.endDate !== null && value.count === null ? "range" : "daily";
  }
  if (value.frequency === "monthly") return "monthly";
  const sorted = [...value.weekdays].sort((a, b) => a - b).join();
  if (sorted === "1,2,3,4,5") return "weekdays";
  return "weekly";
}

export function RecurrenceFields({
  value,
  date,
  time,
  onChange,
}: {
  value: Recurrence | null;
  date: string;
  time: string;
  onChange: (rule: Recurrence | null) => void;
}) {
  const [mode, setMode] = useState<RecurrenceMode>(() => detectMode(value));

  const effectiveStart = validDate(date) ? date : value?.start && validDate(value.start) ? value.start : localTodayKey();

  // Keep start date, monthly day, single-day weekly anchor, endDate floor, and time synced with parent inputs.
  useEffect(() => {
    if (!value) return;
    let changed = false;
    const next: Recurrence = { ...value };

    if (validDate(date) && value.start !== date) {
      const prevSpan = spanDays(value.start, value.endDate);
      const prevStartWeekday = validDate(value.start) ? weekdayOf(value.start) : null;
      next.start = date;
      changed = true;
      if (value.endDate && value.endDate < date) {
        next.endDate = addDays(date, prevSpan);
      }
      if (mode === "weekly" && value.weekdays.length === 1 && value.weekdays[0] === prevStartWeekday) {
        next.weekdays = [weekdayOf(date)];
      }
      if (mode === "monthly") {
        next.dayOfMonth = Number(date.slice(8));
      }
    }

    if (/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) && value.time !== time) {
      next.time = time;
      changed = true;
    }

    if (changed) onChange(next);
  }, [date, time, mode, value, onChange]);

  function choose(key: RecurrenceMode) {
    setMode(key);
    if (key === "none") {
      onChange(null);
      return;
    }
    const start = validDate(date) ? date : localTodayKey();
    const day = weekdayOf(start);
    const timezone = value?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    const safeTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : value?.time || "09:00";

    onChange({
      frequency: key === "monthly" ? "monthly" : key === "weekly" || key === "weekdays" ? "weekly" : "daily",
      interval: 1,
      weekdays: key === "weekdays" ? [1, 2, 3, 4, 5] : [day],
      dayOfMonth: Number(start.slice(8)),
      start,
      time: safeTime,
      timezone,
      endDate: key === "range" ? addDays(start, 2) : null,
      count: null,
    });
  }

  const rangeSpan = value ? spanDays(effectiveStart, value.endDate) : 2;
  const previewRule = value
    ? {
        ...value,
        start: effectiveStart,
        dayOfMonth: mode === "monthly" ? Number(effectiveStart.slice(8)) : value.dayOfMonth,
      }
    : null;

  return (
    <div className="ack-recurrence">
      <label className="ack-task-field">
        <span className="ack-task-label">Tekrar</span>
        <select value={mode} onChange={(e) => choose(e.target.value as RecurrenceMode)}>
          <option value="none">Tek sefer</option>
          <option value="range">Tarih aralığı</option>
          <option value="daily">Her gün</option>
          <option value="weekdays">Hafta içi (Pzt–Cum)</option>
          <option value="weekly">Haftalık</option>
          <option value="monthly">Her ay</option>
        </select>
      </label>

      {value && (
        <div className="ack-recurrence-panel">
          {mode === "range" && (
            <div className="ack-task-field">
              <div className="ack-task-label-row">
                <label className="ack-task-label" htmlFor="ack-recurrence-range-end">
                  Bitiş günü (dahil)
                </label>
                <span className="ack-task-quick-chips">
                  {(
                    [
                      [1, "2 gün"],
                      [2, "3 gün"],
                      [6, "1 hafta"],
                    ] as const
                  ).map(([offset, label]) => (
                    <button
                      key={offset}
                      type="button"
                      className={`ack-task-chip${rangeSpan === offset ? " is-active" : ""}`}
                      onClick={() =>
                        onChange({
                          ...value,
                          interval: 1,
                          start: effectiveStart,
                          endDate: addDays(effectiveStart, offset),
                          count: null,
                        })
                      }
                    >
                      {label}
                    </button>
                  ))}
                </span>
              </div>
              <input
                id="ack-recurrence-range-end"
                type="date"
                min={effectiveStart}
                value={value.endDate ?? effectiveStart}
                onChange={(e) => {
                  const nextEnd = e.target.value;
                  onChange({
                    ...value,
                    interval: 1,
                    start: effectiveStart,
                    endDate: validDate(nextEnd) && nextEnd >= effectiveStart ? nextEnd : effectiveStart,
                    count: null,
                  });
                }}
              />
            </div>
          )}

          {mode === "weekly" && (
            <div className="ack-weekday-pills" role="group" aria-label="Tekrar günleri">
              {DAYS.map(([day, label]) => (
                <button
                  key={day}
                  type="button"
                  aria-pressed={value.weekdays.includes(day)}
                  onClick={() => {
                    const isSelected = value.weekdays.includes(day);
                    if (isSelected && value.weekdays.length <= 1) return;
                    onChange({
                      ...value,
                      interval: 1,
                      weekdays: isSelected
                        ? value.weekdays.filter((d) => d !== day)
                        : [...value.weekdays, day].sort((a, b) => a - b),
                    });
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {mode === "monthly" && (
            <small className="ack-recurrence-note">
              Başlangıç tarihinin ayın gününe göre tekrarlanır (kısa aylarda ayın son günü).
            </small>
          )}

          {mode !== "range" && mode !== "daily" && (
            <div className="ack-task-field">
              <div className="ack-task-label-row">
                <label className="ack-task-label" htmlFor="ack-recurrence-end-date">
                  Bitiş tarihi (isteğe bağlı)
                </label>
                {value.endDate && (
                  <span className="ack-task-quick-chips">
                    <button
                      type="button"
                      className="ack-task-chip"
                      onClick={() =>
                        onChange({
                          ...value,
                          start: effectiveStart,
                          endDate: null,
                          count: null,
                        })
                      }
                    >
                      Temizle
                    </button>
                  </span>
                )}
              </div>
              <input
                id="ack-recurrence-end-date"
                type="date"
                min={effectiveStart}
                value={value.endDate ?? ""}
                onChange={(e) => {
                  const nextEnd = e.target.value;
                  onChange({
                    ...value,
                    start: effectiveStart,
                    endDate: nextEnd && validDate(nextEnd) && nextEnd >= effectiveStart ? nextEnd : null,
                    count: null,
                  });
                }}
              />
            </div>
          )}

          {previewRule && (
            <small className="ack-recurrence-note">
              Görevde görünecek: <strong>{recurrenceLabel(previewRule)}</strong>
            </small>
          )}
        </div>
      )}
    </div>
  );
}

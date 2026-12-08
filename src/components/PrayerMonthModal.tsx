import { useEffect, useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  TRACKED_PRAYERS,
  getTrackedPrayersForDate,
  buildPrayerMonthSummary,
  shiftYearMonth,
  type PrayerLogDay,
  type TrackedPrayerName,
} from "../../shared/prayerTimes";
import "./prayerMonthModal.css";

const WEEKDAY_HEADERS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

type Props = {
  logs: PrayerLogDay[];
  todayDate: string;
  initialDate: string;
  onTogglePrayer: (dateStr: string, prayerName: TrackedPrayerName) => void;
  onJumpToDate?: (dateStr: string) => void;
  onClose: () => void;
};

function shiftDateKey(dateStr: string, deltaDays: number): string {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + deltaDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function prayerLevel(prayedCount: number): 0 | 1 | 2 | 3 {
  if (prayedCount <= 0) return 0;
  if (prayedCount <= 2) return 1;
  if (prayedCount <= 4) return 2;
  return 3;
}

function computeFullDayStreak(logs: PrayerLogDay[], todayDate: string): number {
  const fullDates = new Set<string>();
  for (const log of logs) {
    const count = TRACKED_PRAYERS.reduce((acc, p) => acc + (log.prayers[p.name] === "prayed" ? 1 : 0), 0);
    if (count === TRACKED_PRAYERS.length) fullDates.add(log.date);
  }
  let streak = 0;
  let cursor = todayDate;
  if (!fullDates.has(cursor)) {
    cursor = shiftDateKey(todayDate, -1);
  }
  while (fullDates.has(cursor) && streak < 365) {
    streak++;
    cursor = shiftDateKey(cursor, -1);
  }
  return streak;
}

export function PrayerMonthModal({
  logs,
  todayDate,
  initialDate,
  onTogglePrayer,
  onJumpToDate,
  onClose,
}: Props) {
  const todayMonth = todayDate.slice(0, 7);
  const clampedInitialDate = initialDate > todayDate ? todayDate : initialDate;
  const [viewMonth, setViewMonth] = useState<string>(() => clampedInitialDate.slice(0, 7));
  const [activeDate, setActiveDate] = useState<string>(() => clampedInitialDate);
  const titleId = useId();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const summary = useMemo(
    () => buildPrayerMonthSummary(viewMonth, logs, todayDate),
    [viewMonth, logs, todayDate],
  );

  const fullDayStreak = useMemo(
    () => computeFullDayStreak(logs, todayDate),
    [logs, todayDate],
  );

  const elapsedDaysDesc = useMemo(
    () => summary.days.filter(d => !d.isFuture).reverse(),
    [summary.days],
  );

  const incompleteDaysDesc = useMemo(
    () => elapsedDaysDesc.filter(d => d.prayedCount < TRACKED_PRAYERS.length),
    [elapsedDaysDesc],
  );

  const selectedDayCell =
    summary.days.find(d => d.date === activeDate) ??
    summary.days.find(d => d.isToday) ??
    elapsedDaysDesc[0] ??
    summary.days[0];

  function changeMonth(delta: number) {
    const nextMonth = shiftYearMonth(viewMonth, delta);
    if (nextMonth > todayMonth) return;
    setViewMonth(nextMonth);
    setActiveDate(nextMonth === todayMonth ? todayDate : `${nextMonth}-01`);
  }

  function jumpToCurrentMonth() {
    setViewMonth(todayMonth);
    setActiveDate(todayDate);
  }

  function jumpToNextIncomplete() {
    if (incompleteDaysDesc.length === 0) return;
    const currentIdx = incompleteDaysDesc.findIndex(d => d.date === selectedDayCell?.date);
    const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % incompleteDaysDesc.length : 0;
    setActiveDate(incompleteDaysDesc[nextIdx].date);
  }

  const selectedDateFullLabel = useMemo(() => {
    if (!selectedDayCell) return "";
    const d = new Date(`${selectedDayCell.date}T12:00:00`);
    return d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long" });
  }, [selectedDayCell]);

  const modalNode = (
    <div
      className="pm-overlay"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div className="pm-modal">
        {/* Header */}
        <div className="pm-header">
          <div className="pm-title-box">
            <span className="pm-icon" aria-hidden="true">🕌</span>
            <div>
              <h2 id={titleId} className="pm-title">Aylık Namaz Çetelesi</h2>
              <p className="pm-subtitle">Ay boyunca kılınan vakitleri incele ve tamamla</p>
            </div>
          </div>
          <button
            type="button"
            className="pm-close"
            onClick={onClose}
            aria-label="Kapat"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              <line x1="2.5" y1="2.5" x2="9.5" y2="9.5" />
              <line x1="9.5" y1="2.5" x2="2.5" y2="9.5" />
            </svg>
          </button>
        </div>

        {/* 4'lü Özet Kartları (Odak Geçmişi ile aynı dil) */}
        <div className="pm-kpis" aria-label="Aylık özet">
          <div className="pm-kpi">
            <span className="pm-kpi-label">Kılınan</span>
            <strong className="pm-kpi-val">{summary.totalPrayed}/{summary.totalExpected}</strong>
          </div>
          <div className="pm-kpi">
            <span className="pm-kpi-label">Tam Gün</span>
            <strong className="pm-kpi-val">{summary.fullDaysCount}/{summary.elapsedDaysCount}</strong>
          </div>
          <div className="pm-kpi">
            <span className="pm-kpi-label">Eksik</span>
            <strong className="pm-kpi-val">{summary.totalMissed}</strong>
          </div>
          <div className="pm-kpi">
            <span className="pm-kpi-label">Tam Gün Serisi</span>
            <strong className="pm-kpi-val">{fullDayStreak} gün</strong>
          </div>
        </div>

        {/* Aylık Takvim Kartı */}
        <section className="pm-section" aria-label="Aylık takvim">
          <div className="pm-cal-toolbar">
            <div className="pm-month-switcher">
              <button
                type="button"
                className="pm-nav-btn"
                onClick={() => changeMonth(-1)}
                aria-label="Önceki ay"
              >
                ‹
              </button>
              <strong className="pm-month-label">{summary.monthLabel}</strong>
              <button
                type="button"
                className="pm-nav-btn"
                onClick={() => changeMonth(1)}
                disabled={viewMonth >= todayMonth}
                aria-label="Sonraki ay"
              >
                ›
              </button>
              {viewMonth !== todayMonth && (
                <button
                  type="button"
                  className="pm-pill-btn"
                  onClick={jumpToCurrentMonth}
                >
                  Bu Ay
                </button>
              )}
            </div>

            {incompleteDaysDesc.length > 0 && (
              <button
                type="button"
                className="pm-pill-btn"
                onClick={jumpToNextIncomplete}
                title="Eksik vakti olan günler arasında geçiş yap"
              >
                Eksik gün ({incompleteDaysDesc.length})
              </button>
            )}
          </div>

          <div className="pm-weekdays" aria-hidden="true">
            {WEEKDAY_HEADERS.map(w => (
              <span key={w} className="pm-weekday">{w}</span>
            ))}
          </div>

          <div className="pm-calendar-grid">
            {Array.from({ length: summary.leadingEmptyDays }).map((_, i) => (
              <span key={`empty-${i}`} className="pm-day-empty" aria-hidden="true" />
            ))}
            {summary.days.map(day => {
              const isSelected = selectedDayCell?.date === day.date;
              const lvl = day.isFuture ? 0 : prayerLevel(day.prayedCount);
              return (
                <button
                  key={day.date}
                  type="button"
                  disabled={day.isFuture}
                  className={`pm-day-cell level-${lvl} ${day.isToday ? "is-today" : ""} ${isSelected ? "is-selected" : ""} ${day.isFuture ? "is-future" : ""}`}
                  onClick={() => setActiveDate(day.date)}
                  title={`${day.date}: ${day.prayedCount}/5 vakit kılındı`}
                  aria-label={`${day.dayOfMonth} ${summary.monthLabel}, ${day.prayedCount}/5 kılındı`}
                >
                  <span className="pm-day-num">{day.dayOfMonth}</span>
                  {!day.isFuture && (
                    <span className="pm-day-count" aria-hidden="true">
                      {day.prayedCount}/5
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="pm-cal-footer">
            <span className="pm-cal-hint">Güne tıklayıp alttan vakitleri işaretle</span>
            <div className="pm-legend" aria-hidden="true">
              <span>0/5</span>
              <i className="pm-swatch level-0" />
              <i className="pm-swatch level-1" />
              <i className="pm-swatch level-2" />
              <i className="pm-swatch level-3" />
              <span>5/5</span>
            </div>
          </div>
        </section>

        {/* Seçili Gün 5 Vakit İşaretleme Kartı */}
        {selectedDayCell && !selectedDayCell.isFuture && (
          <section className="pm-section pm-day-editor" aria-label="Seçili gün vakitleri">
            <div className="pm-editor-head">
              <div className="pm-editor-title">
                <strong>{selectedDateFullLabel}</strong>
                <span className={`pm-editor-badge ${selectedDayCell.prayedCount === 5 ? "is-full" : ""}`}>
                  {selectedDayCell.prayedCount}/5 kılındı
                </span>
              </div>
              {onJumpToDate && (
                <button
                  type="button"
                  className="pm-jump-btn"
                  onClick={() => {
                    onJumpToDate(selectedDayCell.date);
                    onClose();
                  }}
                >
                  Ana kartta aç →
                </button>
              )}
            </div>

            <div className="pm-prayer-grid">
              {getTrackedPrayersForDate(selectedDayCell.date).map(p => {
                const isPrayed = selectedDayCell.prayers[p.name] === "prayed";
                return (
                  <button
                    key={p.name}
                    type="button"
                    className={`pm-prayer-btn ${isPrayed ? "is-prayed" : ""}`}
                    onClick={() => onTogglePrayer(selectedDayCell.date, p.name)}
                    aria-pressed={isPrayed}
                  >
                    <span className="pm-prayer-mark" aria-hidden="true">{isPrayed ? "✓" : "○"}</span>
                    <span>{p.label}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modalNode, document.body) : modalNode;
}

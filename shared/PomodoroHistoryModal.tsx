import { useEffect, useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  buildPomodoroHistorySummary,
  formatFocusDuration,
  type PomodoroLogDay,
} from "./pomodoroHistory";
import "./pomodoroHistory.css";

type Props = {
  logs: PomodoroLogDay[];
  todayDate: string;
  onClose: () => void;
  portalTarget?: HTMLDialogElement;
};

export function PomodoroHistoryModal({ logs, todayDate, onClose, portalTarget }: Props) {
  const titleId = useId();
  const summary = useMemo(
    () => buildPomodoroHistorySummary(logs, todayDate),
    [logs, todayDate],
  );
  const [selectedDate, setSelectedDate] = useState<string>(todayDate);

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

  const selectedCell =
    summary.days30.find(d => d.date === selectedDate) ??
    summary.days30[summary.days30.length - 1];

  const modalNode = (
    <div
      className="pomo-history-overlay"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div className="pomo-history-modal">
        <div className="pomo-history-header">
          <div className="pomo-history-title-box">
            <span className="pomo-history-icon" aria-hidden="true">🍅</span>
            <div>
              <h2 id={titleId} className="pomo-history-title">Odak Geçmişi</h2>
              <p className="pomo-history-subtitle">
                Son 7 gün özeti ve 30 günlük odak haritası
              </p>
            </div>
          </div>
          <button
            type="button"
            className="pomo-history-close"
            autoFocus={!!portalTarget}
            onClick={onClose}
            aria-label="Kapat"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              <line x1="2.5" y1="2.5" x2="9.5" y2="9.5" />
              <line x1="9.5" y1="2.5" x2="2.5" y2="9.5" />
            </svg>
          </button>
        </div>

        {/* Özet Şeridi */}
        <div className="pomo-history-kpis">
          <div className="pomo-history-kpi">
            <span className="pomo-history-kpi-label">Son 7 Gün</span>
            <strong className="pomo-history-kpi-val">{formatFocusDuration(summary.weekMinutes)}</strong>
          </div>
          <div className="pomo-history-kpi">
            <span className="pomo-history-kpi-label">Seans</span>
            <strong className="pomo-history-kpi-val">{summary.weekSessions} seans</strong>
          </div>
          <div className="pomo-history-kpi">
            <span className="pomo-history-kpi-label">Günlük Seri</span>
            <strong className="pomo-history-kpi-val">{summary.streakDays} gün</strong>
          </div>
          <div className="pomo-history-kpi">
            <span className="pomo-history-kpi-label">En Verimli Gün</span>
            <strong className="pomo-history-kpi-val">
              {summary.bestWeekDay
                ? `${summary.bestWeekDay.shortLabel} · ${formatFocusDuration(summary.bestWeekDay.minutes)}`
                : "Henüz yok"}
            </strong>
          </div>
        </div>

        {/* Son 7 Gün Çubuk Grafiği */}
        <section className="pomo-history-section" aria-label="Son 7 gün odak grafiği">
          <div className="pomo-history-section-head">
            <h3>Son 7 Gün</h3>
            <span className="pomo-history-section-meta">
              {summary.weekSessions > 0
                ? `${summary.weekSessions} seans · ${formatFocusDuration(summary.weekMinutes)}`
                : "Bu hafta henüz odak kaydı yok"}
            </span>
          </div>
          <div className="pomo-history-bars">
            {summary.weekDays.map(day => {
              const heightPct = day.minutes > 0
                ? Math.max(12, Math.round((day.minutes / summary.maxWeekMinutes) * 100))
                : 4;
              const isSelected = selectedCell?.date === day.date;
              return (
                <button
                  key={day.date}
                  type="button"
                  className={`pomo-bar-col ${day.isToday ? "is-today" : ""} ${isSelected ? "is-selected" : ""}`}
                  onClick={() => setSelectedDate(day.date)}
                  title={`${day.fullLabel}: ${day.sessions} seans · ${formatFocusDuration(day.minutes)}`}
                >
                  <span className="pomo-bar-val">
                    {day.minutes > 0 ? `${day.minutes}dk` : ""}
                  </span>
                  <span className="pomo-bar-track">
                    <span
                      className={`pomo-bar-fill level-${day.level}`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </span>
                  <span className="pomo-bar-day">{day.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Son 30 Gün Mini Isı Haritası */}
        <section className="pomo-history-section" aria-label="Son 30 gün ısı haritası">
          <div className="pomo-history-section-head">
            <h3>Son 30 Gün</h3>
            <span className="pomo-history-section-meta">
              Toplam {formatFocusDuration(summary.monthMinutes)} ({summary.monthSessions} seans)
            </span>
          </div>
          <div className="pomo-heatmap-grid">
            {summary.days30.map(day => (
              <button
                key={day.date}
                type="button"
                className={`pomo-heat-cell level-${day.level} ${day.isToday ? "is-today" : ""} ${selectedCell?.date === day.date ? "is-selected" : ""}`}
                onClick={() => setSelectedDate(day.date)}
                title={`${day.fullLabel}: ${day.sessions} seans · ${formatFocusDuration(day.minutes)}`}
                aria-label={`${day.fullLabel}: ${day.sessions} seans, ${formatFocusDuration(day.minutes)}`}
              >
                <span>{day.dayNum}</span>
              </button>
            ))}
          </div>

          <div className="pomo-heatmap-footer">
            {selectedCell && (
              <div className="pomo-selected-detail">
                <strong>{selectedCell.fullLabel}</strong>
                <span>
                  {selectedCell.minutes > 0
                    ? `${selectedCell.sessions} seans · ${formatFocusDuration(selectedCell.minutes)}`
                    : "Odak kaydı yok"}
                </span>
              </div>
            )}
            <div className="pomo-heat-legend" aria-hidden="true">
              <span>Az</span>
              <i className="pomo-heat-swatch level-0" />
              <i className="pomo-heat-swatch level-1" />
              <i className="pomo-heat-swatch level-2" />
              <i className="pomo-heat-swatch level-3" />
              <i className="pomo-heat-swatch level-4" />
              <span>Çok</span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );

  // A native modal makes everything outside its subtree inert, including body portals.
  return typeof document !== "undefined" ? createPortal(modalNode, portalTarget ?? document.body) : modalNode;
}

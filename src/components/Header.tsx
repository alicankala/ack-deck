import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import { WeatherWidget } from "./WeatherWidget";

export function Header({ onOpenAi }: { onOpenAi?: () => void }) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const syncNow = () => setNow(new Date());
    const onVisibility = () => {
      if (!document.hidden) syncNow();
    };
    const timer = window.setInterval(() => {
      if (!document.hidden) syncNow();
    }, 15_000);
    window.addEventListener("focus", syncNow);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", syncNow);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const time = new Intl.DateTimeFormat("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);

  const dateFormatted = new Intl.DateTimeFormat("tr-TR", {
    day: "numeric",
    month: "long",
    weekday: "long",
  }).format(now);

  const hours = now.getHours();
  const greeting =
    hours >= 5 && hours < 12
      ? "Günaydın, Alican"
      : hours >= 12 && hours < 18
      ? "İyi günler, Alican"
      : hours >= 18 && hours < 24
      ? "İyi akşamlar, Alican"
      : "İyi geceler, Alican";

  return (
    <header className="dashboard-header">
      <div className="dashboard-greeting-block">
        <h1 className="dashboard-greeting-title">{greeting}</h1>
      </div>
      <div className="dashboard-header-actions">
        {onOpenAi && (
          <button
            type="button"
            className="dashboard-ai-btn"
            onClick={onOpenAi}
            aria-label="ACK AI"
            title="ACK AI sohbetini aç"
          >
            <Icon name="spark" size={16} />
            <span>ACK AI</span>
          </button>
        )}
        <WeatherWidget />
        <div className="dashboard-live-badge" aria-label="Canlı Saat ve Tarih">
          <span className="live-clock-text">{time}</span>
          <span className="live-date-text">{dateFormatted}</span>
        </div>
      </div>
    </header>
  );
}

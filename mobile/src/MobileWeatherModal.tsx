import type { WeatherData } from "../../shared/weather";
import { WeatherHourlyChart } from "../../shared/WeatherHourlyChart";
import { WeatherIcon } from "../../shared/WeatherIcon";

export function MobileWeatherModal({
  weather,
  onClose,
}: {
  weather: WeatherData;
  onClose: () => void;
}) {
  const currentTemp = Math.round(weather.temperature);
  const apparent = weather.apparentTemperature !== undefined ? Math.round(weather.apparentTemperature) : currentTemp;
  const tempMax = weather.tempMax !== undefined ? Math.round(weather.tempMax) : null;
  const tempMin = weather.tempMin !== undefined ? Math.round(weather.tempMin) : null;

  return (
    <div className="mobile-modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} role="dialog" aria-modal="true" aria-label="Detaylı Hava Durumu">
      <div className="mobile-weather-modal surface">
        {/* Header Row */}
        <div className="mobile-weather-top">
          <div className="mobile-weather-lead">
            <span className="mobile-weather-large-icon" aria-hidden="true">
              <WeatherIcon code={weather.code} size={42} />
            </span>
            <div className="mobile-weather-identity">
              <div className="mobile-weather-temp-row">
                <span className="mobile-weather-temp">{currentTemp}°C</span>
                <span className="mobile-weather-desc">{weather.desc}</span>
              </div>
              <div className="mobile-weather-city-row">
                <span className="mobile-weather-city-name">{weather.city}</span>
              </div>
            </div>
          </div>
          <div className="mobile-weather-actions">
            {tempMax !== null && tempMin !== null && (
              <span className="mobile-weather-range-pill" aria-label={`En yüksek ${tempMax}, en düşük ${tempMin} derece`}>
                ↑{tempMax}° / ↓{tempMin}°
              </span>
            )}
            <button type="button" className="mobile-modal-close" onClick={onClose} aria-label="Kapat">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* 3 Metric Cards (Hissedilen, Nem, Rüzgar) */}
        <div className="mobile-weather-grid">
          <div className="mobile-weather-card">
            <span className="metric-label">Hissedilen</span>
            <strong className="metric-val">{apparent}°C</strong>
          </div>
          <div className="mobile-weather-card">
            <span className="metric-label">Nem</span>
            <strong className="metric-val">{weather.humidity !== undefined ? `%${Math.round(weather.humidity)}` : "—"}</strong>
          </div>
          <div className="mobile-weather-card">
            <span className="metric-label">Rüzgar</span>
            <strong className="metric-val">{weather.windSpeed !== undefined ? `${Math.round(weather.windSpeed)} km/s` : "—"}</strong>
          </div>
        </div>

        {/* Hourly Forecast Chart */}
        {weather.hourly && weather.hourly.length > 0 && (
          <div className="mobile-weather-hourly-wrap">
            <span className="mobile-weather-hourly-title">Günün Saatlik Akışı</span>
            <WeatherHourlyChart hourly={weather.hourly} maxPoints={12} />
          </div>
        )}
      </div>
    </div>
  );
}

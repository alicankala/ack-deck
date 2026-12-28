import { onAppEvent } from "../events";
import { useEffect, useRef, useState } from "react";
import { WeatherHourlyChart } from "../../shared/WeatherHourlyChart";
import { WeatherIcon } from "../../shared/WeatherIcon";
import {
  fetchWeather,
  loadWeatherCity,
  weatherDescription,
  FOOTER_REFRESH_MS,
  type Weather,
} from "../footerInfo";
import { DESKTOP_WIDGETS_REFRESH_EVENT, type DesktopRefreshDetail } from "../desktopRefresh";

let weatherCache: { data: Weather; city: string; at: number } | undefined;

export function WeatherWidget() {
  const [city, setCity] = useState(loadWeatherCity);
  const [weather, setWeather] = useState<Weather | undefined>(
    weatherCache?.city === city ? weatherCache.data : undefined
  );
  const [loading, setLoading] = useState(!weather);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleCityChanged = () => {
      setCity(loadWeatherCity());
    };
    return onAppEvent("ack-weather-city-changed", () => handleCityChanged());
  }, []);

  useEffect(() => {
    let active = true;
    async function refresh(force = false, targetCity = city) {
      if (!force && weatherCache?.city === targetCity && Date.now() - weatherCache.at < FOOTER_REFRESH_MS) {
        if (active) {
          setWeather(weatherCache.data);
          setLoading(false);
        }
        return;
      }
      setLoading(true);
      setError("");
      try {
        const data = await fetchWeather(targetCity);
        if (active) {
          weatherCache = { data, city: targetCity, at: Date.now() };
          setWeather(data);
          setError("");
        }
      } catch (err) {
        if (active) {
          setError(typeof err === "string" ? err : "Hava durumu alınamadı.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void refresh();
    const onVisibility = () => {
      if (!document.hidden) void refresh();
    };
    const onForceRefresh = (event: Event) => {
      const nextCity = loadWeatherCity();
      if (nextCity !== city) setCity(nextCity);
      const task = refresh(true, nextCity);
      (event as CustomEvent<DesktopRefreshDetail>).detail?.register?.(task);
    };
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, FOOTER_REFRESH_MS);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(DESKTOP_WIDGETS_REFRESH_EVENT, onForceRefresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(DESKTOP_WIDGETS_REFRESH_EVENT, onForceRefresh);
    };
  }, [city]);

  // Click outside to close popover
  useEffect(() => {
    if (!open) return;
    function handlePointer(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const currentTemp = weather ? Math.round(weather.temperature) : null;
  const apparentTemp = weather?.apparentTemperature !== undefined ? Math.round(weather.apparentTemperature) : currentTemp;
  const tempMax = weather?.tempMax !== undefined ? Math.round(weather.tempMax) : null;
  const tempMin = weather?.tempMin !== undefined ? Math.round(weather.tempMin) : null;
  const desc = weather ? weatherDescription(weather.code) : error || (loading ? "Yükleniyor…" : "Alınamadı");

  return (
    <div className="dashboard-weather-wrapper" ref={containerRef}>
      <button
        type="button"
        className={`dashboard-weather-btn ${open ? "is-active" : ""}`}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label={`Hava durumu: ${weather?.city ?? city}, ${currentTemp !== null ? `${currentTemp}°C` : ""}, ${desc}. Detayları gör`}
      >
        <span className="weather-btn-icon" aria-hidden="true">
          <WeatherIcon code={weather?.code} size={19} desktopScale />
        </span>
        <span className="weather-btn-temp">
          {currentTemp !== null ? `${currentTemp}°C` : "—"}
        </span>
        <span className="weather-btn-sep" aria-hidden="true">•</span>
        <span className="weather-btn-city">{weather?.city ?? city}</span>
        <span className="weather-btn-desc">{desc}</span>
        <span className="weather-btn-chevron" aria-hidden="true">
          {open ? "▴" : "▾"}
        </span>
      </button>

      {open && (
        <div className="dashboard-weather-popover surface" role="dialog" aria-label="Detaylı Hava Durumu">
          {/* Header Row */}
          <div className="weather-popover-header">
            <div className="weather-popover-main">
              <span className="weather-popover-large-icon" aria-hidden="true">
                <WeatherIcon code={weather?.code} size={38} desktopScale />
              </span>
              <div className="weather-popover-identity">
                <div className="weather-popover-temp-row">
                  <strong className="weather-popover-temp">
                    {currentTemp !== null ? `${currentTemp}°C` : "—"}
                  </strong>
                  <span className="weather-popover-desc">{desc}</span>
                </div>
                <div className="weather-popover-city-row">
                  <span className="weather-popover-city-name">{weather?.city ?? city}</span>
                </div>
              </div>
            </div>
            <div className="weather-popover-actions">
              {tempMax !== null && tempMin !== null && (
                <span className="weather-range-pill" aria-label={`En yüksek ${tempMax}, en düşük ${tempMin} derece`}>
                  ↑{tempMax}° / ↓{tempMin}°
                </span>
              )}
              <button
                type="button"
                className="weather-close-btn"
                onClick={() => setOpen(false)}
                aria-label="Kapat"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            </div>
          </div>

          {error && <p className="tool-feedback error" style={{ margin: "0.5rem 0" }}>{error}</p>}

          {/* Key Metrics Strip (3 compact cards) */}
          <div className="weather-metrics-grid">
            <div className="weather-metric-box">
              <span className="weather-metric-label">Hissedilen</span>
              <strong className="weather-metric-val">
                {apparentTemp !== null ? `${apparentTemp}°C` : "—"}
              </strong>
            </div>
            <div className="weather-metric-box">
              <span className="weather-metric-label">Nem</span>
              <strong className="weather-metric-val">
                {weather?.humidity !== undefined ? `%${weather.humidity}` : "—"}
              </strong>
            </div>
            <div className="weather-metric-box">
              <span className="weather-metric-label">Rüzgar</span>
              <strong className="weather-metric-val">
                {weather?.windSpeed !== undefined ? `${Math.round(weather.windSpeed)} km/s` : "—"}
              </strong>
            </div>
          </div>

          {/* Hourly Forecast Chart */}
          {weather?.hourly && weather.hourly.length > 0 && (
            <div className="weather-hourly-section">
              <span className="weather-hourly-title">Günün Saatlik Akışı</span>
              <WeatherHourlyChart hourly={weather.hourly} maxPoints={12} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import { useId, useState, type PointerEvent } from "react";
import { PrecipDropIcon, WeatherIcon } from "./WeatherIcon";
import "./weatherChart.css";

export type WeatherHourlyPoint = {
  time: string;
  temperature: number;
  code: number;
  precipProb?: number | null;
};

export function WeatherHourlyChart({
  hourly,
  maxPoints = 12,
}: {
  hourly: WeatherHourlyPoint[];
  maxPoints?: number;
}) {
  const points = hourly.slice(0, maxPoints);
  const [activeIndex, setActiveIndex] = useState(0);
  const gradId = useId();

  if (points.length < 2) return null;

  const safeIdx = Math.min(activeIndex, points.length - 1);
  const active = points[safeIdx];

  const temps = points.map((p) => p.temperature);
  const rawMin = Math.min(...temps);
  const rawMax = Math.max(...temps);
  const minT = Math.floor(rawMin - 1.5);
  const maxT = Math.ceil(rawMax + 1.5);
  const spanT = Math.max(2, maxT - minT);

  const W = 300;
  const H = 88;
  const padTop = 10;
  const padBottom = 10;
  const plotH = H - padTop - padBottom;
  const stepX = W / (points.length - 1);

  const coords = points.map((p, i) => {
    const x = i * stepX;
    const y = padTop + ((maxT - p.temperature) / spanT) * plotH;
    return { x, y, precip: typeof p.precipProb === "number" ? Math.max(0, Math.min(100, p.precipProb)) : 0 };
  });

  const linePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPath = `M ${coords[0].x.toFixed(1)},${H} L ${coords
    .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" L ")} L ${coords[coords.length - 1].x.toFixed(1)},${H} Z`;

  const hasZeroLine = minT < 0 && maxT > 0;
  const zeroY = hasZeroLine ? padTop + ((maxT - 0) / spanT) * plotH : null;
  const hasAnyPrecip = coords.some((c) => c.precip > 0);
  const barWidth = Math.max(6, Math.min(14, stepX * 0.45));

  function updateFromPointer(e: PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const idx = Math.round(ratio * (points.length - 1));
    setActiveIndex(idx);
  }

  const labelStep = points.length <= 8 ? 2 : 3;

  return (
    <div className="weather-chart-card">
      <div className="weather-chart-readout">
        <div className="weather-chart-readout-main">
          <span className="weather-chart-time">
            {safeIdx === 0 ? `Şimdi (${active.time})` : active.time}
          </span>
          <span className="weather-chart-symbol" aria-hidden="true">
            <WeatherIcon code={active.code} size={17} />
          </span>
          <strong className="weather-chart-temp">{Math.round(active.temperature)}°C</strong>
        </div>
        <div className="weather-chart-readout-meta">
          {typeof active.precipProb === "number" ? (
            <span className={`weather-chart-precip ${active.precipProb >= 30 ? "is-wet" : ""}`}>
              <PrecipDropIcon size={12} />
              %{active.precipProb}
            </span>
          ) : (
            <span className="weather-chart-range">
              {Math.round(rawMin)}° – {Math.round(rawMax)}°
            </span>
          )}
        </div>
      </div>

      <div
        className="weather-chart-canvas"
        onPointerDown={updateFromPointer}
        onPointerMove={(e) => {
          if (e.pointerType === "mouse" || e.buttons > 0) updateFromPointer(e);
        }}
        role="img"
        aria-label={`Saatlik sıcaklık ve yağış grafiği. Seçili saat ${active.time}, ${Math.round(active.temperature)} derece`}
      >
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="weather-chart-svg">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--app-accent)" stopOpacity="0.28" />
              <stop offset="100%" stopColor="var(--app-accent)" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {hasAnyPrecip &&
            coords.map((c, i) => {
              if (c.precip <= 0) return null;
              const barH = Math.max(3, (c.precip / 100) * (H * 0.55));
              const x = Math.max(0, Math.min(W - barWidth, c.x - barWidth / 2));
              return (
                <rect
                  key={i}
                  x={x.toFixed(1)}
                  y={(H - barH).toFixed(1)}
                  width={barWidth.toFixed(1)}
                  height={barH.toFixed(1)}
                  rx="2"
                  className={`weather-chart-rain-bar ${i === safeIdx ? "is-active" : ""}`}
                />
              );
            })}

          {zeroY !== null && (
            <line
              x1="0"
              y1={zeroY.toFixed(1)}
              x2={W}
              y2={zeroY.toFixed(1)}
              className="weather-chart-zero-line"
              vectorEffect="non-scaling-stroke"
            />
          )}

          <path d={areaPath} fill={`url(#${gradId})`} />
          <polyline
            fill="none"
            points={linePoints}
            className="weather-chart-line"
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1={coords[safeIdx].x.toFixed(1)}
            y1="0"
            x2={coords[safeIdx].x.toFixed(1)}
            y2={H}
            className="weather-chart-cursor"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        <span
          className="weather-chart-dot"
          style={{
            left: `${(coords[safeIdx].x / W) * 100}%`,
            top: `${(coords[safeIdx].y / H) * 100}%`,
          }}
          aria-hidden="true"
        />
      </div>

      <div className="weather-chart-axis" aria-hidden="true">
        {points.map((p, i) => {
          const show = i === 0 || i === points.length - 1 || i % labelStep === 0;
          return (
            <span
              key={i}
              className={`weather-chart-axis-tick ${i === safeIdx ? "is-active" : ""}`}
              style={{ opacity: show ? 1 : 0 }}
            >
              {p.time.slice(0, 2)}
            </span>
          );
        })}
      </div>
    </div>
  );
}

type Props = {
  code?: number | null;
  size?: number;
  desktopScale?: boolean;
  className?: string;
};

function iconStyle(size: number, desktopScale: boolean) {
  return desktopScale
    ? { width: `calc(var(--ui-unit, 1px) * ${size})`, height: `calc(var(--ui-unit, 1px) * ${size})` }
    : undefined;
}

/**
 * Shared minimalist SVG weather icon for Desktop and Mobile.
 * Replaces platform-inconsistent emojis (notably Windows' white-box fog emoji).
 */
export function WeatherIcon({ code, size = 18, desktopScale = false, className }: Props) {
  const c = typeof code === "number" && Number.isFinite(code) ? code : -1;
  const baseProps = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    strokeWidth: 1.85,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
    className,
    style: iconStyle(size, desktopScale),
  };

  // 0: Açık (Güneşli)
  if (c === 0) {
    return (
      <svg {...baseProps} stroke="#f59e0b">
        <circle cx="12" cy="12" r="4" fill="rgba(245, 158, 11, 0.18)" />
        <path d="M12 2.5v2" />
        <path d="M12 19.5v2" />
        <path d="m4.93 4.93 1.41 1.41" />
        <path d="m17.66 17.66 1.41 1.41" />
        <path d="M2.5 12h2" />
        <path d="M19.5 12h2" />
        <path d="m4.93 19.07 1.41-1.41" />
        <path d="m17.66 6.34 1.41-1.41" />
      </svg>
    );
  }

  // 1, 2: Az bulutlu / Parçalı bulutlu
  if (c === 1 || c === 2) {
    return (
      <svg {...baseProps}>
        <g transform="translate(0 1.3)">
          <g stroke="#f59e0b">
            <path d="M12 2.5v1.8" />
            <path d="m5.5 5.5 1.3 1.3" />
            <path d="m18.5 5.5-1.3 1.3" />
            <path d="M16 10a4 4 0 1 0-7.4 2.1" fill="rgba(245, 158, 11, 0.16)" />
          </g>
          <path
            d="M17.5 19H9a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 19.2 12.2 3.5 3.5 0 0 1 17.5 19Z"
            stroke="var(--app-secondary, #94a3b8)"
            fill="rgba(148, 163, 184, 0.14)"
          />
        </g>
      </svg>
    );
  }

  // 3: Bulutlu
  if (c === 3) {
    return (
      <svg {...baseProps} stroke="var(--app-secondary, #94a3b8)">
        <g transform="translate(0 0.5)">
          <path
            d="M17.5 18.5H7.2a4.7 4.7 0 0 1-.6-9.36A6 6 0 0 1 18.3 10.7a3.9 3.9 0 0 1-.8 7.8Z"
            fill="rgba(148, 163, 184, 0.16)"
          />
        </g>
      </svg>
    );
  }

  // 45, 48: Sisli
  if (c === 45 || c === 48) {
    return (
      <svg {...baseProps} stroke="var(--app-secondary, #94a3b8)">
        <g transform="translate(0 1.5)">
          <path
            d="M17.5 12.5H7.2a3.8 3.8 0 0 1-.5-7.57A5.2 5.2 0 0 1 17 6.3a3.1 3.1 0 0 1 .5 6.2Z"
            fill="rgba(148, 163, 184, 0.14)"
          />
          <path d="M4 16h16" />
          <path d="M6.5 19.5h11" opacity="0.75" />
        </g>
      </svg>
    );
  }

  // 51..57: Çiseleme
  if (c >= 51 && c <= 57) {
    return (
      <svg {...baseProps}>
        <g transform="translate(0 1.2)">
          <path
            d="M17.5 14H7.2a4 4 0 0 1-.5-7.97A5.4 5.4 0 0 1 17.4 7.5a3.3 3.3 0 0 1 .1 6.5Z"
            stroke="var(--app-secondary, #94a3b8)"
            fill="rgba(148, 163, 184, 0.14)"
          />
          <g stroke="#60a5fa">
            <path d="M8.5 17.2v1.6" />
            <path d="M12 18v1.6" />
            <path d="M15.5 17.2v1.6" />
          </g>
        </g>
      </svg>
    );
  }

  // 61..67, 80..82: Yağmurlu / Sağanak
  if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) {
    return (
      <svg {...baseProps}>
        <g transform="translate(0 1.2)">
          <path
            d="M17.5 14H7.2a4 4 0 0 1-.5-7.97A5.4 5.4 0 0 1 17.4 7.5a3.3 3.3 0 0 1 .1 6.5Z"
            stroke="var(--app-secondary, #94a3b8)"
            fill="rgba(148, 163, 184, 0.14)"
          />
          <g stroke="var(--app-accent, #3b82f6)">
            <path d="m8.8 17-1.2 3.2" />
            <path d="m12.8 17-1.2 3.2" />
            <path d="m16.8 17-1.2 3.2" />
          </g>
        </g>
      </svg>
    );
  }

  // 71..77, 85, 86: Karlı / Kar sağanağı
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) {
    return (
      <svg {...baseProps}>
        <g transform="translate(0 0.8)">
          <path
            d="M17.5 14H7.2a4 4 0 0 1-.5-7.97A5.4 5.4 0 0 1 17.4 7.5a3.3 3.3 0 0 1 .1 6.5Z"
            stroke="var(--app-secondary, #94a3b8)"
            fill="rgba(148, 163, 184, 0.14)"
          />
          <g stroke="#93c5fd" strokeWidth="2.1">
            <path d="M8.5 17.5h.01" />
            <path d="M12 19.5h.01" />
            <path d="M15.5 17.5h.01" />
            <path d="M10.2 20.5h.01" />
            <path d="M13.8 17.5h.01" />
          </g>
        </g>
      </svg>
    );
  }

  // 95, 96, 99: Gök gürültülü
  if (c === 95 || c === 96 || c === 99) {
    return (
      <svg {...baseProps}>
        <g transform="translate(0 0.5)">
          <path
            d="M17.5 13.5H7.2a4 4 0 0 1-.5-7.97A5.4 5.4 0 0 1 17.4 7a3.3 3.3 0 0 1 .1 6.5Z"
            stroke="var(--app-secondary, #94a3b8)"
            fill="rgba(148, 163, 184, 0.14)"
          />
          <path d="m13 13.5-2.5 4h3l-1.5 4" stroke="#f59e0b" />
        </g>
      </svg>
    );
  }

  // Bilinmeyen / yükleniyor: Termometre
  return (
    <svg {...baseProps} stroke="var(--app-muted, #94a3b8)">
      <path d="M14 14.76V5a2 2 0 1 0-4 0v9.76a3.5 3.5 0 1 0 4 0Z" />
      <path d="M12 10v6" />
    </svg>
  );
}

/** Minimalist raindrop icon for precipitation probability pill. */
export function PrecipDropIcon({ size = 12, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 2.7 6.4 10.6a6.8 6.8 0 1 0 11.2 0L12 2.7Z" fillOpacity="0.22" />
    </svg>
  );
}

type Props = {
  size?: number;
  desktopScale?: boolean;
  className?: string;
};

/** Shared minimalist timer/stopwatch icon for Desktop and Mobile Pomodoro headers. */
export function PomodoroIcon({ size = 18, desktopScale = false, className }: Props) {
  const scaledStyle = desktopScale
    ? { width: `calc(var(--ui-unit, 1px) * ${size})`, height: `calc(var(--ui-unit, 1px) * ${size})` }
    : undefined;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={scaledStyle}
    >
      <path d="M9.5 2h5" />
      <path d="M12 2v3" />
      <circle cx="12" cy="13.5" r="8" />
      <path d="M12 9.5v4l2.75 1.75" />
    </svg>
  );
}

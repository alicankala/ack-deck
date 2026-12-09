export type DeckAction =
  | "play_pause"
  | "next"
  | "prev"
  | "set_volume"
  | "toggle_mute"
  | "lock"
  | "monitor_off"
  | "sleep"
  | "shutdown_now"
  | "shutdown_timer"
  | "cancel_shutdown";

export const DECK_ACTIONS: readonly DeckAction[] = [
  "play_pause",
  "next",
  "prev",
  "set_volume",
  "toggle_mute",
  "lock",
  "monitor_off",
  "sleep",
  "shutdown_now",
  "shutdown_timer",
  "cancel_shutdown",
] as const;

export const DECK_SHUTDOWN_PRESETS = [15, 30, 60] as const;

export type DeckPlaybackStatus = "playing" | "paused" | "stopped";

export type DeckNowPlaying = {
  title: string;
  artist: string;
  status: DeckPlaybackStatus;
  source?: string;
};

export type DeckState = {
  volume: number;
  muted: boolean;
  nowPlaying: DeckNowPlaying | null;
  shutdownAt: number | null;
  updatedAt: number;
};

export type DeckCommand = {
  id: string;
  action: DeckAction;
  value?: number | null;
  createdAt: number;
};

export function isDeckAction(value: unknown): value is DeckAction {
  return typeof value === "string" && (DECK_ACTIONS as readonly string[]).includes(value);
}

export function validateDeckCommandInput(
  action: unknown,
  value: unknown,
): { action: DeckAction; value: number | null } | null {
  if (!isDeckAction(action)) return null;
  if (action === "set_volume") {
    if (typeof value !== "number" || !Number.isFinite(value)) return null;
    const clamped = Math.round(value);
    if (clamped < 0 || clamped > 100) return null;
    return { action, value: clamped };
  }
  if (action === "shutdown_timer") {
    if (typeof value !== "number" || !Number.isFinite(value)) return null;
    const minutes = Math.round(value);
    if (minutes < 1 || minutes > 720) return null;
    return { action, value: minutes };
  }
  return { action, value: null };
}

export function sanitizeDeckState(raw: unknown, now: number): DeckState | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const rawVol = typeof obj.volume === "number" && Number.isFinite(obj.volume) ? Math.round(obj.volume) : 50;
  const volume = Math.max(0, Math.min(100, rawVol));
  const muted = Boolean(obj.muted);

  let nowPlaying: DeckNowPlaying | null = null;
  if (obj.nowPlaying && typeof obj.nowPlaying === "object" && !Array.isArray(obj.nowPlaying)) {
    const np = obj.nowPlaying as Record<string, unknown>;
    const title = typeof np.title === "string" ? np.title.trim().slice(0, 180) : "";
    const artist = typeof np.artist === "string" ? np.artist.trim().slice(0, 140) : "";
    const status: DeckPlaybackStatus =
      np.status === "playing" || np.status === "paused" || np.status === "stopped" ? np.status : "stopped";
    const source = typeof np.source === "string" ? np.source.trim().slice(0, 80) : undefined;
    if (title || artist) {
      nowPlaying = { title, artist, status, ...(source ? { source } : {}) };
    }
  }

  let shutdownAt: number | null = null;
  if (typeof obj.shutdownAt === "number" && Number.isFinite(obj.shutdownAt) && obj.shutdownAt > now) {
    shutdownAt = Math.round(obj.shutdownAt);
  }

  return {
    volume,
    muted,
    nowPlaying,
    shutdownAt,
    updatedAt: now,
  };
}

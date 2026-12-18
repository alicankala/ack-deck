import type { MediaItem } from "../shared/media";
import type { NotificationPreferences } from "../shared/notificationPreferences";

export type DesktopRefreshDetail = {
  register: (task: Promise<unknown>) => void;
  reportError?: (message: string) => void;
};

export type DesktopToastDetail = {
  id?: string;
  kind?: "success" | "info" | "warning" | "error";
  text: string;
  durationMs?: number;
  action?: {
    label: string;
    onClick: () => void;
  };
};

export type SettingsToastDetail =
  | string
  | {
      kind?: string;
      text?: string;
    };

export interface AppEventMap {
  "ack-ai-question": string;
  "ack-ai-quota-changed": void;
  "ack-auto-backup-completed": { fileName: string; time: number };
  "ack-auto-backup-failed": { message: string };
  "ack-auto-backup-recheck": void;
  "ack-conversations-changed": { selectId?: string } | void;
  "ack-data-changed": void;
  "ack-data-restored": "success" | "rollback";
  "ack-desktop-sync-refresh": DesktopRefreshDetail;
  "ack-desktop-toast": DesktopToastDetail;
  "ack-desktop-widgets-refresh": DesktopRefreshDetail;
  "ack-dorm-menu-updated": void;
  "ack-inbox-updated": void;
  "ack-matches-changed": void;
  "ack-media-changed": MediaItem[] | void;
  "ack-navigate": unknown;
  "ack-notification-preferences-changed": NotificationPreferences;
  "ack-phone-commands": unknown[];
  "ack-phone-configured": void;
  "ack-phone-sync-status": void;
  "ack-pomodoro-logs-changed": void;
  "ack-prayer-config-changed": void;
  "ack-prayer-logs-changed": void;
  "ack-recents-changed": void;
  "ack-restore-active": boolean;
  "ack-restore-blocked": void;
  "ack-scratches-changed": void;
  "ack-settings-toast": SettingsToastDetail;
  "ack-storage-status": void;
  "ack-study-attendance-changed": void;
  "ack-study-programs-changed": void;
  "ack-trash-changed": void;
  "ack-undo-changed": void;
  "ack-weather-city-changed": void;
}

export type AppEventName = keyof AppEventMap;

export function emitAppEvent<K extends AppEventName>(
  name: K,
  ...args: AppEventMap[K] extends void
    ? []
    : undefined extends AppEventMap[K]
      ? [detail?: AppEventMap[K]]
      : [detail: AppEventMap[K]]
): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  if (args.length > 0 && args[0] !== undefined) {
    if (typeof CustomEvent !== "undefined") {
      window.dispatchEvent(new CustomEvent(name, { detail: args[0] }));
    } else if (typeof Event !== "undefined") {
      window.dispatchEvent(new Event(name));
    }
    return;
  }
  if (typeof Event !== "undefined") {
    window.dispatchEvent(new Event(name));
  }
}

export function onAppEvent<K extends AppEventName>(
  name: K,
  handler: (detail: AppEventMap[K], event: Event) => void,
): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return () => {};
  }
  const listener = (event: Event) => {
    handler((event as CustomEvent<AppEventMap[K]>).detail, event);
  };
  window.addEventListener(name, listener);
  return () => window.removeEventListener(name, listener);
}

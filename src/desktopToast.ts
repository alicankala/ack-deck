import { emitAppEvent } from "./events";

export type DesktopToastKind = "info" | "success" | "error";

export type DesktopToastPayload = {
  id?: string;
  text: string;
  kind?: DesktopToastKind;
  /** Auto-dismiss delay in ms. Pass 0 for persistent until replaced or dismissed. */
  durationMs?: number;
};

export const DESKTOP_TOAST_EVENT = "ack-desktop-toast";

export function pushDesktopToast(
  text: string,
  options: Omit<DesktopToastPayload, "text"> = {},
): void {
  const cleaned = text.trim();
  if (!cleaned) return;
  emitAppEvent(DESKTOP_TOAST_EVENT, { text: cleaned, ...options });
}

import { useEffect, useRef, useState } from "react";
import { clearUndo, undoRecord, undoTickets, type UndoTicket } from "../recordUndo";
import { DESKTOP_TOAST_EVENT, type DesktopToastKind, type DesktopToastPayload } from "../desktopToast";
import "./desktopToast.css";

type ToastEntry = {
  id: string;
  text: string;
  kind: DesktopToastKind;
  durationMs: number;
  createdAt: number;
};

function announceToast(text: string, hasAction = false) {
  const doc = document as Document & { ariaNotify?: (msg: string) => void };
  if (typeof doc.ariaNotify === "function") {
    try {
      doc.ariaNotify(hasAction ? `${text}. İşlem mevcut.` : text);
    } catch {}
  }
}

export function DesktopToastStack({
  notice,
  error,
  onDismissNotice,
}: {
  notice?: string;
  error?: string;
  onDismissNotice?: () => void;
}) {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const [tickets, setTickets] = useState<UndoTicket[]>(undoTickets);
  const [undoError, setUndoError] = useState("");
  const [paused, setPaused] = useState(false);
  const timersRef = useRef<Map<string, number>>(new Map());

  const removeToast = (id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  };

  useEffect(() => {
    const enqueue = (payload: DesktopToastPayload) => {
      const cleaned = payload.text.trim();
      if (!cleaned) return;
      const id = payload.id || `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const kind: DesktopToastKind = payload.kind ?? "info";
      const durationMs = payload.durationMs === undefined ? 3500 : payload.durationMs;

      setToasts((prev) => {
        const filtered = prev.filter((item) => item.id !== id && item.text !== cleaned);
        return [...filtered.slice(-3), { id, text: cleaned, kind, durationMs, createdAt: Date.now() }];
      });
      announceToast(cleaned);
    };

    const onDesktopToast = (e: Event) => {
      const detail = (e as CustomEvent<DesktopToastPayload>).detail;
      if (detail && typeof detail.text === "string") enqueue(detail);
    };

    const onSettingsToast = (e: Event) => {
      const detail = (e as CustomEvent<string | { kind?: string; text?: string }>).detail;
      if (!detail) return;
      if (typeof detail === "string") {
        enqueue({ text: detail, kind: "success" });
      } else if (typeof detail.text === "string" && detail.text.trim()) {
        enqueue({
          text: detail.text,
          kind: detail.kind === "error" ? "error" : "success",
        });
      }
    };

    window.addEventListener(DESKTOP_TOAST_EVENT, onDesktopToast);
    window.addEventListener("ack-settings-toast", onSettingsToast);
    return () => {
      window.removeEventListener(DESKTOP_TOAST_EVENT, onDesktopToast);
      window.removeEventListener("ack-settings-toast", onSettingsToast);
    };
  }, []);

  useEffect(() => {
    for (const timer of timersRef.current.values()) {
      window.clearTimeout(timer);
    }
    timersRef.current.clear();

    if (paused) return;

    for (const item of toasts) {
      if (item.durationMs <= 0) continue;
      const remaining = Math.max(400, item.createdAt + item.durationMs - Date.now());
      const timer = window.setTimeout(() => removeToast(item.id), remaining);
      timersRef.current.set(item.id, timer);
    }

    return () => {
      for (const timer of timersRef.current.values()) {
        window.clearTimeout(timer);
      }
      timersRef.current.clear();
    };
  }, [toasts, paused]);

  useEffect(() => {
    const refresh = () => {
      setTickets(undoTickets());
      setUndoError("");
    };
    window.addEventListener("ack-undo-changed", refresh);
    window.addEventListener("ack-restore-active", clearUndo);
    return () => {
      window.removeEventListener("ack-undo-changed", refresh);
      window.removeEventListener("ack-restore-active", clearUndo);
    };
  }, []);

  useEffect(() => {
    if (!tickets.length || paused) return;
    const nextExpiry = Math.min(...tickets.map((t) => t.expiresAt));
    const timer = window.setTimeout(() => setTickets(undoTickets()), Math.max(0, nextExpiry - Date.now()) + 30);
    return () => window.clearTimeout(timer);
  }, [tickets, paused]);

  useEffect(() => {
    if (notice) announceToast(notice);
  }, [notice]);

  const hasContent = Boolean(error || notice || undoError || tickets.length || toasts.length);
  if (!hasContent) return null;

  return (
    <div
      className="ack-toast-stack"
      role="region"
      aria-label="Bildirimler"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setPaused(false);
        }
      }}
    >
      {error && (
        <div className="ack-toast is-error" role="alert">
          <span className="ack-toast-dot" aria-hidden="true" />
          <span className="ack-toast-text">{error}</span>
        </div>
      )}

      {undoError && (
        <div className="ack-toast is-error" role="alert">
          <span className="ack-toast-dot" aria-hidden="true" />
          <span className="ack-toast-text">{undoError}</span>
          <button
            type="button"
            className="ack-toast-close"
            aria-label="Bildirimi kapat"
            onClick={() => setUndoError("")}
          >
            ×
          </button>
        </div>
      )}

      {notice && !error && (
        <div className="ack-toast is-info" role="status">
          <span className="ack-toast-dot" aria-hidden="true" />
          <span className="ack-toast-text">{notice}</span>
          {onDismissNotice && (
            <button
              type="button"
              className="ack-toast-close"
              aria-label="Bildirimi kapat"
              onClick={onDismissNotice}
            >
              ×
            </button>
          )}
        </div>
      )}

      {toasts.map((item) => (
        <div
          key={item.id}
          className={`ack-toast is-${item.kind}`}
          role={item.kind === "error" ? "alert" : "status"}
        >
          <span className="ack-toast-dot" aria-hidden="true" />
          <span className="ack-toast-text">{item.text}</span>
          <button
            type="button"
            className="ack-toast-close"
            aria-label="Bildirimi kapat"
            onClick={() => removeToast(item.id)}
          >
            ×
          </button>
        </div>
      ))}

      {tickets.map((ticket) => (
        <div className="ack-toast is-undo" role="status" key={ticket.id}>
          <span className="ack-toast-dot" aria-hidden="true" />
          <span className="ack-toast-text">{ticket.label}</span>
          <button
            type="button"
            className="ack-toast-action"
            onClick={() => {
              if (!undoRecord(ticket.id)) {
                setUndoError("Geri alınamadı. Depolamayı kontrol edin veya süre dolmuş olabilir.");
              }
            }}
          >
            Geri Al
          </button>
          <button
            type="button"
            className="ack-toast-close"
            aria-label="Bildirimi kapat"
            onClick={() => setTickets((prev) => prev.filter((row) => row.id !== ticket.id))}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

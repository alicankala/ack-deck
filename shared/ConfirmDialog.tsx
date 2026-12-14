import { useEffect, useId, useRef } from "react";
import "./confirmDialog.css";

export type ConfirmDialogProps = {
  open: boolean;
  title?: string;
  itemName?: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

function isPointerOutside(event: React.PointerEvent<HTMLDialogElement>, dialog: HTMLDialogElement): boolean {
  const rect = dialog.getBoundingClientRect();
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  );
}

export function ConfirmDialog({
  open,
  title = "Kaydı sil",
  itemName,
  description,
  confirmLabel = "Sil",
  cancelLabel = "İptal",
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;
  return (
    <ConfirmDialogInner
      title={title}
      itemName={itemName}
      description={description}
      confirmLabel={confirmLabel}
      cancelLabel={cancelLabel}
      busy={busy}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

function ConfirmDialogInner({
  title,
  itemName,
  description,
  confirmLabel,
  cancelLabel,
  busy,
  onConfirm,
  onCancel,
}: Omit<ConfirmDialogProps, "open">) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const dismissedRef = useRef(false);
  const unmountingRef = useRef(false);
  const pressedOutsideRef = useRef(false);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const element = dialogRef.current;
    if (!element) return;
    unmountingRef.current = false;
    dismissedRef.current = false;
    if (!element.open) {
      element.showModal();
    }
    return () => {
      unmountingRef.current = true;
      if (element.open) element.close();
    };
  }, []);

  const dismiss = () => {
    if (busy || unmountingRef.current || dismissedRef.current) return;
    dismissedRef.current = true;
    onCancel();
  };

  const supportsClosedBy =
    typeof HTMLDialogElement !== "undefined" && "closedBy" in HTMLDialogElement.prototype;

  const trimmedName = itemName?.trim();

  return (
    <dialog
      ref={dialogRef}
      className="ack-confirm-dialog"
      aria-labelledby={titleId}
      aria-describedby={trimmedName || description ? descId : undefined}
      {...({ closedby: busy ? "none" : "any" } as Record<string, string>)}
      onClick={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onClose={() => {
        dismiss();
      }}
      onPointerDown={(e) => {
        if (supportsClosedBy || busy) return;
        const element = dialogRef.current;
        pressedOutsideRef.current = element ? isPointerOutside(e, element) : false;
      }}
      onPointerUp={(e) => {
        if (supportsClosedBy || busy) return;
        const element = dialogRef.current;
        if (pressedOutsideRef.current && element && isPointerOutside(e, element)) {
          dismiss();
        }
        pressedOutsideRef.current = false;
      }}
    >
      <div className="ack-confirm-dialog-inner">
        <div className="ack-confirm-dialog-head">
          <span className="ack-confirm-dialog-icon" aria-hidden="true">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
              <path d="M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
            </svg>
          </span>
          <div className="ack-confirm-dialog-copy">
            <h1 id={titleId} className="ack-confirm-dialog-title">
              {title}
            </h1>
            {(trimmedName || description) && (
              <p id={descId} className="ack-confirm-dialog-desc">
                {trimmedName && (
                  <>
                    <strong className="ack-confirm-dialog-item">“{trimmedName}”</strong>
                    {description ? " " : ""}
                  </>
                )}
                {description}
              </p>
            )}
          </div>
        </div>
        <div className="ack-confirm-dialog-actions">
          <button
            type="button"
            className="ack-confirm-dialog-cancel"
            autoFocus
            disabled={busy}
            onClick={dismiss}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className="ack-confirm-dialog-submit"
            disabled={busy}
            onClick={() => {
              if (busy) return;
              onConfirm();
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}

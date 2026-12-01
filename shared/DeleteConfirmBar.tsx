import "./deleteConfirm.css";

type DeleteConfirmBarProps = {
  label?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  compact?: boolean;
  className?: string;
  onConfirm: () => void;
  onCancel: () => void;
};

export function DeleteConfirmBar({
  label = "Silinsin mi?",
  confirmLabel = "Sil",
  cancelLabel = "İptal",
  busy = false,
  compact = false,
  className = "",
  onConfirm,
  onCancel,
}: DeleteConfirmBarProps) {
  return (
    <div
      className={`ack-delete-confirm${compact ? " is-compact" : ""}${className ? ` ${className}` : ""}`}
      role="group"
      aria-label={label}
      onClick={(e) => e.stopPropagation()}
    >
      <span className="ack-delete-confirm-label">
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="3 6 5 6 21 6" />
          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
          <path d="M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
        </svg>
        <span>{label}</span>
      </span>
      <div className="ack-delete-confirm-actions">
        <button
          type="button"
          className="ack-delete-confirm-cancel"
          disabled={busy}
          onClick={onCancel}
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          className="ack-delete-confirm-submit"
          disabled={busy}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}

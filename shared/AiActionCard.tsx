import { badgeForAiAction } from "./aiActions";
import "./aiActionCard.css";

type AiActionCardProps = {
  actionType: string;
  question: string;
  busy?: boolean;
  confirmLabel?: string;
  batchItems?: string[];
  onSelectBatchItem?: (index: number) => void;
  onConfirm: () => void;
  onCancel: () => void;
};

export function AiActionCard({
  actionType,
  question,
  busy = false,
  confirmLabel,
  batchItems,
  onSelectBatchItem,
  onConfirm,
  onCancel,
}: AiActionCardProps) {
  const badge = badgeForAiAction(actionType);
  const isDanger = badge.tone === "danger";
  const primaryText =
    confirmLabel ??
    (actionType === "batch"
      ? "Hepsini Uygula"
      : actionType === "open_workspace"
        ? "Çalışmaya Başla"
        : isDanger
          ? "Sil"
          : "Onayla");

  return (
    <div className={`ack-ai-action-card tone-${badge.tone}`} role="group" aria-label="ACK AI işlem onayı">
      <div className="ack-ai-action-top">
        <span className="ack-ai-action-badge">
          <span className="ack-ai-action-icon" aria-hidden="true">
            {badge.icon}
          </span>
          {badge.label}
        </span>
        <span className="ack-ai-action-status">Onay bekliyor</span>
      </div>

      <p className="ack-ai-action-question">{question}</p>

      {batchItems && batchItems.length > 0 && onSelectBatchItem && (
        <div className="ack-ai-action-batch">
          {batchItems.map((label, idx) => (
            <button
              key={idx}
              type="button"
              className="ack-ai-action-batch-chip"
              disabled={busy}
              onClick={() => onSelectBatchItem(idx)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <div className="ack-ai-action-footer">
        <button
          type="button"
          className="ack-ai-action-btn is-cancel"
          disabled={busy}
          onClick={onCancel}
        >
          İptal
        </button>
        <button
          type="button"
          className={`ack-ai-action-btn ${isDanger ? "is-danger" : "is-confirm"}`}
          disabled={busy}
          onClick={onConfirm}
        >
          {busy ? "Uygulanıyor…" : primaryText}
        </button>
      </div>
    </div>
  );
}

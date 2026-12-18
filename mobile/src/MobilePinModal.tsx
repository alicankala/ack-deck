import type { FormEvent } from "react";

export function MobilePinModal({
  enabled,
  pinDraft1,
  pinDraft2,
  pinError,
  isSavingPin,
  onChangePin1,
  onChangePin2,
  onSubmit,
  onClose,
}: {
  enabled: boolean;
  pinDraft1: string;
  pinDraft2: string;
  pinError: string;
  isSavingPin: boolean;
  onChangePin1: (value: string) => void;
  onChangePin2: (value: string) => void;
  onSubmit: (e: FormEvent) => void;
  onClose: () => void;
}) {
  return (
    <div
      className="mobile-pin-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isSavingPin) onClose();
      }}
      role="dialog"
      aria-modal="true"
    >
      <div className="mobile-pin-modal">
        <div className="mobile-pin-header">
          <div className="mobile-pin-title-wrap">
            <span className="mobile-pin-icon" aria-hidden="true">🔒</span>
            <div>
              <h3 className="mobile-pin-title">
                {enabled ? "Şifreyi Değiştir" : "Uygulama Şifresi Belirleyin"}
              </h3>
              <small className="mobile-pin-subtitle">En az 4 basamaklı bir şifre girin</small>
            </div>
          </div>
          <button
            type="button"
            className="mobile-pin-close"
            onClick={onClose}
            aria-label="Kapat"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              <line x1="2.5" y1="2.5" x2="9.5" y2="9.5" />
              <line x1="9.5" y1="2.5" x2="2.5" y2="9.5" />
            </svg>
          </button>
        </div>

        <form onSubmit={onSubmit} className="mobile-pin-form">
          <label className="mobile-pin-field">
            <span>Yeni Şifre:</span>
            <input
              type="password"
              inputMode="numeric"
              pattern="[0-9]*"
              className="mobile-pin-input"
              value={pinDraft1}
              onChange={(e) => onChangePin1(e.target.value.replace(/\D/g, ""))}
              placeholder="örn. 1234"
              maxLength={12}
              required
            />
          </label>

          <label className="mobile-pin-field">
            <span>Şifreyi Tekrar Girin:</span>
            <input
              type="password"
              inputMode="numeric"
              pattern="[0-9]*"
              className="mobile-pin-input"
              value={pinDraft2}
              onChange={(e) => onChangePin2(e.target.value.replace(/\D/g, ""))}
              placeholder="örn. 1234"
              maxLength={12}
              required
            />
          </label>

          {pinError && (
            <p className="mobile-pin-error" role="alert">
              {pinError}
            </p>
          )}

          <div className="mobile-pin-actions">
            <button
              type="button"
              className="secondary-action mobile-pin-action-btn"
              disabled={isSavingPin}
              onClick={onClose}
            >
              İptal
            </button>
            <button
              type="submit"
              className="primary-action mobile-pin-action-btn"
              disabled={isSavingPin}
            >
              {isSavingPin ? "Kaydediliyor..." : enabled ? "Şifreyi Güncelle" : "Kaydet"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

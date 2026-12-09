import {
  type MediaItem,
  MEDIA_TYPE_LABELS,
  MEDIA_TYPE_ICONS,
} from "../../shared/media";
import { proxyPosterUrl } from "../../shared/mediaSearch";
import { useMediaAiAssistant } from "../../shared/mediaAiAssistant";
import { sendMobileAiPrompt } from "./mobileAiClient";
import type { MobileState } from "./store";

type Props = {
  items: MediaItem[];
  state: MobileState;
  onAddItem: (item: MediaItem) => Promise<void>;
  onUpdateItem: (item: MediaItem) => Promise<void>;
  onClose: () => void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
};

export function MobileMediaAiAssistant({
  items,
  state,
  onAddItem,
  onUpdateItem,
  onClose,
  onNotice,
  onError,
}: Props) {
  const {
    activeMode,
    selectMode,
    typeFilter,
    selectTypeFilter,
    plannedItems,
    pickedItem,
    pickedFeedback,
    loading,
    recs,
    customQuery,
    setCustomQuery,
    errorMessage,
    handlePickNext,
    handleStartItem,
    handleGetRecommendations,
    handleAddRecToBacklog,
  } = useMediaAiAssistant({
    items,
    onAddItem,
    onUpdateItem,
    requestRecommendations: async (promptText) => {
      const res = await sendMobileAiPrompt(state, {
        prompt: promptText,
        model: "fast",
      });
      return res.reply;
    },
    promptConfig: {
      minRating: 7,
      maxFavoritesSingleType: 6,
      maxFavoritesPerTypeAll: 2,
      maxRecentTitles: 60,
      requestedCountLabel: "2",
      includeReviewSnippet: false,
      sanitizeCustomPrompt: (raw) => raw.slice(0, 250),
    },
    maxFallbackCount: 2,
    fetchImdbRatingOnAdd: false,
    startFeedbackMessage: "🎉 'Devam Ediyor' durumuna alındı!",
    getFallbackErrorMessage: () => "Çevrimdışı kaliteli örnek öneriler hazırlandı.",
    onNotice,
    onError,
  });

  return (
    <div className="mobile-modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} role="dialog" aria-modal="true">
      <div className="mobile-media-editor-modal" style={{ maxWidth: "420px" }}>
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <span style={{ fontSize: "22px" }}>✨</span>
            <div>
              <h3 style={{ margin: 0, fontSize: "16px", fontWeight: 700 }}>ACK AI Asistanı</h3>
              <span className="mobile-media-muted" style={{ fontSize: "11px" }}>Listenden seç veya yeni yapıt keşfet</span>
            </div>
          </div>
          <button type="button" className="mobile-modal-close" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </div>

        {/* Mode Selector */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "6px", marginBottom: "12px" }}>
          <button
            type="button"
            className={`pill-btn ${activeMode === "pick" ? "is-selected" : ""}`}
            style={{ fontSize: "11px", padding: "6px 4px", textAlign: "center" }}
            onClick={() => selectMode("pick")}
          >
            🎲 Listemden
          </button>
          <button
            type="button"
            className={`pill-btn ${activeMode === "recommend" ? "is-selected" : ""}`}
            style={{ fontSize: "11px", padding: "6px 4px", textAlign: "center" }}
            onClick={() => selectMode("recommend")}
          >
            ✨ Zevkime Göre
          </button>
          <button
            type="button"
            className={`pill-btn ${activeMode === "custom" ? "is-selected" : ""}`}
            style={{ fontSize: "11px", padding: "6px 4px", textAlign: "center" }}
            onClick={() => selectMode("custom")}
          >
            💬 Özel İstek
          </button>
        </div>

        {/* Type Filter row for modes */}
        <div style={{ display: "flex", gap: "5px", marginBottom: "12px", overflowX: "auto" }}>
          {(["all", "movie", "series", "book", "game"] as const).map((t) => (
            <button
              type="button"
              key={t}
              className={`pill-btn ${typeFilter === t ? "is-selected" : ""}`}
              style={{ fontSize: "11px", padding: "4px 8px" }}
              onClick={() => selectTypeFilter(t)}
            >
              {t === "all" ? "Tümü" : `${MEDIA_TYPE_ICONS[t]} ${MEDIA_TYPE_LABELS[t]}`}
            </button>
          ))}
        </div>

        {/* MODE 1: Listemden Seç */}
        {activeMode === "pick" && (
          <div>
            {plannedItems.length === 0 ? (
              <div className="mobile-media-empty-box" style={{ padding: "20px 10px" }}>
                <span style={{ fontSize: "28px" }}>📭</span>
                <h4 style={{ margin: "8px 0 4px", fontSize: "14px" }}>Listende Eser Bulunmuyor</h4>
                <p className="mobile-media-muted" style={{ margin: 0, fontSize: "12px" }}>
                  {typeFilter === "all"
                    ? "İzleme veya okuma listene henüz planlanan eser eklemedin."
                    : `Listende ${MEDIA_TYPE_LABELS[typeFilter]} türünde bekleyen eser yok.`}
                </p>
                <button
                  type="button"
                  className="mobile-button-primary"
                  style={{ marginTop: "12px", padding: "6px 14px", fontSize: "12px" }}
                  onClick={() => selectMode("recommend")}
                >
                  ✨ Zevkine Göre Eser Keşfet
                </button>
              </div>
            ) : pickedItem ? (
              <div className="mobile-media-pick-card">
                <div style={{ display: "flex", gap: "10px", alignItems: "flex-start" }}>
                  {pickedItem.posterUrl ? (
                    <img
                      src={proxyPosterUrl(pickedItem.posterUrl)}
                      alt={pickedItem.title}
                      style={{ width: "52px", height: "76px", objectFit: "cover", borderRadius: "8px", flexShrink: 0 }}
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="mobile-media-pick-placeholder">
                      {MEDIA_TYPE_ICONS[pickedItem.type]}
                    </div>
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="mobile-media-type-chip">
                        {MEDIA_TYPE_ICONS[pickedItem.type]} {MEDIA_TYPE_LABELS[pickedItem.type]}
                      </span>
                      <small className="mobile-media-muted" style={{ fontSize: "10px" }}>
                        {plannedItems.length} eser arasından
                      </small>
                    </div>
                    <h4 style={{ margin: "4px 0 2px", fontSize: "14px", fontWeight: 700 }}>{pickedItem.title}</h4>
                    {(pickedItem.year || pickedItem.creator) && (
                      <p className="mobile-media-muted" style={{ margin: 0, fontSize: "11px" }}>
                        {[pickedItem.year, pickedItem.creator].filter(Boolean).join(" · ")}
                      </p>
                    )}
                    {pickedItem.progress && (
                      <p className="mobile-media-progress-text" style={{ margin: "4px 0 0", fontSize: "11px" }}>
                        📌 {pickedItem.progress}
                      </p>
                    )}
                    {pickedItem.review && (
                      <p className="mobile-media-muted" style={{ margin: "4px 0 0", fontSize: "11px", fontStyle: "italic" }}>
                        "{pickedItem.review}"
                      </p>
                    )}
                  </div>
                </div>

                {pickedFeedback && (
                  <div className="mobile-media-feedback-ok">
                    {pickedFeedback}
                  </div>
                )}

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", marginTop: "10px" }}>
                  <button
                    type="button"
                    className="mobile-button-primary mobile-media-start-btn"
                    onClick={() => void handleStartItem(pickedItem)}
                  >
                    ▶ Hemen Başla
                  </button>
                  <button
                    type="button"
                    className="mobile-button-secondary"
                    style={{ padding: "8px 6px", fontSize: "12px" }}
                    onClick={handlePickNext}
                  >
                    🎲 Başka Seç
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        )}

        {/* MODE 2: Zevkime Göre Öner & MODE 3: Özel İstek */}
        {(activeMode === "recommend" || activeMode === "custom") && (
          <div>
            {activeMode === "recommend" && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px", gap: "6px" }}>
                <span className="mobile-media-muted" style={{ fontSize: "11px" }}>
                  {typeFilter === "all" ? "Tüm türlerde analiz:" : `${MEDIA_TYPE_LABELS[typeFilter]} analizi:`}
                </span>
                <button
                  type="button"
                  className="mobile-button-primary"
                  style={{ padding: "6px 12px", fontSize: "12px", fontWeight: 650 }}
                  onClick={() => void handleGetRecommendations()}
                  disabled={loading}
                >
                  {loading
                    ? "..."
                    : recs.length > 0
                    ? `🔄 Yeniden ${typeFilter === "all" ? "Öner" : `${MEDIA_TYPE_LABELS[typeFilter]} Öner`}`
                    : `✨ ${typeFilter === "all" ? "Zevkime Göre Öner" : `${MEDIA_TYPE_LABELS[typeFilter]} Öner`}`}
                </button>
              </div>
            )}

            {activeMode === "custom" && (
              <div style={{ display: "flex", gap: "6px", marginBottom: "12px" }}>
                <input
                  type="text"
                  className="mobile-media-field-input"
                  value={customQuery}
                  onChange={(e) => setCustomQuery(e.target.value)}
                  placeholder="örn. 90 dk komedi filmi, zengin açık dünya RPG..."
                  maxLength={180}
                  style={{ flex: 1 }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && customQuery.trim()) {
                      void handleGetRecommendations(customQuery);
                    }
                  }}
                />
                <button
                  type="button"
                  className="mobile-button-primary"
                  style={{ padding: "0 12px", fontSize: "12px" }}
                  disabled={loading || !customQuery.trim()}
                  onClick={() => void handleGetRecommendations(customQuery)}
                >
                  Öner
                </button>
              </div>
            )}

            {loading ? (
              <div className="mobile-media-loading-box">
                <span style={{ display: "inline-block", animation: "spin 1s linear infinite", fontSize: "20px", marginBottom: "6px" }}>⏳</span>
                <p style={{ margin: 0 }}>Zevkine göre nokta atışı yapıtlar seçiliyor…</p>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {activeMode === "recommend" && recs.length === 0 && !errorMessage && (
                  <div className="mobile-media-empty-box">
                    <span style={{ fontSize: "24px" }}>🎯</span>
                    <h4 style={{ margin: "6px 0 2px", fontSize: "13px" }}>
                      {typeFilter === "all" ? "Zevkine Göre Yeni Eserler" : `Zevkine Göre Yeni ${MEDIA_TYPE_LABELS[typeFilter]}`}
                    </h4>
                    <p className="mobile-media-muted" style={{ margin: "0 0 10px", fontSize: "11px" }}>
                      {typeFilter === "all"
                        ? "Koleksiyonundaki yüksek puanlı kayıtlar incelenerek yeni eserler önerilir."
                        : `Yüksek puan verdiğin ${MEDIA_TYPE_LABELS[typeFilter].toLowerCase()} kayıtların incelenerek önerilir.`}
                    </p>
                    <button
                      type="button"
                      className="mobile-button-primary"
                      style={{ padding: "8px 16px", fontSize: "12px", fontWeight: 650 }}
                      onClick={() => void handleGetRecommendations()}
                    >
                      ✨ {typeFilter === "all" ? "Zevkime Göre Öner" : `${MEDIA_TYPE_LABELS[typeFilter]} Öner`}
                    </button>
                  </div>
                )}
                {errorMessage && (
                  <div className="mobile-media-error-box">
                    <span>⚠️</span>
                    <div>
                      <strong>Cevap Verilemiyor:</strong> {errorMessage}
                    </div>
                  </div>
                )}
                {recs.map((rec, idx) => (
                  <div key={`${rec.title}-${idx}`} className="mobile-media-rec-card">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="mobile-media-rec-badge">
                        {MEDIA_TYPE_ICONS[rec.type]} {MEDIA_TYPE_LABELS[rec.type]}
                      </span>
                      {rec.year && <small className="mobile-media-muted" style={{ fontSize: "11px" }}>{rec.year}</small>}
                    </div>
                    <strong className="mobile-media-title-text" style={{ fontSize: "13px" }}>{rec.title}</strong>
                    {rec.creator && <small className="mobile-media-muted" style={{ fontSize: "11px" }}>{rec.creator}</small>}
                    <p className="mobile-media-body" style={{ margin: "2px 0 6px", fontSize: "11.5px", lineHeight: 1.35 }}>
                      {rec.reason}
                    </p>
                    <button
                      type="button"
                      disabled={rec.added}
                      className={`mobile-media-rec-btn ${rec.added ? "is-added" : ""}`}
                      onClick={() => void handleAddRecToBacklog(rec, idx)}
                    >
                      {rec.added ? "✓ Listeme Eklendi" : "+ Listeme Ekle"}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

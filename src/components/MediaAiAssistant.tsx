import { pushDesktopToast } from "../desktopToast";
import { displayTitle, displayYear } from "../../shared/movieNames";
import { useEffect, useState } from "react";
import {
  formatMovieRuntime,
  MEDIA_TYPE_ICONS,
  MEDIA_TYPE_LABELS,
  seriesDisplaySeasonCount,
  type MediaItem,
} from "../../shared/media";
import { proxyPosterUrl } from "../../shared/mediaSearch";
import { MEDIA_AI_TYPES, useMediaAiAssistant } from "../../shared/mediaAiAssistant";
import { getGeminiKeyStatus, sendGeminiMessage } from "../geminiClient";

type Props = {
  items: MediaItem[];
  onAddItem: (item: MediaItem) => void;
  onUpdateItem: (item: MediaItem) => void;
  onClose: () => void;
};

export function MediaAiAssistant({ items, onAddItem, onUpdateItem, onClose }: Props) {
  const [hasGeminiKey, setHasGeminiKey] = useState<boolean | null>(null);

  useEffect(() => {
    void getGeminiKeyStatus()
      .then(setHasGeminiKey)
      .catch(() => setHasGeminiKey(false));
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const {
    activeMode,
    selectMode,
    typeFilter,
    selectTypeFilter,
    plannedCounts,
    plannedItems,
    pickedItem,
    pickedPosition,
    hasAnotherPlanned,
    startedItemId,
    loading,
    recs,
    addingKey,
    recKey,
    errorMessage,
    handlePickNext,
    handleStartItem,
    handleGetRecommendations,
    handleAddRecToBacklog,
  } = useMediaAiAssistant({
    items,
    onAddItem,
    onUpdateItem,
    onError: message => pushDesktopToast(message, { kind: "error" }),
    requestRecommendations: async (promptText) => {
      const reply = await sendGeminiMessage(
        [{ role: "user", text: promptText }],
        "fast",
        [],
        [],
      );
      return reply.text;
    },
    promptConfig: {
      minRating: 6,
      maxFavoritesSingleType: 8,
      maxFavoritesCrossType: 8,
      maxRecentTitles: 80,
      requestedCountLabel: "2 veya 3",
      includeReviewSnippet: true,
    },
    maxFallbackCount: 3,
    fetchImdbRatingOnAdd: true,
    getFallbackErrorMessage: () =>
      hasGeminiKey === false
        ? "Gemini anahtarı tanımlı değil; örnek öneriler listelendi. Kişiselleştirilmiş öneriler için Ayarlar > Gemini sayfasından anahtar ekleyebilirsin."
        : "Yapay zeka yanıt veremedi; örnek öneriler hazırlandı.",
  });

  const pickedSeasonCount = pickedItem ? seriesDisplaySeasonCount(pickedItem) : undefined;
  const pickedRuntime =
    pickedItem && pickedItem.type === "movie" ? formatMovieRuntime(pickedItem.runtimeMinutes) : undefined;
  const pickedMetaParts = pickedItem
    ? [
        pickedSeasonCount ? `${pickedSeasonCount} sezon` : pickedRuntime,
        pickedItem.director || pickedItem.creator,
      ].filter(Boolean)
    : [];
  const isPickedStarted = Boolean(
    pickedItem && (startedItemId === pickedItem.id || pickedItem.status === "in_progress"),
  );

  return (
    <div
      className="media-modal-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Bul Bakam"
    >
      <div className="surface media-ai-modal">
        <div className="media-ai-header">
          <div className="media-ai-header-title">
            <span className="media-ai-badge-icon" aria-hidden="true">🎲</span>
            <h3>Bul Bakam</h3>
          </div>
          <button type="button" className="media-ai-close" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </div>

        <div className="media-ai-modes" role="tablist" aria-label="Bul Bakam modları">
          <button
            type="button"
            role="tab"
            aria-selected={activeMode === "recommend"}
            className={`media-ai-mode-btn ${activeMode === "recommend" ? "is-active" : ""}`}
            onClick={() => selectMode("recommend")}
          >
            <span>✨ Zevkime Bak Bakam</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeMode === "pick"}
            className={`media-ai-mode-btn ${activeMode === "pick" ? "is-active" : ""}`}
            onClick={() => selectMode("pick")}
          >
            <span>🎲 Listeye Bak Bakam</span>
          </button>
        </div>

        <div className="ai-type-select-row">
          {MEDIA_AI_TYPES.map((t) => {
            const count = plannedCounts[t];
            const isEmptyPick = activeMode === "pick" && count === 0 && typeFilter !== t;
            return (
              <button
                type="button"
                key={t}
                className={`ai-type-pill ${typeFilter === t ? "is-active" : ""} ${isEmptyPick ? "is-dim" : ""}`}
                onClick={() => selectTypeFilter(t)}
              >
                {MEDIA_TYPE_ICONS[t]} {MEDIA_TYPE_LABELS[t]}
                {activeMode === "pick" && <span className="ai-type-count">{count}</span>}
              </button>
            );
          })}
        </div>

        <div className="media-ai-content">
          {activeMode === "recommend" && (
            <>
              {(recs.length > 0 || !!errorMessage) && (
                <div className="ai-rec-toolbar">
                  <span className="ai-rec-toolbar-label">
                    Zevkine göre {MEDIA_TYPE_LABELS[typeFilter].toLowerCase()} önerileri
                  </span>
                  <button
                    type="button"
                    className="button button-secondary ai-rec-refresh-btn"
                    onClick={() => void handleGetRecommendations()}
                    disabled={loading}
                  >
                    {loading ? "Aranıyor..." : "🔄 Yenile"}
                  </button>
                </div>
              )}

              {loading ? (
                <div className="ai-loading-state">
                  <div className="media-mini-spinner ai-loading-spinner" />
                  <p>
                    {MEDIA_TYPE_LABELS[typeFilter]} önerileri hazırlanıyor…
                  </p>
                </div>
              ) : recs.length > 0 ? (
                <div className="ai-recs-grid">
                  {recs.map((rec, index) => {
                    const key = recKey(rec);
                    const isAdding = addingKey === key;
                    const metaLine = [
                      `${MEDIA_TYPE_ICONS[rec.type]} ${MEDIA_TYPE_LABELS[rec.type]}`,
                      rec.year,
                      rec.creator,
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    return (
                      <div key={`${rec.title}-${index}`} className="ai-rec-card">
                        <div className="ai-rec-top">
                          <div className="ai-rec-heading">
                            <div className="ai-rec-meta">{metaLine}</div>
                            <h5>{rec.title}</h5>
                          </div>
                          <button
                            type="button"
                            className={`button ${rec.added ? "button-secondary" : "button-primary"} ai-rec-add-btn`}
                            disabled={rec.added || addingKey !== null}
                            onClick={() => void handleAddRecToBacklog(rec)}
                          >
                            {rec.added ? "✓ Eklendi" : isAdding ? "Ekleniyor…" : "+ Ekle"}
                          </button>
                        </div>
                        <p className="ai-rec-reason">{rec.reason}</p>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="ai-empty-notice">
                  <p>
                    Beğendiğin kayıtlara bakıp senin için 2–3 yeni {MEDIA_TYPE_LABELS[typeFilter].toLowerCase()} çıkarır.
                  </p>
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => void handleGetRecommendations()}
                  >
                    ✨ Bul Bakam
                  </button>
                </div>
              )}

              {errorMessage && (
                <div className="ai-error-banner">
                  <span aria-hidden="true">⚠️</span>
                  <span>{errorMessage}</span>
                </div>
              )}
            </>
          )}

          {activeMode === "pick" && (
            <>
              {plannedItems.length === 0 && !isPickedStarted ? (
                <div className="ai-empty-notice">
                  <p>Listende bekleyen {MEDIA_TYPE_LABELS[typeFilter].toLowerCase()} kaydı yok.</p>
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => {
                      selectMode("recommend");
                      void handleGetRecommendations();
                    }}
                  >
                    ✨ Bul Bakam
                  </button>
                </div>
              ) : pickedItem ? (
                <div className="ai-picked-card">
                  <div className="ai-picked-main">
                    {pickedItem.posterUrl ? (
                      <img
                        src={proxyPosterUrl(pickedItem.posterUrl)}
                        alt={displayTitle(pickedItem)}
                        className="ai-picked-poster"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="ai-picked-placeholder" aria-hidden="true">
                        {MEDIA_TYPE_ICONS[pickedItem.type]}
                      </div>
                    )}

                    <div className="ai-picked-details">
                      <div className="ai-picked-top-meta">
                        <span>
                          {MEDIA_TYPE_ICONS[pickedItem.type]} {MEDIA_TYPE_LABELS[pickedItem.type]}
                          {pickedItem.year ? ` · ${displayYear(pickedItem.year)}` : ""}
                        </span>
                        <span className="ai-picked-counter">
                          {isPickedStarted ? "✓ Başlandı" : `${pickedPosition} / ${plannedItems.length}`}
                        </span>
                      </div>
                      <h4>{displayTitle(pickedItem)}</h4>
                      {pickedMetaParts.length > 0 && (
                        <div className="ai-picked-sub">{pickedMetaParts.join(" · ")}</div>
                      )}
                      {pickedItem.imdbRating !== undefined && (
                        <div className="ai-picked-badges">
                          <span className="ai-picked-imdb">IMDb {pickedItem.imdbRating}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {pickedItem.review && (
                    <p className="ai-picked-review">"{pickedItem.review}"</p>
                  )}

                  <div className="ai-card-actions">
                    <button
                      type="button"
                      className={`button ${isPickedStarted ? "button-secondary" : "button-primary"}`}
                      onClick={() => void handleStartItem(pickedItem)}
                      disabled={isPickedStarted}
                    >
                      {isPickedStarted ? "✓ Devam Ediyor" : "▶ Başla"}
                    </button>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={handlePickNext}
                      disabled={!hasAnotherPlanned}
                    >
                      🎲 Başka Çek
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

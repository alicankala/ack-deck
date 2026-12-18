import { displayTitle, displayYear } from "../../shared/movieNames";
import { useEffect } from "react";
import {
  formatMovieRuntime,
  MEDIA_TYPE_ICONS,
  MEDIA_TYPE_LABELS,
  seriesDisplaySeasonCount,
  type MediaItem,
} from "../../shared/media";
import { proxyPosterUrl } from "../../shared/mediaSearch";
import { MEDIA_AI_TYPES, useMediaAiAssistant } from "../../shared/mediaAiAssistant";
import { sendMobileAiPrompt } from "./mobileAiClient";
import type { MobileState } from "./store";
import "./styles/mobile-bul-bakam.css";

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
    requestRecommendations: async (promptText) => {
      const res = await sendMobileAiPrompt(state, {
        prompt: promptText,
        model: "fast",
      });
      return res.reply;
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
    getFallbackErrorMessage: () => "Yapay zeka yanıt veremedi; örnek öneriler hazırlandı.",
    onNotice,
    onError,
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
      className="mobile-modal-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Bul Bakam"
    >
      <div className="mobile-media-editor-modal mobile-bul-bakam-modal">
        <div className="mobile-bul-bakam-header">
          <div className="mobile-bul-bakam-title-row">
            <span className="mobile-bul-bakam-icon" aria-hidden="true">🎲</span>
            <h3 className="mobile-bul-bakam-title">Bul Bakam</h3>
          </div>
          <button type="button" className="mobile-modal-close" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </div>

        <div className="mobile-bul-bakam-tabs" role="tablist" aria-label="Bul Bakam modları">
          <button
            type="button"
            role="tab"
            aria-selected={activeMode === "recommend"}
            className={`mobile-bul-bakam-tab ${activeMode === "recommend" ? "is-active" : ""}`}
            onClick={() => selectMode("recommend")}
          >
            ✨ Zevkime Bak Bakam
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeMode === "pick"}
            className={`mobile-bul-bakam-tab ${activeMode === "pick" ? "is-active" : ""}`}
            onClick={() => selectMode("pick")}
          >
            🎲 Listeye Bak Bakam
          </button>
        </div>

        <div className="mobile-bul-bakam-types">
          {MEDIA_AI_TYPES.map((t) => {
            const count = plannedCounts[t];
            const isEmptyPick = activeMode === "pick" && count === 0 && typeFilter !== t;
            return (
              <button
                type="button"
                key={t}
                className={`mobile-bul-bakam-type ${typeFilter === t ? "is-selected" : ""} ${isEmptyPick ? "is-dim" : ""}`}
                onClick={() => selectTypeFilter(t)}
              >
                <span>{MEDIA_TYPE_ICONS[t]}</span>
                <span>{MEDIA_TYPE_LABELS[t]}</span>
                {activeMode === "pick" && <span className="mobile-bul-bakam-count">{count}</span>}
              </button>
            );
          })}
        </div>

        {activeMode === "recommend" && (
          <div className="mobile-bul-bakam-body">
            {(recs.length > 0 || !!errorMessage) && (
              <div className="mobile-bul-bakam-toolbar">
                <span className="mobile-media-muted">
                  Zevkine göre {MEDIA_TYPE_LABELS[typeFilter].toLowerCase()} önerileri
                </span>
                <button
                  type="button"
                  className="mobile-button-secondary mobile-bul-bakam-refresh"
                  onClick={() => void handleGetRecommendations()}
                  disabled={loading}
                >
                  {loading ? "Aranıyor…" : "🔄 Yenile"}
                </button>
              </div>
            )}

            {loading ? (
              <div className="mobile-media-loading-box">
                <div className="mobile-bul-bakam-spinner" aria-hidden="true" />
                <p>{MEDIA_TYPE_LABELS[typeFilter]} önerileri hazırlanıyor…</p>
              </div>
            ) : recs.length > 0 ? (
              <div className="mobile-bul-bakam-recs">
                {recs.map((rec, idx) => {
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
                    <div key={`${rec.title}-${idx}`} className="mobile-media-rec-card">
                      <div className="mobile-bul-bakam-rec-top">
                        <div className="mobile-bul-bakam-rec-heading">
                          <span className="mobile-media-muted mobile-bul-bakam-rec-meta">{metaLine}</span>
                          <strong className="mobile-media-title-text mobile-bul-bakam-rec-title">
                            {rec.title}
                          </strong>
                        </div>
                        <button
                          type="button"
                          disabled={rec.added || addingKey !== null}
                          className={`mobile-media-rec-btn ${rec.added ? "is-added" : ""}`}
                          onClick={() => void handleAddRecToBacklog(rec)}
                        >
                          {rec.added ? "✓ Eklendi" : isAdding ? "Ekleniyor…" : "+ Ekle"}
                        </button>
                      </div>
                      <p className="mobile-media-body mobile-bul-bakam-rec-reason">{rec.reason}</p>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="mobile-media-empty-box mobile-bul-bakam-empty">
                <p className="mobile-media-muted">
                  Beğendiğin kayıtlara bakıp senin için 2–3 yeni {MEDIA_TYPE_LABELS[typeFilter].toLowerCase()} çıkarır.
                </p>
                <button
                  type="button"
                  className="mobile-button-primary mobile-bul-bakam-cta"
                  onClick={() => void handleGetRecommendations()}
                >
                  ✨ Bul Bakam
                </button>
              </div>
            )}

            {errorMessage && (
              <div className="mobile-media-error-box">
                <span aria-hidden="true">⚠️</span>
                <span>{errorMessage}</span>
              </div>
            )}
          </div>
        )}

        {activeMode === "pick" && (
          <div className="mobile-bul-bakam-body">
            {plannedItems.length === 0 && !isPickedStarted ? (
              <div className="mobile-media-empty-box mobile-bul-bakam-empty">
                <p className="mobile-media-muted">
                  Listende bekleyen {MEDIA_TYPE_LABELS[typeFilter].toLowerCase()} kaydı yok.
                </p>
                <button
                  type="button"
                  className="mobile-button-primary mobile-bul-bakam-cta"
                  onClick={() => {
                    selectMode("recommend");
                    void handleGetRecommendations();
                  }}
                >
                  ✨ Bul Bakam
                </button>
              </div>
            ) : pickedItem ? (
              <div className="mobile-media-pick-card mobile-bul-bakam-pick">
                <div className="mobile-bul-bakam-pick-main">
                  {pickedItem.posterUrl ? (
                    <img
                      src={proxyPosterUrl(pickedItem.posterUrl)}
                      alt={displayTitle(pickedItem)}
                      className="mobile-bul-bakam-poster"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="mobile-media-pick-placeholder" aria-hidden="true">
                      {MEDIA_TYPE_ICONS[pickedItem.type]}
                    </div>
                  )}

                  <div className="mobile-bul-bakam-pick-info">
                    <div className="mobile-bul-bakam-pick-top">
                      <span className="mobile-media-muted">
                        {MEDIA_TYPE_ICONS[pickedItem.type]} {MEDIA_TYPE_LABELS[pickedItem.type]}
                        {pickedItem.year ? ` · ${displayYear(pickedItem.year)}` : ""}
                      </span>
                      <span className="mobile-media-muted mobile-bul-bakam-counter">
                        {isPickedStarted ? "✓ Başlandı" : `${pickedPosition} / ${plannedItems.length}`}
                      </span>
                    </div>
                    <h4 className="mobile-bul-bakam-pick-title">{displayTitle(pickedItem)}</h4>
                    {pickedMetaParts.length > 0 && (
                      <p className="mobile-media-body mobile-bul-bakam-pick-sub">
                        {pickedMetaParts.join(" · ")}
                      </p>
                    )}
                    {pickedItem.imdbRating !== undefined && (
                      <span className="mobile-imdb-badge">
                        <span className="mobile-imdb-stamp">IMDb</span>
                        <span>{pickedItem.imdbRating}</span>
                      </span>
                    )}
                  </div>
                </div>

                {pickedItem.review && (
                  <p className="mobile-media-muted mobile-bul-bakam-pick-review">
                    "{pickedItem.review}"
                  </p>
                )}

                <div className="mobile-bul-bakam-pick-actions">
                  <button
                    type="button"
                    className={`mobile-button-primary ${isPickedStarted ? "is-started" : ""}`}
                    onClick={() => void handleStartItem(pickedItem)}
                    disabled={isPickedStarted}
                  >
                    {isPickedStarted ? "✓ Devam Ediyor" : "▶ Başla"}
                  </button>
                  <button
                    type="button"
                    className="mobile-button-secondary"
                    onClick={handlePickNext}
                    disabled={!hasAnotherPlanned}
                  >
                    🎲 Başka Çek
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

import { useEffect, useMemo, useState } from "react";
import "./styles/media-showcase.css";
import {
  effectiveMediaRating,
  MEDIA_STATUS_LABELS,
  MEDIA_TYPE_ICONS,
  MEDIA_TYPE_LABELS,
  type MediaItem,
  type MediaStatus,
  type MediaType,
} from "../../shared/media";
import { buildMediaSections } from "../../shared/mediaGrouping";
import { getPosterFallbackUrls, proxyPosterUrl } from "../../shared/mediaSearch";

export function sanitizeMediaProgress(progress?: string): string | undefined {
  if (!progress) return undefined;
  const trimmed = progress.trim();
  if (trimmed === "Başlandı" || trimmed === "Yeniden başlandı") return undefined;
  return trimmed || undefined;
}

type MobileMediaPosterProps = {
  url?: string;
  title: string;
  type: MediaType;
  className?: string;
  placeholderClassName?: string;
};

/** Mobile media poster image with multi-URL fallback and type icon placeholder. */
export function MobileMediaPoster({
  url,
  title,
  type,
  className = "mobile-media-poster",
  placeholderClassName = "mobile-media-poster-placeholder",
}: MobileMediaPosterProps) {
  const fallbacks = useMemo(() => getPosterFallbackUrls(url), [url]);
  const [attemptIndex, setAttemptIndex] = useState(0);

  useEffect(() => {
    setAttemptIndex(0);
  }, [url]);

  const currentSrc = fallbacks[attemptIndex];
  if (!currentSrc || attemptIndex >= fallbacks.length) {
    return (
      <div className={placeholderClassName} aria-hidden="true">
        <span>{MEDIA_TYPE_ICONS[type]}</span>
      </div>
    );
  }
  return (
    <img
      src={currentSrc}
      alt={title}
      className={className}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => {
        setAttemptIndex((prev) => prev + 1);
      }}
    />
  );
}

type MobileMediaCardsProps = {
  totalCount: number;
  filtered: MediaItem[];
  visibleCount: number;
  onOpenItem: (item: MediaItem) => void;
  onQuickStart: (item: MediaItem) => void;
  onQuickFinish: (item: MediaItem) => void;
  onLoadMore: () => void;
};

/** Mobile Media empty state and status-sectioned compact list with color-coded type badges. */
export function MobileMediaCards({
  totalCount,
  filtered,
  visibleCount,
  onOpenItem,
  onQuickStart,
  onQuickFinish,
  onLoadMore,
}: MobileMediaCardsProps) {
  const [collapsedSections, setCollapsedSections] = useState<Partial<Record<MediaStatus, boolean>>>({});

  if (filtered.length === 0) {
    return (
      <div className="mobile-media-list">
        <div className="mobile-empty-card">
          <p>{totalCount === 0 ? "Henüz kayıtlı film, dizi, kitap veya oyun yok." : "Filtreye uygun kayıt bulunamadı."}</p>
        </div>
      </div>
    );
  }

  const sections = buildMediaSections(filtered.slice(0, visibleCount), { groupSeries: false });

  const toggleSection = (status: MediaStatus) => {
    setCollapsedSections((prev) => ({ ...prev, [status]: !prev[status] }));
  };

  const renderListRow = (item: MediaItem) => {
    const userRating = effectiveMediaRating(item);
    return (
      <div
        key={item.id}
        className={`mobile-media-row-item is-type-${item.type}`}
        onClick={() => onOpenItem(item)}
      >
        {item.posterUrl ? (
          <img
            src={proxyPosterUrl(item.posterUrl)}
            alt={item.title}
            className="mobile-media-row-thumb"
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.style.display = "none";
            }}
          />
        ) : (
          <div className="mobile-media-row-placeholder" aria-hidden="true">
            <span>{MEDIA_TYPE_ICONS[item.type]}</span>
          </div>
        )}

        <div className="mobile-media-row-body">
          <div className="mobile-media-row-top">
            <strong className="mobile-media-row-title">
              {item.title}
              {item.year && <span className="mobile-media-year"> ({item.year})</span>}
            </strong>
          </div>
          <div className="mobile-media-row-sub">
            <span className={`mobile-media-type-pill is-type-${item.type}`}>
              {MEDIA_TYPE_ICONS[item.type]} {MEDIA_TYPE_LABELS[item.type]}
            </span>
            <span className={`status-badge is-${item.status}`}>{MEDIA_STATUS_LABELS[item.status]}</span>
            {(item.type === "movie" || item.type === "series") && item.imdbRating !== undefined && (
              <span className="mobile-imdb-badge">🟡 {item.imdbRating}</span>
            )}
            {userRating !== undefined && <span className="rating-tag">⭐ {userRating}/10</span>}
            {item.type === "series" && item.seasonRatings && item.seasonRatings.length > 0 && (
              <span className="mobile-seasons-chip">📺 {item.seasonRatings.length}S</span>
            )}
            {sanitizeMediaProgress(item.progress) && (
              <span className="mobile-progress-tag">📌 {sanitizeMediaProgress(item.progress)}</span>
            )}
          </div>
          {item.review && <p className="mobile-media-review">"{item.review}"</p>}
        </div>

        <div className="mobile-media-row-actions" onClick={(e) => e.stopPropagation()}>
          {item.status === "planned" && (
            <button
              type="button"
              className="mobile-row-quick-btn is-start"
              onClick={() => onQuickStart(item)}
              title="Başla"
            >
              ▶ Başla
            </button>
          )}
          {item.status === "in_progress" && (
            <button
              type="button"
              className="mobile-row-quick-btn is-finish"
              onClick={() => onQuickFinish(item)}
              title="Bitir"
            >
              ✓ Bitir
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="mobile-media-sections">
      {sections.map((section) => {
        const isCollapsed = Boolean(collapsedSections[section.status]);
        return (
          <section key={section.status} className="mobile-media-section">
            <button
              type="button"
              className="mobile-media-section-header"
              onClick={() => toggleSection(section.status)}
              aria-expanded={!isCollapsed}
            >
              <div className="mobile-media-section-title-group">
                <span className={`mobile-media-section-dot is-${section.status}`} aria-hidden="true" />
                <span className="mobile-media-section-title">{section.label}</span>
                <span className="mobile-media-section-count">{section.totalItems}</span>
              </div>
              <span className="mobile-media-section-chevron">{isCollapsed ? "▸" : "▾"}</span>
            </button>

            {!isCollapsed && (
              <div className="mobile-media-compact-list">
                {section.entries.map((entry) =>
                  entry.kind === "single" ? renderListRow(entry.item) : null
                )}
              </div>
            )}
          </section>
        );
      })}

      {visibleCount < filtered.length && (
        <button
          type="button"
          className="mobile-button-secondary"
          onClick={onLoadMore}
          style={{ width: "100%", padding: "10px", margin: "8px 0", fontSize: "13px" }}
        >
          Daha Fazla Göster ({visibleCount} / {filtered.length})
        </button>
      )}
    </div>
  );
}

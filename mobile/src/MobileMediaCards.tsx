import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  effectiveMediaRating,
  MEDIA_TYPE_ICONS,
  MEDIA_TYPE_LABELS,
  mediaRewatchCount,
  mediaStatusLabel,
  type MediaItem,
  type MediaStatus,
  type MediaType,
} from "../../shared/media";
import { buildMediaSections, seriesCountLabel, type MediaCollectionEntry } from "../../shared/mediaGrouping";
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
  onQuickStep?: (item: MediaItem) => void;
  onToggleDropped?: (item: MediaItem) => void;
  onRewatch?: (item: MediaItem) => void;
  onLoadMore: () => void;
};

/** Mobile Media empty state and status-sectioned compact list with automatic series grouping. */
export function MobileMediaCards({
  totalCount,
  filtered,
  visibleCount,
  onOpenItem,
  onQuickStart,
  onQuickFinish,
  onQuickStep,
  onToggleDropped,
  onRewatch,
  onLoadMore,
}: MobileMediaCardsProps) {
  const [expandedSeries, setExpandedSeries] = useState<Record<string, boolean>>({});
  const [collapsedSections, setCollapsedSections] = useState<Partial<Record<MediaStatus, boolean>>>({});
  const [menuItem, setMenuItem] = useState<MediaItem | null>(null);

  if (filtered.length === 0) {
    return (
      <div className="mobile-media-list">
        <div className="mobile-empty-card">
          <p>{totalCount === 0 ? "Henüz kayıtlı film, dizi, kitap veya oyun yok." : "Filtreye uygun kayıt bulunamadı."}</p>
        </div>
      </div>
    );
  }

  const sections = buildMediaSections(filtered.slice(0, visibleCount), { groupSeries: true });

  const toggleSeries = (key: string) => {
    setExpandedSeries((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleSection = (status: MediaStatus) => {
    setCollapsedSections((prev) => ({ ...prev, [status]: !prev[status] }));
  };

  const renderListRow = (item: MediaItem, nested = false) => {
    const userRating = effectiveMediaRating(item);
    const hasQuickAction =
      item.status === "planned" ||
      (item.status === "in_progress" &&
        !item.droppedAt &&
        (item.type === "series" || item.type === "book" ? Boolean(onQuickStep) : true));

    return (
      <div
        key={item.id}
        className={`mobile-media-row-item is-type-${item.type} ${nested ? "is-nested" : ""}`}
        onClick={() => onOpenItem(item)}
      >
        <div className="mobile-media-row-main">
          <MobileMediaPoster
            url={item.posterUrl}
            title={item.title}
            type={item.type}
            className="mobile-media-row-thumb"
            placeholderClassName="mobile-media-row-placeholder"
          />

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
              {item.droppedAt && (
                <span className="status-badge is-dropped">{mediaStatusLabel(item)}</span>
              )}
              {mediaRewatchCount(item) > 0 && (
                <span className="mobile-seasons-chip">🔁 {mediaRewatchCount(item) + 1}×</span>
              )}
              {(item.type === "movie" || item.type === "series") && item.imdbRating !== undefined && (
                <span className="mobile-imdb-badge">
                  <span className="mobile-imdb-stamp">IMDb</span>
                  <span>{item.imdbRating}</span>
                </span>
              )}
              {userRating !== undefined && (
                <span className="rating-tag" title={`Senin Puanın: ${userRating}/10`}>
                  <span className="rating-star" aria-hidden="true">★</span>
                  <span className="rating-val">{userRating}</span>
                  <span className="rating-max">/10</span>
                </span>
              )}
              {item.type === "series" && item.seasonRatings && item.seasonRatings.length > 0 && (
                <span className="mobile-seasons-chip">📺 {item.seasonRatings.length}S</span>
              )}
              {sanitizeMediaProgress(item.progress) && (
                <span className="mobile-progress-tag">📌 {sanitizeMediaProgress(item.progress)}</span>
              )}
            </div>
            {item.review && <p className="mobile-media-review">"{item.review}"</p>}
          </div>

          {!hasQuickAction && (
            <button
              type="button"
              className="mobile-media-more-btn"
              aria-label="İşlemler"
              onClick={(e) => {
                e.stopPropagation();
                setMenuItem(item);
              }}
            >
              ···
            </button>
          )}
        </div>

        {hasQuickAction && (
          <div className="mobile-media-row-footer" onClick={(e) => e.stopPropagation()}>
            <div className="mobile-media-row-footer-left">
              {item.status === "planned" && (
                <button
                  type="button"
                  className="mobile-row-quick-btn is-start"
                  onClick={() => onQuickStart(item)}
                >
                  ▶ Başla
                </button>
              )}
              {item.status === "in_progress" && !item.droppedAt && onQuickStep && (item.type === "series" || item.type === "book") && (
                <button
                  type="button"
                  className="mobile-row-quick-btn is-start"
                  onClick={() => onQuickStep(item)}
                >
                  {item.type === "series" ? "+1 Bölüm" : "+10 Sayfa"}
                </button>
              )}
              {item.status === "in_progress" && !item.droppedAt && (item.type === "movie" || item.type === "game") && (
                <button
                  type="button"
                  className="mobile-row-quick-btn is-finish"
                  onClick={() => onQuickFinish(item)}
                >
                  ✓ Bitir
                </button>
              )}
            </div>
            <button
              type="button"
              className="mobile-media-more-btn"
              aria-label="İşlemler"
              onClick={() => setMenuItem(item)}
            >
              ···
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderSeriesListGroup = (
    entry: Extract<MediaCollectionEntry, { kind: "series" }>,
    sectionStatus: MediaStatus
  ) => {
    const expandKey = `${sectionStatus}::${entry.key}`;
    const isExpanded = Boolean(expandedSeries[expandKey]);

    return (
      <div key={expandKey} className={`mobile-series-group ${isExpanded ? "is-expanded" : ""}`}>
        <div
          className={`mobile-series-card is-type-${entry.type}`}
          onClick={() => toggleSeries(expandKey)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              toggleSeries(expandKey);
            }
          }}
          role="button"
          tabIndex={0}
          aria-expanded={isExpanded}
        >
          <div className="mobile-media-card-row">
            <MobileMediaPoster url={entry.posterUrl} title={entry.title} type={entry.type} />
            <div className="mobile-media-card-main">
              <div className="mobile-media-card-top">
                <span className={`mobile-media-type-pill is-type-${entry.type}`}>
                  {MEDIA_TYPE_ICONS[entry.type]} {MEDIA_TYPE_LABELS[entry.type]} Serisi
                </span>
                <span className="mobile-series-count-badge">{seriesCountLabel(entry.items)}</span>
              </div>

              <strong className="mobile-media-title">
                {entry.title}
                {entry.yearRange && <span className="mobile-media-year"> ({entry.yearRange})</span>}
              </strong>

              <span className="mobile-media-creator">
                {entry.items.map((i) => i.year || i.title).join(" · ")}
              </span>

              <div className="mobile-series-toggle-row">
                <span className="mobile-series-toggle-hint">
                  {isExpanded ? "Kapat ▴" : `Seriyi Aç (${entry.items.length}) ▾`}
                </span>
              </div>
            </div>
          </div>
        </div>

        {isExpanded && (
          <div className="mobile-series-children">
            {entry.items.map((child) => renderListRow(child, true))}
          </div>
        )}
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
                  entry.kind === "series"
                    ? renderSeriesListGroup(entry, section.status)
                    : renderListRow(entry.item)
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

      {menuItem && typeof document !== "undefined" && createPortal(
        <div
          className="mobile-media-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setMenuItem(null)}
        >
          <div className="mobile-media-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="mobile-media-sheet-title">{menuItem.title}</div>
            {menuItem.status === "in_progress" &&
              (menuItem.type === "series" || menuItem.type === "book" || Boolean(menuItem.droppedAt)) && (
                <button
                  type="button"
                  className="mobile-media-sheet-btn"
                  onClick={() => {
                    const target = menuItem;
                    setMenuItem(null);
                    onQuickFinish(target);
                  }}
                >
                  ✓ Bitir
                </button>
              )}
            {menuItem.status === "in_progress" && onToggleDropped && (
              <button
                type="button"
                className="mobile-media-sheet-btn"
                onClick={() => {
                  const target = menuItem;
                  setMenuItem(null);
                  onToggleDropped(target);
                }}
              >
                {menuItem.droppedAt ? "↩ Devam Et" : "⏸ Yarım Bıraktım"}
              </button>
            )}
            {menuItem.status === "completed" && onRewatch && (
              <button
                type="button"
                className="mobile-media-sheet-btn"
                onClick={() => {
                  const target = menuItem;
                  setMenuItem(null);
                  onRewatch(target);
                }}
              >
                🔁 Tekrar Başla
              </button>
            )}
            <button
              type="button"
              className="mobile-media-sheet-btn"
              onClick={() => {
                const target = menuItem;
                setMenuItem(null);
                onOpenItem(target);
              }}
            >
              ✏️ Düzenle
            </button>
            <button
              type="button"
              className="mobile-media-sheet-btn is-cancel"
              onClick={() => setMenuItem(null)}
            >
              Vazgeç
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

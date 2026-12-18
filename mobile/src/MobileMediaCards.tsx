import { displayTitle, displayYear } from "../../shared/movieNames";
import { useMovieGroups } from "../../shared/useMovieGroups";
import { mediaDateLabel } from "../../shared/mediaGrouping";
import { MovieSeriesDialog, SeriesAction, SeriesCount, type SeriesSelection } from "../../shared/MovieSeriesDialog";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  effectiveMediaRating,
  formatMovieRuntime,
  MEDIA_TYPE_ICONS,
  MEDIA_TYPE_LABELS,
  mediaRewatchCount,
  mediaStatusLabel,
  seriesDisplaySeasonCount,
  type MediaItem,
  type MediaType,
} from "../../shared/media";
import {
  mediaPage,
  type MediaCollectionEntry,
  type MediaSectionStatus,
} from "../../shared/mediaGrouping";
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
  items: MediaItem[];
  onAddMovie: (item: MediaItem, previous?: MediaItem) => Promise<void>;
  totalCount: number;
  filtered: MediaItem[];
  includeHistory: boolean;
  visibleCount: number;
  onDelete?: (id: string) => void;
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
  items,
  onAddMovie,
  totalCount,
  filtered,
  includeHistory,
  visibleCount,
  onDelete,
  onOpenItem,
  onQuickStart,
  onQuickFinish,
  onQuickStep,
  onToggleDropped,
  onRewatch,
  onLoadMore,
}: MobileMediaCardsProps) {
  const [seriesSeed, setSeriesSeed] = useState<SeriesSelection | null>(null);
  const [expandedSeries, setExpandedSeries] = useState<Record<string, boolean>>({});
  const [collapsedSections, setCollapsedSections] = useState<Partial<Record<MediaSectionStatus, boolean>>>({});
  const [menuItem, setMenuItem] = useState<MediaItem | null>(null);

  const catalog = useMovieGroups(includeHistory ? items : filtered);
  if (!seriesSeed && filtered.length === 0) {
    return (
      <div className="mobile-media-list">
        <div className="mobile-empty-card">
          <p>{totalCount === 0 ? "Henüz kayıtlı film, dizi, kitap veya oyun yok." : "Filtreye uygun kayıt bulunamadı."}</p>
        </div>
      </div>
    );
  }

  const { sections, shown, total } = mediaPage(filtered, catalog, visibleCount, includeHistory ? items : undefined);

  const toggleSeries = (key: string) => {
    setExpandedSeries((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleSection = (status: MediaSectionStatus) => {
    setCollapsedSections((prev) => ({ ...prev, [status]: !prev[status] }));
  };

  const renderListRow = (item: MediaItem, nested = false) => {
    const userRating = effectiveMediaRating(item);
    const cleanProgress = sanitizeMediaProgress(item.progress);
    const rewatchCount = mediaRewatchCount(item);
    const hasImdb = (item.type === "movie" || item.type === "series") && item.imdbRating !== undefined;
    const seasonCount = seriesDisplaySeasonCount(item);
    const runtimeText = item.type === "movie" ? formatMovieRuntime(item.runtimeMinutes) : undefined;
    const secondaryCredit =
      item.type === "movie" || item.type === "series" ? item.director : item.creator;
    const hasMetrics =
      Boolean(mediaDateLabel(item)) ||
      hasImdb ||
      userRating !== undefined ||
      Boolean(cleanProgress) ||
      Boolean(item.droppedAt) ||
      rewatchCount > 0;
    const showQuickSeries = item.status === "in_progress" && !item.droppedAt && item.type === "series";
    const hasExtra = showQuickSeries || Boolean(item.review);

    return (
      <div
        key={item.id}
        className={`mobile-media-row-item is-type-${item.type} ${nested ? "is-nested" : ""}`}
        onClick={() => onOpenItem(item)}
      >
        <div className="mobile-media-row-main">
          <MobileMediaPoster
            url={item.posterUrl}
            title={displayTitle(item)}
            type={item.type}
            className="mobile-media-row-thumb"
            placeholderClassName="mobile-media-row-placeholder"
          />

          <div className="mobile-media-row-body">
            <div className="mobile-media-row-top">
              <strong className="mobile-media-row-title">
                {displayTitle(item)}
                {item.year && <span className="mobile-media-year"> ({displayYear(item.year)})</span>}
              </strong>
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
            </div>

            <div className="mobile-media-row-meta">
              <span>
                {MEDIA_TYPE_ICONS[item.type]} {MEDIA_TYPE_LABELS[item.type]}
                {seasonCount ? ` · ${seasonCount} sezon` : runtimeText ? ` · ${runtimeText}` : ""}
              </span>
              {secondaryCredit && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="mobile-media-row-credit">{secondaryCredit}</span>
                </>
              )}
            </div>

            {hasMetrics && (
              <div className="mobile-media-row-sub is-metrics">
                {hasImdb && (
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
                {mediaDateLabel(item) && <span>{mediaDateLabel(item)}</span>}
                {item.droppedAt && (
                  <span className="status-badge is-dropped">{mediaStatusLabel(item)}</span>
                )}
                {cleanProgress && (
                  <span className="mobile-progress-tag">📌 {cleanProgress}</span>
                )}
                {rewatchCount > 0 && (
                  <span className="mobile-seasons-chip">🔁 {rewatchCount + 1}×</span>
                )}
              </div>
            )}
          </div>
        </div>

        {hasExtra && (
          <div className="mobile-media-row-extra">
            {showQuickSeries && (
              <div
                className="collection-actions collection-quick mobile-media-quick-row"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  className="collection-action mobile-media-quick-btn"
                  onClick={() => onQuickStep?.(item)}
                >
                  +1 Bölüm
                </button>
                <button
                  type="button"
                  className="collection-action mobile-media-quick-btn is-primary"
                  onClick={() => onQuickFinish(item)}
                >
                  ✓ Bitir
                </button>
              </div>
            )}
            {item.review && <p className="mobile-media-review">"{item.review}"</p>}
          </div>
        )}
      </div>
    );
  };

  const renderSeriesListGroup = (
    entry: Extract<MediaCollectionEntry, { kind: "series" }>,
    sectionStatus: MediaSectionStatus
  ) => {
    const expandKey = `${sectionStatus}::${entry.key}`;
    const isExpanded = Boolean(expandedSeries[expandKey]);

    return (
      <div key={expandKey} className={`mobile-series-group ${isExpanded ? "is-expanded" : ""}`}>
        <div
          className={`mobile-series-card is-type-${entry.type}`}
          onClick={() => toggleSeries(expandKey)}
          onKeyDown={(e) => {
            if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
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
                  {entry.mixed ? "Film ve Dizi" : MEDIA_TYPE_ICONS[entry.type] + " " + MEDIA_TYPE_LABELS[entry.type] + " Serisi"}
                </span>
                <span className="mobile-series-count-badge"><SeriesCount group={entry.items} items={items} /></span>
              </div>

              <strong className="mobile-media-title">
                {entry.title}
                {entry.yearRange && <span className="mobile-media-year"> ({entry.yearRange})</span>}
              </strong>

            </div>
          </div>
          <div className="mobile-series-toggle-row">
                <span className="mobile-series-toggle-hint">
                  {isExpanded ? "Kapat ▴" : `Seriyi Aç (${entry.items.length}) ▾`}
                </span>
                <SeriesAction group={entry.items} title={entry.title} items={items} onOpen={setSeriesSeed} />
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
                <span className="mobile-media-section-count">{section.countLabel}</span>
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

      {seriesSeed && <MovieSeriesDialog seed={seriesSeed} items={items} onAdd={onAddMovie} onClose={() => setSeriesSeed(null)} />}
      {shown < total && (
        <button
          type="button"
          className="mobile-button-secondary"
          onClick={onLoadMore}
          style={{ width: "100%", padding: "10px", margin: "8px 0", fontSize: "13px" }}
        >
          Daha Fazla Göster ({shown} / {total} kart)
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
            <div className="mobile-media-sheet-title">{displayTitle(menuItem)}</div>
            {menuItem.status === "planned" && (
              <button
                type="button"
                className="mobile-media-sheet-btn is-primary"
                onClick={() => {
                  const target = menuItem;
                  setMenuItem(null);
                  onQuickStart(target);
                }}
              >
                ▶ Başla
              </button>
            )}
            {menuItem.status === "in_progress" && !menuItem.droppedAt && onQuickStep && menuItem.type === "book" && (
              <button
                type="button"
                className="mobile-media-sheet-btn is-primary"
                onClick={() => {
                  const target = menuItem;
                  setMenuItem(null);
                  onQuickStep(target);
                }}
              >
                +10 Sayfa İlerle
              </button>
            )}
            {menuItem.status === "in_progress" && (menuItem.type !== "series" || menuItem.droppedAt) && (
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
            {menuItem.type === "movie" && (
              <SeriesAction
                group={[menuItem]}
                title={displayTitle(menuItem)}
                items={items}
                variant="menu"
                className="mobile-media-sheet-btn"
                onOpen={(seed) => {
                  setMenuItem(null);
                  setSeriesSeed(seed);
                }}
              />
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
            {onDelete && (
              <button type="button" className="mobile-media-sheet-btn is-danger"
                onClick={() => {
                  setMenuItem(null);
                  onDelete(menuItem.id);
                }}>
                🗑️ Sil
              </button>
            )}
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

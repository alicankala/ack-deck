import { displayTitle, displayYear } from "../../shared/movieNames";
import { useMovieGroups } from "../../shared/useMovieGroups";
import { mediaDateLabel } from "../../shared/mediaGrouping";
import { MovieSeriesDialog, SeriesAction, SeriesCount, type SeriesSelection } from "../../shared/MovieSeriesDialog";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import {
  effectiveMediaRating,
  formatMovieRuntime,
  MEDIA_TYPE_ICONS,
  MEDIA_TYPE_LABELS,
  mediaRewatchCount,
  mediaStatusLabel,
  seriesDisplaySeasonCount,
  type MediaItem,
} from "../../shared/media";
import {
  mediaPage,
  type MediaCollectionEntry,
  type MediaSectionStatus,
} from "../../shared/mediaGrouping";
import { MediaPoster, sanitizeMediaProgress } from "./MediaPoster";

type MediaCollectionViewProps = {
  items: MediaItem[];
  onAddMovie: (item: MediaItem, previous?: MediaItem) => Promise<void>;
  totalCount: number;
  filtered: MediaItem[];
  includeHistory: boolean;
  visibleCount: number;
  deleteId: string | null;
  onOpenNew: () => void;
  onOpenAi: () => void;
  onQuickStart: (item: MediaItem) => void;
  onQuickFinish: (item: MediaItem) => void;
  onQuickStep?: (item: MediaItem) => void;
  onToggleDropped?: (item: MediaItem) => void;
  onRewatch?: (item: MediaItem) => void;
  onEdit: (item: MediaItem) => void;
  onAskDelete: (id: string | null) => void;
  onConfirmDelete: (id: string) => void;
  onLoadMore: () => void;
};

/** Desktop Media Collection: status-sectioned compact list with automatic series grouping and color-coded types. */
export function MediaCollectionView({
  items,
  onAddMovie,
  totalCount,
  filtered,
  includeHistory,
  visibleCount,
  deleteId,
  onOpenNew,
  onOpenAi,
  onQuickStart,
  onQuickFinish,
  onQuickStep,
  onToggleDropped,
  onRewatch,
  onEdit,
  onAskDelete,
  onConfirmDelete,
  onLoadMore,
}: MediaCollectionViewProps) {
  const [seriesSeed, setSeriesSeed] = useState<SeriesSelection | null>(null);
  const [expandedSeries, setExpandedSeries] = useState<Record<string, boolean>>({});
  const [collapsedSections, setCollapsedSections] = useState<Partial<Record<MediaSectionStatus, boolean>>>({});
  const [openMenu, setOpenMenu] = useState<{ item: MediaItem; anchor: HTMLButtonElement } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!openMenu || !menu) return;
    const position = () => {
      const rect = openMenu.anchor.getBoundingClientRect();
      const { width, height } = menu.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - 14;
      const above = rect.top - 14;
      const flip = below < height && above > below;
      menu.style.top = (flip ? Math.max(8, rect.top - height - 6) : rect.bottom + 6) + "px";
      menu.style.left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)) + "px";
      menu.style.maxHeight = Math.max(0, flip ? above : below) + "px";
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(menu);
    return () => observer.disconnect();
  }, [openMenu]);

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest?.(".media-row-menu") && !target?.closest?.(".media-more-btn")) {
        setOpenMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    const onScroll = (event: Event) => { if (event.target !== menuRef.current) setOpenMenu(null); };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [openMenu]);

  const toggleItemMenu = (item: MediaItem, btn: HTMLButtonElement) => {
    if (openMenu?.item.id === item.id) {
      setOpenMenu(null);
      return;
    }
    setOpenMenu({ item, anchor: btn });
  };

  const catalog = useMovieGroups(includeHistory ? items : filtered);
  if (!seriesSeed && filtered.length === 0) {
    return (
      <div className="media-empty surface">
        <span className="media-empty-icon" aria-hidden="true">🎬</span>
        <h3>{totalCount === 0 ? "Koleksiyonun Henüz Boş" : "Eşleşen Kayıt Bulunamadı"}</h3>
        <p>
          {totalCount === 0
            ? "İzlediğin filmleri, dizileri, okuduğun kitapları ve bitirdiğin oyunları ekleyip puanlayabilir, afiş ve kişisel notlarını tutabilirsin."
            : "Seçili filtrelere uygun film, dizi, kitap veya oyun bulunamadı."}
        </p>
        {totalCount === 0 && (
          <div style={{ display: "flex", gap: "0.65rem", marginTop: "0.5rem" }}>
            <button type="button" className="button button-primary" onClick={onOpenNew}>
              + İlk Kaydını Ekle
            </button>
            <button type="button" className="media-ai-btn" onClick={onOpenAi}>
              <span>✨</span> ACK AI ile Öneri Al
            </button>
          </div>
        )}
      </div>
    );
  }

  const { sections, shown, total } = mediaPage(filtered, catalog, visibleCount, includeHistory ? items : undefined);

  const toggleSeries = (sectionKey: string) => {
    setExpandedSeries((prev) => ({ ...prev, [sectionKey]: !prev[sectionKey] }));
  };

  const toggleSection = (status: MediaSectionStatus) => {
    setCollapsedSections((prev) => ({ ...prev, [status]: !prev[status] }));
  };

  const renderListRow = (item: MediaItem, nested = false) => {
    const userRating = effectiveMediaRating(item);
    const seasonCount = seriesDisplaySeasonCount(item);
    const runtimeText = item.type === "movie" ? formatMovieRuntime(item.runtimeMinutes) : undefined;
    return (
      <article key={item.id} className={`surface media-list-row is-type-${item.type} ${nested ? "is-nested" : ""}`}>
        <div className="media-list-thumb-wrap">
          <MediaPoster
            url={item.posterUrl}
            title={displayTitle(item)}
            type={item.type}
            className="media-list-thumb"
            placeholderClassName="media-list-thumb-placeholder"
          />
        </div>

        <div className="media-list-main-info">
          <div className="media-list-title-row">
            <span
              className={`media-list-type-tag is-type-${item.type}`}
              title={
                item.seasonRatings && item.seasonRatings.length > 0
                  ? item.seasonRatings.map((s) => `S${s.season}: ${s.rating}`).join(" · ")
                  : undefined
              }
            >
              {MEDIA_TYPE_ICONS[item.type]} {MEDIA_TYPE_LABELS[item.type]}
              {seasonCount ? ` · ${seasonCount} sezon` : runtimeText ? ` · ${runtimeText}` : ""}
            </span>
            <h3 className="media-list-title">
              {displayTitle(item)}
              {item.year && <span className="media-card-year"> ({displayYear(item.year)})</span>}
            </h3>
          </div>
          {(item.director || item.creator) && (() => {
            const showCast = Boolean(
              item.creator &&
              (!item.director || item.creator.trim().toLowerCase() !== item.director.trim().toLowerCase())
            );
            return (
              <div className="media-list-credits">
                {item.director && (
                  <span className="media-list-director">
                    <span className="media-director-label">Yön.</span>
                    <span className="media-director-name">{item.director}</span>
                  </span>
                )}
                {item.director && showCast && (
                  <span className="media-credits-sep" aria-hidden="true">·</span>
                )}
                {showCast && <span className="media-list-creator">{item.creator}</span>}
              </div>
            );
          })()}
          {item.review && <p className="media-list-review">"{item.review}"</p>}
        </div>

        <div className="media-list-meta-cols">
          <span className={`media-status-chip is-${item.droppedAt ? "dropped" : item.status}`}>
            {mediaStatusLabel(item)}
          </span>
          {mediaRewatchCount(item) > 0 && (
            <span className="media-seasons-tag" title={`${mediaRewatchCount(item) + 1}. kez izleme/okuma`}>
              🔁 {mediaRewatchCount(item) + 1}. kez
            </span>
          )}
          {(item.type === "movie" || item.type === "series") && item.imdbRating !== undefined && (
            <span className="media-imdb-badge" title={`IMDb Puanı: ${item.imdbRating}/10`}>
              <span className="media-imdb-stamp">IMDb</span>
              <span className="media-imdb-val">{item.imdbRating}</span>
            </span>
          )}
          {userRating !== undefined && (
            <span className="media-rating-tag" title={`Senin Puanın: ${userRating}/10`}>
              <span className="media-rating-star" aria-hidden="true">★</span>
              <span className="media-rating-val">{userRating}</span>
              <span className="media-rating-max">/10</span>
            </span>
          )}
          {sanitizeMediaProgress(item.progress) && (
            <span className="media-progress-tag">📌 {sanitizeMediaProgress(item.progress)}</span>
          )}
          {mediaDateLabel(item) && (
            <span className="media-date-tag">
              🗓️ {mediaDateLabel(item)}
            </span>
          )}
        </div>

        <div className="media-list-actions">
          {item.status === "planned" && (
            <button
              type="button"
              className="media-action-btn is-start"
              onClick={() => onQuickStart(item)}
              title="Başla"
            >
              ▶ Başla
            </button>
          )}
          {item.status === "in_progress" && !item.droppedAt && onQuickStep && (item.type === "series" || item.type === "book") && (
            <button
              type="button"
              className="media-action-btn is-start"
              onClick={() => onQuickStep(item)}
              title={item.type === "series" ? "Sonraki bölüme geç" : "10 sayfa ilerle"}
            >
              {item.type === "series" ? "+1 Bölüm" : "+10 s."}
            </button>
          )}
          {item.status === "in_progress" && !item.droppedAt && (item.type === "movie" || item.type === "game" || item.type === "series") && (
            <button
              type="button"
              className="media-action-btn is-finish"
              onClick={() => onQuickFinish(item)}
              title="Bitir"
            >
              ✓ Bitir
            </button>
          )}
          <button
            type="button"
            className="media-action-btn is-neutral media-more-btn"
            aria-label="İşlemler"
            aria-expanded={openMenu?.item.id === item.id}
            onClick={(e) => toggleItemMenu(item, e.currentTarget)}
          >
            ···
          </button>
        </div>
      </article>
    );
  };

  const renderSeriesListGroup = (
    entry: Extract<MediaCollectionEntry, { kind: "series" }>,
    sectionStatus: MediaSectionStatus
  ) => {
    const expandKey = `${sectionStatus}::${entry.key}`;
    const isExpanded = Boolean(expandedSeries[expandKey]);

    return (
      <div key={expandKey} className={`media-series-group ${isExpanded ? "is-expanded" : ""}`}>
        <article
          className={`surface media-series-card is-type-${entry.type}`}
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
          <div className="media-card-body-row">
            <div className="media-series-poster-stack">
              <MediaPoster
                url={entry.posterUrl}
                title={entry.title}
                type={entry.type}
                className="media-card-poster"
                placeholderClassName="media-card-poster-placeholder"
              />
            </div>
            <div className="media-card-info">
              <div className="media-card-top">
                <span className={`media-list-type-tag is-type-${entry.type}`}>
                  {entry.mixed ? "Film ve Dizi" : MEDIA_TYPE_ICONS[entry.type] + " " + MEDIA_TYPE_LABELS[entry.type] + " Serisi"}
                </span>

              </div>

              <h3 className="media-card-title">
                {entry.title}
                {entry.yearRange && <span className="media-card-year"> ({entry.yearRange})</span>}
              </h3>

              <div className="media-card-actions">
                <span className="media-series-count-badge"><SeriesCount group={entry.items} items={items} /></span>
                <button
                  type="button"
                  className="media-action-btn is-series-toggle"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleSeries(expandKey);
                  }}
                  aria-expanded={isExpanded}
                >
                  {isExpanded ? "Seriyi Daralt ▴" : `Seriyi Aç (${entry.items.length}) ▾`}
                </button>
                <SeriesAction group={entry.items} title={entry.title} items={items} onOpen={setSeriesSeed} />
              </div>
            </div>
          </div>
        </article>

        {isExpanded && (
          <div className="media-series-children-list">
            {entry.items.map((child) => renderListRow(child, true))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="media-sections-stack">
      {sections.map((section) => {
        const isCollapsed = Boolean(collapsedSections[section.status]);
        return (
          <section key={section.status} className="media-status-section">
            <button
              type="button"
              className="media-section-header"
              onClick={() => toggleSection(section.status)}
              aria-expanded={!isCollapsed}
            >
              <div className="media-section-title-group">
                <span className={`media-section-dot is-${section.status}`} aria-hidden="true" />
                <h2 className="media-section-title">{section.label}</h2>
                <span className="media-section-count">{section.countLabel}</span>
              </div>
              <span className="media-section-chevron">{isCollapsed ? "▸" : "▾"}</span>
            </button>

            {!isCollapsed && (
              <div className="media-compact-list">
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
        <div style={{ display: "flex", justifyContent: "center", margin: "1.25rem 0", width: "100%" }}>
          <button
            type="button"
            className="media-action-btn is-neutral"
            onClick={onLoadMore}
            style={{ padding: "0.55rem 1.35rem", fontSize: "0.86rem" }}
          >
            Daha Fazla Göster ({shown} / {total} kart)
          </button>
        </div>
      )}

      {openMenu && typeof document !== "undefined" && createPortal(
        <div
          className="media-row-menu"
          role="menu"
          key={openMenu.item.id}
          ref={menuRef}
        >
          {openMenu.item.status === "in_progress" &&
            (openMenu.item.type === "book" || Boolean(openMenu.item.droppedAt)) && (
              <button
                type="button"
                role="menuitem"
                className="media-row-menu-item"
                onClick={() => {
                  const target = openMenu.item;
                  setOpenMenu(null);
                  onQuickFinish(target);
                }}
              >
                ✓ Bitir
              </button>
            )}
          {openMenu.item.status === "in_progress" && onToggleDropped && (
            <button
              type="button"
              role="menuitem"
              className="media-row-menu-item"
              onClick={() => {
                const target = openMenu.item;
                setOpenMenu(null);
                onToggleDropped(target);
              }}
            >
              {openMenu.item.droppedAt ? "↩ Devam Et" : "⏸ Yarım Bıraktım"}
            </button>
          )}
          {openMenu.item.status === "completed" && onRewatch && (
            <button
              type="button"
              role="menuitem"
              className="media-row-menu-item"
              onClick={() => {
                const target = openMenu.item;
                setOpenMenu(null);
                onRewatch(target);
              }}
            >
              🔁 Tekrar Başla
            </button>
          )}
          {openMenu.item.type === "movie" && (
            <SeriesAction
              group={[openMenu.item]}
              title={displayTitle(openMenu.item)}
              items={items}
              variant="menu"
              className="media-row-menu-item"
              role="menuitem"
              onOpen={(seed) => {
                setOpenMenu(null);
                setSeriesSeed(seed);
              }}
            />
          )}
          <button
            type="button"
            role="menuitem"
            className="media-row-menu-item"
            onClick={() => {
              const target = openMenu.item;
              setOpenMenu(null);
              onEdit(target);
            }}
          >
            ✏️ Düzenle
          </button>
          <button
            type="button"
            role="menuitem"
            className="media-row-menu-item media-delete-btn is-danger"
            onClick={() => {
              const targetId = openMenu.item.id;
              setOpenMenu(null);
              onAskDelete(targetId);
            }}
          >
            🗑️ Sil
          </button>
        </div>,
        document.body
      )}
      {(() => {
        const pendingMedia = deleteId ? items.find((m) => m.id === deleteId) : null;
        return (
          <ConfirmDialog
            open={Boolean(pendingMedia)}
            title="Koleksiyon kaydını sil"
            itemName={pendingMedia ? displayTitle(pendingMedia) : undefined}
            description="koleksiyonundan silinecek. İstediğinde Son Silinenler'den geri alabilirsin."
            onConfirm={() => {
              if (pendingMedia) onConfirmDelete(pendingMedia.id);
            }}
            onCancel={() => onAskDelete(null)}
          />
        );
      })()}
    </div>
  );
}

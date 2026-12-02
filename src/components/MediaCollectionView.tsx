import { useEffect, useState } from "react";
import { DeleteConfirmBar } from "../../shared/DeleteConfirmBar";
import {
  effectiveMediaRating,
  MEDIA_TYPE_ICONS,
  MEDIA_TYPE_LABELS,
  mediaRewatchCount,
  mediaStatusLabel,
  type MediaItem,
  type MediaStatus,
} from "../../shared/media";
import { buildMediaSections, seriesCountLabel, type MediaCollectionEntry } from "../../shared/mediaGrouping";
import { MediaPoster, sanitizeMediaProgress } from "./MediaPoster";

type MediaCollectionViewProps = {
  totalCount: number;
  filteredCount: number;
  visibleItems: MediaItem[];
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
  totalCount,
  filteredCount,
  visibleItems,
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
  const [expandedSeries, setExpandedSeries] = useState<Record<string, boolean>>({});
  const [collapsedSections, setCollapsedSections] = useState<Partial<Record<MediaStatus, boolean>>>({});
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  useEffect(() => {
    if (!openMenuId) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest?.(".media-row-menu-wrap")) setOpenMenuId(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenuId(null);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [openMenuId]);

  if (filteredCount === 0) {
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

  const sections = buildMediaSections(visibleItems, { groupSeries: true });

  const toggleSeries = (sectionKey: string) => {
    setExpandedSeries((prev) => ({ ...prev, [sectionKey]: !prev[sectionKey] }));
  };

  const toggleSection = (status: MediaStatus) => {
    setCollapsedSections((prev) => ({ ...prev, [status]: !prev[status] }));
  };

  const renderListRow = (item: MediaItem, nested = false) => {
    const userRating = effectiveMediaRating(item);
    return (
      <article key={item.id} className={`surface media-list-row is-type-${item.type} ${nested ? "is-nested" : ""}`}>
        <div className="media-list-thumb-wrap">
          <MediaPoster
            url={item.posterUrl}
            title={item.title}
            type={item.type}
            className="media-list-thumb"
            placeholderClassName="media-list-thumb-placeholder"
          />
        </div>

        <div className="media-list-main-info">
          <div className="media-list-title-row">
            <span className={`media-list-type-tag is-type-${item.type}`}>
              {MEDIA_TYPE_ICONS[item.type]} {MEDIA_TYPE_LABELS[item.type]}
            </span>
            <h3 className="media-list-title">
              {item.title}
              {item.year && <span className="media-card-year"> ({item.year})</span>}
            </h3>
          </div>
          {item.creator && <span className="media-list-creator">{item.creator}</span>}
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
          {item.type === "series" && item.seasonRatings && item.seasonRatings.length > 0 && (
            <span
              className="media-seasons-tag"
              title={item.seasonRatings.map((s) => `S${s.season}: ${s.rating}`).join(" · ")}
            >
              📺 {item.seasonRatings.length} sezon
            </span>
          )}
          {sanitizeMediaProgress(item.progress) && (
            <span className="media-progress-tag">📌 {sanitizeMediaProgress(item.progress)}</span>
          )}
          {item.completedDate && (
            <span className="media-date-tag">
              🗓️ {item.completedDate.split("-").reverse().join(".")}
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
          {item.status === "in_progress" && !item.droppedAt && (item.type === "movie" || item.type === "game") && (
            <button
              type="button"
              className="media-action-btn is-finish"
              onClick={() => onQuickFinish(item)}
              title="Bitir"
            >
              ✓ Bitir
            </button>
          )}
          <div className="media-row-menu-wrap">
            <button
              type="button"
              className="media-action-btn is-neutral media-more-btn"
              aria-label="İşlemler"
              aria-expanded={openMenuId === item.id}
              onClick={() => setOpenMenuId((prev) => (prev === item.id ? null : item.id))}
            >
              ···
            </button>
            {openMenuId === item.id && (
              <div className="media-row-menu" role="menu">
                {item.status === "in_progress" && (item.type === "series" || item.type === "book" || Boolean(item.droppedAt)) && (
                  <button
                    type="button"
                    role="menuitem"
                    className="media-row-menu-item"
                    onClick={() => {
                      setOpenMenuId(null);
                      onQuickFinish(item);
                    }}
                  >
                    ✓ Bitir
                  </button>
                )}
                {item.status === "in_progress" && onToggleDropped && (
                  <button
                    type="button"
                    role="menuitem"
                    className="media-row-menu-item"
                    onClick={() => {
                      setOpenMenuId(null);
                      onToggleDropped(item);
                    }}
                  >
                    {item.droppedAt ? "↩ Devam Et" : "⏸ Yarım Bıraktım"}
                  </button>
                )}
                {item.status === "completed" && onRewatch && (
                  <button
                    type="button"
                    role="menuitem"
                    className="media-row-menu-item"
                    onClick={() => {
                      setOpenMenuId(null);
                      onRewatch(item);
                    }}
                  >
                    🔁 Tekrar Başla
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className="media-row-menu-item"
                  onClick={() => {
                    setOpenMenuId(null);
                    onEdit(item);
                  }}
                >
                  ✏️ Düzenle
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="media-row-menu-item is-danger"
                  onClick={() => {
                    setOpenMenuId(null);
                    onAskDelete(item.id);
                  }}
                >
                  🗑️ Sil
                </button>
              </div>
            )}
          </div>
        </div>

        {deleteId === item.id && (
          <DeleteConfirmBar
            label="Bu kayıt silinsin mi?"
            onConfirm={() => onConfirmDelete(item.id)}
            onCancel={() => onAskDelete(null)}
          />
        )}
      </article>
    );
  };

  const renderSeriesListGroup = (
    entry: Extract<MediaCollectionEntry, { kind: "series" }>,
    sectionStatus: MediaStatus
  ) => {
    const expandKey = `${sectionStatus}::${entry.key}`;
    const isExpanded = Boolean(expandedSeries[expandKey]);

    return (
      <div key={expandKey} className={`media-series-group ${isExpanded ? "is-expanded" : ""}`}>
        <article
          className={`surface media-series-card is-type-${entry.type}`}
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
                  {MEDIA_TYPE_ICONS[entry.type]} {MEDIA_TYPE_LABELS[entry.type]} Serisi
                </span>
                <span className="media-series-count-badge">
                  {seriesCountLabel(entry.items)}
                </span>
              </div>

              <h3 className="media-card-title">
                {entry.title}
                {entry.yearRange && <span className="media-card-year"> ({entry.yearRange})</span>}
              </h3>

              <p className="media-series-preview-list">
                {entry.items.map((i) => i.year || i.title).join(" · ")}
              </p>

              <div className="media-card-actions">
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
                <span className="media-section-count">{section.totalItems}</span>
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

      {visibleCount < filteredCount && (
        <div style={{ display: "flex", justifyContent: "center", margin: "1.25rem 0", width: "100%" }}>
          <button
            type="button"
            className="media-action-btn is-neutral"
            onClick={onLoadMore}
            style={{ padding: "0.55rem 1.35rem", fontSize: "0.86rem" }}
          >
            Daha Fazla Göster ({visibleCount} / {filteredCount})
          </button>
        </div>
      )}
    </div>
  );
}

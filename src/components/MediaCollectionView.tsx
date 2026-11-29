import { useState } from "react";
import {
  effectiveMediaRating,
  MEDIA_STATUS_LABELS,
  MEDIA_TYPE_ICONS,
  MEDIA_TYPE_LABELS,
  type MediaItem,
  type MediaStatus,
} from "../../shared/media";
import { buildMediaSections } from "../../shared/mediaGrouping";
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
  onEdit: (item: MediaItem) => void;
  onAskDelete: (id: string | null) => void;
  onConfirmDelete: (id: string) => void;
  onLoadMore: () => void;
};

/** Desktop Media Collection: status-sectioned compact list with color-coded type badges. */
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
  onEdit,
  onAskDelete,
  onConfirmDelete,
  onLoadMore,
}: MediaCollectionViewProps) {
  const [collapsedSections, setCollapsedSections] = useState<Partial<Record<MediaStatus, boolean>>>({});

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

  const sections = buildMediaSections(visibleItems, { groupSeries: false });

  const toggleSection = (status: MediaStatus) => {
    setCollapsedSections((prev) => ({ ...prev, [status]: !prev[status] }));
  };

  const renderListRow = (item: MediaItem) => {
    const userRating = effectiveMediaRating(item);
    return (
      <article key={item.id} className={`surface media-list-row is-type-${item.type}`}>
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
          <span className={`media-status-chip is-${item.status}`}>
            {MEDIA_STATUS_LABELS[item.status]}
          </span>
          {(item.type === "movie" || item.type === "series") && item.imdbRating !== undefined && (
            <span className="media-imdb-badge" title={`IMDb: ${item.imdbRating}/10`}>
              🟡 {item.imdbRating}
            </span>
          )}
          {userRating !== undefined && (
            <span className="media-rating-tag" title={`Senin Puanın: ${userRating}/10`}>
              ⭐ {userRating}/10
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
          {item.status === "in_progress" && (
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
            className="media-action-btn is-neutral"
            onClick={() => onEdit(item)}
          >
            Düzenle
          </button>
          <button
            type="button"
            className="media-action-btn media-delete-btn is-danger"
            onClick={() => onAskDelete(item.id)}
          >
            Sil
          </button>
        </div>

        {deleteId === item.id && (
          <div className="media-delete-confirm">
            <span>Silinsin mi?</span>
            <button type="button" onClick={() => onConfirmDelete(item.id)}>Evet</button>
            <button type="button" onClick={() => onAskDelete(null)}>Vazgeç</button>
          </div>
        )}
      </article>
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
                  entry.kind === "single" ? renderListRow(entry.item) : null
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

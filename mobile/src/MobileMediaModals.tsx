import { type FormEvent } from "react";
import {
  localMediaDate,
  MEDIA_TYPE_ICONS,
  MEDIA_TYPE_LABELS,
  type MediaItem,
  type MediaStatus,
} from "../../shared/media";
import { proxyPosterUrl } from "../../shared/mediaSearch";
import { useMediaForm } from "../../shared/mediaForm";

type MobileMediaFormModalProps = {
  editor: MediaItem;
  isEditingExisting: boolean;
  initialSuppressLookup: boolean;
  onChangeEditor: (updater: MediaItem | ((prev: MediaItem | null) => MediaItem | null)) => void;
  onClose: () => void;
  onSave: (e: FormEvent) => void;
  onDelete: (id: string) => void;
};

/** Mobile Add / Edit media item modal with catalog metadata lookup (no autoFocus per AGENTS §8). */
export function MobileMediaFormModal({
  editor,
  isEditingExisting,
  initialSuppressLookup,
  onChangeEditor,
  onClose,
  onSave,
  onDelete,
}: MobileMediaFormModalProps) {
  const {
    suggestions,
    searchingMeta,
    searchHasQueried,
    setSearchHasQueried,
    seasonRatings,
    seasonAvg,
    isFollowingSeasonAvg,
    handleAddSeason,
    handleChangeSeasonRating,
    handleRemoveSeason,
    handleStatusChange,
    handleRatingChange,
    handleUseSeasonAverage,
    triggerImmediateLookup,
    applyCandidate,
  } = useMediaForm({
    editor,
    initialSuppressLookup,
    onChangeEditor,
  });

  return (
    <div className="mobile-modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} role="dialog" aria-modal="true">
      <div className="mobile-media-editor-modal">
        <div className="mobile-weather-top">
          <strong style={{ fontSize: "17px", fontWeight: 700 }}>
            {isEditingExisting ? "Kaydı Düzenle" : "Yeni Koleksiyon Kaydı"}
          </strong>
          <button type="button" className="mobile-modal-close" onClick={onClose}>
            ✕
          </button>
        </div>

        <form onSubmit={onSave} style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "14px" }}>
          <div className="mobile-media-type-choice">
            {(["movie", "series", "book", "game"] as const).map((t) => (
              <button
                type="button"
                key={t}
                className={`mobile-type-btn ${editor.type === t ? "is-selected" : ""}`}
                onClick={() => onChangeEditor({ ...editor, type: t })}
              >
                <span className="mobile-type-icon">{MEDIA_TYPE_ICONS[t]}</span>
                <span className="mobile-type-label">{MEDIA_TYPE_LABELS[t]}</span>
              </button>
            ))}
          </div>

          <div className="mobile-field" style={{ display: "flex", flexDirection: "column", gap: "4px", position: "relative" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span className="mobile-media-muted" style={{ fontSize: "12px" }}>Başlık *</span>
              {searchingMeta ? (
                <span className="mobile-media-search-status">
                  <span className="media-mini-spinner" style={{ width: 10, height: 10 }} /> Aranıyor…
                </span>
              ) : suggestions.length > 0 ? (
                <span className="mobile-media-matches-status">
                  ✨ {suggestions.length} eşleşme
                </span>
              ) : null}
            </div>
            <div style={{ display: "flex", gap: "6px" }}>
              <input
                type="text"
                required
                className="mobile-media-field-input"
                value={editor.title}
                onChange={(e) => {
                  setSearchHasQueried(false);
                  onChangeEditor({ ...editor, title: e.target.value });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void triggerImmediateLookup();
                  }
                }}
                placeholder="Örn. Interstellar, Breaking Bad"
                maxLength={160}
                style={{ flex: 1, minWidth: 0 }}
              />
              <button
                type="button"
                className="mobile-media-lookup-btn"
                disabled={searchingMeta || editor.title.trim().length < 2}
                onClick={() => void triggerImmediateLookup()}
              >
                {searchingMeta ? "⏳" : "🔍 Ara"}
              </button>
            </div>
            {suggestions.length > 0 && (
              <div className="mobile-media-suggestions">
                {suggestions.map((cand, idx) => {
                  const isCrossType = !!cand.suggestedType && cand.suggestedType !== editor.type;
                  const displayType = cand.suggestedType || editor.type;
                  return (
                    <button
                      type="button"
                      key={`${cand.title}-${cand.year ?? idx}-${cand.suggestedType ?? ""}`}
                      className="mobile-media-suggestion-item"
                      onClick={() => applyCandidate(cand)}
                    >
                      {cand.posterUrl ? (
                        <img
                          src={proxyPosterUrl(cand.posterUrl)}
                          alt=""
                          className="mobile-media-suggestion-thumb"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <span className="mobile-media-suggestion-placeholder">{MEDIA_TYPE_ICONS[displayType]}</span>
                      )}
                      <div className="mobile-media-suggestion-info">
                        <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                          <strong>{cand.title}</strong>
                          {isCrossType && (
                            <span className="mobile-media-cross-badge">
                              {MEDIA_TYPE_ICONS[cand.suggestedType!]} {MEDIA_TYPE_LABELS[cand.suggestedType!]}
                            </span>
                          )}
                        </div>
                        <small>
                          {[cand.year, cand.creator, cand.progressHint].filter(Boolean).join(" · ") || MEDIA_TYPE_LABELS[displayType]}
                        </small>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
            {searchHasQueried && !searchingMeta && suggestions.length === 0 && editor.title.trim().length >= 2 && (
              <div className="mobile-media-no-match-box">
                ℹ️ "{editor.title}" için otomatik afiş bulunamadı. Başlığı kontrol edebilir veya bilgileri aşağıdan elle girebilirsin.
              </div>
            )}
          </div>

          {(editor.posterUrl || editor.year || editor.creator) && (
            <div className="mobile-media-preview-box">
              {editor.posterUrl && (
                <img
                  src={proxyPosterUrl(editor.posterUrl)}
                  alt=""
                  className="mobile-media-preview-poster"
                  referrerPolicy="no-referrer"
                />
              )}
              <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "6px" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <input
                    type="text"
                    className="mobile-media-field-input"
                    value={editor.year ?? ""}
                    onChange={(e) => onChangeEditor({ ...editor, year: e.target.value })}
                    placeholder="Yıl (örn. 2024)"
                    maxLength={24}
                    style={{ width: "100%", boxSizing: "border-box", minWidth: 0, padding: "6px 8px", borderRadius: "7px" }}
                  />
                  <input
                    type="text"
                    className="mobile-media-field-input"
                    value={editor.creator ?? ""}
                    onChange={(e) => onChangeEditor({ ...editor, creator: e.target.value })}
                    placeholder="Yönetmen / Yazar / Stüdyo"
                    maxLength={160}
                    style={{ width: "100%", boxSizing: "border-box", minWidth: 0, padding: "6px 8px", borderRadius: "7px" }}
                  />
                </div>
                {editor.posterUrl && (
                  <button
                    type="button"
                    className="mobile-media-clear-btn"
                    onClick={() => onChangeEditor({ ...editor, posterUrl: "" })}
                  >
                    Afişi kaldır
                  </button>
                )}
              </div>
            </div>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "8px" }}>
            <label className="mobile-field" style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: 0 }}>
              <span className="mobile-media-muted" style={{ fontSize: "12px" }}>Durum</span>
              <select
                className="mobile-media-field-input"
                value={editor.droppedAt ? "dropped" : editor.status}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "dropped") {
                    onChangeEditor({
                      ...editor,
                      status: "in_progress",
                      droppedAt: editor.droppedAt || localMediaDate(),
                      rating: undefined,
                      completedDate: undefined,
                    });
                  } else {
                    onChangeEditor({ ...editor, droppedAt: undefined });
                    handleStatusChange(val as MediaStatus);
                  }
                }}
                style={{ padding: "8px" }}
              >
                <option value="planned">Listemde</option>
                <option value="in_progress">Devam Ediyor</option>
                <option value="dropped">Yarım Bıraktım</option>
                <option value="completed">Bitirildi</option>
              </select>
            </label>

            {editor.status === "completed" ? (
              <label className="mobile-field" style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: 0 }}>
                <div className="mobile-media-rating-label-row">
                  <span className="mobile-media-muted" style={{ fontSize: "12px" }}>Puan (1-10)</span>
                  {seasonAvg !== undefined && (
                    isFollowingSeasonAvg ? (
                      <span className="mobile-media-avg-auto">Ort.</span>
                    ) : (
                      <button
                        type="button"
                        className="mobile-media-avg-btn"
                        onClick={handleUseSeasonAverage}
                      >
                        Ort: {seasonAvg}
                      </button>
                    )
                  )}
                </div>
                <input
                  type="number"
                  min="1"
                  max="10"
                  step="0.1"
                  className="mobile-media-field-input"
                  value={editor.rating ?? seasonAvg ?? 8}
                  onChange={(e) => handleRatingChange(Number(e.target.value))}
                  style={{ padding: "8px" }}
                />
              </label>
            ) : editor.status === "in_progress" ? (
              editor.type === "series" ? (
                <div className="mobile-field" style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: 0 }}>
                  <span className="mobile-media-muted" style={{ fontSize: "12px" }}>Sezon / Bölüm</span>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
                    <input
                      type="number"
                      min="1"
                      max="100"
                      className="mobile-media-field-input"
                      placeholder="S"
                      value={editor.currentSeason ?? ""}
                      onChange={(e) => {
                        const s = e.target.value ? Math.max(1, Math.min(100, Number(e.target.value))) : undefined;
                        const ep = editor.currentEpisode ?? 1;
                        onChangeEditor({
                          ...editor,
                          currentSeason: s,
                          progress: s ? `S${s} B${ep}` : editor.progress,
                        });
                      }}
                      style={{ padding: "8px" }}
                    />
                    <input
                      type="number"
                      min="0"
                      max="10000"
                      className="mobile-media-field-input"
                      placeholder="B"
                      value={editor.currentEpisode ?? ""}
                      onChange={(e) => {
                        const ep = e.target.value ? Math.max(0, Math.min(10000, Number(e.target.value))) : undefined;
                        const s = editor.currentSeason ?? 1;
                        onChangeEditor({
                          ...editor,
                          currentSeason: ep !== undefined ? s : editor.currentSeason,
                          currentEpisode: ep,
                          progress: ep !== undefined ? `S${s} B${ep}` : editor.progress,
                        });
                      }}
                      style={{ padding: "8px" }}
                    />
                  </div>
                </div>
              ) : editor.type === "book" ? (
                <div className="mobile-field" style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: 0 }}>
                  <span className="mobile-media-muted" style={{ fontSize: "12px" }}>Sayfa / Toplam</span>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
                    <input
                      type="number"
                      min="0"
                      max="100000"
                      className="mobile-media-field-input"
                      placeholder="Sayfa"
                      value={editor.currentPage ?? ""}
                      onChange={(e) => {
                        const p = e.target.value ? Math.max(0, Math.min(100000, Number(e.target.value))) : undefined;
                        onChangeEditor({
                          ...editor,
                          currentPage: p,
                          progress: p !== undefined ? (editor.totalPages ? `${p} / ${editor.totalPages} s.` : `${p}. sayfa`) : editor.progress,
                        });
                      }}
                      style={{ padding: "8px" }}
                    />
                    <input
                      type="number"
                      min="1"
                      max="100000"
                      className="mobile-media-field-input"
                      placeholder="Toplam"
                      value={editor.totalPages ?? ""}
                      onChange={(e) => {
                        const t = e.target.value ? Math.max(1, Math.min(100000, Number(e.target.value))) : undefined;
                        onChangeEditor({
                          ...editor,
                          totalPages: t,
                          progress: editor.currentPage !== undefined ? (t ? `${editor.currentPage} / ${t} s.` : `${editor.currentPage}. sayfa`) : editor.progress,
                        });
                      }}
                      style={{ padding: "8px" }}
                    />
                  </div>
                </div>
              ) : (
                <label className="mobile-field" style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: 0 }}>
                  <span className="mobile-media-muted" style={{ fontSize: "12px" }}>İlerleme</span>
                  <input
                    type="text"
                    className="mobile-media-field-input"
                    value={editor.progress ?? ""}
                    onChange={(e) => onChangeEditor({ ...editor, progress: e.target.value })}
                    placeholder="örn. %45, 2. saat"
                    maxLength={60}
                    style={{ padding: "8px" }}
                  />
                </label>
              )
            ) : (
              <label className="mobile-field" style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: 0 }}>
                <span className="mobile-media-muted" style={{ fontSize: "12px" }}>Hedef / Not</span>
                <input
                  type="text"
                  className="mobile-media-field-input"
                  value={editor.progress ?? ""}
                  onChange={(e) => onChangeEditor({ ...editor, progress: e.target.value })}
                  placeholder="örn. Vizyon, platform"
                  maxLength={60}
                  style={{ padding: "8px" }}
                />
              </label>
            )}
          </div>

          {editor.type === "series" && editor.status !== "planned" && (
            <div className="mobile-media-seasons-box">
              <div className="mobile-media-seasons-top">
                <span className="mobile-media-seasons-title">
                  📺 Sezon Puanları{seasonAvg !== undefined ? ` · ⭐ ${seasonAvg}` : ""}
                </span>
                <button
                  type="button"
                  className="mobile-media-seasons-add"
                  onClick={handleAddSeason}
                  disabled={seasonRatings.length >= 100}
                >
                  + Sezon
                </button>
              </div>
              {seasonRatings.length > 0 ? (
                <div className="mobile-media-seasons-grid">
                  {seasonRatings.map((s) => (
                    <div key={s.season} className="mobile-media-season-row">
                      <span className="mobile-media-season-label">S{s.season}</span>
                      <input
                        type="number"
                        min="1"
                        max="10"
                        step="0.5"
                        className="mobile-media-field-input mobile-media-season-input"
                        value={s.rating}
                        onChange={(e) => handleChangeSeasonRating(s.season, Number(e.target.value))}
                        aria-label={`${s.season}. Sezon Puanı`}
                      />
                      <button
                        type="button"
                        className="mobile-media-season-del"
                        onClick={() => handleRemoveSeason(s.season)}
                        aria-label={`${s.season}. sezonu kaldır`}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <span className="mobile-media-seasons-hint">
                  Her sezonu ayrı puanla; bitirince ortalama otomatik gelir, istersen elle değiştir.
                </span>
              )}
            </div>
          )}

          {editor.status === "completed" && (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <label className="mobile-field" style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span className="mobile-media-muted" style={{ fontSize: "12px" }}>İlerleme / Detay</span>
                <input
                  type="text"
                  className="mobile-media-field-input"
                  value={editor.progress ?? ""}
                  onChange={(e) => onChangeEditor({ ...editor, progress: e.target.value })}
                  placeholder="örn. 352 sayfa, 40 saat"
                  maxLength={60}
                  style={{ padding: "8px" }}
                />
              </label>

              <label className="mobile-field" style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span className="mobile-media-muted" style={{ fontSize: "12px" }}>Bitirme Tarihi (opsiyonel)</span>
                <div className="mobile-media-date-row">
                  <input
                    type="date"
                    className="mobile-media-field-input"
                    value={editor.completedDate ?? ""}
                    onChange={(e) => onChangeEditor({ ...editor, completedDate: e.target.value })}
                    style={{ padding: "8px", flex: 1, minWidth: 0 }}
                  />
                  {editor.completedDate ? (
                    <button
                      type="button"
                      className="mobile-media-date-btn is-clear"
                      onClick={() => onChangeEditor({ ...editor, completedDate: "" })}
                    >
                      Temizle
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="mobile-media-date-btn"
                      onClick={() => onChangeEditor({ ...editor, completedDate: localMediaDate() })}
                    >
                      Bugün
                    </button>
                  )}
                </div>
              </label>
            </div>
          )}

          <label className="mobile-field" style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
            <span className="mobile-media-muted" style={{ fontSize: "12px" }}>Notlar</span>
            <textarea
              className="mobile-media-field-input"
              value={editor.review ?? ""}
              onChange={(e) => onChangeEditor({ ...editor, review: e.target.value })}
              placeholder="Kişisel yorum veya notlar…"
              rows={2}
              maxLength={1000}
              style={{ padding: "8px" }}
            />
          </label>

          <div style={{ display: "flex", gap: "8px", marginTop: "8px" }}>
            <button type="submit" className="mobile-button-primary" style={{ flex: 1 }}>
              Kaydet
            </button>
            {isEditingExisting && (
              <button
                type="button"
                className="mobile-button-secondary mobile-media-delete-btn"
                onClick={() => onDelete(editor.id)}
              >
                Sil
              </button>
            )}
            <button type="button" className="mobile-button-secondary" onClick={onClose}>
              Vazgeç
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

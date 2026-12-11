import { type FormEvent } from "react";
import {
  localMediaDate,
  MEDIA_TYPE_ICONS,
  MEDIA_TYPE_LABELS,
  type MediaItem,
  type MediaStatus,
} from "../../shared/media";
import { useMediaForm } from "../../shared/mediaForm";
import { MediaPoster } from "./MediaPoster";

type MediaFormModalProps = {
  editor: MediaItem;
  isEditingExisting: boolean;
  initialSuppressLookup: boolean;
  onChangeEditor: (updater: MediaItem | ((prev: MediaItem | null) => MediaItem | null)) => void;
  onClose: () => void;
  onSave: (e: FormEvent) => void;
};

/** Desktop Add / Edit media item modal with catalog metadata & IMDb lookup. */
export function MediaFormModal({
  editor,
  isEditingExisting,
  initialSuppressLookup,
  onChangeEditor,
  onClose,
  onSave,
}: MediaFormModalProps) {
  const {
    suggestions,
    searchingMeta,
    searchHasQueried,
    setSearchHasQueried,
    matchingImdb,
    imdbFeedback,
    seasonSlots,
    seasonSlotCount,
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
    handleMatchImdb,
  } = useMediaForm({
    editor,
    initialSuppressLookup,
    onChangeEditor,
  });

  return (
    <div className="media-modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} role="dialog" aria-modal="true">
      <div className="surface media-editor-modal">
        <div className="media-editor-header">
          <h3>{isEditingExisting ? "Kaydı Düzenle" : "Yeni Koleksiyon Kaydı Ekle"}</h3>
          <button type="button" className="mobile-modal-close" onClick={onClose}>
            ✕
          </button>
        </div>

        <form onSubmit={onSave} className="media-editor-form">
          <div className="media-type-choice">
            {(["movie", "series", "book", "game"] as const).map((t) => (
              <button
                type="button"
                key={t}
                className={`type-choice-btn ${editor.type === t ? "is-selected" : ""}`}
                onClick={() => onChangeEditor({ ...editor, type: t })}
              >
                <span className="type-icon">{MEDIA_TYPE_ICONS[t]}</span>
                <span className="type-text">{MEDIA_TYPE_LABELS[t]}</span>
              </button>
            ))}
          </div>

          <div className="editor-field media-lookup-wrap">
            <div className="media-lookup-label-row">
              <span>Başlık *</span>
              {searchingMeta ? (
                <span className="media-lookup-badge is-searching">
                  <span className="media-mini-spinner" /> Afiş ve bilgi aranıyor…
                </span>
              ) : suggestions.length > 0 ? (
                <span className="media-lookup-badge is-found">
                  ✨ {suggestions.length} otomatik eşleşme bulundu
                </span>
              ) : null}
            </div>
            <div className="media-lookup-input-group">
              <input
                type="text"
                required
                autoFocus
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
                placeholder="Örn. Interstellar, Breaking Bad, Dune"
                maxLength={160}
              />
              <button
                type="button"
                className="media-lookup-btn"
                disabled={searchingMeta || editor.title.trim().length < 2}
                onClick={() => void triggerImmediateLookup()}
                title="Afiş ve bilgileri ara"
              >
                {searchingMeta ? <span className="media-mini-spinner" /> : "🔍 Ara"}
              </button>
            </div>

            {suggestions.length > 0 && (
              <div className="media-suggestions-list" role="listbox" aria-label="Otomatik bulunan sonuçlar">
                {suggestions.map((cand, idx) => {
                  const isCrossType = !!cand.suggestedType && cand.suggestedType !== editor.type;
                  const displayType = cand.suggestedType || editor.type;
                  return (
                    <button
                      type="button"
                      key={`${cand.title}-${cand.year ?? idx}-${cand.suggestedType ?? ""}`}
                      className="media-suggestion-item"
                      onClick={() => applyCandidate(cand)}
                    >
                      <MediaPoster
                        url={cand.posterUrl}
                        title={cand.title}
                        type={cand.suggestedType || editor.type}
                        className="media-suggestion-thumb"
                        placeholderClassName="media-suggestion-placeholder"
                      />
                      <div className="media-suggestion-meta">
                        <div className="media-suggestion-title-row">
                          <strong>{cand.title}</strong>
                          {isCrossType && (
                            <span className="media-cross-tag">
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
              <div className="media-lookup-empty-note">
                ℹ️ "{editor.title}" için otomatik afiş bulunamadı. Başlığı kontrol edebilir veya bilgileri aşağıdan elle girebilirsin.
              </div>
            )}
          </div>

          {(editor.posterUrl || editor.year || editor.creator || editor.director || editor.runtimeMinutes !== undefined) && (
            <div className="media-selected-meta-preview">
              <MediaPoster
                url={editor.posterUrl}
                title={editor.title}
                type={editor.type}
                className="media-preview-poster"
                placeholderClassName="media-preview-poster-placeholder"
              />
              <div className="media-preview-fields">
                <div className="editor-row">
                  <label className="editor-field">
                    <span>Yıl</span>
                    <input
                      type="text"
                      value={editor.year ?? ""}
                      onChange={(e) => onChangeEditor({ ...editor, year: e.target.value })}
                      placeholder="örn. 2014"
                      maxLength={24}
                    />
                  </label>
                  {editor.type === "movie" ? (
                    <label className="editor-field">
                      <span>Süre (dk)</span>
                      <input
                        type="number"
                        min="1"
                        max="1440"
                        value={editor.runtimeMinutes ?? ""}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          const parsed = raw ? Math.max(1, Math.min(1440, Math.round(Number(raw)))) : undefined;
                          onChangeEditor({
                            ...editor,
                            runtimeMinutes: parsed && Number.isFinite(parsed) ? parsed : undefined,
                          });
                        }}
                        placeholder="örn. 148"
                      />
                    </label>
                  ) : editor.type === "series" ? (
                    <label className="editor-field">
                      <span>Yönetmen / Yaratıcı</span>
                      <input
                        type="text"
                        value={editor.director ?? ""}
                        onChange={(e) => onChangeEditor({ ...editor, director: e.target.value })}
                        placeholder="örn. Vince Gilligan"
                        maxLength={160}
                      />
                    </label>
                  ) : (
                    <label className="editor-field">
                      <span>Yazar / Stüdyo</span>
                      <input
                        type="text"
                        value={editor.creator ?? ""}
                        onChange={(e) => onChangeEditor({ ...editor, creator: e.target.value })}
                        placeholder="örn. Fyodor Dostoyevski"
                        maxLength={160}
                      />
                    </label>
                  )}
                </div>

                {(editor.type === "movie" || editor.type === "series") && (
                  <div className="editor-row">
                    {editor.type === "movie" && (
                      <label className="editor-field">
                        <span>Yönetmen</span>
                        <input
                          type="text"
                          value={editor.director ?? ""}
                          onChange={(e) => onChangeEditor({ ...editor, director: e.target.value })}
                          placeholder="örn. Christopher Nolan"
                          maxLength={160}
                        />
                      </label>
                    )}
                    <label className="editor-field">
                      <span>Başroller</span>
                      <input
                        type="text"
                        value={editor.creator ?? ""}
                        onChange={(e) => onChangeEditor({ ...editor, creator: e.target.value })}
                        placeholder="örn. Leonardo DiCaprio, Joseph Gordon-Levitt"
                        maxLength={160}
                      />
                    </label>
                  </div>
                )}

                {editor.posterUrl && (
                  <button
                    type="button"
                    className="text-action"
                    style={{ fontSize: "0.75rem", alignSelf: "flex-start" }}
                    onClick={() => onChangeEditor({ ...editor, posterUrl: "" })}
                  >
                    Afişi kaldır
                  </button>
                )}
              </div>
            </div>
          )}

          {(editor.type === "movie" || editor.type === "series") && (
            <div className="editor-imdb-block">
              <div className="editor-imdb-left">
                <span className="editor-imdb-title">IMDb:</span>
                {editor.imdbId ? (
                  <span className="editor-imdb-connected">
                    <span className="media-imdb-badge">🟡 {editor.imdbRating ?? "Puan aranıyor"}</span>
                    <code>{editor.imdbId}</code>
                  </span>
                ) : (
                  <span className="editor-imdb-unlinked">Henüz IMDb kodu bağlanmadı</span>
                )}
                {imdbFeedback && (
                  <span className={`editor-imdb-status is-${imdbFeedback.tone}`} role="status">
                    {imdbFeedback.tone === "ok" ? "✓ " : ""}
                    {imdbFeedback.text}
                  </span>
                )}
              </div>
              <button
                type="button"
                className={`button button-secondary editor-imdb-btn${matchingImdb ? " is-loading" : ""}`}
                disabled={matchingImdb || !editor.title.trim()}
                onClick={() => void handleMatchImdb()}
                title="IMDb puanı, sezon, süre ve yönetmen bilgisini yenile"
              >
                {matchingImdb ? (
                  <>
                    <span className="media-mini-spinner" /> Güncelleniyor…
                  </>
                ) : editor.imdbId ? (
                  "🔍 Güncelle"
                ) : (
                  "🔍 IMDb Eşle"
                )}
              </button>
            </div>
          )}

          <div className="editor-row">
            <label className="editor-field">
              <span>Durum</span>
              <select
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
                    handleStatusChange(val as MediaStatus);
                  }
                }}
              >
                <option value="planned">Listemde</option>
                <option value="in_progress">Devam Ediyor</option>
                <option value="dropped">Yarım Bıraktım</option>
                <option value="completed">Bitirildi</option>
              </select>
            </label>

            {editor.status === "completed" ? (
              <label className="editor-field">
                <div className="media-rating-label-row">
                  <span>Puan (1-10)</span>
                  {seasonAvg !== undefined && (
                    isFollowingSeasonAvg ? (
                      <span className="media-avg-auto-tag">Sezon ort.</span>
                    ) : (
                      <button
                        type="button"
                        className="media-avg-sync-btn"
                        onClick={handleUseSeasonAverage}
                      >
                        Ort. kullan ({seasonAvg})
                      </button>
                    )
                  )}
                </div>
                <input
                  type="number"
                  min="1"
                  max="10"
                  step="0.1"
                  value={editor.rating ?? seasonAvg ?? 8}
                  onChange={(e) => handleRatingChange(Number(e.target.value))}
                />
              </label>
            ) : editor.status === "in_progress" ? (
              editor.type === "series" ? (
                <div className="editor-field">
                  <span>Sezon / Bölüm</span>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                    <input
                      type="number"
                      min="1"
                      max="100"
                      placeholder="Sezon"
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
                    />
                    <input
                      type="number"
                      min="0"
                      max="10000"
                      placeholder="Bölüm"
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
                    />
                  </div>
                </div>
              ) : editor.type === "book" ? (
                <div className="editor-field">
                  <span>Sayfa / Toplam</span>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                    <input
                      type="number"
                      min="0"
                      max="100000"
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
                    />
                    <input
                      type="number"
                      min="1"
                      max="100000"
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
                    />
                  </div>
                </div>
              ) : (
                <label className="editor-field">
                  <span>İlerleme Durumu</span>
                  <input
                    type="text"
                    value={editor.progress ?? ""}
                    onChange={(e) => onChangeEditor({ ...editor, progress: e.target.value })}
                    placeholder="Örn. %45, 2. saat"
                    maxLength={60}
                  />
                </label>
              )
            ) : (
              <label className="editor-field">
                <span>Not / Hedef (opsiyonel)</span>
                <input
                  type="text"
                  value={editor.progress ?? ""}
                  onChange={(e) => onChangeEditor({ ...editor, progress: e.target.value })}
                  placeholder="Örn. Vizyon tarihi, platform"
                  maxLength={60}
                />
              </label>
            )}
          </div>

          {editor.type === "series" && editor.status !== "planned" && (
            <div className="media-seasons-box">
              <div className="media-seasons-header">
                <div className="media-seasons-title-group">
                  <span className="media-seasons-title">📺 Sezon Puanları</span>
                  {seasonAvg !== undefined && (
                    <span className="media-seasons-avg-pill">Ortalama: ⭐ {seasonAvg}</span>
                  )}
                </div>
                <button
                  type="button"
                  className="media-seasons-add-btn"
                  onClick={handleAddSeason}
                  disabled={seasonSlotCount >= 100}
                >
                  + Sezon Ekle
                </button>
              </div>
              {seasonSlots.length > 0 ? (
                <div className="media-seasons-grid">
                  {seasonSlots.map((s) => {
                    const canClearOrRemove = s.rating !== undefined || s.season === seasonSlotCount;
                    return (
                      <div key={s.season} className="media-season-row">
                        <span className="media-season-label">{s.season}. Sezon</span>
                        <input
                          type="number"
                          min="1"
                          max="10"
                          step="0.5"
                          placeholder="—"
                          className="media-season-input"
                          value={s.rating ?? ""}
                          onChange={(e) => handleChangeSeasonRating(s.season, e.target.value)}
                          aria-label={`${s.season}. Sezon Puanı`}
                        />
                        {canClearOrRemove && (
                          <button
                            type="button"
                            className="media-season-remove-btn"
                            onClick={() => handleRemoveSeason(s.season)}
                            title={s.rating !== undefined ? `${s.season}. sezon puanını temizle` : `${s.season}. sezonu kaldır`}
                            aria-label={s.rating !== undefined ? `${s.season}. sezon puanını temizle` : `${s.season}. sezonu kaldır`}
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="media-seasons-hint">
                  İstersen her sezonu ayrı puanla; bitirdiğinde genel puan otomatik ortalamayı alır, dilersen elle değiştirebilirsin.
                </p>
              )}
            </div>
          )}

          {editor.status === "completed" && (
            <div className="editor-row">
              <label className="editor-field">
                <span>İlerleme / Detay (opsiyonel)</span>
                <input
                  type="text"
                  value={editor.progress ?? ""}
                  onChange={(e) => onChangeEditor({ ...editor, progress: e.target.value })}
                  placeholder="Örn. Tüm sezonlar, 352 sayfa"
                  maxLength={60}
                />
              </label>

              <label className="editor-field">
                <span>Bitirme Tarihi (opsiyonel)</span>
                <div className="media-date-input-row">
                  <input
                    type="date"
                    value={editor.completedDate ?? ""}
                    onChange={(e) => onChangeEditor({ ...editor, completedDate: e.target.value })}
                  />
                  {editor.completedDate ? (
                    <button
                      type="button"
                      className="media-date-quick-btn is-clear"
                      onClick={() => onChangeEditor({ ...editor, completedDate: "" })}
                      title="Bitirme tarihini temizle"
                    >
                      Temizle
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="media-date-quick-btn"
                      onClick={() => onChangeEditor({ ...editor, completedDate: localMediaDate() })}
                      title="Bugünün yerel tarihini yaz"
                    >
                      Bugün
                    </button>
                  )}
                </div>
              </label>
            </div>
          )}

          <label className="editor-field">
            <span>{editor.status === "planned" ? "Beklenti / Notlar" : "İnceleme / Kişisel Notlar"}</span>
            <textarea
              value={editor.review ?? ""}
              onChange={(e) => onChangeEditor({ ...editor, review: e.target.value })}
              placeholder={
                editor.status === "planned"
                  ? "Neden listene aldın? Beklentilerin, tür veya nereden duyduğun..."
                  : "Bu eser hakkında ne düşündün? Notların veya yorumun..."
              }
              rows={3}
              maxLength={1000}
            />
          </label>

          <div className="media-editor-actions">
            <button type="button" className="button button-secondary" onClick={onClose}>
              Vazgeç
            </button>
            <button type="submit" className="button button-primary">
              Kaydet
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

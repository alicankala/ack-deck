import { displayTitle, displayYear } from "../../shared/movieNames";
import { MediaHistory, MediaRunHistory, ExistingMediaHint } from "../../shared/MediaHistory";
import { MediaMetadata, SeasonScores } from "../../shared/MediaEditorPanels";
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
  savedItem?: MediaItem;
  duplicate?: MediaItem;
  onOpenExisting: (item: MediaItem) => void;
  isEditingExisting: boolean;
  initialSuppressLookup: boolean;
  onChangeEditor: (updater: MediaItem | ((prev: MediaItem | null) => MediaItem | null)) => void;
  onClose: () => void;
  onSave: (e: FormEvent) => void;
};

/** Desktop Add / Edit media item modal with catalog metadata & IMDb lookup. */
export function MediaFormModal({
  editor,
  savedItem,
  duplicate,
  onOpenExisting,
  isEditingExisting,
  initialSuppressLookup,
  onChangeEditor,
  onClose,
  onSave,
}: MediaFormModalProps) {
  const form = useMediaForm({ editor, savedItem, initialSuppressLookup, onChangeEditor });
  const {
    suggestions,
    searchingMeta,
    searchHasQueried,
    setSearchHasQueried,
    seasonAvg,
    handleStatusChange,
    handleRatingChange,
    triggerImmediateLookup,
    applyCandidate,
  } = form;

  return (
    <div className="media-modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} role="dialog" aria-modal="true">
      <div className="surface media-editor-modal">
        <div className="media-editor-header">
          <h3>{isEditingExisting ? "Kaydı Düzenle" : "Yeni Koleksiyon Kaydı Ekle"}</h3>
          <button type="button" className="mobile-modal-close" onClick={onClose}>
            ✕
          </button>
        </div>

        <form onSubmit={form.matchingImdb ? e => e.preventDefault() : onSave} className="media-editor-form">
          <div className="media-type-choice">
            {(["movie", "series", "book", "game"] as const).map((t) => (
              <button
                type="button"
                key={t}
                className={`type-choice-btn ${editor.type === t ? "is-selected" : ""}`}
                onClick={() => form.changeType(t)}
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
                value={displayTitle(editor)}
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
                      key={`${displayTitle(cand)}-${cand.year ?? idx}-${cand.suggestedType ?? ""}`}
                      className="media-suggestion-item"
                      onClick={() => applyCandidate(cand)}
                    >
                      <MediaPoster
                        url={cand.posterUrl}
                        title={displayTitle(cand)}
                        type={cand.suggestedType || editor.type}
                        className="media-suggestion-thumb"
                        placeholderClassName="media-suggestion-placeholder"
                      />
                      <div className="media-suggestion-meta">
                        <div className="media-suggestion-title-row">
                          <strong>{displayTitle(cand)}</strong>
                          {isCrossType && (
                            <span className="media-cross-tag">
                              {MEDIA_TYPE_ICONS[cand.suggestedType!]} {MEDIA_TYPE_LABELS[cand.suggestedType!]}
                            </span>
                          )}
                        </div>
                        <small>
                          {[displayYear(cand.year), cand.creator, cand.progressHint].filter(Boolean).join(" · ") || MEDIA_TYPE_LABELS[displayType]}
                        </small>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {searchHasQueried && !searchingMeta && suggestions.length === 0 && editor.title.trim().length >= 2 && (
              <div className="media-lookup-empty-note">
                ℹ️ "{displayTitle(editor)}" için otomatik afiş bulunamadı. Başlığı kontrol edebilir veya bilgileri aşağıdan elle girebilirsin.
              </div>
            )}
          </div>

          {duplicate && <ExistingMediaHint draft={editor} item={duplicate} onOpen={onOpenExisting} />}
          <MediaMetadata key={editor.type} editor={editor} onChangeEditor={onChangeEditor} form={form} />
          <div className="editor-row">
            <label className="editor-field">
              <span>Durum</span>
              <select
                value={editor.droppedAt ? "dropped" : editor.status}
                onChange={e => handleStatusChange(e.target.value as MediaStatus | "dropped")}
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
                  <span>Puanım (1–10)</span>

                </div>
                <input
                  type="number"
                  min="1"
                  max="10"
                  step="0.1"
                  value={editor.rating ?? seasonAvg ?? ""}
                  onChange={(e) => handleRatingChange(e.target.value ? Number(e.target.value) : undefined)}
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

          <MediaHistory editor={editor} savedItem={savedItem} onChange={onChangeEditor} seasonAvg={seasonAvg} />

          <MediaRunHistory editor={editor} />

          {editor.type === "series" && editor.status !== "planned" && (
            <SeasonScores editor={editor} form={form} />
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

              {!editor.isHistorical && (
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
              )}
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
            <button type="submit" disabled={form.matchingImdb} className="button button-primary">
              Kaydet
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

import { useState, type FormEvent } from "react";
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

/** Mobile Add / Edit media item modal aligned with the clean Yeni Görev sheet (no autoFocus). */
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
  } = useMediaForm({
    editor,
    initialSuppressLookup,
    onChangeEditor,
  });

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showDetails, setShowDetails] = useState(
    () => Boolean(isEditingExisting && (editor.review || editor.progress || editor.completedDate)),
  );

  const todayKey = localMediaDate();
  const isDropped = Boolean(editor.droppedAt);
  const showProgressInDetails =
    editor.status === "planned" || editor.status === "completed";

  const statusField = (
    <label className="ack-task-field">
      <span className="ack-task-label">Durum</span>
      <select
        value={isDropped ? "dropped" : editor.status}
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
  );

  return (
    <section
      className="editor is-task-modal is-media-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="media-editor-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div>
        <div className="editor-heading">
          <h2 id="media-editor-title">
            {isEditingExisting ? "Kaydı Düzenle" : "Yeni Kayıt"}
          </h2>
          <button type="button" aria-label="Düzenleyiciyi kapat" onClick={onClose}>
            ×
          </button>
        </div>

        <form className="ack-task-form" onSubmit={onSave}>
          <div className="ack-task-field">
            <span className="ack-task-label">Tür</span>
            <div className="mobile-media-type-choice" role="radiogroup" aria-label="Medya türü">
              {(["movie", "series", "book", "game"] as const).map((t) => (
                <button
                  type="button"
                  role="radio"
                  aria-checked={editor.type === t}
                  key={t}
                  className={`mobile-type-btn ${editor.type === t ? "is-selected" : ""}`}
                  onClick={() => onChangeEditor({ ...editor, type: t })}
                >
                  <span className="mobile-type-label">{MEDIA_TYPE_LABELS[t]}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="ack-task-field ack-media-title-field">
            <div className="ack-task-label-row">
              <span className="ack-task-label">Başlık</span>
              <span className="ack-task-quick-chips">
                {searchingMeta ? (
                  <span className="mobile-media-search-status">Aranıyor…</span>
                ) : suggestions.length > 0 ? (
                  <span className="mobile-media-matches-status">{suggestions.length} eşleşme</span>
                ) : null}
                <button
                  type="button"
                  className="ack-task-chip"
                  disabled={searchingMeta || editor.title.trim().length < 2}
                  onClick={() => void triggerImmediateLookup()}
                >
                  Ara
                </button>
              </span>
            </div>
            <input
              type="text"
              required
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
              placeholder="Film, dizi, kitap veya oyun adı"
              maxLength={160}
            />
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
                        <div className="ack-media-suggestion-title-row">
                          <strong>{cand.title}</strong>
                          {isCrossType && (
                            <span className="mobile-media-cross-badge">
                              {MEDIA_TYPE_LABELS[cand.suggestedType!]}
                            </span>
                          )}
                        </div>
                        <small>
                          {[cand.year, cand.creator, cand.progressHint].filter(Boolean).join(" · ") ||
                            MEDIA_TYPE_LABELS[displayType]}
                        </small>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
            {searchHasQueried && !searchingMeta && suggestions.length === 0 && editor.title.trim().length >= 2 && (
              <div className="mobile-media-no-match-box">
                Otomatik eşleşme bulunamadı; bilgileri elle kaydedebilirsin.
              </div>
            )}
          </div>

          {(editor.posterUrl || editor.year || editor.creator || editor.director || editor.runtimeMinutes !== undefined) && (
            <div className="mobile-media-preview-box">
              {editor.posterUrl && (
                <img
                  src={proxyPosterUrl(editor.posterUrl)}
                  alt=""
                  className="mobile-media-preview-poster"
                  referrerPolicy="no-referrer"
                />
              )}
              <div className="ack-media-preview-fields">
                <div className="ack-media-preview-row">
                  <input
                    type="text"
                    value={editor.year ?? ""}
                    onChange={(e) => onChangeEditor({ ...editor, year: e.target.value })}
                    placeholder="Yıl"
                    aria-label="Yıl"
                    maxLength={24}
                  />
                  {editor.type === "movie" ? (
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
                      placeholder="Süre (dk)"
                      aria-label="Süre (dakika)"
                    />
                  ) : editor.type === "series" ? (
                    <input
                      type="text"
                      value={editor.director ?? ""}
                      onChange={(e) => onChangeEditor({ ...editor, director: e.target.value })}
                      placeholder="Yönetmen / Yaratıcı"
                      aria-label="Yönetmen veya yaratıcı"
                      maxLength={160}
                    />
                  ) : (
                    <input
                      type="text"
                      value={editor.creator ?? ""}
                      onChange={(e) => onChangeEditor({ ...editor, creator: e.target.value })}
                      placeholder="Yazar / Stüdyo"
                      aria-label="Yazar veya stüdyo"
                      maxLength={160}
                    />
                  )}
                </div>
                {(editor.type === "movie" || editor.type === "series") && (
                  <div className="ack-media-preview-row">
                    {editor.type === "movie" && (
                      <input
                        type="text"
                        value={editor.director ?? ""}
                        onChange={(e) => onChangeEditor({ ...editor, director: e.target.value })}
                        placeholder="Yönetmen"
                        aria-label="Yönetmen"
                        maxLength={160}
                      />
                    )}
                    <input
                      type="text"
                      value={editor.creator ?? ""}
                      onChange={(e) => onChangeEditor({ ...editor, creator: e.target.value })}
                      placeholder="Başroller"
                      aria-label="Başroller"
                      maxLength={160}
                    />
                  </div>
                )}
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

          {editor.status === "completed" ? (
            <div className="ack-task-row-2">
              {statusField}
              <label className="ack-task-field">
                <div className="ack-task-label-row">
                  <span className="ack-task-label">Puan</span>
                  {seasonAvg !== undefined &&
                    (isFollowingSeasonAvg ? (
                      <span className="mobile-media-avg-auto">Ort.</span>
                    ) : (
                      <button type="button" className="ack-task-chip" onClick={handleUseSeasonAverage}>
                        Ort: {seasonAvg}
                      </button>
                    ))}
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
            </div>
          ) : (
            <>
              {statusField}
              {editor.status === "in_progress" &&
                (editor.type === "series" ? (
                  <div className="ack-task-field">
                    <span className="ack-task-label">Sezon / Bölüm</span>
                    <div className="ack-task-row-2">
                      <input
                        type="number"
                        min="1"
                        max="100"
                        placeholder="Sezon"
                        aria-label="Sezon"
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
                        aria-label="Bölüm"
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
                  <div className="ack-task-field">
                    <span className="ack-task-label">Sayfa / Toplam</span>
                    <div className="ack-task-row-2">
                      <input
                        type="number"
                        min="0"
                        max="100000"
                        placeholder="Şu an"
                        aria-label="Mevcut sayfa"
                        value={editor.currentPage ?? ""}
                        onChange={(e) => {
                          const p = e.target.value ? Math.max(0, Math.min(100000, Number(e.target.value))) : undefined;
                          onChangeEditor({
                            ...editor,
                            currentPage: p,
                            progress:
                              p !== undefined
                                ? editor.totalPages
                                  ? `${p} / ${editor.totalPages} s.`
                                  : `${p}. sayfa`
                                : editor.progress,
                          });
                        }}
                      />
                      <input
                        type="number"
                        min="1"
                        max="100000"
                        placeholder="Toplam"
                        aria-label="Toplam sayfa"
                        value={editor.totalPages ?? ""}
                        onChange={(e) => {
                          const t = e.target.value ? Math.max(1, Math.min(100000, Number(e.target.value))) : undefined;
                          onChangeEditor({
                            ...editor,
                            totalPages: t,
                            progress:
                              editor.currentPage !== undefined
                                ? t
                                  ? `${editor.currentPage} / ${t} s.`
                                  : `${editor.currentPage}. sayfa`
                                : editor.progress,
                          });
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <label className="ack-task-field">
                    <span className="ack-task-label">İlerleme</span>
                    <input
                      type="text"
                      value={editor.progress ?? ""}
                      onChange={(e) => onChangeEditor({ ...editor, progress: e.target.value })}
                      placeholder="örn. %45, 2. saat"
                      maxLength={60}
                    />
                  </label>
                ))}
            </>
          )}

          {editor.status === "completed" && (
            <div className="ack-task-field">
              <div className="ack-task-label-row">
                <span className="ack-task-label">Bitirme Tarihi</span>
                <span className="ack-task-quick-chips">
                  <button
                    type="button"
                    className={`ack-task-chip${editor.completedDate === todayKey ? " is-active" : ""}`}
                    onClick={() => onChangeEditor({ ...editor, completedDate: todayKey })}
                  >
                    Bugün
                  </button>
                  {editor.completedDate && (
                    <button
                      type="button"
                      className="ack-task-chip"
                      onClick={() => onChangeEditor({ ...editor, completedDate: "" })}
                    >
                      Temizle
                    </button>
                  )}
                </span>
              </div>
              <input
                type="date"
                aria-label="Bitirme Tarihi"
                value={editor.completedDate ?? ""}
                onChange={(e) => onChangeEditor({ ...editor, completedDate: e.target.value })}
              />
            </div>
          )}

          {editor.type === "series" && editor.status !== "planned" && (
            <div className="ack-reminder-card">
              <div className="mobile-media-seasons-top">
                <span className="ack-reminder-title">
                  Sezon Puanları{seasonAvg !== undefined ? ` · ${seasonAvg}` : ""}
                </span>
                <button
                  type="button"
                  className="ack-task-chip"
                  onClick={handleAddSeason}
                  disabled={seasonSlotCount >= 100}
                >
                  + Sezon
                </button>
              </div>
              {seasonSlots.length > 0 ? (
                <div className="mobile-media-seasons-grid">
                  {seasonSlots.map((s) => {
                    const canClearOrRemove = s.rating !== undefined || s.season === seasonSlotCount;
                    return (
                      <div key={s.season} className="mobile-media-season-row">
                        <span className="mobile-media-season-label">S{s.season}</span>
                        <input
                          type="number"
                          min="1"
                          max="10"
                          step="0.5"
                          placeholder="—"
                          className="mobile-media-season-input"
                          value={s.rating ?? ""}
                          onChange={(e) => handleChangeSeasonRating(s.season, e.target.value)}
                          aria-label={`${s.season}. Sezon Puanı`}
                        />
                        {canClearOrRemove && (
                          <button
                            type="button"
                            className="mobile-media-season-del"
                            onClick={() => handleRemoveSeason(s.season)}
                            aria-label={s.rating !== undefined ? `${s.season}. sezon puanını temizle` : `${s.season}. sezonu kaldır`}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <span className="ack-reminder-sub">
                  Her sezonu ayrı puanla; bitirince ortalama otomatik hesaplanır.
                </span>
              )}
            </div>
          )}

          <div className={`ack-reminder-card ack-media-details-card${showDetails ? " is-enabled" : ""}`}>
            <button
              type="button"
              className="ack-media-details-toggle"
              aria-expanded={showDetails}
              onClick={() => setShowDetails((prev) => !prev)}
            >
              <span className="ack-reminder-copy">
                <span className="ack-reminder-title">Not ve detaylar</span>
                {!showDetails && (
                  <span className="ack-reminder-sub">İsteğe bağlı yorum veya ek bilgi</span>
                )}
              </span>
              <span className="ack-media-details-chevron" aria-hidden="true">
                {showDetails ? "−" : "+"}
              </span>
            </button>

            {showDetails && (
              <div className="ack-media-details-body">
                {showProgressInDetails && (
                  <label className="ack-task-field">
                    <span className="ack-task-label">
                      {editor.status === "planned" ? "Platform / Hedef" : "İlerleme / Detay"}
                    </span>
                    <input
                      type="text"
                      value={editor.progress ?? ""}
                      onChange={(e) => onChangeEditor({ ...editor, progress: e.target.value })}
                      placeholder={editor.status === "planned" ? "örn. Netflix, Steam, kitaplık" : "örn. 352 sayfa, 40 saat"}
                      maxLength={60}
                    />
                  </label>
                )}

                <label className="ack-task-field">
                  <span className="ack-task-label">Notlar</span>
                  <textarea
                    value={editor.review ?? ""}
                    onChange={(e) => onChangeEditor({ ...editor, review: e.target.value })}
                    placeholder="Kişisel yorum veya notlar…"
                    rows={3}
                    maxLength={1000}
                  />
                </label>
              </div>
            )}
          </div>

          {isEditingExisting && confirmDelete && (
            <div className="ack-media-delete-confirm" role="alert">
              <span>Bu kayıt silinsin mi?</span>
              <div className="ack-media-delete-confirm-btns">
                <button
                  type="button"
                  className="ack-task-btn ack-task-btn-secondary"
                  onClick={() => setConfirmDelete(false)}
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  className="ack-task-btn ack-task-btn-danger"
                  onClick={() => onDelete(editor.id)}
                >
                  Sil
                </button>
              </div>
            </div>
          )}

          <div className={`ack-task-actions${isEditingExisting ? " has-delete" : ""}`}>
            <button type="button" className="ack-task-btn ack-task-btn-secondary" onClick={onClose}>
              Vazgeç
            </button>
            <button type="submit" className="ack-task-btn ack-task-btn-primary">
              Kaydet
            </button>
            {isEditingExisting && !confirmDelete && (
              <button
                type="button"
                className="ack-task-btn ack-task-btn-danger"
                onClick={() => setConfirmDelete(true)}
              >
                Kaydı Sil
              </button>
            )}
          </div>
        </form>
      </div>
    </section>
  );
}

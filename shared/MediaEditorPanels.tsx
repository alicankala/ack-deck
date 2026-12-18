import { displayTitle, displayYear } from "./movieNames";
import { useState } from "react";
import { formatMovieRuntime, MEDIA_TYPE_ICONS, seriesDisplaySeasonCount, type MediaItem } from "./media";
import { proxyPosterUrl } from "./mediaSearch";
import type { useMediaForm, UseMediaFormOptions } from "./mediaForm";
import "./mediaPanels.css";

type Form = ReturnType<typeof useMediaForm>;
type MetadataProps = Pick<UseMediaFormOptions, "editor" | "onChangeEditor"> & {
  form: Pick<Form, "matchingImdb" | "imdbFeedback" | "handleMatchImdb">;
};

export function MediaMetadata({ editor, onChangeEditor, form }: MetadataProps) {
  const [editing, setEditing] = useState(false);
  const [failed, setFailed] = useState("");
  const { matchingImdb, imdbFeedback, handleMatchImdb } = form;
  const screen = editor.type === "movie" || editor.type === "series";
  const poster = proxyPosterUrl(editor.posterUrl);
  const count = seriesDisplaySeasonCount(editor);
  const duration = editor.type === "movie" ? formatMovieRuntime(editor.runtimeMinutes)
    : count ? `${count} sezon` : "";
  if (!editor.title.trim() && !editing && !editor.imdbId && !poster) return null;
  const field = (key: "creator" | "year" | "director", label: string) => (
    <label>{label}
      <input value={(key === "year" ? displayYear(editor.year) : editor[key]) ?? ""} maxLength={key === "year" ? 24 : 160}
        onChange={event => onChangeEditor({ ...editor, [key]: event.target.value })} />
    </label>
  );

  return (
    <section className="collection-panel" aria-label="Eser bilgileri">
      <div className="collection-summary">
        {poster && failed !== poster
          ? <img src={poster} alt="" onError={() => setFailed(poster)} />
          : <div className="collection-cover" aria-hidden="true">{MEDIA_TYPE_ICONS[editor.type]}</div>}
        <div className="collection-info">
          <strong>{displayTitle(editor)}</strong>
          <div className="collection-facts">
            {[displayYear(editor.year), duration].filter(Boolean).join(" · ")}
            {screen && editor.imdbRating !== undefined && <b>IMDb {editor.imdbRating}</b>}
          </div>
          {screen && editor.director && <span>Yönetmen · {editor.director}</span>}
          {editor.creator && editor.creator !== editor.director && <span>{editor.creator}</span>}
        </div>
      </div>
      <div className="collection-footer">
        {screen && <small role="status" className={matchingImdb ? "pending" : imdbFeedback?.tone}>
          {matchingImdb ? <><span aria-hidden="true">↻</span> Güncelleniyor</>
            : imdbFeedback ? (imdbFeedback.tone === "error" ? "! " : "✓ ") + imdbFeedback.text : ""}
        </small>}
        <div className="collection-actions">
            <button type="button" className="collection-action" aria-expanded={editing}
              onClick={() => setEditing(!editing)}>{editing ? "Bitti" : "Düzenle"}</button>
            {screen && <button type="button" className="collection-action" disabled={matchingImdb || !editor.title.trim()}
              onClick={() => void handleMatchImdb()}>
              {editor.imdbId ? "IMDb güncelle" : "IMDb eşle"}
            </button>}
        </div>
      </div>
      {editing && <div className="collection-fields">
        <div className="collection-year">
          {field("year", "Yıl")}
          {editor.type === "movie" && <label>Süre (dk)
            <input type="number" min="1" max="1440" value={editor.runtimeMinutes ?? ""}
              onChange={event => onChangeEditor({ ...editor, runtimeMinutes: event.target.value
                ? Math.min(1440, Math.max(1, Math.round(Number(event.target.value)))) : undefined })} />
          </label>}
        </div>
        {screen && field("director", editor.type === "series" ? "Yönetmen / Yaratıcı" : "Yönetmen")}
        {field("creator", screen ? "Başroller" : editor.type === "book" ? "Yazar" : "Stüdyo")}
        <div className="collection-actions">
          {screen && editor.imdbId && <small>{editor.imdbId}</small>}
          {editor.posterUrl && <button type="button" className="collection-action"
            onClick={() => onChangeEditor({ ...editor, posterUrl: "" })}>Afişi kaldır</button>}
        </div>
      </div>}
    </section>
  );
}

export function SeasonScores({ editor, form }: { editor: MediaItem; form: Form }) {
  const { seasonSlots, seasonAvg, handleChangeSeasonRating, handleRemoveSeason, handleAddSeason } = form;
  const rated = seasonSlots.filter(s => s.rating !== undefined).length;
  return (
    <details className="collection-panel collection-scores">
      <summary>Sezon puanları <span>{rated} / {seasonSlots.length} · Ort. {seasonAvg?.toFixed(1) ?? "—"}</span></summary>
      <div className="collection-chart">
        {seasonSlots.map(({ season, rating }) => (
          <div className="collection-score" key={season}>
            <label htmlFor={`season-score-${season}`}>{season}. sezon</label>
            <div className="collection-meter" aria-hidden="true"><i style={{ width: `${(rating ?? 0) * 10}%` }} /></div>
            <input type="number" id={`season-score-${season}`} aria-label={`${season}. Sezon Puanı`}
              min="1" max="10" step="0.1" inputMode="decimal" placeholder="—" value={rating ?? ""}
              onChange={event => handleChangeSeasonRating(season, event.target.value)} />
            {(rating !== undefined || season === seasonSlots.length) &&
              <button type="button" className="collection-action" onClick={() => handleRemoveSeason(season)}
                aria-label={rating === undefined ? `${season}. sezonu kaldır` : `${season}. sezon puanını temizle`}>×</button>}
          </div>
        ))}
      </div>
      <div className="collection-actions">
        <button className="collection-action" type="button" disabled={seasonSlots.length >= 100}
          onClick={handleAddSeason}>+ Sezon ekle</button>
        {editor.status === "completed" && seasonAvg !== undefined &&
          <button className="collection-action" type="button" onClick={form.handleUseSeasonAverage}>
            Ortalamayı kullan
          </button>}
      </div>
      {editor.status === "completed" && <div className="collection-totals">
        <span>Sezon ortalaması <b>{seasonAvg?.toFixed(1) ?? "—"}</b></span>
        <span>Genel puanım <b>{(editor.rating ?? seasonAvg)?.toFixed(1) ?? "—"}</b></span>
      </div>}
    </details>
  );
}

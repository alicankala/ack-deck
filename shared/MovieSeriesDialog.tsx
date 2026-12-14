import { useEffect, useRef, useState } from "react";
import { mediaStatusLabel, type MediaItem } from "./media";
import { findSeriesMovie, plannedSeriesMovie, type SeriesMovie } from "./movieSeries";

type Props = {
  seed: MediaItem;
  items: MediaItem[];
  onAdd: (item: MediaItem) => Promise<void>;
  onClose: () => void;
};

export function MovieSeriesDialog({ seed, items, onAdd, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [movies, setMovies] = useState<SeriesMovie[]>();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  useEffect(() => {
    if (!seed.imdbId) return;
    if (import.meta.env.DEV && new URLSearchParams(location.search).get("preview") === "1") {
      void import("./devFixtures").then(({ previewMovieSeries }) =>
        setMovies(previewMovieSeries.some(movie => movie.imdbId === seed.imdbId) ? previewMovieSeries : []));
      return;
    }
    const controller = new AbortController();
    const origin = location.hostname.endsWith(".workers.dev") ? "" : "https://ack-deck-phone.ack-deck-cloud.workers.dev";
    const timeout = window.setTimeout(() => { controller.abort(); setFailed(true); }, 15000);
    setFailed(false);
    void fetch(origin + "/api/movie-series?imdbId=" + encodeURIComponent(seed.imdbId), { signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error();
        const result = await res.json();
        if (!Array.isArray(result.movies)) throw new Error();
        if (!controller.signal.aborted) setMovies(result.movies);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); })
      .finally(() => window.clearTimeout(timeout));
    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [seed.imdbId, attempt]);

  async function add(movie: SeriesMovie) {
    if (saving || findSeriesMovie(items, movie)) return;
    setSaving(movie.imdbId);
    setMessage("");
    try {
      await onAdd(plannedSeriesMovie(movie));
      setMessage(movie.title + " izleme listene eklendi.");
    } catch {
      setMessage("Film kaydedilemedi. Lütfen tekrar dene.");
    } finally {
      setSaving("");
    }
  }

  const rows = movies?.map(movie => ({ movie, item: findSeriesMovie(items, movie) })) ?? [];
  const watched = rows.filter(row => row.item?.status === "completed").length;
  return (
    <dialog className="collection-dialog" ref={dialog} aria-labelledby="movie-series-title"
      onCancel={event => { event.preventDefault(); onClose(); }}>
      <div className="collection-heading">
        <div><small>Film serisi · Wikidata</small><h2 id="movie-series-title">{seed.title}</h2></div>
        <button type="button" className="collection-action" aria-label="Kapat" onClick={onClose}>✕</button>
      </div>
      {!seed.imdbId ? <p>Önce film kaydını düzenleyip IMDb ile eşleştir.</p>
        : failed ? <p role="alert">Seri bilgisi alınamadı. <button className="collection-action" type="button"
            onClick={() => setAttempt(n => n + 1)}>Tekrar dene</button></p>
        : !movies ? <p role="status">Serideki filmler aranıyor…</p>
        : !rows.length ? <p>Wikidata’da bu film için bir seri bulunamadı.</p>
        : <>
          <p>{watched}/{rows.length} izlendi · {rows.filter(row => !row.item).length} film koleksiyonda yok</p>
          <div className="collection-meter"><i style={{ width: `${100 * watched / rows.length}%` }} /></div>
          <div className="collection-movies">
            {rows.map(({ movie, item }) => (
              <div key={movie.imdbId}>
                <span>{movie.title} <small>({movie.year})</small></span>
                {item ? <small>{item.status === "completed" ? "✓ " : ""}{mediaStatusLabel(item)}</small>
                  : <button className="collection-action" type="button" disabled={!!saving} onClick={() => void add(movie)}
                      aria-label={movie.title + " filmini izleme listesine ekle"}>
                      {saving === movie.imdbId ? "Ekleniyor…" : "+ Listeye ekle"}
                    </button>}
              </div>
            ))}
          </div>
        </>}
      {message && <p role="status">{message}</p>}
    </dialog>
  );
}

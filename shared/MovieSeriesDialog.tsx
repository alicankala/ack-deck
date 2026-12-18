import { seriesCountLabel } from "./mediaGrouping";
import { lookupMetadata } from "./mediaRefresh";
import { useEffect, useRef, useState } from "react";
import { mediaStatusLabel, type MediaItem } from "./media";
import { requestCatalog } from "./useMovieGroups";
import { canArchiveMovie, archiveMovie, catalogTitle, findSeriesMovie, plannedSeriesMovie, type SeriesMovie } from "./movieSeries";

export type SeriesSelection = { title: string; movies: SeriesMovie[] };
type Props = {
  seed: SeriesSelection;
  items: MediaItem[];
  onAdd: (item: MediaItem, previous?: MediaItem) => Promise<void>;
  onClose: () => void;
};

function useSeriesCatalog(group: MediaItem[], eager = false) {
  const id = group.find(i => i.type === "movie" && i.imdbId)?.imdbId;
  const anchor = useRef<HTMLSpanElement>(null);
  const [movies, setMovies] = useState<SeriesMovie[]>([]);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    setMovies([]);
    setFailed(false);
    if (!id) return;
    let active = true;
    const run = () => {
      void requestCatalog(id).then(data => {
        if (active) setMovies(data);
      }).catch(() => {
        if (active) setFailed(true);
      });
    };
    if (eager) {
      run();
      return () => { active = false; };
    }
    if (!anchor.current) return;
    const observer = new IntersectionObserver(entries => {
      if (!active || !entries.some(e => e.isIntersecting)) return;
      observer.disconnect();
      run();
    });
    observer.observe(anchor.current);
    return () => { active = false; observer.disconnect(); };
  }, [id, retry, eager]);
  return { id, anchor, movies, failed, retry: () => setRetry(n => n + 1) };
}

export function SeriesCount({ group, items }: { group: MediaItem[]; items: MediaItem[] }) {
  const { anchor, movies } = useSeriesCatalog(group);
  const done = movies.filter(m => findSeriesMovie(items, m, movies)?.status === "completed").length;
  return <span ref={anchor}>{movies.length ? `${done}/${movies.length} bitti` : seriesCountLabel(group)}</span>;
}

export function SeriesAction({ group, title, items, onOpen, variant = "chip", className, role }: {
  group: MediaItem[];
  title: string;
  items: MediaItem[];
  onOpen: (selection: SeriesSelection) => void;
  variant?: "chip" | "menu";
  className?: string;
  role?: "menuitem";
}) {
  const { id, anchor, movies, failed, retry } = useSeriesCatalog(group, variant === "menu");
  const local = group.filter(i => i.type === "movie" && i.imdbId && i.year)
    .map(i => ({ imdbId: i.imdbId!, title: i.title, year: i.year! }));
  const selection = movies.length ? movies : local.length > 1 ? local : [];
  const archive = selection.some(m => canArchiveMovie(findSeriesMovie(items, m, selection)));
  if (!id) return null;
  const missingCount = movies.filter(m => !findSeriesMovie(items, m, movies)).length;
  const missing = missingCount > 0;
  const label = archive && !missing ? "Geçmişe ekle" : failed
    ? "Seriyi tekrar dene"
    : variant === "menu"
      ? `🎬 Eksik Filmleri Ekle (+${missingCount})`
      : `+${missingCount} eksik`;
  return <>
    {variant !== "menu" && <span ref={anchor} className="collection-anchor" />}
    {(missing || archive || (failed && group.length > 1)) && (
      <button
        type="button"
        role={role}
        title={archive && !missing ? "Seriyi geçmişe ekle" : failed ? "Seri bilgisini yeniden yükle" : `Serideki ${missingCount} eksik filmi ekle`}
        className={className ? `${className} collection-open-series` : "collection-action collection-open-series"}
        onKeyDown={e => e.stopPropagation()}
        onClick={e => {
          e.stopPropagation();
          if (failed && !archive) retry();
          else onOpen({ title: movies.length ? catalogTitle(movies) : title, movies: selection });
        }}
      >
        {label}
      </button>
    )}
  </>;
}

export function MovieSeriesDialog({ seed, items, onAdd, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const movies = seed.movies;
  const [saving, setSaving] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  async function add(movie: SeriesMovie) {
    if (saving || findSeriesMovie(items, movie, movies)) return;
    setSaving(movie.imdbId);
    setMessage("");
    try {
      const draft = plannedSeriesMovie(movie);
      const preview = import.meta.env.DEV && new URLSearchParams(location.search).get("preview") === "1";
      const result = preview ? null : await lookupMetadata(draft, { signal: AbortSignal.timeout(15000) });
      if (!preview && !result) {
        setMessage("Film bilgileri alınamadı. Lütfen tekrar dene.");
        return;
      }
      await onAdd(result?.item ?? draft);
      setMessage(movie.title + " izleme listene eklendi.");
    } catch {
      setMessage("Film kaydedilemedi. Lütfen tekrar dene.");
    } finally {
      setSaving("");
    }
  }

  const rows = movies.map(movie => ({ movie, item: findSeriesMovie(items, movie, movies) }));
  const eligible = rows.filter(row => canArchiveMovie(row.item));
  const [confirm, setConfirm] = useState(false);
  async function archiveAll() {
    if (saving) return;
    setConfirm(false);
    setSaving("archive");
    let saved = 0;
    for (const { movie, item } of eligible) {
      try {
        await onAdd(archiveMovie(item ?? plannedSeriesMovie(movie)), item);
        saved++;
      } catch { /* Continue with independent movies and report incomplete saves. */ }
    }
    setMessage(saved === eligible.length ? saved + " film geçmişe eklendi."
      : saved + " film kaydedildi. Kalan " + (eligible.length - saved) + " film için tekrar dene.");
    setSaving("");
  }
  const watched = rows.filter(row => row.item?.status === "completed").length;
  return (
    <dialog className="collection-dialog" ref={dialog} aria-labelledby="movie-series-title"
      onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
      <div className="collection-heading">
        <div><small>Film serisi · Wikidata</small><h2 id="movie-series-title">{seed.title}</h2></div>
        <button type="button" className="collection-action" disabled={!!saving} aria-label="Kapat" onClick={onClose}>✕</button>
      </div>
      <p>{watched}/{rows.length} izlendi · {rows.filter(row => !row.item).length} film koleksiyonda yok</p>
      <div className="collection-meter"><i style={{ width: `${100 * watched / rows.length}%` }} /></div>
      {eligible.length > 0 && <div className="collection-archive">
        <p>Listendeki ve eksik filmler puan ve izleme yılı olmadan “Bitirildi” olarak kaydedilir.</p>
        <div className="collection-actions">
          <button type="button" className="collection-action" disabled={!!saving}
            onClick={() => confirm ? void archiveAll() : setConfirm(true)}>
            {saving === "archive" ? "Kaydediliyor…" : confirm ? "Onayla" : "Geçmişe ekle (" + eligible.length + ")"}
          </button>
          {confirm && <button type="button" className="collection-action" onClick={() => setConfirm(false)}>Vazgeç</button>}
        </div>
      </div>}
      {message && <p role="status">{message}</p>}
      <div className="collection-movies">
        {rows.map(({ movie, item }) => (
          <div key={movie.imdbId}>
            <span>{movie.title} <small>({movie.year})</small></span>
            {item ? <small>{item.status === "completed" ? "✓ " : ""}{mediaStatusLabel(item)}</small>
              : <button className="collection-action" type="button" disabled={!!saving || confirm} onClick={() => void add(movie)}
                  aria-label={movie.title + " filmini izleme listesine ekle"}>
                  {saving === movie.imdbId ? "Ekleniyor…" : "+ Listeye ekle"}
                </button>}
          </div>
        ))}
      </div>
    </dialog>
  );
}

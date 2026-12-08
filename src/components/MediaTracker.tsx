import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  averageSeasonRating,
  incrementMediaProgress,
  localMediaDate,
  MEDIA_STATUS_LABELS,
  MEDIA_TYPE_ICONS,
  MEDIA_TYPE_LABELS,
  newMediaItem,
  normalizeSeasonRatings,
  recordMediaRewatch,
  toggleMediaDropped,
  type MediaItem,
  type MediaStatus,
  type MediaType,
} from "../../shared/media";
import { matchesMediaStatusFilter, type MediaFilterStatus } from "../../shared/mediaGrouping";
import { fetchMediaRating, searchMediaCatalog } from "../../shared/mediaSearch";
import { loadMedia, saveMedia } from "../mediaStore";
import { MediaAiAssistant } from "./MediaAiAssistant";
import { MediaCollectionView } from "./MediaCollectionView";
import { MediaFormModal } from "./MediaFormModal";
import { sanitizeMediaProgress } from "./MediaPoster";

type EditorState = {
  item: MediaItem;
  suppressLookup: boolean;
};

export function MediaTracker() {
  const [mediaData, setMediaData] = useState(loadMedia);
  const [items, setItems] = useState<MediaItem[]>(mediaData.entries);
  const [typeFilter, setTypeFilter] = useState<MediaType | "all">("all");
  const [statusFilter, setStatusFilter] = useState<MediaFilterStatus>("all");
  const [search, setSearch] = useState("");
  const [editorState, setEditorState] = useState<EditorState | null>(null);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [refreshingRatings, setRefreshingRatings] = useState(false);
  const [refreshNotice, setRefreshNotice] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const PAGE_SIZE = 36;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const commit = (next: MediaItem[]) => {
    if (saveMedia(next, mediaData)) {
      setItems(next);
      return true;
    }
    return false;
  };

  const handleQuickStart = (item: MediaItem) => {
    const updated: MediaItem = {
      ...item,
      status: "in_progress",
      progress: sanitizeMediaProgress(item.progress),
      updatedAt: Date.now(),
    };
    commit(items.map((i) => (i.id === item.id ? updated : i)));
  };

  const handleQuickFinish = (item: MediaItem) => {
    const seasonAvg = item.type === "series" ? averageSeasonRating(item.seasonRatings) : undefined;
    setEditorState({
      suppressLookup: true,
      item: {
        ...item,
        progress: sanitizeMediaProgress(item.progress),
        status: "completed",
        droppedAt: undefined,
        rating: item.rating ?? seasonAvg ?? 8,
        completedDate: item.completedDate || localMediaDate(),
      },
    });
  };

  const handleQuickStep = (item: MediaItem) => {
    const updated = incrementMediaProgress(item);
    commit(items.map((i) => (i.id === item.id ? updated : i)));
  };

  const handleToggleDropped = (item: MediaItem) => {
    const updated = toggleMediaDropped(item);
    commit(items.map((i) => (i.id === item.id ? updated : i)));
  };

  const handleRewatch = (item: MediaItem) => {
    const updated = recordMediaRewatch(item);
    commit(items.map((i) => (i.id === item.id ? updated : i)));
  };

  const handleRefreshImdbRatings = async () => {
    if (refreshingRatings) return;
    const targets = items.filter((i) => i.type === "movie" || i.type === "series");
    if (targets.length === 0) {
      setRefreshNotice("Koleksiyonunuzda film veya dizi bulunamadı.");
      setTimeout(() => setRefreshNotice(null), 3000);
      return;
    }

    setRefreshingRatings(true);
    setRefreshNotice(`${targets.length} eserin IMDb puanı kontrol ediliyor...`);

    let updatedCount = 0;
    let currentList = [...items];

    for (let index = 0; index < targets.length; index++) {
      const item = targets[index];
      try {
        let activeImdbId = item.imdbId;
        if (!activeImdbId) {
          const candidates = await searchMediaCatalog(item.type, item.title);
          const matched = candidates.find((c) => c.imdbId);
          if (matched?.imdbId) activeImdbId = matched.imdbId;
        }

        if (activeImdbId) {
          const rating = await fetchMediaRating(activeImdbId);
          if (typeof rating === "number" && rating > 0 && (rating !== item.imdbRating || !item.imdbId)) {
            updatedCount++;
            const updated: MediaItem = {
              ...item,
              imdbId: activeImdbId,
              imdbRating: rating,
              imdbUpdatedAt: Date.now(),
            };
            currentList = currentList.map((x) => (x.id === item.id ? updated : x));
            commit(currentList);
          }
        }
      } catch {}
      if (index < targets.length - 1) {
        await new Promise((r) => setTimeout(r, 300));
      }
    }

    setRefreshingRatings(false);
    setRefreshNotice(
      updatedCount > 0
        ? `✅ ${updatedCount} eserin IMDb puanı güncellendi.`
        : "Tüm IMDb puanları zaten güncel."
    );
    setTimeout(() => setRefreshNotice(null), 4000);
  };

  useEffect(() => {
    let hasDirty = false;
    const sanitized = items.map((item) => {
      const cleanP = sanitizeMediaProgress(item.progress);
      if (cleanP !== item.progress) {
        hasDirty = true;
        return { ...item, progress: cleanP };
      }
      return item;
    });
    if (hasDirty) {
      commit(sanitized);
    }
  }, []);

  useEffect(() => {
    const candidates = items
      .filter(
        (i) =>
          (i.type === "movie" || i.type === "series") &&
          (!i.imdbRating || !i.imdbId || !i.imdbUpdatedAt || Date.now() - i.imdbUpdatedAt > 30 * 86400 * 1000)
      )
      .slice(0, 5);

    if (candidates.length === 0) return;

    let cancelled = false;
    (async () => {
      let currentList = [...items];
      let hasChange = false;
      for (const item of candidates) {
        if (cancelled) break;
        try {
          let activeImdbId = item.imdbId;
          if (!activeImdbId) {
            const results = await searchMediaCatalog(item.type, item.title);
            const matched = results.find((c) => c.imdbId);
            if (matched?.imdbId) activeImdbId = matched.imdbId;
          }
          if (activeImdbId) {
            const rating = await fetchMediaRating(activeImdbId);
            if (!cancelled && typeof rating === "number" && rating > 0 && (rating !== item.imdbRating || !item.imdbId)) {
              hasChange = true;
              const updated: MediaItem = {
                ...item,
                imdbId: activeImdbId,
                imdbRating: rating,
                imdbUpdatedAt: Date.now(),
              };
              currentList = currentList.map((x) => (x.id === item.id ? updated : x));
              commit(currentList);
            }
          }
        } catch {}
        await new Promise((r) => setTimeout(r, 500));
      }
      if (!cancelled && hasChange) {
        commit(currentList);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const refresh = () => {
      const data = loadMedia();
      setMediaData(data);
      setItems(data.entries);
    };
    window.addEventListener("ack-media-changed", refresh);
    window.addEventListener("ack-data-changed", refresh);
    return () => {
      window.removeEventListener("ack-media-changed", refresh);
      window.removeEventListener("ack-data-changed", refresh);
    };
  }, []);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [typeFilter, statusFilter, search]);

  const openNewItemEditor = (type?: MediaType) => {
    const initialType: MediaType = type || (typeFilter === "all" ? "movie" : typeFilter);
    const initialStatus: MediaStatus =
      statusFilter === "planned"
        ? "planned"
        : statusFilter === "in_progress" || statusFilter === "dropped"
        ? "in_progress"
        : "completed";
    const item = newMediaItem(initialType);
    item.status = initialStatus;
    if (statusFilter === "dropped") {
      item.droppedAt = localMediaDate();
    }
    if (initialStatus === "planned" || initialStatus === "in_progress") {
      delete item.rating;
      delete item.completedDate;
    }
    setEditorState({ item, suppressLookup: false });
  };

  const handleAddItem = (item: MediaItem) => {
    commit([item, ...items]);
  };

  const handleUpdateItem = (item: MediaItem) => {
    commit(items.map((i) => (i.id === item.id ? item : i)));
  };

  const updateEditorItem = (updater: MediaItem | ((prev: MediaItem | null) => MediaItem | null)) => {
    setEditorState((prev) => {
      if (!prev) return null;
      const nextItem = typeof updater === "function" ? updater(prev.item) : updater;
      return nextItem ? { ...prev, item: nextItem } : null;
    });
  };

  const counts = useMemo(
    () => ({
      movie: items.filter((i) => i.type === "movie").length,
      series: items.filter((i) => i.type === "series").length,
      book: items.filter((i) => i.type === "book").length,
      game: items.filter((i) => i.type === "game").length,
    }),
    [items]
  );

  const filtered = useMemo(() => {
    return items.filter((item) => {
      if (typeFilter !== "all" && item.type !== typeFilter) return false;
      if (!matchesMediaStatusFilter(item, statusFilter)) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const matchTitle = item.title.toLowerCase().includes(q);
        const matchReview = item.review?.toLowerCase().includes(q);
        const matchProgress = item.progress?.toLowerCase().includes(q);
        const matchCreator = item.creator?.toLowerCase().includes(q);
        if (!matchTitle && !matchReview && !matchProgress && !matchCreator) return false;
      }
      return true;
    });
  }, [items, typeFilter, statusFilter, search]);

  const visibleItems = useMemo(
    () => filtered.slice(0, visibleCount),
    [filtered, visibleCount]
  );

  const handleSaveItem = (e: FormEvent) => {
    e.preventDefault();
    const editor = editorState?.item;
    if (!editor || !editor.title.trim()) return;
    const cleanSeasons = editor.type === "series" ? normalizeSeasonRatings(editor.seasonRatings) : undefined;
    const cleanItem: MediaItem = {
      ...editor,
      title: editor.title.trim(),
      posterUrl: editor.posterUrl?.trim() || undefined,
      year: editor.year?.trim() || undefined,
      creator: editor.creator?.trim() || undefined,
      progress: (editor.status === "completed" ? sanitizeMediaProgress(editor.progress) : editor.progress?.trim()) || undefined,
      review: editor.review?.trim() || undefined,
      completedDate: editor.status === "completed" ? (editor.completedDate?.trim() || undefined) : undefined,
      seasonRatings: cleanSeasons,
      updatedAt: Date.now(),
    };
    if (editor.status === "planned") {
      delete cleanItem.rating;
      delete cleanItem.completedDate;
      delete cleanItem.seasonRatings;
    } else if (editor.status === "in_progress") {
      delete cleanItem.rating;
      delete cleanItem.completedDate;
    } else if (cleanItem.rating === undefined && cleanSeasons) {
      cleanItem.rating = averageSeasonRating(cleanSeasons);
    }
    if (!cleanItem.seasonRatings) delete cleanItem.seasonRatings;
    if (!cleanItem.completedDate) delete cleanItem.completedDate;
    const exists = items.some((i) => i.id === cleanItem.id);
    const next = exists
      ? items.map((i) => (i.id === cleanItem.id ? cleanItem : i))
      : [cleanItem, ...items];
    commit(next);
    setEditorState(null);
  };

  const handleDeleteItem = (id: string) => {
    commit(items.filter((i) => i.id !== id));
    setDeleteId(null);
  };

  return (
    <section className="media-tracker-page" aria-label="Koleksiyon">
      <header className="feature-heading page-header">
        <div>
          <h1>Koleksiyon</h1>
          <p>İzlediğin filmler, diziler, okuduğun kitaplar ve bitirdiğin oyunların kişisel koleksiyonu.</p>
        </div>
        <div style={{ display: "flex", gap: "0.65rem", alignItems: "center", flexWrap: "wrap" }}>
          <button
            type="button"
            className="media-ai-btn"
            onClick={() => setAiModalOpen(true)}
            title="ACK AI ile listenden seç veya zevkine göre yeni öneri al"
          >
            <span>✨</span> ACK AI Asistanı
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={() => openNewItemEditor()}
          >
            + Yeni Kayıt Ekle
          </button>
        </div>
      </header>

      {refreshNotice && (
        <div
          className="media-refresh-toast surface"
          role="status"
          aria-live="polite"
          onClick={() => setRefreshNotice(null)}
          title="Kapatmak için tıkla"
        >
          <span>{refreshNotice}</span>
        </div>
      )}

      {/* Filter Toolbar: Underline Type Tabs + Compact Search / Status / Refresh Row */}
      <div className="media-toolbar media-toolbar-clean">
        <div className="media-type-tabs" role="tablist" aria-label="Tür Filtreleri">
          {(["all", "movie", "series", "book", "game"] as const).map((t) => {
            const count = t === "all" ? items.length : counts[t];
            return (
              <button
                type="button"
                role="tab"
                aria-selected={typeFilter === t}
                key={t}
                className={`media-type-tab is-type-${t} ${typeFilter === t ? "is-selected" : ""} ${count === 0 && t !== "all" ? "is-empty" : ""}`}
                onClick={() => setTypeFilter(t)}
              >
                {t === "all" ? (
                  <span>Tümü</span>
                ) : (
                  <>
                    <span className="media-tab-icon" aria-hidden="true">{MEDIA_TYPE_ICONS[t]}</span>
                    <span>{MEDIA_TYPE_LABELS[t]}</span>
                  </>
                )}
                <span className="media-tab-count">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="media-toolbar-subrow">
          <div className="media-search-wrap media-search-grow">
            <span className="media-search-icon" aria-hidden="true">🔍</span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Film, dizi, kitap, oyun veya yönetmen ara…"
              className="media-search-input"
            />
          </div>

          <select
            className="media-status-select"
            aria-label="Durum Filtresi"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as MediaFilterStatus)}
          >
            <option value="all">Durum: Tümü</option>
            <option value="in_progress">Durum: {MEDIA_STATUS_LABELS.in_progress}</option>
            <option value="planned">Durum: {MEDIA_STATUS_LABELS.planned}</option>
            <option value="completed">Durum: {MEDIA_STATUS_LABELS.completed}</option>
            <option value="dropped">Durum: Yarım Bıraktım</option>
          </select>

          <button
            type="button"
            className={`media-refresh-icon-btn ${refreshingRatings ? "is-loading" : ""}`}
            onClick={() => void handleRefreshImdbRatings()}
            title={refreshingRatings ? "IMDb puanları güncelleniyor..." : "IMDb puanlarını yenile"}
            aria-label="IMDb puanlarını yenile"
            disabled={refreshingRatings}
          >
            <span aria-hidden="true">{refreshingRatings ? "⏳" : "↻"}</span>
          </button>
        </div>
      </div>

      {/* Media Compact List */}
      <MediaCollectionView
        totalCount={items.length}
        filteredCount={filtered.length}
        visibleItems={visibleItems}
        visibleCount={visibleCount}
        deleteId={deleteId}
        onOpenNew={() => openNewItemEditor()}
        onOpenAi={() => setAiModalOpen(true)}
        onQuickStart={handleQuickStart}
        onQuickFinish={handleQuickFinish}
        onQuickStep={handleQuickStep}
        onToggleDropped={handleToggleDropped}
        onRewatch={handleRewatch}
        onEdit={(item) => setEditorState({ item: { ...item }, suppressLookup: true })}
        onAskDelete={setDeleteId}
        onConfirmDelete={handleDeleteItem}
        onLoadMore={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
      />

      {/* Editor Modal */}
      {editorState && (
        <MediaFormModal
          key={editorState.item.id}
          editor={editorState.item}
          isEditingExisting={items.some((i) => i.id === editorState.item.id)}
          initialSuppressLookup={editorState.suppressLookup}
          onChangeEditor={updateEditorItem}
          onClose={() => setEditorState(null)}
          onSave={handleSaveItem}
        />
      )}

      {aiModalOpen && (
        <MediaAiAssistant
          items={items}
          onAddItem={handleAddItem}
          onUpdateItem={handleUpdateItem}
          onClose={() => setAiModalOpen(false)}
        />
      )}
    </section>
  );
}

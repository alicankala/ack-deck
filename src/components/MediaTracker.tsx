import { CollectionStats } from "../../shared/CollectionStats";
import { PeriodFilter } from "../../shared/MediaHistory";
import { hiddenMediaNotice, matchesPeriod, type MediaPeriod } from "../../shared/mediaGrouping";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  finishMediaDraft,
  prepareMediaSave,
  mediaFitsSync,
  MEDIA_SIZE_NOTICE,
  resumeMedia,
  incrementMediaProgress,
  MEDIA_STATUS_LABELS,
  MEDIA_TYPE_ICONS,
  MEDIA_TYPE_LABELS,
  newMediaItem,
  recordMediaRewatch,
  toggleMediaDropped,
  type MediaItem,
  type MediaType,
} from "../../shared/media";
import { matchesMediaStatusFilter, type MediaFilterStatus } from "../../shared/mediaGrouping";
import { collectionItems, possibleDuplicate, sameFilm, sameWork } from "../../shared/mediaIdentity";
import { backfillCollection, needsMediaMetadataRefresh, refreshMediaCollectionMetadata } from "../../shared/mediaRefresh";
import { loadMedia, saveMedia } from "../mediaStore";
import { pushDesktopToast } from "../desktopToast";
import { MediaAiAssistant } from "./MediaAiAssistant";
import { MediaCollectionView } from "./MediaCollectionView";
import { MediaFormModal } from "./MediaFormModal";
import { sanitizeMediaProgress } from "./MediaPoster";

type EditorState = {
  item: MediaItem;
  suppressLookup: boolean;
};

export function MediaTracker({initialId}:{initialId?:string}) {
  const [mediaData, setMediaData] = useState(loadMedia);
  const [rawItems, setItems] = useState<MediaItem[]>(mediaData.entries);
  const items = useMemo(() => collectionItems(rawItems), [rawItems]);
  const [typeFilter, setTypeFilter] = useState<MediaType | "all">("all");
  const [period, setPeriod] = useState<MediaPeriod>("all");
  const [statusFilter, setStatusFilter] = useState<MediaFilterStatus>("all");
  const [search, setSearch] = useState("");
  const [editorState, setEditorState] = useState<EditorState | null>(() => {
    const item = items.find(i=>i.id===initialId);
    return item ? {item:{...item},suppressLookup:true} : null;
  });
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [refreshingRatings, setRefreshingRatings] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const PAGE_SIZE = 36;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const commit = (next: MediaItem[]) => {
    const preserved = [...next, ...rawItems.filter(i => !items.includes(i))];
    if (saveMedia(preserved, mediaData)) {
      setItems(preserved);
      return true;
    }
    return false;
  };

  const filterNotice = (item: MediaItem) => hiddenMediaNotice(item, period, statusFilter);

  const notifyIfHidden = (item: MediaItem) => {
    const message = filterNotice(item);
    if (message) pushDesktopToast(message);
  };

  const handleQuickStart = (item: MediaItem) => {
    const updated: MediaItem = {
      ...resumeMedia(item),
      progress: sanitizeMediaProgress(item.progress),
      updatedAt: Date.now(),
    };
    if (commit(items.map((i) => (i.id === item.id ? updated : i)))) notifyIfHidden(updated);
  };

  const handleQuickFinish = (item: MediaItem) => {
    setEditorState({ suppressLookup: true, item: finishMediaDraft(item) });
  };

  const handleQuickStep = (item: MediaItem) => {
    const updated = incrementMediaProgress(item);
    if (commit(items.map((i) => (i.id === item.id ? updated : i)))) notifyIfHidden(updated);
  };

  const handleToggleDropped = (item: MediaItem) => {
    const updated = toggleMediaDropped(item);
    if (commit(items.map((i) => (i.id === item.id ? updated : i)))) notifyIfHidden(updated);
  };

  const handleRewatch = (item: MediaItem) => {
    const updated = recordMediaRewatch(item);
    if (!mediaFitsSync(updated)) {
      pushDesktopToast(MEDIA_SIZE_NOTICE, { kind: "error" });
      return;
    }
    if (commit(items.map((i) => (i.id === item.id ? updated : i)))) notifyIfHidden(updated);
  };

  const handleRefreshImdbRatings = async () => {
    if (refreshingRatings) return;
    const allTargets = items.filter((i) => i.type === "movie" || i.type === "series");
    if (allTargets.length === 0) {
      pushDesktopToast("Koleksiyonunuzda film veya dizi bulunamadı.", { id: "media-refresh", durationMs: 3000 });
      return;
    }

    const pendingCount = allTargets.filter((i) => needsMediaMetadataRefresh(i)).length;
    if (pendingCount === 0) {
      pushDesktopToast("Tüm film ve dizi bilgileri zaten güncel.", { id: "media-refresh", kind: "success", durationMs: 3000 });
      return;
    }

    setRefreshingRatings(true);
    pushDesktopToast(`${pendingCount} eserin bilgileri (IMDb, sezon, süre, yönetmen) kontrol ediliyor...`, {
      id: "media-refresh",
      kind: "info",
      durationMs: 0,
    });

    const { updatedCount } = await refreshMediaCollectionMetadata(allTargets, (updated) => {
      const original = allTargets.find(item => item.id === updated.id);
      if (original) applyMetadata(original, updated);
    });

    setRefreshingRatings(false);
    pushDesktopToast(
      updatedCount > 0
        ? `${updatedCount} eserin bilgileri güncellendi.`
        : "Tüm film ve dizi bilgileri zaten güncel.",
      { id: "media-refresh", kind: "success", durationMs: 4000 },
    );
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

  // A catalog response may arrive after an edit, deletion or new watchlist entry.
  function applyMetadata(original: MediaItem, updated: MediaItem) {
    const current = loadMedia();
    const saved = current.entries.find(item => item.id === original.id);
    if (!saved || JSON.stringify(saved) !== JSON.stringify(original)) return;
    saveMedia(current.entries.map(item => item.id === original.id ? updated : item), current);
  }

  useEffect(() => {
    if (import.meta.env.DEV && new URLSearchParams(location.search).get("preview") === "1") return;
    const controller = new AbortController();
    void backfillCollection(items, rawItems, controller.signal, applyMetadata);
    return () => controller.abort();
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
  }, [typeFilter, statusFilter, period, search]);

  const openNewItemEditor = (type?: MediaType) => {
    const initialType: MediaType = type || (typeFilter === "all" ? "movie" : typeFilter);
    const item = newMediaItem(initialType);
    setEditorState({ item, suppressLookup: false });
  };

  const handleAddItem = (item: MediaItem) => {
    if (items.some(existing => sameWork(existing, item))) throw new Error("Bu eser koleksiyonunda zaten var.");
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
      if (!matchesPeriod(item, period) || !matchesMediaStatusFilter(item, statusFilter)) return false;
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
  }, [items, typeFilter, statusFilter, period, search]);

  const handleSaveItem = (e: FormEvent) => {
    e.preventDefault();
    const editor = editorState?.item;
    if (!editor || !editor.title.trim()) return;
    const cleanItem = prepareMediaSave(editor);
    const duplicate = possibleDuplicate(items, cleanItem);
    if (!mediaFitsSync(cleanItem)) {
      pushDesktopToast(MEDIA_SIZE_NOTICE, { kind: "error" });
      return;
    }
    if (duplicate && sameWork(duplicate, cleanItem)) {
      pushDesktopToast("Bu eser koleksiyonunda zaten var.", { kind: "error" });
      return;
    }
    const exists = items.some((i) => i.id === cleanItem.id);
    const next = exists
      ? items.map((i) => (i.id === cleanItem.id ? cleanItem : i))
      : [cleanItem, ...items];
    if (commit(next)) {
      notifyIfHidden(cleanItem);
      setEditorState(null);
    }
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
            className="button media-ai-btn"
            onClick={() => setAiModalOpen(true)}
            title="Zevkine göre yeni öneri bul veya listenden kura çek"
          >
            <span>🎲</span> Bul Bakam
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
          <PeriodFilter value={period} onChange={setPeriod} />

          <button
            type="button"
            className={`media-refresh-icon-btn ${refreshingRatings ? "is-loading" : ""}`}
            onClick={() => void handleRefreshImdbRatings()}
            title={refreshingRatings ? "Koleksiyon bilgileri güncelleniyor..." : "Koleksiyon bilgilerini yenile (IMDb, sezon, süre, yönetmen)"}
            aria-label="Koleksiyon bilgilerini yenile"
            disabled={refreshingRatings}
          >
            <span aria-hidden="true">{refreshingRatings ? "⏳" : "↻"}</span>
          </button>
        </div>
      </div>

      <CollectionStats items={items} />

      {/* Media Compact List */}
      <MediaCollectionView
        items={items}
        onAddMovie={async (item, previous) => {
          const current = loadMedia();
          if (previous) {
            const stored = current.entries.find(i => i.id === previous.id);
            if (!stored || stored.updatedAt !== previous.updatedAt || stored.status !== "planned" ||
                !saveMedia(current.entries.map(i => i.id === item.id ? item : i), current)) {
              throw new Error("Film değişti. Tekrar dene.");
            }
            return;
          }
          if (current.entries.some(i => sameFilm(i, item)) || !saveMedia([item, ...current.entries], current)) throw new Error("Film kaydedilemedi.");
        }}
        totalCount={items.length}
        filtered={filtered}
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
          savedItem={items.find(item => item.id === editorState.item.id)}
          duplicate={possibleDuplicate(items, editorState.item)}
          onOpenExisting={item => setEditorState({ item: { ...item }, suppressLookup: true })}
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

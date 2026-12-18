import { matchesTitle, displayTitle } from "../../shared/movieNames";
import { CollectionStats } from "../../shared/CollectionStats";
import { PeriodFilter } from "../../shared/MediaHistory";
import { hiddenMediaNotice, matchesPeriod, type MediaPeriod } from "../../shared/mediaGrouping";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  finishMediaDraft,
  prepareMediaSave,
  mediaFitsSync,
  MEDIA_SIZE_NOTICE,
  resumeMedia,
  incrementMediaProgress,
  MEDIA_STATUS_LABELS,  MEDIA_TYPE_LABELS,
  newMediaItem,
  recordMediaRewatch,
  toggleMediaDropped,
  type MediaItem,
  type MediaType,
} from "../../shared/media";
import { matchesMediaStatusFilter, type MediaFilterStatus } from "../../shared/mediaGrouping";
import { collectionItems, possibleDuplicate, sameFilm, sameWork } from "../../shared/mediaIdentity";
import { backfillCollection, refreshSummary, needsMediaMetadataRefresh, refreshMediaCollectionMetadata } from "../../shared/mediaRefresh";
import type { CloudRecord, Mutation } from "../../shared/phone";
import { MobileMediaAiAssistant } from "./MobileMediaAiAssistant";
import { MobileMediaCards, sanitizeMediaProgress } from "./MobileMediaCards";
import { MobileMediaFormModal } from "./MobileMediaModals";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import { api, type MobileState } from "./store";

type UpcomingRelease = {
  mediaId: string;
  title: string;
  season: number;
  episode: number;
  episodeName: string;
  airDate: string;
};

type EditorState = {
  item: MediaItem;
  suppressLookup: boolean;
};

export function MobileMediaTracker({
  initialId, onOpened,
  state,
  records,
  onSave,
  disabled = false,
  onNotice,
  onError,
}: {
  initialId?:string; onOpened?:()=>void;
  state: MobileState;
  records: CloudRecord[];
  onSave: (mutation: Mutation) => Promise<void>;
  disabled?: boolean;
  onNotice: (text: string) => void;
  onError?: (text: string) => void;
}) {
  const [typeFilter, setTypeFilter] = useState<MediaType | "all">("all");
  const [period, setPeriod] = useState<MediaPeriod>("all");
  const [statusFilter, setStatusFilter] = useState<MediaFilterStatus>("all");
  const [search, setSearch] = useState("");
  const [editorState, setEditorState] = useState<EditorState | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [refreshingRatings, setRefreshingRatings] = useState(false);
  const [releases, setReleases] = useState<UpcomingRelease[]>([]);
  const latestRecords = useRef(records);
  latestRecords.current = records;
  const unchanged = (row: (typeof records)[number]) => latestRecords.current.some(current =>
    current.kind === row.kind && current.id === row.id && !current.deleted &&
    current.version === row.version && current.updatedAt === row.updatedAt);

  const rawItems = useMemo(() => records
    .filter((r) => r.kind === "mediaItems" && !r.deleted && r.data)
    .map((r) => r.data as MediaItem)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)), [records]);

  const items = useMemo(() => collectionItems(rawItems), [rawItems]);
  useEffect(()=>{
    if (!initialId) return;
    const item = items.find(i=>i.id===initialId);
    if (item) setEditorState({item:{...item},suppressLookup:true});
    else onError?.("Kayıt artık bulunamıyor.");
    onOpened?.();
  },[initialId,items,onOpened,onError]);
  const hasActiveSeries = items.some((i) => i.type === "series" && i.status !== "completed" && !i.droppedAt);
  useEffect(() => {
    if (!hasActiveSeries || !state.token) return;
    let active = true;
    void api<{ releases?: UpcomingRelease[] }>(state, "media-releases")
      .then((res) => {
        if (active && Array.isArray(res.releases)) setReleases(res.releases.slice(0, 4));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [hasActiveSeries, state.token]);

  const PAGE_SIZE = 36;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [typeFilter, statusFilter, period, search]);

  const saveMediaItem = async (updated: MediaItem) => {
    const existingRow = records.find((r) => r.kind === "mediaItems" && r.id === updated.id);
    await onSave({
      mutationId: crypto.randomUUID(),
      kind: "mediaItems",
      id: updated.id,
      baseVersion: existingRow?.version ?? 0,
      deleted: false,
      data: updated,
    });
  };

  const filterNotice = (item: MediaItem) => hiddenMediaNotice(item, period, statusFilter);

  const handleQuickStart = async (item: MediaItem) => {
    try {
      const existingRow = records.find((r) => r.kind === "mediaItems" && r.id === item.id);
      await onSave({
        mutationId: crypto.randomUUID(),
        kind: "mediaItems",
        id: item.id,
        baseVersion: existingRow?.version ?? 0,
        deleted: false,
        data: {
          ...resumeMedia(item),
          progress: sanitizeMediaProgress(item.progress),
          updatedAt: Date.now(),
        },
      });
      onNotice(filterNotice(resumeMedia(item)) || "Eser 'Devam Ediyor' durumuna alındı.");
    } catch (err) {
      onError?.(err instanceof Error ? err.message : "Durum güncellenemedi.");
    }
  };

  const handleQuickFinish = (item: MediaItem) => {
    setEditorState({ suppressLookup: true, item: finishMediaDraft(item) });
  };

  const handleQuickStep = async (item: MediaItem) => {
    const updated = incrementMediaProgress(item);
    try {
      await saveMediaItem(updated);
      onNotice(filterNotice(updated) || (updated.progress ? `İlerleme güncellendi: ${updated.progress}` : "İlerleme güncellendi."));
    } catch (err) {
      onError?.(err instanceof Error ? err.message : "İlerleme güncellenemedi.");
    }
  };

  const handleToggleDropped = async (item: MediaItem) => {
    const updated = toggleMediaDropped(item);
    try {
      await saveMediaItem(updated);
      onNotice(filterNotice(updated) || (updated.droppedAt ? "Yarım bırakıldı olarak işaretlendi." : "Tekrar devam ediyor durumuna alındı."));
    } catch (err) {
      onError?.(err instanceof Error ? err.message : "Durum güncellenemedi.");
    }
  };

  const handleRewatch = async (item: MediaItem) => {
    const updated = recordMediaRewatch(item);
    if (!mediaFitsSync(updated)) {
      onNotice(MEDIA_SIZE_NOTICE);
      return;
    }
    try {
      await saveMediaItem(updated);
      onNotice(filterNotice(updated) || "Yeni tur başladı.");
    } catch (err) {
      onError?.(err instanceof Error ? err.message : "İşlem kaydedilemedi.");
    }
  };

  const handleRefreshImdbRatings = async () => {
    if (refreshingRatings) return;
    const allTargets = items.filter((i) => i.type === "movie" || i.type === "series");
    if (allTargets.length === 0) {
      onNotice("Koleksiyonunuzda film veya dizi bulunamadı.");
      return;
    }

    const pendingCount = allTargets.filter((i) => needsMediaMetadataRefresh(i)).length;
    if (pendingCount === 0) {
      onNotice("Şu an kontrol edilecek film veya dizi yok.");
      return;
    }

    setRefreshingRatings(true);
    onNotice(`${pendingCount} eserin bilgileri kontrol ediliyor…`);

    const result = await refreshMediaCollectionMetadata(allTargets, async (_, updated) => {
      const existingRow = records.find((r) => r.kind === "mediaItems" && r.id === updated.id);
      if (!existingRow || !unchanged(existingRow)) return false;
      await onSave({
        mutationId: crypto.randomUUID(),
        kind: "mediaItems",
        id: updated.id,
        baseVersion: existingRow?.version ?? 0,
        deleted: false,
        data: updated,
      });
    });

    setRefreshingRatings(false);
    onNotice(refreshSummary(result));
  };

  // Background auto-resolve for missing IMDb ratings & IDs
  useEffect(() => {
    if (import.meta.env.DEV && new URLSearchParams(location.search).get("preview") === "1") return;
    const controller = new AbortController();
    void backfillCollection(items, rawItems, controller.signal, async (item, updated) => {
      const row = records.find(r => r.kind === "mediaItems" && r.id === item.id);
      if (row && unchanged(row)) await saveMediaItem(updated);
    });
    return () => controller.abort();
  }, []);

  const handleAddItemFromAi = async (item: MediaItem) => {
    if (items.some(existing => sameWork(existing, item))) throw new Error("Bu eser koleksiyonunda zaten var.");
    await onSave({
      mutationId: crypto.randomUUID(),
      kind: "mediaItems",
      id: item.id,
      baseVersion: 0,
      deleted: false,
      data: item,
    });
  };

  const handleUpdateItemFromAi = async (item: MediaItem) => {
    const existingRow = records.find((r) => r.kind === "mediaItems" && r.id === item.id);
    await onSave({
      mutationId: crypto.randomUUID(),
      kind: "mediaItems",
      id: item.id,
      baseVersion: existingRow?.version ?? 0,
      deleted: false,
      data: item,
    });
  };

  const openNewItemEditor = (type?: MediaType) => {
    const initialType: MediaType = type || (typeFilter === "all" ? "movie" : typeFilter);
    const item = newMediaItem(initialType);
    setEditorState({ item, suppressLookup: false });
  };

  const updateEditorItem = (updater: MediaItem | ((prev: MediaItem | null) => MediaItem | null)) => {
    setEditorState((prev) => {
      if (!prev) return null;
      const nextItem = typeof updater === "function" ? updater(prev.item) : updater;
      return nextItem ? { ...prev, item: nextItem } : null;
    });
  };

  const counts = {
    movie: items.filter((i) => i.type === "movie").length,
    series: items.filter((i) => i.type === "series").length,
    book: items.filter((i) => i.type === "book").length,
    game: items.filter((i) => i.type === "game").length,
  };

  const filtered = items.filter((item) => {
    if (typeFilter !== "all" && item.type !== typeFilter) return false;
    if (!matchesPeriod(item, period) || !matchesMediaStatusFilter(item, statusFilter)) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      const matchTitle = matchesTitle(item, q);
      const matchReview = item.review?.toLowerCase().includes(q);
      const matchProgress = item.progress?.toLowerCase().includes(q);
      const matchCreator = item.creator?.toLowerCase().includes(q);
      if (!matchTitle && !matchReview && !matchProgress && !matchCreator) return false;
    }
    return true;
  });

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const editor = editorState?.item;
    if (!editor || !editor.title.trim() || disabled) return;
    const cleanItem = prepareMediaSave(editor);
    const duplicate = possibleDuplicate(items, cleanItem);
    if (!mediaFitsSync(cleanItem)) {
      onNotice(MEDIA_SIZE_NOTICE);
      return;
    }
    if (duplicate && sameWork(duplicate, cleanItem)) {
      onNotice("Bu eser koleksiyonunda zaten var.");
      return;
    }
    const existingRow = records.find((r) => r.kind === "mediaItems" && r.id === cleanItem.id);
    const exists = Boolean(existingRow && !existingRow.deleted);
    try {
      await onSave({
        mutationId: crypto.randomUUID(),
        kind: "mediaItems",
        id: cleanItem.id,
        baseVersion: existingRow?.version ?? 0,
        deleted: false,
        data: cleanItem,
      });
      onNotice(filterNotice(cleanItem) || (exists ? "Kayıt güncellendi." : "Yeni kayıt eklendi."));
      setEditorState(null);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : "Kayıt kaydedilemedi.");
    }
  };

  const handleDelete = (id: string) => {
    if (disabled) return;
    setDeleteTargetId(id);
  };

  const executeDelete = async (id: string) => {
    setDeleteTargetId(null);
    if (disabled) return;
    const existingRow = records.find((r) => r.kind === "mediaItems" && r.id === id);
    if (!existingRow) return;
    try {
      await onSave({
        mutationId: crypto.randomUUID(),
        kind: "mediaItems",
        id,
        baseVersion: existingRow.version,
        deleted: true,
        data: null,
      });
      onNotice("Kayıt silindi.");
      setEditorState(null);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : "Kayıt silinemedi.");
    }
  };

  const inProgressCount = items.filter((item) => item.status === "in_progress" && !item.droppedAt).length;

  return (
    <div className="mobile-media-page">
      {/* Header */}
      <header className="notebook-heading mobile-media-header">
        <div className="mobile-media-heading-copy">
          <h1>Koleksiyon</h1>
          <p>
            {items.length} kayıt
            {inProgressCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                {inProgressCount} devam ediyor
              </>
            )}
          </p>
        </div>
        <div className="mobile-media-header-actions">
          <button
            type="button"
            className="pill-btn mobile-media-ai-trigger"
            onClick={() => setAiModalOpen(true)}
          >
            🎲 Bul Bakam
          </button>
          <button
            type="button"
            className="mobile-media-add-btn"
            onClick={() => openNewItemEditor()}
          >
            + Ekle
          </button>
        </div>
      </header>

      {/* Underline Type Tabs */}
      <div className="mobile-media-type-tabs" role="tablist" aria-label="Tür Filtreleri">
        {(["all", "movie", "series", "book", "game"] as const).map((t) => {
          const count = t === "all" ? items.length : counts[t];
          return (
            <button
              type="button"
              role="tab"
              aria-selected={typeFilter === t}
              key={t}
              className={`mobile-media-type-tab is-type-${t} ${typeFilter === t ? "is-selected" : ""} ${count === 0 && t !== "all" ? "is-empty" : ""}`}
              onClick={() => setTypeFilter(t)}
            >
              <span className="mobile-media-tab-label">{t === "all" ? "Tümü" : MEDIA_TYPE_LABELS[t]}</span>
              <span className="mobile-media-tab-count">{count}</span>
            </button>
          );
        })}
      </div>
      {/* Arama ve filtreler */}
      <div className="mobile-media-subbar">
        <div className="mobile-media-search-row">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Ara…"
            className="mobile-search-input"
            style={{ flex: 1, minWidth: 0, fontSize: "16px" }}
          />
          <button
            type="button"
            className="mobile-media-refresh-icon"
            onClick={() => void handleRefreshImdbRatings()}
            title="Koleksiyon bilgilerini yenile (IMDb, sezon, süre, yönetmen)"
            aria-label="Koleksiyon bilgilerini yenile"
            disabled={refreshingRatings}
          >
            {refreshingRatings ? "⏳" : "↻"}
          </button>
        </div>
        <div className="mobile-media-filter-pair">
          <select
            className="mobile-media-status-select"
            aria-label="Durum Filtresi"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as MediaFilterStatus)}
          >
            <option value="all">Durum: Tümü</option>
            <option value="in_progress">{MEDIA_STATUS_LABELS.in_progress}</option>
            <option value="planned">{MEDIA_STATUS_LABELS.planned}</option>
            <option value="completed">{MEDIA_STATUS_LABELS.completed}</option>
            <option value="dropped">Yarım Bıraktım</option>
          </select>
          <PeriodFilter mobile value={period} onChange={setPeriod} />
        </div>
      </div>

      <CollectionStats items={items} />

      {/* Upcoming Episode Releases Strip */}
      {releases.length > 0 && (
        <div
          className="mobile-media-releases-strip"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "6px",
            padding: "10px 12px",
            marginBottom: "10px",
            borderRadius: "12px",
            background: "var(--app-surface)",
            border: "1px solid var(--app-border)",
          }}
        >
          <strong style={{ fontSize: "12px", color: "var(--app-accent)" }}>📺 Yaklaşan Yeni Bölümler</strong>
          {releases.map((r) => (
            <div
              key={`${r.mediaId}-${r.season}x${r.episode}`}
              style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", fontSize: "12px" }}
            >
              <span style={{ color: "var(--app-text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                <strong>{r.title}</strong> · S{r.season} B{r.episode}
              </span>
              <span style={{ color: "var(--app-muted)", flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
                {r.airDate.split("-").reverse().join(".")}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Compact List */}
      <MobileMediaCards
        items={items}
        onAddMovie={async (item, previous) => {
          if (previous) {
            const row = records.find(r => r.kind === "mediaItems" && r.id === previous.id);
            if (!row || !unchanged(row)) throw new Error("Film değişti. Tekrar dene.");
            await saveMediaItem(item);
            return;
          }
          if (latestRecords.current.some(r => r.kind === "mediaItems" && !r.deleted && r.data && sameFilm(r.data as MediaItem, item))) {
            throw new Error("Bu film koleksiyonunda zaten var.");
          }
          await handleAddItemFromAi(item);
        }}
        totalCount={items.length}
        filtered={filtered}
        includeHistory={period === "current" && typeFilter === "all" && statusFilter === "all" && !search.trim()}
        visibleCount={visibleCount}
        onDelete={disabled ? undefined : handleDelete}
        onOpenItem={(item) => setEditorState({ item: { ...item }, suppressLookup: true })}
        onQuickStart={(item) => void handleQuickStart(item)}
        onQuickFinish={handleQuickFinish}
        onQuickStep={(item) => void handleQuickStep(item)}
        onToggleDropped={(item) => void handleToggleDropped(item)}
        onRewatch={(item) => void handleRewatch(item)}
        onLoadMore={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
      />

      {/* Edit / Add Modal */}
      {editorState && (
        <MobileMediaFormModal
          key={editorState.item.id}
          editor={editorState.item}
          savedItem={items.find(item => item.id === editorState.item.id)}
          duplicate={possibleDuplicate(items, editorState.item)}
          onOpenExisting={item => setEditorState({ item: { ...item }, suppressLookup: true })}
          isEditingExisting={items.some((i) => i.id === editorState.item.id)}
          initialSuppressLookup={editorState.suppressLookup}
          onChangeEditor={updateEditorItem}
          onClose={() => setEditorState(null)}
          onSave={handleSave}
          onDelete={handleDelete}
        />
      )}

      {aiModalOpen && (
        <MobileMediaAiAssistant
          items={items}
          state={state}
          onAddItem={handleAddItemFromAi}
          onUpdateItem={handleUpdateItemFromAi}
          onClose={() => setAiModalOpen(false)}
          onNotice={onNotice}
          onError={(err) => onError?.(err)}
        />
      )}
      {(() => {
        const pendingItem = deleteTargetId ? items.find((i) => i.id === deleteTargetId) : null;
        return (
          <ConfirmDialog
            open={Boolean(deleteTargetId)}
            title="Koleksiyon kaydını sil"
            itemName={pendingItem ? displayTitle(pendingItem) : undefined}
            description="koleksiyonundan silinecek."
            busy={Boolean(disabled)}
            onConfirm={() => {
              if (deleteTargetId) void executeDelete(deleteTargetId);
            }}
            onCancel={() => setDeleteTargetId(null)}
          />
        );
      })()}
    </div>
  );
}

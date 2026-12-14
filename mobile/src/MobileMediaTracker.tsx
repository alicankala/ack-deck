import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  averageSeasonRating,
  incrementMediaProgress,
  localMediaDate,
  MEDIA_STATUS_LABELS,  MEDIA_TYPE_LABELS,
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
import { needsMediaMetadataRefresh, refreshMediaCollectionMetadata } from "../../shared/mediaRefresh";
import type { CloudRecord, Mutation } from "../../shared/phone";
import { MobileMediaAiAssistant } from "./MobileMediaAiAssistant";
import { MobileMediaCards, sanitizeMediaProgress } from "./MobileMediaCards";
import { MobileMediaFormModal } from "./MobileMediaModals";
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
  state,
  records,
  onSave,
  disabled = false,
  onNotice,
  onError,
}: {
  state: MobileState;
  records: CloudRecord[];
  onSave: (mutation: Mutation) => Promise<void>;
  disabled?: boolean;
  onNotice: (text: string) => void;
  onError?: (text: string) => void;
}) {
  const [typeFilter, setTypeFilter] = useState<MediaType | "all">("all");
  const [statusFilter, setStatusFilter] = useState<MediaFilterStatus>("all");
  const [search, setSearch] = useState("");
  const [editorState, setEditorState] = useState<EditorState | null>(null);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [refreshingRatings, setRefreshingRatings] = useState(false);
  const [releases, setReleases] = useState<UpcomingRelease[]>([]);
  const latestRecords = useRef(records);
  latestRecords.current = records;
  const unchanged = (row: (typeof records)[number]) => latestRecords.current.some(current =>
    current.kind === row.kind && current.id === row.id && !current.deleted &&
    current.version === row.version && current.updatedAt === row.updatedAt);

  const items = records
    .filter((r) => r.kind === "mediaItems" && !r.deleted && r.data)
    .map((r) => r.data as MediaItem)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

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

  const PAGE_SIZE = 24;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [typeFilter, statusFilter, search]);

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
          ...item,
          status: "in_progress",
          progress: sanitizeMediaProgress(item.progress),
          updatedAt: Date.now(),
        },
      });
      onNotice("Eser 'Devam Ediyor' durumuna alındı.");
    } catch (err) {
      onError?.(err instanceof Error ? err.message : "Durum güncellenemedi.");
    }
  };

  const handleQuickFinish = (item: MediaItem) => {
    const seasonAvg = item.type === "series" ? averageSeasonRating(item.seasonRatings) : undefined;
    setEditorState({
      suppressLookup: true,
      item: {
        ...item,
        status: "completed",
        droppedAt: undefined,
        rating: item.rating ?? seasonAvg ?? 8,
        completedDate: item.completedDate || localMediaDate(),
      },
    });
  };

  const handleQuickStep = async (item: MediaItem) => {
    const updated = incrementMediaProgress(item);
    try {
      await saveMediaItem(updated);
      onNotice(updated.progress ? `İlerleme güncellendi: ${updated.progress}` : "İlerleme güncellendi.");
    } catch (err) {
      onError?.(err instanceof Error ? err.message : "İlerleme güncellenemedi.");
    }
  };

  const handleToggleDropped = async (item: MediaItem) => {
    const updated = toggleMediaDropped(item);
    try {
      await saveMediaItem(updated);
      onNotice(updated.droppedAt ? "Yarım bırakıldı olarak işaretlendi." : "Tekrar devam ediyor durumuna alındı.");
    } catch (err) {
      onError?.(err instanceof Error ? err.message : "Durum güncellenemedi.");
    }
  };

  const handleRewatch = async (item: MediaItem) => {
    const updated = recordMediaRewatch(item);
    try {
      await saveMediaItem(updated);
      onNotice("Tekrar izleme/okuma başlatıldı.");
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
      onNotice("Tüm film ve dizi bilgileri zaten güncel.");
      return;
    }

    setRefreshingRatings(true);
    onNotice(`${pendingCount} eserin bilgileri güncelleniyor...`);

    const { updatedCount } = await refreshMediaCollectionMetadata(allTargets, async (updated) => {
      const existingRow = records.find((r) => r.kind === "mediaItems" && r.id === updated.id);
      if (!existingRow || !unchanged(existingRow)) return;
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
    onNotice(
      updatedCount > 0
        ? `✅ ${updatedCount} eserin bilgileri güncellendi.`
        : "Tüm film ve dizi bilgileri zaten güncel."
    );
  };

  // Background auto-resolve for missing IMDb ratings & IDs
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
            if (!cancelled && typeof rating === "number" && rating > 0) {
              const existingRow = records.find((r) => r.kind === "mediaItems" && r.id === item.id);
              if (!existingRow || !unchanged(existingRow)) continue;
              await onSave({
                mutationId: crypto.randomUUID(),
                kind: "mediaItems",
                id: item.id,
                baseVersion: existingRow?.version ?? 0,
                deleted: false,
                data: {
                  ...item,
                  imdbId: activeImdbId,
                  imdbRating: rating,
                  imdbUpdatedAt: Date.now(),
                },
              });
            }
          }
        } catch {}
        await new Promise((r) => setTimeout(r, 500));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const handleAddItemFromAi = async (item: MediaItem) => {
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

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const editor = editorState?.item;
    if (!editor || !editor.title.trim() || disabled) return;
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
      onNotice(exists ? "Kayıt güncellendi." : "Yeni kayıt eklendi.");
      setEditorState(null);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : "Kayıt kaydedilemedi.");
    }
  };

  const handleDelete = async (id: string) => {
    if (disabled) return;
    if (!window.confirm("Bu kayıt silinsin mi?")) return;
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

  const inProgressCount = items.filter((item) => item.status === "in_progress").length;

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
            ✨ ACK AI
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
      {/* Two-row Search + Refresh and Full-Width Status Select */}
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
        <select
          className="mobile-media-status-select"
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
      </div>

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
        onAddMovie={handleAddItemFromAi}
        totalCount={items.length}
        filtered={filtered}
        visibleCount={visibleCount}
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
    </div>
  );
}

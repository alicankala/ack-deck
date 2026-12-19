import { lookupMetadata } from "./mediaRefresh";
import { useEffect, useRef, useState } from "react";
import {
  averageSeasonRating,
  localMediaDate,
  resumeMedia,
  reopenMedia,
  type MediaItem,
  type MediaStatus,
  type MediaType,
  type SeasonRating,
} from "./media";
import {
  searchMediaCatalog,
  type MediaSearchCandidate,
} from "./mediaSearch";

export type MediaEditorUpdater = MediaItem | ((prev: MediaItem | null) => MediaItem | null);

export type UseMediaFormOptions = {
  editor: MediaItem;
  savedItem?: MediaItem;
  initialSuppressLookup: boolean;
  onChangeEditor: (updater: MediaEditorUpdater) => void;
};

export function clampSeasonRating(value: number): number | null {
  if (!Number.isFinite(value)) return null;
  return Math.max(1, Math.min(10, Math.round(value * 10) / 10));
}

export function updateMediaSeason(item: MediaItem, rawValue: string): MediaItem {
  const s = rawValue ? Math.max(1, Math.min(100, Number(rawValue))) : undefined;
  const ep = item.currentEpisode ?? 1;
  return {
    ...item,
    currentSeason: s,
    progress: s ? `S${s} B${ep}` : item.progress,
  };
}

export function updateMediaEpisode(item: MediaItem, rawValue: string): MediaItem {
  const ep = rawValue ? Math.max(0, Math.min(10000, Number(rawValue))) : undefined;
  const s = item.currentSeason ?? 1;
  return {
    ...item,
    currentSeason: ep !== undefined ? s : item.currentSeason,
    currentEpisode: ep,
    progress: ep !== undefined ? `S${s} B${ep}` : item.progress,
  };
}

export function updateMediaCurrentPage(item: MediaItem, rawValue: string): MediaItem {
  const p = rawValue ? Math.max(0, Math.min(100000, Number(rawValue))) : undefined;
  return {
    ...item,
    currentPage: p,
    progress:
      p !== undefined
        ? item.totalPages
          ? `${p} / ${item.totalPages} s.`
          : `${p}. sayfa`
        : item.progress,
  };
}

export function updateMediaTotalPages(item: MediaItem, rawValue: string): MediaItem {
  const t = rawValue ? Math.max(1, Math.min(100000, Number(rawValue))) : undefined;
  return {
    ...item,
    totalPages: t,
    progress:
      item.currentPage !== undefined
        ? t
          ? `${item.currentPage} / ${t} s.`
          : `${item.currentPage}. sayfa`
        : item.progress,
  };
}


export function applyMediaStatusChange(
  editor: MediaItem,
  nextStatus: MediaStatus | "dropped",
  seasonAvg: number | undefined,
  saved: MediaItem | null = editor,
): MediaItem {
  // Only a persisted completion can start another run. Switching back before
  // saving undoes that draft transition instead of inventing a completion.
  if (saved?.status === "completed" && nextStatus !== "completed" && editor.status === "completed") {
    return reopenMedia(editor, nextStatus);
  }
  if (saved?.status === "completed" && nextStatus === "completed" &&
      (editor.runs?.length ?? 0) > (saved.runs?.length ?? 0)) {
    return { ...editor, status: "completed", droppedAt: undefined, runs: saved.runs,
      completedDate: saved.completedDate, isHistorical: saved.isHistorical, historicalYear: saved.historicalYear,
      currentSeason: saved.currentSeason, currentEpisode: saved.currentEpisode, currentPage: saved.currentPage,
      progress: saved.progress, rating: saved.rating };
  }
  // Reopening a saved completion above preserves its historical run. A draft
  // switched back to the active list must not retain a historical flag.
  if (nextStatus !== "completed" && editor.isHistorical) {
    editor = { ...editor };
    delete editor.isHistorical;
    delete editor.historicalYear;
  }
  if (nextStatus === "in_progress") {
    if (editor.droppedAt || editor.status === "planned") return resumeMedia(editor);
    return { ...editor, status: nextStatus, completedDate: undefined };
  }
  if (nextStatus === "dropped") {
    return { ...editor, status: "in_progress", droppedAt: editor.droppedAt || localMediaDate(), completedDate: undefined };
  }
  const updated: MediaItem = { ...editor, status: nextStatus };
  delete updated.droppedAt;
  if (nextStatus === "completed") {
    if (!editor.isHistorical && editor.status !== "completed" && saved && saved.status !== "completed") {
      updated.completedDate = localMediaDate();
    }
    if (updated.rating === undefined && seasonAvg !== undefined) updated.rating = seasonAvg;
  } else {
    if (!editor.runs?.length) {
      delete updated.rating;
      delete updated.seasonRatings;
    }
    delete updated.completedDate;
  }
  return updated;
}

export function useMediaForm({
  editor,
  savedItem,
  initialSuppressLookup,
  onChangeEditor,
}: UseMediaFormOptions) {
  const [suggestions, setSuggestions] = useState<MediaSearchCandidate[]>([]);
  const [searchingMeta, setSearchingMeta] = useState(false);
  const [searchHasQueried, setSearchHasQueried] = useState(false);
  const searchRequestIdRef = useRef(0);

  const suppressedLookupKeyRef = useRef<string | null>(
    initialSuppressLookup ? `${editor.type}\0${editor.title.trim()}` : null,
  );

  const [extraSeasonSlots, setExtraSeasonSlots] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const [matchingImdb, setMatchingImdb] = useState(false);
  const [imdbFeedback, setImdbFeedback] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const imdbFeedbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setExtraSeasonSlots(0);
    pending.current?.abort();
    setImdbFeedback(null);
    if (imdbFeedbackTimerRef.current !== null) {
      window.clearTimeout(imdbFeedbackTimerRef.current);
      imdbFeedbackTimerRef.current = null;
    }
  }, [editor.id]);

  useEffect(() => {
    return () => {
      if (imdbFeedbackTimerRef.current !== null) {
        window.clearTimeout(imdbFeedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (editor.imdbId && (editor.type === "series" || editor.type === "movie") &&
        (!editor.director || !editor.imdbRating || (editor.type === "series" ? !editor.totalSeasons : !editor.runtimeMinutes))) {
      void updateMetadata(editor, false);
    }
    return () => {
      pending.current?.abort();
      pending.current = null;
      setMatchingImdb(false);
    };
  }, [editor.id, editor.type, editor.imdbId]);

  const seasonRatings = editor.seasonRatings ?? [];
  const maxRatedSeason = seasonRatings.reduce((max, s) => Math.max(max, s.season), 0);
  const seasonSlotCount =
    editor.type === "series"
      ? Math.min(100, Math.max(editor.totalSeasons ?? 0, maxRatedSeason, extraSeasonSlots))
      : 0;
  const seasonSlots = Array.from({ length: seasonSlotCount }, (_, idx) => {
    const season = idx + 1;
    const entry = seasonRatings.find((s) => s.season === season);
    return { season, rating: entry?.rating };
  });
  const seasonAvg = editor.type === "series" ? averageSeasonRating(seasonRatings) : undefined;


  const updateSeasonRatings = (nextSeasons: SeasonRating[]) => {
    const sorted = [...nextSeasons].sort((a, b) => a.season - b.season);
    const updated: MediaItem = {
      ...editor,
      seasonRatings: sorted.length > 0 ? sorted : undefined,
    };

    onChangeEditor(updated);
  };

  const handleAddSeason = () => {
    const nextCount = seasonSlotCount + 1;
    if (nextCount > 100) return;
    setExtraSeasonSlots(nextCount);
    onChangeEditor({
      ...editor,
      totalSeasons: Math.max(editor.totalSeasons ?? 0, nextCount),
    });
  };

  const handleChangeSeasonRating = (season: number, value: number | string) => {
    if (value === "" || (typeof value === "string" && !value.trim())) {
      updateSeasonRatings(seasonRatings.filter((s) => s.season !== season));
      return;
    }
    const num = typeof value === "number" ? value : Number(value);
    const clamped = clampSeasonRating(num);
    if (clamped === null) return;
    const exists = seasonRatings.some((s) => s.season === season);
    const next = exists
      ? seasonRatings.map((s) => (s.season === season ? { ...s, rating: clamped } : s))
      : [...seasonRatings, { season, rating: clamped }];
    updateSeasonRatings(next);
  };

  const handleRemoveSeason = (season: number) => {
    const hasRating = seasonRatings.some((s) => s.season === season);
    if (hasRating) {
      updateSeasonRatings(seasonRatings.filter((s) => s.season !== season));
      return;
    }
    if (season === seasonSlotCount && seasonSlotCount > 0) {
      const nextCount = seasonSlotCount - 1;
      setExtraSeasonSlots(nextCount);
      onChangeEditor({
        ...editor,
        totalSeasons: nextCount > 0 ? nextCount : undefined,
      });
    }
  };

  const handleStatusChange = (nextStatus: MediaStatus | "dropped") => {
    onChangeEditor(applyMediaStatusChange(editor, nextStatus, seasonAvg, savedItem ?? null));
  };

  const handleRatingChange = (value: number | undefined) => {
    onChangeEditor({ ...editor, rating: value });
  };

  const handleUseSeasonAverage = () => {
    if (seasonAvg === undefined) return;
    onChangeEditor({ ...editor, rating: seasonAvg });
  };

  const triggerImmediateLookup = async (forcedQuery?: string) => {
    const q = (forcedQuery ?? editor.title).trim();
    if (q.length < 2) return;
    const requestId = ++searchRequestIdRef.current;
    setSearchingMeta(true);
    try {
      const res = await searchMediaCatalog(editor.type, q);
      if (requestId === searchRequestIdRef.current) {
        setSuggestions(res);
        setSearchHasQueried(true);
      }
    } catch {
      if (requestId === searchRequestIdRef.current) {
        setSuggestions([]);
        setSearchHasQueried(true);
      }
    } finally {
      if (requestId === searchRequestIdRef.current) setSearchingMeta(false);
    }
  };

  useEffect(() => {
    const currentKey = `${editor.type}\0${editor.title.trim()}`;
    if (suppressedLookupKeyRef.current === currentKey) {
      return;
    }
    suppressedLookupKeyRef.current = null;
    const q = editor.title.trim();
    if (q.length < 2) {
      searchRequestIdRef.current += 1;
      setSuggestions([]);
      setSearchingMeta(false);
      setSearchHasQueried(false);
      return;
    }
    const controller = new AbortController();
    const requestId = ++searchRequestIdRef.current;
    const timer = window.setTimeout(() => {
      setSearchingMeta(true);
      void searchMediaCatalog(editor.type, q, controller.signal)
        .then((res) => {
          if (!controller.signal.aborted && requestId === searchRequestIdRef.current) {
            setSuggestions(res);
            setSearchHasQueried(true);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted && requestId === searchRequestIdRef.current) setSearchingMeta(false);
        });
    }, 380);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      if (requestId === searchRequestIdRef.current) searchRequestIdRef.current += 1;
    };
  }, [editor.type, editor.title]);

  const applyCandidate = (cand: MediaSearchCandidate) => {
    const nextType = (cand.suggestedType as MediaType) || editor.type;
    const nextTitle = cand.title.slice(0, 160);
    suppressedLookupKeyRef.current = `${nextType}\0${nextTitle.trim()}`;
    searchRequestIdRef.current++;
    setSearchingMeta(false);
    const same = Boolean(cand.imdbId && cand.imdbId === editor.imdbId);
    const nextItem: MediaItem = {
      ...editor,
      type: nextType,
      title: nextTitle,
      posterUrl: cand.posterUrl || (same ? editor.posterUrl : undefined),
      year: cand.year,
      creator: cand.creator,
      progress: editor.progress?.trim() ? editor.progress : (cand.progressHint ?? ""),
      imdbId: cand.imdbId,
      imdbRating: cand.imdbRating ?? (same ? editor.imdbRating : undefined),
      imdbUpdatedAt: same ? editor.imdbUpdatedAt : undefined,
      director: same ? editor.director : undefined,
      runtimeMinutes: same ? editor.runtimeMinutes : undefined,
      totalSeasons: cand.totalSeasons ?? (same ? editor.totalSeasons : undefined),
    };
    onChangeEditor(nextItem);
    setSuggestions([]);
    setSearchHasQueried(false);
    setImdbFeedback(null);
    if (same || (!editor.imdbId && !cand.imdbId && nextType === editor.type && (nextType === "movie" || nextType === "series"))) void updateMetadata(nextItem, false);
  };

  const changeType = (type: MediaType) => {
    if (editor.type === type) return;
    onChangeEditor({
      ...editor,
      type,
      imdbId: undefined,
      imdbRating: undefined,
      imdbUpdatedAt: undefined,
      totalSeasons: undefined,
      runtimeMinutes: undefined,
      posterUrl: undefined,
      creator: undefined,
      director: undefined,
      currentSeason: undefined,
      currentEpisode: undefined,
      currentPage: undefined,
      totalPages: undefined,
      seasonRatings: undefined,
    });
  };

  const showImdbFeedback = (tone: "ok" | "error", text: string) => {
    setImdbFeedback({ tone, text });
    if (imdbFeedbackTimerRef.current !== null) {
      window.clearTimeout(imdbFeedbackTimerRef.current);
    }
    imdbFeedbackTimerRef.current = window.setTimeout(() => {
      setImdbFeedback(null);
      imdbFeedbackTimerRef.current = null;
    }, 3500);
  };

  async function updateMetadata(source: MediaItem, force: boolean) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 12000);
    setMatchingImdb(true);
    setImdbFeedback(null);
    try {
      const result = await lookupMetadata(source, { force, verify: force, signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!result) {
        if (force) showImdbFeedback("error", "Güncellenemedi");
        return;
      }
      onChangeEditor(curr => {
        if (!curr || curr.id !== source.id || curr.type !== source.type || curr.title !== source.title ||
            curr.imdbId !== source.imdbId || curr.year !== source.year) return curr;
        const next = { ...curr };
        for (const key of ["imdbId", "imdbRating", "imdbUpdatedAt", "director", "runtimeMinutes",
          "totalSeasons", "creator", "posterUrl", "year"] as const) {
          if (curr[key] === source[key]) Object.assign(next, { [key]: result.item[key] });
        }
        return next;
      });
      if (force) showImdbFeedback("ok", result.changed ? "Güncellendi" : "Bilgiler güncel");
    } catch {
      if (force && !controller.signal.aborted) showImdbFeedback("error", "Güncellenemedi");
    } finally {
      window.clearTimeout(timer);
      if (pending.current === controller) {
        setMatchingImdb(false);
        if (controller.signal.aborted && force) showImdbFeedback("error", "Güncellenemedi");
      }
    }
  }

  const handleMatchImdb = () => updateMetadata(editor, true);

  return {
    changeType,
    suggestions,
    searchingMeta,
    searchHasQueried,
    setSearchHasQueried,
    matchingImdb,
    imdbFeedback,
    seasonRatings,
    seasonSlots,
    seasonSlotCount,
    seasonAvg,
    handleAddSeason,
    handleChangeSeasonRating,
    handleRemoveSeason,
    handleStatusChange,
    handleRatingChange,
    handleUseSeasonAverage,
    triggerImmediateLookup,
    applyCandidate,
    handleMatchImdb,
  };
}

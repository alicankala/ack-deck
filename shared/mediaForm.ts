import { useEffect, useRef, useState } from "react";
import {
  averageSeasonRating,
  type MediaItem,
  type MediaStatus,
  type MediaType,
  type SeasonRating,
} from "./media";
import {
  fetchMediaDetails,
  searchMediaCatalog,
  type MediaSearchCandidate,
} from "./mediaSearch";

export type MediaEditorUpdater = MediaItem | ((prev: MediaItem | null) => MediaItem | null);

export type UseMediaFormOptions = {
  editor: MediaItem;
  initialSuppressLookup: boolean;
  onChangeEditor: (updater: MediaEditorUpdater) => void;
};

export function clampSeasonRating(value: number): number | null {
  if (!Number.isFinite(value)) return null;
  return Math.max(1, Math.min(10, Math.round(value * 10) / 10));
}

export function applyMediaStatusChange(
  editor: MediaItem,
  nextStatus: MediaStatus,
  seasonAvg: number | undefined,
  manualRatingOverride: boolean,
): MediaItem {
  const updated: MediaItem = { ...editor, status: nextStatus };
  delete updated.droppedAt;
  if (nextStatus === "completed") {
    if (editor.type === "series" && seasonAvg !== undefined && !manualRatingOverride) {
      updated.rating = seasonAvg;
    } else if (updated.rating === undefined) {
      updated.rating = seasonAvg ?? 8;
    }
  } else if (nextStatus === "planned") {
    delete updated.rating;
    delete updated.completedDate;
    delete updated.seasonRatings;
  } else if (nextStatus === "in_progress") {
    delete updated.rating;
    delete updated.completedDate;
  }
  return updated;
}

export function useMediaForm({
  editor,
  initialSuppressLookup,
  onChangeEditor,
}: UseMediaFormOptions) {
  const [suggestions, setSuggestions] = useState<MediaSearchCandidate[]>([]);
  const [searchingMeta, setSearchingMeta] = useState(false);
  const [searchHasQueried, setSearchHasQueried] = useState(false);
  const searchRequestIdRef = useRef(0);
  const [manualRatingOverride, setManualRatingOverride] = useState<boolean>(() => {
    const avg = averageSeasonRating(editor.seasonRatings);
    return editor.rating !== undefined && avg !== undefined && Math.abs(editor.rating - avg) >= 0.01;
  });
  const suppressedLookupKeyRef = useRef<string | null>(
    initialSuppressLookup ? `${editor.type}\0${editor.title.trim()}` : null,
  );

  const [extraSeasonSlots, setExtraSeasonSlots] = useState(0);
  const fetchedSeasonsForRef = useRef<string | null>(null);
  const [matchingImdb, setMatchingImdb] = useState(false);
  const [imdbFeedback, setImdbFeedback] = useState<{ tone: "ok" | "muted" | "error"; text: string } | null>(null);
  const imdbFeedbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setExtraSeasonSlots(0);
    fetchedSeasonsForRef.current = null;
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

  // Silently backfill missing metadata (totalSeasons, runtimeMinutes, director, imdbRating) for existing movie/series with imdbId
  useEffect(() => {
    if ((editor.type !== "series" && editor.type !== "movie") || !editor.imdbId) return;
    const missingSeasons = editor.type === "series" && editor.totalSeasons === undefined;
    const missingRuntime = editor.type === "movie" && editor.runtimeMinutes === undefined;
    const missingDirector = !editor.director?.trim();
    if (!missingSeasons && !missingRuntime && !missingDirector) return;
    const key = `${editor.id}:${editor.type}:${editor.imdbId}`;
    if (fetchedSeasonsForRef.current === key) return;
    fetchedSeasonsForRef.current = key;
    const controller = new AbortController();
    void fetchMediaDetails(editor.imdbId, { type: editor.type, signal: controller.signal }).then((details) => {
      if (controller.signal.aborted) return;
      const hasUpdate =
        (missingSeasons && details.totalSeasons !== undefined) ||
        (missingRuntime && details.runtimeMinutes !== undefined) ||
        (missingDirector && Boolean(details.director)) ||
        (editor.imdbRating === undefined && details.rating !== undefined);
      if (hasUpdate) {
        onChangeEditor((curr) => {
          if (!curr || curr.id !== editor.id) return curr;
          return {
            ...curr,
            ...(curr.type === "series" && details.totalSeasons !== undefined && curr.totalSeasons === undefined
              ? { totalSeasons: details.totalSeasons }
              : {}),
            ...(curr.type === "movie" && details.runtimeMinutes !== undefined && curr.runtimeMinutes === undefined
              ? { runtimeMinutes: details.runtimeMinutes }
              : {}),
            ...(details.director && !curr.director?.trim() ? { director: details.director } : {}),
            ...(details.rating !== undefined && curr.imdbRating === undefined
              ? { imdbRating: details.rating, imdbUpdatedAt: Date.now() }
              : {}),
          };
        });
      }
    });
    return () => controller.abort();
  }, [editor.id, editor.type, editor.imdbId, editor.totalSeasons, editor.runtimeMinutes, editor.director]);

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
  const isFollowingSeasonAvg =
    editor.type === "series" &&
    editor.status === "completed" &&
    seasonAvg !== undefined &&
    !manualRatingOverride &&
    editor.rating !== undefined &&
    Math.abs(editor.rating - seasonAvg) < 0.01;

  const updateSeasonRatings = (nextSeasons: SeasonRating[], nextTotalSeasons?: number) => {
    const sorted = [...nextSeasons].sort((a, b) => a.season - b.season);
    const nextAvg = averageSeasonRating(sorted);
    const updated: MediaItem = {
      ...editor,
      seasonRatings: sorted.length > 0 ? sorted : undefined,
      ...(nextTotalSeasons !== undefined ? { totalSeasons: nextTotalSeasons > 0 ? nextTotalSeasons : undefined } : {}),
    };
    if (editor.status === "completed" && !manualRatingOverride && nextAvg !== undefined) {
      updated.rating = nextAvg;
    }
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

  const handleStatusChange = (nextStatus: MediaStatus) => {
    onChangeEditor(applyMediaStatusChange(editor, nextStatus, seasonAvg, manualRatingOverride));
  };

  const handleRatingChange = (value: number) => {
    if (seasonAvg !== undefined && Math.abs(value - seasonAvg) >= 0.01) {
      setManualRatingOverride(true);
    }
    onChangeEditor({ ...editor, rating: value });
  };

  const handleUseSeasonAverage = () => {
    if (seasonAvg === undefined) return;
    setManualRatingOverride(false);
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
    const nextItem: MediaItem = {
      ...editor,
      type: nextType,
      title: nextTitle,
      posterUrl: cand.posterUrl || editor.posterUrl || "",
      year: cand.year || editor.year || "",
      creator: cand.creator || editor.creator || "",
      progress: editor.progress?.trim() ? editor.progress : (cand.progressHint ?? ""),
      imdbId: cand.imdbId || editor.imdbId,
      imdbRating: cand.imdbRating || editor.imdbRating,
      ...(nextType === "series" && cand.totalSeasons ? { totalSeasons: cand.totalSeasons } : {}),
    };
    onChangeEditor(nextItem);
    setSuggestions([]);
    setSearchHasQueried(false);

    const needDetails =
      (nextType === "movie" || nextType === "series") &&
      Boolean(nextItem.imdbId) &&
      (!nextItem.imdbRating ||
        !nextItem.director ||
        (nextType === "series" && !nextItem.totalSeasons) ||
        (nextType === "movie" && !nextItem.runtimeMinutes));
    if (nextItem.imdbId && needDetails) {
      void fetchMediaDetails(nextItem.imdbId, { type: nextType }).then((details) => {
        if (
          details.rating !== undefined ||
          details.totalSeasons !== undefined ||
          details.director !== undefined ||
          details.runtimeMinutes !== undefined
        ) {
          onChangeEditor((curr) =>
            curr && curr.id === nextItem.id
              ? {
                  ...curr,
                  ...(details.rating !== undefined ? { imdbRating: details.rating, imdbUpdatedAt: Date.now() } : {}),
                  ...(nextType === "series" && details.totalSeasons !== undefined
                    ? { totalSeasons: details.totalSeasons }
                    : {}),
                  ...(nextType === "movie" && details.runtimeMinutes !== undefined
                    ? { runtimeMinutes: details.runtimeMinutes }
                    : {}),
                  ...(details.director ? { director: details.director } : {}),
                }
              : curr,
          );
        }
      });
    }
  };

  const showImdbFeedback = (tone: "ok" | "muted" | "error", text: string) => {
    setImdbFeedback({ tone, text });
    if (imdbFeedbackTimerRef.current !== null) {
      window.clearTimeout(imdbFeedbackTimerRef.current);
    }
    imdbFeedbackTimerRef.current = window.setTimeout(() => {
      setImdbFeedback(null);
      imdbFeedbackTimerRef.current = null;
    }, 3500);
  };

  const handleMatchImdb = async () => {
    if (matchingImdb || !editor.title.trim()) return;
    const editorId = editor.id;
    const editorType = editor.type;
    const initialImdbId = editor.imdbId?.trim() || undefined;
    setMatchingImdb(true);
    setImdbFeedback(null);
    try {
      let matched: MediaSearchCandidate | undefined;
      let targetImdbId = initialImdbId;
      if (!targetImdbId) {
        const results = await searchMediaCatalog(editorType, editor.title);
        matched = results.find((c) => c.imdbId);
        targetImdbId = matched?.imdbId;
      }
      if (!targetImdbId) {
        showImdbFeedback("error", "IMDb eşleşmesi bulunamadı");
        return;
      }
      const details = await fetchMediaDetails(targetImdbId, { type: editorType, force: true });
      let changed = false;
      onChangeEditor((curr) => {
        if (!curr || curr.id !== editorId) return curr;
        const nextImdbRating = details.rating ?? curr.imdbRating;
        const nextTotalSeasons =
          curr.type === "series" && details.totalSeasons !== undefined
            ? details.totalSeasons
            : curr.totalSeasons;
        const nextRuntime =
          curr.type === "movie" && details.runtimeMinutes !== undefined
            ? details.runtimeMinutes
            : curr.runtimeMinutes;
        const nextDirector = details.director || curr.director;
        const nextPoster = curr.posterUrl || matched?.posterUrl;
        const nextYear = curr.year || matched?.year;
        const nextCreator = curr.creator || matched?.creator;
        changed =
          targetImdbId !== curr.imdbId ||
          nextImdbRating !== curr.imdbRating ||
          nextTotalSeasons !== curr.totalSeasons ||
          nextRuntime !== curr.runtimeMinutes ||
          nextDirector !== curr.director ||
          nextPoster !== curr.posterUrl ||
          nextYear !== curr.year ||
          nextCreator !== curr.creator;
        return {
          ...curr,
          imdbId: targetImdbId,
          ...(nextImdbRating !== undefined ? { imdbRating: nextImdbRating, imdbUpdatedAt: Date.now() } : {}),
          ...(nextTotalSeasons !== undefined ? { totalSeasons: nextTotalSeasons } : {}),
          ...(nextRuntime !== undefined ? { runtimeMinutes: nextRuntime } : {}),
          ...(nextDirector ? { director: nextDirector } : {}),
          ...(nextPoster ? { posterUrl: nextPoster } : {}),
          ...(nextYear ? { year: nextYear } : {}),
          ...(nextCreator ? { creator: nextCreator } : {}),
        };
      });
      const hasAnyDetails =
        details.rating !== undefined ||
        details.totalSeasons !== undefined ||
        details.director !== undefined ||
        details.runtimeMinutes !== undefined;
      if (changed) {
        showImdbFeedback("ok", "Bilgiler güncellendi");
      } else if (hasAnyDetails) {
        showImdbFeedback("muted", "Bilgiler zaten güncel");
      } else {
        showImdbFeedback("error", "Yeni bilgi alınamadı");
      }
    } catch {
      showImdbFeedback("error", "Güncelleme başarısız");
    } finally {
      setMatchingImdb(false);
    }
  };

  return {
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
    isFollowingSeasonAvg,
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

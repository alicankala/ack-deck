import { useEffect, useRef, useState } from "react";
import {
  averageSeasonRating,
  type MediaItem,
  type MediaStatus,
  type MediaType,
  type SeasonRating,
} from "./media";
import {
  fetchMediaRating,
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

  const seasonRatings = editor.seasonRatings ?? [];
  const seasonAvg = editor.type === "series" ? averageSeasonRating(seasonRatings) : undefined;
  const isFollowingSeasonAvg =
    editor.type === "series" &&
    editor.status === "completed" &&
    seasonAvg !== undefined &&
    !manualRatingOverride &&
    editor.rating !== undefined &&
    Math.abs(editor.rating - seasonAvg) < 0.01;

  const updateSeasonRatings = (nextSeasons: SeasonRating[]) => {
    const nextAvg = averageSeasonRating(nextSeasons);
    const updated: MediaItem = {
      ...editor,
      seasonRatings: nextSeasons.length > 0 ? nextSeasons : undefined,
    };
    if (editor.status === "completed" && !manualRatingOverride && nextAvg !== undefined) {
      updated.rating = nextAvg;
    }
    onChangeEditor(updated);
  };

  const handleAddSeason = () => {
    const nextSeasonNum = seasonRatings.reduce((max, s) => Math.max(max, s.season), 0) + 1;
    if (nextSeasonNum > 100) return;
    updateSeasonRatings([...seasonRatings, { season: nextSeasonNum, rating: 8 }]);
  };

  const handleChangeSeasonRating = (season: number, value: number) => {
    const clamped = clampSeasonRating(value);
    if (clamped === null) return;
    updateSeasonRatings(
      seasonRatings.map((s) => (s.season === season ? { ...s, rating: clamped } : s)),
    );
  };

  const handleRemoveSeason = (season: number) => {
    updateSeasonRatings(seasonRatings.filter((s) => s.season !== season));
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
    };
    onChangeEditor(nextItem);
    setSuggestions([]);
    setSearchHasQueried(false);

    if ((nextType === "movie" || nextType === "series") && nextItem.imdbId && !nextItem.imdbRating) {
      void fetchMediaRating(nextItem.imdbId).then((rating) => {
        if (typeof rating === "number" && rating > 0) {
          onChangeEditor((curr) =>
            curr && curr.id === nextItem.id
              ? { ...curr, imdbRating: rating, imdbUpdatedAt: Date.now() }
              : curr,
          );
        }
      });
    }
  };

  const handleMatchImdb = async () => {
    if (!editor.title.trim()) return;
    const results = await searchMediaCatalog(editor.type, editor.title);
    const matched = results.find((c) => c.imdbId);
    if (matched?.imdbId) {
      const r = await fetchMediaRating(matched.imdbId);
      onChangeEditor({
        ...editor,
        imdbId: matched.imdbId,
        imdbRating: r,
        posterUrl: editor.posterUrl || matched.posterUrl,
        year: editor.year || matched.year,
        creator: editor.creator || matched.creator,
      });
    }
  };

  return {
    suggestions,
    searchingMeta,
    searchHasQueried,
    setSearchHasQueried,
    seasonRatings,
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

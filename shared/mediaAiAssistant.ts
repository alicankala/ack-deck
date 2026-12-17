import { exactCandidate } from "./mediaIdentity";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  lastMediaRating,
  resumeMedia,
  MEDIA_TYPE_LABELS,
  newMediaItem,
  type MediaItem,
  type MediaType,
} from "./media";
import { fetchMediaDetails, searchMediaCatalog } from "./mediaSearch";

export type MediaAiMode = "recommend" | "pick";
export type MediaAiTypeFilter = MediaType;

export const MEDIA_AI_TYPES: readonly MediaType[] = ["movie", "series", "book", "game"];

export type MediaRecItem = {
  title: string;
  type: MediaType;
  year?: string;
  creator?: string;
  reason: string;
  added?: boolean;
  posterUrl?: string;
};

const CURATED_FALLBACK_POOL: Record<MediaType, MediaRecItem[]> = {
  movie: [
    {
      title: "Arrival",
      type: "movie",
      year: "2016",
      creator: "Denis Villeneuve",
      reason: "Zihin açıcı kurgusu ve duygusal derinliğiyle güçlü bir bilimkurgu.",
    },
    {
      title: "Whiplash",
      type: "movie",
      year: "2014",
      creator: "Damien Chazelle",
      reason: "Tutku ve gerilimi bir an bile düşürmeyen yüksek tempolu bir yapım.",
    },
    {
      title: "Nightcrawler",
      type: "movie",
      year: "2014",
      creator: "Dan Gilroy",
      reason: "Karanlık atmosferi ve sürükleyici karakter çalışmasıyla akılda kalıcı bir gerilim.",
    },
  ],
  series: [
    {
      title: "Severance",
      type: "series",
      year: "2022",
      creator: "Dan Erickson",
      reason: "Gizemli kurgusu ve gerilimli temposuyla merakı sürekli diri tutan bir dizi.",
    },
    {
      title: "Chernobyl",
      type: "series",
      year: "2019",
      creator: "Craig Mazin",
      reason: "Gerçekçiliği ve atmosferiyle tek solukta biten 5 bölümlük bir mini dizi.",
    },
    {
      title: "Dark Matter",
      type: "series",
      year: "2024",
      creator: "Blake Crouch",
      reason: "Paralel evren kurgusu ve hızlı akışıyla tempolu bir bilimkurgu gerilimi.",
    },
  ],
  book: [
    {
      title: "Dune",
      type: "book",
      year: "1965",
      creator: "Frank Herbert",
      reason: "Politika, ekoloji ve felsefeyi birleştiren güçlü bir bilimkurgu klasiği.",
    },
    {
      title: "Cesur Yeni Dünya",
      type: "book",
      year: "1932",
      creator: "Aldous Huxley",
      reason: "Toplumsal düzen ve bireysel özgürlük üzerine keskin bir distopya.",
    },
    {
      title: "Körlük",
      type: "book",
      year: "1995",
      creator: "José Saramago",
      reason: "İnsan doğasını kriz anında çarpıcı biçimde inceleyen sürükleyici bir roman.",
    },
  ],
  game: [
    {
      title: "Hades",
      type: "game",
      year: "2020",
      creator: "Supergiant Games",
      reason: "Akıcı oynanışı, karakter yazımı ve görsel tarzıyla çok dengeli bir deneyim.",
    },
    {
      title: "Disco Elysium",
      type: "game",
      year: "2019",
      creator: "ZA/UM",
      reason: "Eşsiz diyalog kalitesi ve dedektiflik atmosferiyle unutulmaz bir RPG.",
    },
    {
      title: "Control",
      type: "game",
      year: "2019",
      creator: "Remedy Entertainment",
      reason: "Gizemli dünyası ve tempolu aksiyonuyla bilimkurgu-gerilim tadında bir oyun.",
    },
  ],
};

export function getCuratedMediaFallbacks(type: MediaType): MediaRecItem[] {
  return CURATED_FALLBACK_POOL[type] || CURATED_FALLBACK_POOL.movie;
}

export type PromptBuildConfig = {
  minRating?: number;
  maxFavoritesSingleType?: number;
  maxFavoritesCrossType?: number;
  maxRecentTitles?: number;
  requestedCountLabel?: string;
  includeReviewSnippet?: boolean;
};

export function normalizeTitleKey(title: string): string {
  return title.toLowerCase().trim().replace(/\s+/g, " ");
}

export function buildMediaRecommendationPrompt(
  items: MediaItem[],
  typeFilter: MediaType,
  excludeTitles: string[] = [],
  config: PromptBuildConfig = {},
): { promptText: string; existingTitleSet: Set<string>; usedCrossType: boolean } | { error: string } {
  const {
    minRating = 6,
    maxFavoritesSingleType = 8,
    maxFavoritesCrossType = 8,
    maxRecentTitles = 80,
    requestedCountLabel = "2 veya 3",
    includeReviewSnippet = true,
  } = config;

  if (!items || items.length === 0) {
    return {
      error:
        "Zevkine göre öneri çıkarabilmek için önce koleksiyonuna tamamlayıp beğendiğin (6+ puan) en az bir kayıt eklemelisin.",
    };
  }

  const completedHighRated = items
    .map((item) => ({ item, score: lastMediaRating(item) ?? 0 }))
    .filter(({ item, score }) => score >= minRating && (item.status === "completed" || (item.runs?.length ?? 0) > 1))
    .sort(
      (a, b) =>
        b.score - a.score ||
        (b.item.completedDate || "").localeCompare(a.item.completedDate || "") ||
        (b.item.updatedAt || 0) - (a.item.updatedAt || 0),
    );

  const sameTypeFavorites = completedHighRated
    .filter(({ item }) => item.type === typeFilter)
    .slice(0, maxFavoritesSingleType);

  const usedCrossType = sameTypeFavorites.length === 0;
  const sampledFavorites = usedCrossType
    ? completedHighRated.slice(0, maxFavoritesCrossType)
    : sameTypeFavorites;

  if (sampledFavorites.length === 0) {
    return {
      error: `Zevkine göre öneri çıkarabilmek için tamamladığın ve ${minRating}+ puan verdiğin en az bir kayıt olmalı.`,
    };
  }

  const favoritesSummary = sampledFavorites
    .map(({ item, score }) => {
      const reviewPart =
        includeReviewSnippet && item.review ? `, Not: ${item.review.slice(0, 60)}` : "";
      const typePrefix = usedCrossType ? `${MEDIA_TYPE_LABELS[item.type]}: ` : "";
      return `${typePrefix}"${item.title}" (Puan: ${score}/10${reviewPart})`;
    })
    .join("; ");

  const existingTitleSet = new Set<string>();
  for (const item of items) {
    const key = normalizeTitleKey(item.title);
    if (key) existingTitleSet.add(key);
  }
  for (const title of excludeTitles) {
    const key = normalizeTitleKey(title);
    if (key) existingTitleSet.add(key);
  }

  const sameTypeRecent = items
    .filter((i) => i.type === typeFilter)
    .slice(0, maxRecentTitles)
    .map((i) => i.title.trim())
    .filter(Boolean);
  const excludedPromptTitles = Array.from(
    new Set([
      ...sameTypeRecent,
      ...excludeTitles.map((t) => t.trim()).filter(Boolean),
    ]),
  ).slice(0, maxRecentTitles + 30);

  const typeLabel = MEDIA_TYPE_LABELS[typeFilter];
  const userInstructions = usedCrossType
    ? `Kullanıcının koleksiyonunda henüz yüksek puanlı ${typeLabel.toLowerCase()} kaydı yok; ancak diğer türlerde şunları çok sevmiş: ${favoritesSummary}. Bu atmosfer ve tema zevkine uyacak ${typeLabel.toLowerCase()} öner.`
    : `Kullanıcının geçmişte yüksek puan verdiği ${typeLabel.toLowerCase()} kayıtları şunlardır: ${favoritesSummary}.`;

  const promptText = `${userInstructions}

Kullanıcının zaten listesinde olan veya az önce önerilmiş şu eserleri KESİNLİKLE önerme:
${excludedPromptTitles.join(", ") || "Yok"}

Kullanıcıya ${typeLabel} türünde tam ${requestedCountLabel} adet kaliteli yeni öneri hazırla.
Sadece sürekli aynı en klişe 3-5 yapıma takılma; güçlü bilinen işlerle gözden kaçabilecek kaliteli yapımları dengeli seç.
Yanıtını YALNIZCA geçerli bir JSON dizisi formatında ver (markdown veya kod bloğu olmadan saf JSON dizisi):
[
  {
    "title": "Eser Adı",
    "type": "${typeFilter}",
    "year": "2020",
    "creator": "Yönetmen / Yazar / Stüdyo",
    "reason": "Kullanıcının sevdiği eserlerle bağ kurarak neden hoşuna gideceğini anlatan 1-2 cümlelik samimi Türkçe açıklama."
  }
]`;

  return { promptText, existingTitleSet, usedCrossType };
}

export function parseMediaRecommendations(
  rawText: string,
  existingTitleSet: Set<string>,
  typeFilter: MediaType,
  maxFallbackCount: number,
): MediaRecItem[] {
  const cleaned = rawText.replace(/```json/gi, "").replace(/```/g, "").trim();
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start === -1 || end <= start) {
    throw new Error("JSON dizisi çözümlenemedi.");
  }
  const parsed = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error("JSON dizisi bekleniyordu.");
  }

  const seenInBatch = new Set<string>();
  const nonDuplicates: MediaRecItem[] = [];

  for (const raw of parsed) {
    if (!raw || typeof raw !== "object") continue;
    const rec = raw as Partial<MediaRecItem>;
    const title = typeof rec.title === "string" ? rec.title.trim() : "";
    if (!title) continue;
    const key = normalizeTitleKey(title);
    if (existingTitleSet.has(key) || seenInBatch.has(key)) continue;
    seenInBatch.add(key);

    nonDuplicates.push({
      title,
      type: typeFilter,
      year: typeof rec.year === "string" || typeof rec.year === "number" ? String(rec.year).trim() || undefined : undefined,
      creator: typeof rec.creator === "string" ? rec.creator.trim() || undefined : undefined,
      reason:
        typeof rec.reason === "string" && rec.reason.trim()
          ? rec.reason.trim()
          : "Beğendiğin yapımların havasına yakın olduğu için seçildi.",
    });
  }

  if (nonDuplicates.length > 0) {
    return nonDuplicates;
  }

  return getCuratedMediaFallbacks(typeFilter)
    .filter((r) => !existingTitleSet.has(normalizeTitleKey(r.title)))
    .slice(0, maxFallbackCount);
}

export async function buildMediaItemFromRec(
  rec: MediaRecItem,
  options: { fetchImdbRating?: boolean } = {},
): Promise<MediaItem> {
  const shouldFetchDetails = options.fetchImdbRating ?? true;
  const newItem: MediaItem = {
    ...newMediaItem(rec.type),
    title: rec.title,
    status: "planned",
    year: rec.year,
    creator: rec.creator,
  };

  try {
    const candidates = await searchMediaCatalog(rec.type, rec.title);
    const match =
      rec.type === "movie" || rec.type === "series"
        ? exactCandidate(newItem, candidates)
        : candidates[0];
    if (match) {
      if (match.posterUrl) newItem.posterUrl = match.posterUrl;
      if (!newItem.year && match.year) newItem.year = match.year;
      if (!newItem.creator && match.creator) newItem.creator = match.creator;
      if (match.totalSeasons) newItem.totalSeasons = match.totalSeasons;
      if (match.imdbId) newItem.imdbId = match.imdbId;
      if (typeof match.imdbRating === "number" && match.imdbRating > 0) {
        newItem.imdbRating = match.imdbRating;
        newItem.imdbUpdatedAt = Date.now();
      }
      if (shouldFetchDetails && match.imdbId) {
        const details = await fetchMediaDetails(match.imdbId, { type: rec.type });
        if (typeof details.rating === "number" && details.rating > 0) {
          newItem.imdbRating = details.rating;
          newItem.imdbUpdatedAt = Date.now();
        }
        if (details.director) newItem.director = details.director;
        if (details.runtimeMinutes && rec.type === "movie") {
          newItem.runtimeMinutes = details.runtimeMinutes;
        }
        if (details.totalSeasons && rec.type === "series") {
          newItem.totalSeasons = details.totalSeasons;
        }
      }
    }
  } catch {
    // Catalog enrichment is best-effort
  }

  return newItem;
}

export type UseMediaAiAssistantOptions = {
  items: MediaItem[];
  onAddItem: (item: MediaItem) => void | Promise<void>;
  onUpdateItem: (item: MediaItem) => void | Promise<void>;
  requestRecommendations: (promptText: string) => Promise<string>;
  promptConfig?: PromptBuildConfig;
  maxFallbackCount?: number;
  fetchImdbRatingOnAdd?: boolean;
  startFeedbackMessage?: string;
  getFallbackErrorMessage: () => string;
  onNotice?: (msg: string) => void;
  onError?: (msg: string) => void;
};

export function useMediaAiAssistant({
  items,
  onAddItem,
  onUpdateItem,
  requestRecommendations,
  promptConfig,
  maxFallbackCount = 3,
  fetchImdbRatingOnAdd = true,
  startFeedbackMessage = "Devam Ediyor durumuna alındı.",
  getFallbackErrorMessage,
  onNotice,
  onError,
}: UseMediaAiAssistantOptions) {
  const [activeMode, setActiveMode] = useState<MediaAiMode>("recommend");
  const [typeFilter, setTypeFilter] = useState<MediaType>("movie");
  const [pickedItem, setPickedItem] = useState<MediaItem | null>(null);
  const [pickedFeedback, setPickedFeedback] = useState<string | null>(null);
  const [startedItemId, setStartedItemId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [recs, setRecs] = useState<MediaRecItem[]>([]);
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [seenTitlesByType, setSeenTitlesByType] = useState<Record<MediaType, string[]>>({
    movie: [],
    series: [],
    book: [],
    game: [],
  });
  const requestSeqRef = useRef(0);

  const plannedCounts = useMemo<Record<MediaType, number>>(() => {
    const counts: Record<MediaType, number> = { movie: 0, series: 0, book: 0, game: 0 };
    for (const item of items) {
      if (item.status === "planned") counts[item.type] += 1;
    }
    return counts;
  }, [items]);

  const plannedItems = useMemo(
    () => items.filter((i) => i.status === "planned" && i.type === typeFilter),
    [items, typeFilter],
  );

  function handlePickNext() {
    const pool = pickedItem
      ? plannedItems.filter((i) => i.id !== pickedItem.id)
      : plannedItems;
    const candidates = pool.length > 0 ? pool : plannedItems;
    if (candidates.length === 0) {
      setPickedItem(null);
      setStartedItemId(null);
      return;
    }
    const randomChoice = candidates[Math.floor(Math.random() * candidates.length)];
    setPickedItem(randomChoice);
    setPickedFeedback(null);
    setStartedItemId(null);
  }

  useEffect(() => {
    if (activeMode !== "pick") return;
    if (!pickedItem && plannedItems.length > 0) {
      handlePickNext();
      return;
    }
    if (
      pickedItem &&
      startedItemId !== pickedItem.id &&
      !plannedItems.some((i) => i.id === pickedItem.id)
    ) {
      handlePickNext();
    }
  }, [activeMode, typeFilter, plannedItems, pickedItem, startedItemId]);

  function selectMode(mode: MediaAiMode) {
    setActiveMode(mode);
    setErrorMessage(null);
  }

  function selectTypeFilter(nextType: MediaType) {
    if (nextType === typeFilter) return;
    requestSeqRef.current += 1;
    setLoading(false);
    setTypeFilter(nextType);
    setPickedItem(null);
    setPickedFeedback(null);
    setStartedItemId(null);
    setRecs([]);
    setErrorMessage(null);
  }

  async function handleStartItem(item: MediaItem) {
    if (startedItemId === item.id) return;
    try {
      await onUpdateItem({
        ...resumeMedia(item),
        progress: item.progress || "Başlandı",
        updatedAt: Date.now(),
      });
      setStartedItemId(item.id);
      setPickedFeedback(startFeedbackMessage);
      onNotice?.("Kayıt 'Devam Ediyor' durumuna alındı.");
    } catch {
      onError?.("Durum güncellenemedi.");
    }
  }

  async function handleGetRecommendations() {
    const seq = ++requestSeqRef.current;
    const targetType = typeFilter;
    setLoading(true);
    setErrorMessage(null);
    setRecs([]);

    const previouslySeen = seenTitlesByType[targetType] ?? [];
    const built = buildMediaRecommendationPrompt(items, targetType, previouslySeen, promptConfig);
    if ("error" in built) {
      if (requestSeqRef.current === seq) {
        setLoading(false);
        setErrorMessage(built.error);
      }
      return;
    }

    const rememberTitles = (list: MediaRecItem[]) => {
      if (list.length === 0) return;
      setSeenTitlesByType((prev) => ({
        ...prev,
        [targetType]: Array.from(new Set([...(prev[targetType] ?? []), ...list.map((r) => r.title)])),
      }));
    };

    try {
      const rawText = await requestRecommendations(built.promptText);
      if (requestSeqRef.current !== seq) return;
      const parsed = parseMediaRecommendations(
        rawText,
        built.existingTitleSet,
        targetType,
        maxFallbackCount,
      );
      setRecs(parsed);
      rememberTitles(parsed);
    } catch {
      if (requestSeqRef.current !== seq) return;
      setErrorMessage(getFallbackErrorMessage());
      const fallbacks = getCuratedMediaFallbacks(targetType)
        .filter((r) => !built.existingTitleSet.has(normalizeTitleKey(r.title)))
        .slice(0, maxFallbackCount);
      setRecs(fallbacks);
      rememberTitles(fallbacks);
    } finally {
      if (requestSeqRef.current === seq) {
        setLoading(false);
      }
    }
  }

  function recKey(rec: Pick<MediaRecItem, "type" | "title">): string {
    return `${rec.type}::${normalizeTitleKey(rec.title)}`;
  }

  async function handleAddRecToBacklog(rec: MediaRecItem) {
    const key = recKey(rec);
    if (rec.added || addingKey !== null) return;
    setAddingKey(key);
    try {
      const newItem = await buildMediaItemFromRec(rec, { fetchImdbRating: fetchImdbRatingOnAdd });
      await onAddItem(newItem);
      setRecs((prev) => prev.map((r) => (recKey(r) === key ? { ...r, added: true } : r)));
      onNotice?.(`"${rec.title}" listene eklendi.`);
    } catch {
      onError?.("Kayıt listeye eklenemedi.");
    } finally {
      setAddingKey((cur) => (cur === key ? null : cur));
    }
  }

  const pickedPosition = pickedItem
    ? Math.max(1, plannedItems.findIndex((i) => i.id === pickedItem.id) + 1)
    : 0;
  const hasAnotherPlanned = pickedItem
    ? plannedItems.some((i) => i.id !== pickedItem.id)
    : plannedItems.length > 0;

  return {
    activeMode,
    selectMode,
    typeFilter,
    selectTypeFilter,
    plannedCounts,
    plannedItems,
    pickedItem,
    pickedPosition,
    hasAnotherPlanned,
    pickedFeedback,
    startedItemId,
    loading,
    recs,
    addingKey,
    recKey,
    errorMessage,
    handlePickNext,
    handleStartItem,
    handleGetRecommendations,
    handleAddRecToBacklog,
  };
}

import { exactCandidate } from "./mediaIdentity";
import { useEffect, useState } from "react";
import {
  MEDIA_TYPE_LABELS,
  newMediaItem,
  type MediaItem,
  type MediaType,
} from "./media";
import { fetchMediaRating, searchMediaCatalog } from "./mediaSearch";

export type MediaAiMode = "pick" | "recommend" | "custom";
export type MediaAiTypeFilter = MediaType | "all";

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
      reason: "Zihin açıcı kurgusu, derin duygusal teması ve bilim kurgu estetiğiyle kaçırılmayacak bir yapıt.",
    },
    {
      title: "Whiplash",
      type: "movie",
      year: "2014",
      creator: "Damien Chazelle",
      reason: "Tutku, hırs ve mükemmeliyetçilik üzerine soluksuz izlenen bir tempo şaheseri.",
    },
  ],
  series: [
    {
      title: "Severance",
      type: "series",
      year: "2022",
      creator: "Dan Erickson",
      reason: "İş ve özel hayat ayrımını fütüristik ve gizem dolu bir gerilimle işleyen sürükleyici bir dizi.",
    },
    {
      title: "Chernobyl",
      type: "series",
      year: "2019",
      creator: "Craig Mazin",
      reason: "Gerçekçiliği ve atmosferik gerilimiyle nefes kesen 5 bölümlük bir mini dizi.",
    },
  ],
  book: [
    {
      title: "Dune",
      type: "book",
      year: "1965",
      creator: "Frank Herbert",
      reason: "Politika, ekoloji ve felsefeyi birleştiren eşsiz bir bilimkurgu klasiği.",
    },
    {
      title: "Cesur Yeni Dünya",
      type: "book",
      year: "1932",
      creator: "Aldous Huxley",
      reason: "Toplumsal düzen, özgürlük ve insan psikolojisi üzerine kaleme alınmış başyapıt distopya.",
    },
  ],
  game: [
    {
      title: "Hades",
      type: "game",
      year: "2020",
      creator: "Supergiant Games",
      reason: "Kusursuz oynanış mekanikleri, zengin mitolojik hikaye anlatımı ve görsel tarzıyla olağanüstü bir deneyim.",
    },
    {
      title: "Disco Elysium",
      type: "game",
      year: "2019",
      creator: "ZA/UM",
      reason: "Eşi benzeri olmayan derinlikte diyalogları ve edebi kalitesiyle unutulmaz bir RPG.",
    },
  ],
};

export function getCuratedMediaFallbacks(type: MediaAiTypeFilter): MediaRecItem[] {
  if (type === "all") {
    return [
      CURATED_FALLBACK_POOL.movie[0],
      CURATED_FALLBACK_POOL.series[0],
      CURATED_FALLBACK_POOL.book[0],
      CURATED_FALLBACK_POOL.game[0],
    ];
  }
  return CURATED_FALLBACK_POOL[type] || CURATED_FALLBACK_POOL.movie;
}

export type PromptBuildConfig = {
  minRating?: number;
  maxFavoritesSingleType?: number;
  maxFavoritesPerTypeAll?: number;
  maxRecentTitles?: number;
  requestedCountLabel?: string;
  includeReviewSnippet?: boolean;
  sanitizeCustomPrompt?: (raw: string) => string;
};

export function buildMediaRecommendationPrompt(
  items: MediaItem[],
  typeFilter: MediaAiTypeFilter,
  customPrompt?: string,
  config: PromptBuildConfig = {},
): { promptText: string; existingTitleSet: Set<string> } | { error: string } {
  const {
    minRating = 6,
    maxFavoritesSingleType = 8,
    maxFavoritesPerTypeAll = 3,
    maxRecentTitles = 80,
    requestedCountLabel = "2 veya 3",
    includeReviewSnippet = true,
    sanitizeCustomPrompt = (s: string) => s,
  } = config;

  if (!items || items.length === 0) {
    return {
      error:
        "Koleksiyon verisi okunamadı veya henüz hiç kayıt eklenmedi. Zevkini analiz edebilmem için önce koleksiyonuna eserler eklemelisin.",
    };
  }

  const completedHighRated = items
    .filter((i) => i.status === "completed" && (i.rating ?? 0) >= minRating)
    .sort(
      (a, b) =>
        (b.completedDate || "").localeCompare(a.completedDate || "") ||
        (b.updatedAt || 0) - (a.updatedAt || 0),
    );

  const sampledFavorites: MediaItem[] = [];
  if (typeFilter !== "all") {
    sampledFavorites.push(
      ...completedHighRated.filter((i) => i.type === typeFilter).slice(0, maxFavoritesSingleType),
    );
  } else {
    const types: MediaType[] = ["movie", "series", "book", "game"];
    for (const t of types) {
      sampledFavorites.push(...completedHighRated.filter((i) => i.type === t).slice(0, maxFavoritesPerTypeAll));
    }
  }

  if (!customPrompt && sampledFavorites.length === 0) {
    return {
      error:
        typeFilter === "all"
          ? `Zevkine göre öneri yapabilmek için koleksiyonunda henüz yeterli veri bulunamadı. Zevkini analiz edebilmem için tamamladığın ve beğendiğin (${minRating}+ puan verdiğin) en az bir eser eklemelisin.`
          : `Zevkine göre öneri yapabilmek için koleksiyonunda ${MEDIA_TYPE_LABELS[typeFilter]} türünde henüz yeterli veri bulunamadı. Zevkini analiz edebilmem için tamamladığın ve beğendiğin (${minRating}+ puan verdiğin) en az bir ${MEDIA_TYPE_LABELS[typeFilter].toLowerCase()} eklemelisin.`,
    };
  }

  const favoritesSummary = sampledFavorites
    .map((i) => {
      const creatorPart = i.creator ? `, Sanatçı: ${i.creator}` : "";
      const reviewPart = includeReviewSnippet && i.review ? `, Not: ${i.review.slice(0, 50)}` : "";
      return `${MEDIA_TYPE_LABELS[i.type]}: "${i.title}" (Puan: ${i.rating}/10${creatorPart}${reviewPart})`;
    })
    .join("; ");

  const recentOrRelevantTitles = (
    typeFilter === "all"
      ? items.slice(0, maxRecentTitles)
      : items.filter((i) => i.type === typeFilter).slice(0, maxRecentTitles)
  )
    .map((i) => i.title.toLowerCase().trim())
    .filter(Boolean)
    .join(", ");

  const existingTitleSet = new Set(items.map((i) => i.title.toLowerCase().trim()));

  const requestedTypeLabel =
    typeFilter === "all"
      ? "film, dizi, kitap veya oyun arasından dengeli"
      : `${MEDIA_TYPE_LABELS[typeFilter]} türünde`;

  const userInstructions = customPrompt
    ? `Kullanıcının özel isteği şudur: "${sanitizeCustomPrompt(customPrompt)}".`
    : `Kullanıcının geçmişte yüksek puan verdiği bazı eserler şunlardır: ${favoritesSummary || "Henüz yüksek puanlı eser girilmemiş, genel olarak başyapıt niteliğinde sevilen eserlerden seç."}`;

  const promptText = `${userInstructions}

Kullanıcının zaten bildiği ve listesinde olan şu eserleri KESİNLİKLE önerme:
${recentOrRelevantTitles || "Yok"}

Kullanıcıya ${requestedTypeLabel} tam ${requestedCountLabel} adet nokta atışı, kaliteli yeni eser öner.
Yanıtını YALNIZCA geçerli bir JSON dizisi formatında ver (markdown veya kod bloğu olmadan saf JSON dizisi):
[
  {
    "title": "Eser Adı",
    "type": "${typeFilter === "all" ? "movie" : typeFilter}",
    "year": "2020",
    "creator": "Yönetmen / Yazar / Stüdyo",
    "reason": "Kullanıcının geçmiş zevkleriyle bağ kurarak neden seveceğini anlatan 1-2 cümlelik samimi açıklama."
  }
]`;

  return { promptText, existingTitleSet };
}

export function parseMediaRecommendations(
  rawText: string,
  existingTitleSet: Set<string>,
  typeFilter: MediaAiTypeFilter,
  maxFallbackCount: number,
): MediaRecItem[] {
  const cleaned = rawText.replace(/```json/gi, "").replace(/```/g, "").trim();
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start === -1 || end <= start) {
    throw new Error("JSON dizisi çözümlenemedi.");
  }
  const parsed = JSON.parse(cleaned.slice(start, end + 1)) as MediaRecItem[];
  const nonDuplicates = parsed.filter((r) => !existingTitleSet.has(r.title.toLowerCase().trim()));
  if (nonDuplicates.length > 0) {
    return nonDuplicates;
  }
  return getCuratedMediaFallbacks(typeFilter)
    .filter((r) => !existingTitleSet.has(r.title.toLowerCase().trim()))
    .slice(0, maxFallbackCount);
}

export async function buildMediaItemFromRec(
  rec: MediaRecItem,
  options: { fetchImdbRating?: boolean } = {},
): Promise<MediaItem> {
  const newItem: MediaItem = {
    ...newMediaItem(rec.type),
    title: rec.title,
    status: "planned",
    year: rec.year,
    creator: rec.creator,
    review: rec.reason,
  };

  try {
    const candidates = await searchMediaCatalog(rec.type, rec.title);
    const match = rec.type === "movie" || rec.type === "series" ? exactCandidate(newItem, candidates) : candidates[0];
    if (match) {
      if (match.posterUrl) newItem.posterUrl = match.posterUrl;
      if (!newItem.year && match.year) newItem.year = match.year;
      if (!newItem.creator && match.creator) newItem.creator = match.creator;
      if (options.fetchImdbRating && match.imdbId) {
        newItem.imdbId = match.imdbId;
        const r = await fetchMediaRating(match.imdbId);
        if (typeof r === "number" && r > 0) {
          newItem.imdbRating = r;
          newItem.imdbUpdatedAt = Date.now();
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
  fetchImdbRatingOnAdd = false,
  startFeedbackMessage = "🎉 'Devam Ediyor' durumuna alındı! İyi seyirler/okumalar/oyunlar!",
  getFallbackErrorMessage,
  onNotice,
  onError,
}: UseMediaAiAssistantOptions) {
  const [activeMode, setActiveMode] = useState<MediaAiMode>("pick");
  const [typeFilter, setTypeFilter] = useState<MediaAiTypeFilter>("all");
  const [pickedItem, setPickedItem] = useState<MediaItem | null>(null);
  const [pickedFeedback, setPickedFeedback] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [recs, setRecs] = useState<MediaRecItem[]>([]);
  const [customQuery, setCustomQuery] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const plannedItems = items.filter(
    (i) => i.status === "planned" && (typeFilter === "all" || i.type === typeFilter),
  );

  function handlePickNext() {
    if (plannedItems.length === 0) {
      setPickedItem(null);
      return;
    }
    const pool =
      plannedItems.length > 1 && pickedItem
        ? plannedItems.filter((i) => i.id !== pickedItem.id)
        : plannedItems;
    const randomChoice = pool[Math.floor(Math.random() * pool.length)];
    setPickedItem(randomChoice);
    setPickedFeedback(null);
  }

  useEffect(() => {
    if (activeMode === "pick" && !pickedItem && plannedItems.length > 0) {
      handlePickNext();
    }
  }, [activeMode, typeFilter, plannedItems.length]);

  function selectMode(mode: MediaAiMode) {
    setActiveMode(mode);
    setErrorMessage(null);
  }

  function selectTypeFilter(nextType: MediaAiTypeFilter) {
    setTypeFilter(nextType);
    setPickedItem(null);
    setPickedFeedback(null);
    if (activeMode === "recommend") {
      setRecs([]);
      setErrorMessage(null);
    }
  }

  async function handleStartItem(item: MediaItem) {
    try {
      await onUpdateItem({
        ...item,
        status: "in_progress",
        progress: item.progress || "Başlandı",
        updatedAt: Date.now(),
      });
      setPickedFeedback(startFeedbackMessage);
      onNotice?.("Eser 'Devam Ediyor' durumuna alındı.");
    } catch {
      onError?.("Durum güncellenemedi.");
    }
  }

  async function handleGetRecommendations(customPrompt?: string) {
    setLoading(true);
    setErrorMessage(null);
    setRecs([]);

    const built = buildMediaRecommendationPrompt(items, typeFilter, customPrompt, promptConfig);
    if ("error" in built) {
      setLoading(false);
      setErrorMessage(built.error);
      return;
    }

    try {
      const rawText = await requestRecommendations(built.promptText);
      const parsed = parseMediaRecommendations(rawText, built.existingTitleSet, typeFilter, maxFallbackCount);
      setRecs(parsed);
    } catch {
      setErrorMessage(getFallbackErrorMessage());
      const fallbacks = getCuratedMediaFallbacks(typeFilter).filter(
        (r) => !built.existingTitleSet.has(r.title.toLowerCase().trim()),
      );
      setRecs(fallbacks.slice(0, maxFallbackCount));
    } finally {
      setLoading(false);
    }
  }

  async function handleAddRecToBacklog(rec: MediaRecItem, index: number) {
    const newItem = await buildMediaItemFromRec(rec, { fetchImdbRating: fetchImdbRatingOnAdd });
    try {
      await onAddItem(newItem);
      setRecs((prev) => prev.map((r, i) => (i === index ? { ...r, added: true } : r)));
      onNotice?.(`"${rec.title}" listene eklendi.`);
    } catch {
      onError?.("Kayıt listeye eklenemedi.");
    }
  }

  return {
    activeMode,
    selectMode,
    typeFilter,
    selectTypeFilter,
    plannedItems,
    pickedItem,
    pickedFeedback,
    loading,
    recs,
    customQuery,
    setCustomQuery,
    errorMessage,
    handlePickNext,
    handleStartItem,
    handleGetRecommendations,
    handleAddRecToBacklog,
  };
}

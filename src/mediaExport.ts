import {
  MEDIA_TYPE_ICONS,
  MEDIA_TYPE_LABELS,
  effectiveMediaRating,
  formatMovieRuntime,
  localMediaDate,
  mediaStatusLabel,
  seriesDisplaySeasonCount,
  type MediaItem,
  type MediaType,
} from "../shared/media";
import { redactSecretsDeep } from "../shared/privacy";

export type MediaExportFormat = "csv" | "markdown" | "json";

export type MediaExportResult = {
  format: MediaExportFormat;
  fileName: string;
  content: string;
  mimeType: string;
  count: number;
};

const TYPE_ORDER: MediaType[] = ["movie", "series", "book", "game"];

const TYPE_SECTION_TITLES: Record<MediaType, string> = {
  movie: "Filmler",
  series: "Diziler",
  book: "Kitaplar",
  game: "Oyunlar",
};

type ExportGroupKey = "completed" | "in_progress" | "planned" | "dropped";

const GROUP_ORDER: ExportGroupKey[] = ["completed", "in_progress", "planned", "dropped"];

const GROUP_LABELS: Record<ExportGroupKey, string> = {
  completed: "Bitirildi",
  in_progress: "Devam Ediyor",
  planned: "Listemde",
  dropped: "Yarım Bıraktım",
};

function groupKeyOf(item: MediaItem): ExportGroupKey {
  if (item.droppedAt) return "dropped";
  return item.status;
}

function formatNumber(n: number | undefined, decimalSep: "." | "," = "."): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return "";
  const raw = Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
  return decimalSep === "," ? raw.replace(".", ",") : raw;
}

function formatSeasonRatings(item: MediaItem): string {
  if (!item.seasonRatings || item.seasonRatings.length === 0) return "";
  return [...item.seasonRatings]
    .sort((a, b) => a.season - b.season)
    .map((s) => `S${s.season}: ${formatNumber(s.rating)}`)
    .join(", ");
}

function formatDurationOrSize(item: MediaItem): string {
  if (item.type === "movie") return formatMovieRuntime(item.runtimeMinutes) ?? "";
  if (item.type === "series") {
    const seasons = seriesDisplaySeasonCount(item);
    return seasons ? `${seasons} sezon` : "";
  }
  if (item.type === "book" && item.totalPages) {
    return `${item.totalPages} sayfa`;
  }
  return "";
}

function formatProgress(item: MediaItem): string {
  const parts: string[] = [];
  if (item.type === "series" && (item.currentSeason || item.currentEpisode !== undefined)) {
    const s = item.currentSeason ? `S${item.currentSeason}` : "";
    const e = item.currentEpisode !== undefined ? `B${item.currentEpisode}` : "";
    const combined = [s, e].filter(Boolean).join(" ");
    if (combined) parts.push(combined);
  }
  if (item.type === "book" && item.currentPage !== undefined) {
    parts.push(item.totalPages ? `${item.currentPage}/${item.totalPages} sf` : `${item.currentPage}. sf`);
  }
  const extra = item.progress?.trim();
  if (extra && !parts.includes(extra)) parts.push(extra);
  return parts.join(" · ");
}

function formatRuns(item: MediaItem): string {
  if (!item.runs || item.runs.length === 0) return "";
  return item.runs
    .map((run) => {
      const date = run.isHistorical ? String(run.historicalYear ?? "Geçmişte")
        : run.start ? run.start + " -> " + (run.end || "...") : run.end || "Tarih yok";
      return run.rating === undefined ? date : date + " · " + formatNumber(run.rating) + "/10";
    })
    .filter(Boolean)
    .join(" | ");
}

function formatCreator(item: MediaItem): string {
  const director = item.director?.trim();
  const creator = item.creator?.trim();
  if (director && creator && director.toLowerCase() !== creator.toLowerCase()) {
    return `${director} / ${creator}`;
  }
  return director || creator || "";
}

function sortItemsForExport(items: MediaItem[]): MediaItem[] {
  return [...items].sort((a, b) => {
    const groupDiff = GROUP_ORDER.indexOf(groupKeyOf(a)) - GROUP_ORDER.indexOf(groupKeyOf(b));
    if (groupDiff !== 0) return groupDiff;
    const typeDiff = TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type);
    if (typeDiff !== 0) return typeDiff;
    const ratingA = effectiveMediaRating(a) ?? -1;
    const ratingB = effectiveMediaRating(b) ?? -1;
    if (ratingB !== ratingA) return ratingB - ratingA;
    const dateA = a.completedDate || a.droppedAt || "";
    const dateB = b.completedDate || b.droppedAt || "";
    if (dateB !== dateA) return dateB.localeCompare(dateA);
    return a.title.localeCompare(b.title, "tr-TR");
  });
}

function csvCell(value: string): string {
  if (/[;"\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function buildCsv(items: MediaItem[]): string {
  const headers = [
    "Tür",
    "Başlık",
    "Durum",
    "Puanım",
    "Sezon Puanları",
    "IMDb Puanı",
    "Yıl",
    "Yönetmen / Yaratıcı",
    "Süre / Sezon",
    "İlerleme",
    "Bitirme Tarihi",
    "Turlar",
    "Bırakma Tarihi",
    "Yorumum",
    "IMDb ID",
  ];

  // Semicolon delimiter + decimal comma match Turkish Windows Excel defaults on double-click.
  const rows = [headers.map(csvCell).join(";")];
  for (const item of items) {
    const rating = effectiveMediaRating(item);
    const cols = [
      MEDIA_TYPE_LABELS[item.type],
      item.title.trim(),
      mediaStatusLabel(item),
      formatNumber(rating, ","),
      formatSeasonRatings(item),
      formatNumber(item.imdbRating, ","),
      item.year?.trim() ?? "",
      formatCreator(item),
      formatDurationOrSize(item),
      formatProgress(item),
      item.isHistorical ? String(item.historicalYear ?? "Geçmişte") : item.completedDate?.trim() ?? "",
      formatRuns(item),
      item.droppedAt?.trim() ?? "",
      item.review?.trim() ?? "",
      item.imdbId?.trim() ?? "",
    ];
    rows.push(cols.map(csvCell).join(";"));
  }

  // UTF-8 BOM ensures Excel opens Turkish characters cleanly on Windows.
  return `\uFEFF${rows.join("\r\n")}\r\n`;
}

function buildMarkdown(items: MediaItem[], dateStr: string): string {
  const countsByType: Record<MediaType, number> = { movie: 0, series: 0, book: 0, game: 0 };
  const countsByGroup: Record<ExportGroupKey, number> = {
    completed: 0,
    in_progress: 0,
    planned: 0,
    dropped: 0,
  };
  for (const item of items) {
    countsByType[item.type] += 1;
    countsByGroup[groupKeyOf(item)] += 1;
  }

  const lines: string[] = [
    "# ACKDeck Koleksiyonu",
    "",
    `- **Tarih:** ${dateStr}`,
    `- **Toplam Kayıt:** ${items.length} (Film: ${countsByType.movie}, Dizi: ${countsByType.series}, Kitap: ${countsByType.book}, Oyun: ${countsByType.game})`,
    `- **Durum Özeti:** Bitirildi: ${countsByGroup.completed} | Devam Ediyor: ${countsByGroup.in_progress} | Listemde: ${countsByGroup.planned} | Yarım Bıraktım: ${countsByGroup.dropped}`,
  ];

  for (const type of TYPE_ORDER) {
    const typeItems = items.filter((item) => item.type === type);
    if (typeItems.length === 0) continue;

    lines.push("", `## ${MEDIA_TYPE_ICONS[type]} ${TYPE_SECTION_TITLES[type]} (${typeItems.length})`);

    for (const group of GROUP_ORDER) {
      const groupItems = typeItems.filter((item) => groupKeyOf(item) === group);
      if (groupItems.length === 0) continue;

      lines.push("", `### ${GROUP_LABELS[group]} (${groupItems.length})`, "");
      for (const item of groupItems) {
        const yearPart = item.year?.trim() ? ` (${item.year.trim()})` : "";
        const meta: string[] = [];

        const rating = effectiveMediaRating(item);
        if (rating !== undefined) meta.push(`Puanım: **${formatNumber(rating)}/10**`);

        const seasonText = formatSeasonRatings(item);
        if (seasonText) meta.push(`Sezonlar: ${seasonText}`);

        if (item.imdbRating !== undefined) meta.push(`IMDb: ${formatNumber(item.imdbRating)}`);

        const creator = formatCreator(item);
        if (creator) meta.push(`${item.type === "book" ? "Yazar" : item.type === "game" ? "Yapımcı" : "Yönetmen"}: ${creator}`);

        const duration = formatDurationOrSize(item);
        if (duration) meta.push(duration);

        const progress = formatProgress(item);
        if (progress) meta.push(`İlerleme: ${progress}`);

        if (item.isHistorical) meta.push(item.historicalYear ? "Geçmişte · " + item.historicalYear : "Geçmişte");
        else if (item.completedDate?.trim()) meta.push(`Bitiş: ${item.completedDate.trim()}`);
        if (item.droppedAt?.trim()) meta.push(`Bırakıldı: ${item.droppedAt.trim()}`);

        const runs = formatRuns(item);
        if (runs) meta.push(`Turlar: ${runs}`);

        if (item.imdbId?.trim()) meta.push(`IMDb ID: ${item.imdbId.trim()}`);

        const suffix = meta.length > 0 ? ` — ${meta.join(" | ")}` : "";
        lines.push(`- **${item.title.trim()}**${yearPart}${suffix}`);

        const review = item.review?.trim();
        if (review) {
          for (const reviewLine of review.split(/\r?\n/)) {
            lines.push(`  > ${reviewLine}`);
          }
        }
      }
    }
  }

  return `${lines.join("\n")}\n`;
}

function buildJson(items: MediaItem[], now: Date): string {
  const byType: Record<MediaType, number> = { movie: 0, series: 0, book: 0, game: 0 };
  const byStatus: Record<ExportGroupKey, number> = {
    completed: 0,
    in_progress: 0,
    planned: 0,
    dropped: 0,
  };
  for (const item of items) {
    byType[item.type] += 1;
    byStatus[groupKeyOf(item)] += 1;
  }

  const payload = {
    source: "ACKDeck",
    exportType: "media-collection",
    formatVersion: 1,
    exportedAt: now.toISOString(),
    summary: {
      total: items.length,
      byType,
      byStatus,
    },
    items: items.map((item) => {
      const effectiveRating = effectiveMediaRating(item);
      return {
        ...item,
        ...(effectiveRating !== undefined ? { effectiveRating } : {}),
        statusLabel: mediaStatusLabel(item),
      };
    }),
  };

  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function formatMediaExport(
  rawItems: MediaItem[],
  format: MediaExportFormat,
  now: Date = new Date(),
): MediaExportResult {
  const safeItems = redactSecretsDeep(rawItems) as MediaItem[];
  const sorted = sortItemsForExport(safeItems);
  const dateStr = localMediaDate(now);

  if (format === "csv") {
    return {
      format,
      fileName: `ACKDeck-Koleksiyon-${dateStr}.csv`,
      content: buildCsv(sorted),
      mimeType: "text/csv;charset=utf-8",
      count: sorted.length,
    };
  }
  if (format === "markdown") {
    return {
      format,
      fileName: `ACKDeck-Koleksiyon-${dateStr}.md`,
      content: buildMarkdown(sorted, dateStr),
      mimeType: "text/markdown;charset=utf-8",
      count: sorted.length,
    };
  }
  return {
    format,
    fileName: `ACKDeck-Koleksiyon-${dateStr}.json`,
    content: buildJson(sorted, now),
    mimeType: "application/json;charset=utf-8",
    count: sorted.length,
  };
}

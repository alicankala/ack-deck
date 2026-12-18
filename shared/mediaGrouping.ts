import { displayTitle, familyName, matchesTitle } from "./movieNames";
import type { MediaItem, MediaStatus, MediaType } from "./media";

export type MediaCollectionEntry =
  | { kind: "single"; item: MediaItem }
  | {
      kind: "series";
      key: string;
      title: string;
      type: MediaType;
      items: MediaItem[];
      posterUrl?: string;
      yearRange?: string;
      mixed: boolean;
    };

export type MediaSectionStatus = MediaStatus | "dropped";
export type MediaFilterStatus = MediaSectionStatus | "all";

export type MediaStatusSection = {
  status: MediaSectionStatus;
  label: string;
  entries: MediaCollectionEntry[];
  totalItems: number;
  countLabel: string;
};

const SECTION_ORDER: Array<{ status: MediaSectionStatus; label: string }> = [
  { status: "in_progress", label: "Devam Ediyor" },
  { status: "planned", label: "Listemde" },
  { status: "completed", label: "Bitirildi" },
  { status: "dropped", label: "Yarım Bıraktım" },
];

export function matchesMediaStatusFilter(item: MediaItem, filter: MediaFilterStatus): boolean {
  if (filter === "all") return true;
  if (filter === "dropped") return Boolean(item.droppedAt);
  if (filter === "in_progress") return item.status === "in_progress" && !item.droppedAt;
  return item.status === filter && !item.droppedAt;
}

export function mediaActions(item: MediaItem) {
  const active = matchesMediaStatusFilter(item, "in_progress");
  const canFinish = item.status === "in_progress";
  return {
    canFinish,
    canStep: active && (item.type === "series" || item.type === "book"),
    desktopFinish: active && item.type !== "book",
    mobileFinish: active && item.type === "series",
    toggleLabel: item.droppedAt ? "↩ Devam Et" : "⏸ Yarım Bıraktım",
  };
}

export function mediaView(items: MediaItem[], type: MediaType | "all", status: MediaFilterStatus, period: MediaPeriod, search: string) {
  const counts = { movie: 0, series: 0, book: 0, game: 0 };
  let inProgressCount = 0;
  const query = search.trim().toLocaleLowerCase("tr-TR");
  const filtered = items.filter(item => {
    counts[item.type]++;
    if (matchesMediaStatusFilter(item, "in_progress")) inProgressCount++;
    if (type !== "all" && item.type !== type) return false;
    if (!matchesPeriod(item, period) || !matchesMediaStatusFilter(item, status)) return false;
    return !query || matchesTitle(item, search.trim()) ||
      [item.review, item.progress, item.creator, item.director].some(value =>
        value?.toLocaleLowerCase("tr-TR").includes(query) || value?.toLowerCase().includes(search.trim().toLowerCase()));
  }).sort((a,b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
  return { counts, filtered, inProgressCount };
}

function normalizeTitleKey(value: string): string {
  return value
    .toLocaleLowerCase("tr-TR")
    .replace(/['’"“”.,!?()[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extracts a candidate franchise/series base title from a media title.
 * Examples:
 * - "The Hunger Games: Catching Fire" -> "The Hunger Games"
 * - "John Wick - Chapter 2" -> "John Wick"
 * - "Dune: Part Two" -> "Dune"
 */
export function extractSeriesBaseTitle(title: string): string {
  const trimmed = title.trim();
  const linked = trimmed.match(/^(.{3,}?)\s+and the\s+.+/i);
  if (linked && linked[1].includes(" ")) return linked[1];
  const colonIdx = trimmed.indexOf(":");
  if (colonIdx > 2) {
    return trimmed.slice(0, colonIdx).trim();
  }
  const dashMatch = trimmed.match(/^(.{3,}?)\s+[-–—]\s+(?:Part|Bölüm|Chapter|Kitap|Sezon|Episode)\b/i);
  if (dashMatch?.[1]) {
    return dashMatch[1].trim();
  }
  const trailingPart = trimmed.match(/^(.{3,}?)\s+(?:Part|Bölüm|Chapter)\s+(?:\d+|[IVX]+|One|Two|Three|Four|Five)$/i);
  if (trailingPart?.[1]) {
    return trailingPart[1].trim();
  }
  const trailingNumber = trimmed.match(/^(.{3,}?)\s+(?:\d+|X|IX|VIII|VII|VI|V|IV|III|II)$/);
  if (trailingNumber?.[1]) {
    return trailingNumber[1].trim();
  }
  return trimmed;
}

function parseYearNum(year?: string): number {
  if (!year) return Number.MAX_SAFE_INTEGER;
  const match = year.match(/\d{4}/);
  return match ? Number(match[0]) : Number.MAX_SAFE_INTEGER;
}

function sortChronologically(a: MediaItem, b: MediaItem): number {
  const ya = parseYearNum(a.year);
  const yb = parseYearNum(b.year);
  if (ya !== yb) return ya - yb;
  return a.title.localeCompare(b.title, "tr-TR");
}

/**
 * Groups items belonging to the same franchise/series (2+ items of the same type)
 * and sorts series members chronologically by release year.
 */
export type MovieGroups = Map<string, { key: string; title: string }>;

export function groupMediaSeries(items: MediaItem[], catalog?: MovieGroups): MediaCollectionEntry[] {
  if (items.length <= 1) {
    return items.map((item) => ({ kind: "single", item }));
  }

  // Count normalized base titles per media type
  const baseCounts = new Map<string, { display: string; count: number }>();
  // Bridge numbered or subtitled sequels to a catalog even if it only lists earlier films.
  const roots = new Map<string, string | null>();
  const root = (title: string) => extractSeriesBaseTitle(title).replace(/\s+(?:[2-9]|II|III|IV|V|VI|VII|VIII|IX|X)$/i, "");
  for (const item of items) {
    if (item.type !== "movie") continue;
    const key = familyName(item) ? "family:" + familyName(item) : catalog?.get(item.id)?.key;
    if (!key) continue;
    for (const title of [item.title, displayTitle(item)]) {
      const base = normalizeTitleKey(root(title));
      if (base.length >= 3) roots.set(base, roots.has(base) && roots.get(base) !== key ? null : key);
    }
  }
  function identity(item: MediaItem) {
    const local = familyName(item);
    if (local) return { key: "family:" + local, base: local };
    const known = catalog?.get(item.id);
    if (known) return { key: known.key, base: known.title };
    const base = root(item.title);
    if (item.type === "movie" && base !== item.title && /\s(?:[2-9]|II|III|IV|V|VI|VII|VIII|IX|X)(?:$|:)/i.test(item.title)) {
      const linked = roots.get(normalizeTitleKey(base));
      if (linked) return { key: linked, base: linked.startsWith("family:") ? linked.slice(7) :
        [...(catalog?.values() ?? [])].find(group => group.key === linked)?.title ?? base };
    }
    return { key: item.type + "::" + normalizeTitleKey(base), base };
  }

  for (const item of items) {
    const { key, base } = identity(item);
    const prev = baseCounts.get(key);
    if (prev) {
      prev.count += 1;
      if (base.length < prev.display.length) prev.display = base;
    } else {
      baseCounts.set(key, { display: base, count: 1 });
    }
  }

  const buckets = new Map<string, MediaItem[]>();
  const singles: MediaItem[] = [];
  const orderKeys: Array<{ type: "single"; item: MediaItem } | { type: "series"; key: string }> = [];
  const seenSeries = new Set<string>();

  for (const item of items) {
    const { key } = identity(item);
    const bucketInfo = baseCounts.get(key);

    if (bucketInfo && bucketInfo.count >= 2) {
      const list = buckets.get(key) ?? [];
      list.push(item);
      buckets.set(key, list);
      if (!seenSeries.has(key)) {
        seenSeries.add(key);
        orderKeys.push({ type: "series", key });
      }
    } else {
      singles.push(item);
      orderKeys.push({ type: "single", item });
    }
  }

  const result: MediaCollectionEntry[] = [];
  for (const entry of orderKeys) {
    if (entry.type === "single") {
      result.push({ kind: "single", item: entry.item });
    } else {
      const groupItems = [...(buckets.get(entry.key) ?? [])].sort(sortChronologically);
      const displayTitle = baseCounts.get(entry.key)?.display ?? groupItems[0]?.title ?? "Seri";
      const years = groupItems.map((i) => parseYearNum(i.year)).filter((y) => y < Number.MAX_SAFE_INTEGER);
      const yearRange =
        years.length >= 2 && years[0] !== years[years.length - 1]
          ? `${years[0]}–${years[years.length - 1]}`
          : years.length >= 1
            ? String(years[0])
            : undefined;
      const posterUrl = groupItems.find((i) => i.posterUrl)?.posterUrl;

      result.push({
        kind: "series",
        key: entry.key,
        title: displayTitle,
        type: groupItems[0].type,
        mixed: groupItems.some(i => i.type !== groupItems[0].type),
        items: groupItems,
        posterUrl,
        yearRange,
      });
    }
  }

  return result;
}

export function seriesCountLabel(items: MediaItem[]): string {
  const done = items.filter((i) => i.status === "completed").length;
  if (done > 0 && done < items.length) return `${done}/${items.length} bitti`;
  return `${items.length} yapım`;
}

function resolveEntryStatus(entry: MediaCollectionEntry): MediaSectionStatus {
  if (entry.kind === "single") {
    return entry.item.droppedAt ? "dropped" : entry.item.status;
  }
  const statuses = entry.items.map((i) => i.status);
  if (statuses.every((s) => s === "completed")) return "completed";
  if (statuses.every((s) => s === "planned")) return "planned";
  if (entry.items.every((i) => Boolean(i.droppedAt))) return "dropped";
  return "in_progress";
}

export type MediaPeriod = "all" | "current" | "history";

export function matchesPeriod(item: MediaItem, period: MediaPeriod) {
  return period === "all" || Boolean(item.isHistorical) === (period === "history");
}

export function hiddenMediaNotice(item: MediaItem, period: MediaPeriod, status: MediaFilterStatus) {
  if (!matchesPeriod(item, period)) return item.isHistorical
    ? "Kayıt Geçmişten listesine taşındı."
    : "Kayıt Güncel listesine taşındı.";
  if (!matchesMediaStatusFilter(item, status)) return "Kayıt güncellendi. Durum filtresi nedeniyle görünmüyor.";
  return "";
}

export function mediaDateLabel(item: MediaItem) {
  if (item.isHistorical) return item.historicalYear?.toString() ?? "Geçmişte";
  return item.completedDate?.split("-").reverse().join(".");
}

function historyOrder(a: MediaItem, b: MediaItem) {
  if (!a.isHistorical || !b.isHistorical) return Number(!!a.isHistorical) - Number(!!b.isHistorical);
  return (b.historicalYear ?? 0) - (a.historicalYear ?? 0) ||
    (familyName(a) || displayTitle(a)).localeCompare(familyName(b) || displayTitle(b), "tr", { sensitivity: "base", numeric: true }) || a.id.localeCompare(b.id);
}

function newestCompletedFirst(a: MediaItem, b: MediaItem): number {
  return historyOrder(a, b) || (b.completedDate || "").localeCompare(a.completedDate || "");
}

// Sort before pagination without moving items from other sections.
function orderedMediaItems(items: MediaItem[]): MediaItem[] {
  const isCompleted = (item: MediaItem) => matchesMediaStatusFilter(item, "completed");
  const ordered = items.some(item => item.isHistorical) ? items.slice().sort(historyOrder) : items;
  const completed = ordered.filter(isCompleted).sort(newestCompletedFirst);
  let next = 0;
  return ordered.map((item) => isCompleted(item) ? completed[next++] : item);
}

/**
 * Splits media items into ordered status sections
 * (Devam Ediyor -> Listemde -> Bitirildi -> Yarım Bıraktım).
 * When groupSeries is enabled, multi-entry franchises are grouped first across all statuses
 * so a 5-movie series stays together under a single card instead of splitting across sections.
 */
export function buildMediaSections(
  items: MediaItem[],
  options?: { groupSeries?: boolean; visibleCount?: number; catalog?: MovieGroups }
): MediaStatusSection[] {
  const groupSeries = options?.groupSeries ?? true;
  const visible = orderedMediaItems(items);
  const allEntries: MediaCollectionEntry[] = groupSeries
    ? groupMediaSeries(visible, options?.catalog)
    : visible.map((item): MediaCollectionEntry => ({ kind: "single", item }));

  const sections: MediaStatusSection[] = [];
  for (const { status, label } of SECTION_ORDER) {
    const entries = allEntries.filter((entry) => resolveEntryStatus(entry) === status);
    if (entries.length === 0) continue;
    if (status === "completed") {
      for (const entry of entries) {
        if (entry.kind !== "series" || entry.items.every(i => i.isHistorical)) continue;
        if (!entry.key.startsWith("catalog:") || entry.items.some(i => i.isHistorical)) {
          entry.items.sort((a,b) => a.isHistorical && b.isHistorical
            ? (b.historicalYear ?? 0) - (a.historicalYear ?? 0) || sortChronologically(a,b)
            : newestCompletedFirst(a,b));
          entry.posterUrl = entry.items[0].posterUrl || entry.posterUrl;
        }
      }
    }
    const totalItems = entries.reduce((n,e) => n + (e.kind === "series" ? e.items.length : 1), 0);
    sections.push({
      status,
      label,
      entries,
      totalItems,
      countLabel: sectionCount(entries.length, totalItems),
    });
  }

  return options?.visibleCount === undefined ? sections : pageSections(sections, options.visibleCount).sections;
}

function sectionCount(cards: number, works: number) {
  return (cards === works ? "" : cards + " kart · ") + works + " eser";
}

function pageSections(all: MediaStatusSection[], limit: number, tail = 0) {
  const total = all.reduce((sum, section) => sum + section.entries.length, 0);
  const shown = total <= limit + tail ? total : limit;
  let remaining = shown;
  const sections = all.flatMap(section => {
    if (!remaining) return [];
    const entries = section.entries.slice(0, remaining);
    remaining -= entries.length;
    return [{ ...section, entries }];
  });
  return { sections, total, shown };
}

export function mediaPage(items: MediaItem[], catalog: MovieGroups, limit: number, context?: MediaItem[]) {
  const sections = buildMediaSections(items, { catalog });
  // In the current period, show older installments inside the matching card only.
  // Keep the current work count separate from the additional historical context.
  if (context) {
    const related = new Map<string, MediaCollectionEntry>();
    for (const section of buildMediaSections(context, { catalog })) {
      for (const entry of section.entries) {
        if (entry.kind !== "series" || !entry.items.some(i => i.isHistorical) || !entry.items.filter(i => !i.isHistorical).every(i => i.status === "completed")) continue;
        for (const item of entry.items) related.set(item.id, entry);
      }
    }
    const shown = new Set<MediaCollectionEntry>();
    for (const section of sections) {
      section.entries = section.entries.flatMap(entry => {
        const first = entry.kind === "single" ? entry.item : entry.items[0];
        const full = related.get(first.id);
        if (!full) return [entry];
        if (shown.has(full)) return [];
        shown.add(full);
        return [full];
      });
      const past = section.entries.reduce((n,e) => n + (e.kind === "series" ? e.items.filter(i => i.isHistorical).length : 0), 0);
      if (past) section.countLabel = section.totalItems + " güncel · " + past + " geçmiş";
    }
  }
  return pageSections(sections.filter(section => section.entries.length), limit, 5);
}

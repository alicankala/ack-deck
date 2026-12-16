import {
  KAMET_INFO,
  NAMAZ_DUALARI,
  PRAYER_GUIDE_ITEMS,
  TESBIHAT_INFO,
  ZAMMI_SURELER,
  type PrayerGuideItem,
  type PrayerSectionInfo,
  type RekatStepFlow,
} from "./prayerGuideData";
import type { PrayerName } from "./prayerTimes";

export type GuidePrayerId = "fajr" | "dhuhr" | "asr" | "maghrib" | "isha";

const VALID_GUIDE_IDS = new Set<string>(["fajr", "dhuhr", "asr", "maghrib", "isha"]);

export function resolveInitialPrayerId(
  currentPrayer?: PrayerName | null,
  nextPrayer?: PrayerName | null,
): GuidePrayerId {
  if (currentPrayer && VALID_GUIDE_IDS.has(currentPrayer)) {
    return currentPrayer as GuidePrayerId;
  }
  if (nextPrayer && VALID_GUIDE_IDS.has(nextPrayer)) {
    return nextPrayer as GuidePrayerId;
  }
  return "fajr";
}

export type GuideReadingRef =
  | "subhaneke"
  | "fatiha"
  | "surah_picker"
  | "ettehiyyatu"
  | "salli"
  | "barik"
  | "salli_barik"
  | "rabbena_atina"
  | "rabbena_agfirli"
  | "rabbena"
  | "kunut_1"
  | "kunut_2"
  | "kunut"
  | "kamet"
  | "ayetel_kursi"
  | "tesbihat"
  | "rules"
  | (string & {});

export type ParsedRekatLink = {
  label: string;
  ref: GuideReadingRef;
};

export type ParsedRekatToken =
  | { kind: "link"; label: string; ref: GuideReadingRef }
  | { kind: "text"; label: string };

export type ParsedRekatRow = {
  rekatLabel: string;
  prefix: string | null;
  reads: ParsedRekatLink[];
  tokens: ParsedRekatToken[];
  sittingLabel: string | null;
  sittingLinks: ParsedRekatLink[];
  endsWithSelam: boolean;
  intent: string | null;
  warning: string | null;
  note: string | null;
};

export type GroupedPrayerSection = {
  title: string;
  meta: string;
  hasKamet: boolean;
  intent: string | null;
  steps: ParsedRekatRow[];
};

function stripLeadingSymbols(text: string): string {
  return text.replace(/^[⚠️🌟🔔📿✨📖🤲🔹💡🕒\s]+/u, "").trim();
}

function parseSittingBadge(badge: string): { label: string; links: ParsedRekatLink[]; endsWithSelam: boolean } {
  const lower = badge.toLocaleLowerCase("tr-TR");
  const label = lower.startsWith("ilk oturuş") ? "İlk Oturuş" : "Son Oturuş";
  const links: ParsedRekatLink[] = [];
  if (lower.includes("dualar")) {
    links.push(
      { label: "Ettehiyyâtü", ref: "ettehiyyatu" },
      { label: "Salli-Bârik", ref: "salli_barik" },
      { label: "Rabbenâ", ref: "rabbena" },
    );
  } else {
    if (lower.includes("ettehiyy")) links.push({ label: "Ettehiyyâtü", ref: "ettehiyyatu" });
    if (lower.includes("salli") || lower.includes("bârik")) {
      links.push({ label: "Salli-Bârik", ref: "salli_barik" });
    }
    if (lower.includes("rabben")) links.push({ label: "Rabbenâ", ref: "rabbena" });
    if (links.length === 0) {
      links.push(
        { label: "Ettehiyyâtü", ref: "ettehiyyatu" },
        { label: "Salli-Bârik", ref: "salli_barik" },
        { label: "Rabbenâ", ref: "rabbena" },
      );
    }
  }
  return { label, links, endsWithSelam: lower.includes("selam") };
}

function parseRekatStep(step: RekatStepFlow): ParsedRekatRow {
  let prefix: string | null = null;
  const reads: ParsedRekatLink[] = [];
  const tokens: ParsedRekatToken[] = [];
  let sittingLabel: string | null = null;
  let sittingLinks: ParsedRekatLink[] = [];
  let endsWithSelam = false;

  for (const raw of step.badges) {
    const b = raw.trim();
    const lower = b.toLocaleLowerCase("tr-TR");
    if (lower === "eûzü-besmele" || lower === "besmele") {
      prefix = b;
      tokens.push({ kind: "text", label: b });
    } else if (lower === "tekbir") {
      tokens.push({ kind: "text", label: "Tekbir" });
    } else if (lower.includes("sübhaneke")) {
      reads.push({ label: "Sübhaneke", ref: "subhaneke" });
      tokens.push({ kind: "link", label: "Sübhaneke", ref: "subhaneke" });
    } else if (lower.includes("yalnızca fatiha")) {
      reads.push({ label: "Yalnızca Fatiha", ref: "fatiha" });
      tokens.push({ kind: "link", label: "Yalnızca Fatiha", ref: "fatiha" });
    } else if (lower.includes("fatiha")) {
      reads.push({ label: "Fatiha", ref: "fatiha" });
      tokens.push({ kind: "link", label: "Fatiha", ref: "fatiha" });
    } else if (lower.includes("zamm-ı sure")) {
      reads.push({ label: "Zamm-ı Sure", ref: "surah_picker" });
      tokens.push({ kind: "link", label: "Zamm-ı Sure", ref: "surah_picker" });
    } else if (lower.includes("kunut")) {
      reads.push({ label: "Kunut Duaları", ref: "kunut" });
      tokens.push({ kind: "link", label: "Kunut Duaları", ref: "kunut" });
    } else if (lower.includes("oturuş")) {
      const parsed = parseSittingBadge(b);
      sittingLabel = parsed.label;
      sittingLinks = parsed.links;
      if (parsed.endsWithSelam) endsWithSelam = true;
    } else if (lower === "selam") {
      endsWithSelam = true;
    }
  }

  let intent: string | null = null;
  let warning: string | null = null;
  let note: string | null = null;

  if (step.note) {
    const trimmed = step.note.trim();
    if (trimmed.startsWith("Niyet:")) {
      intent = trimmed.replace(/^Niyet:\s*/i, "").trim();
    } else if (trimmed.startsWith("⚠️") || trimmed.startsWith("🌟")) {
      warning = stripLeadingSymbols(trimmed);
    } else if (
      !trimmed.toLowerCase().includes("dualar okunup") &&
      !trimmed.toLowerCase().includes("selam verilir") &&
      !trimmed.toLowerCase().includes("sabah sünneti gibi") &&
      !trimmed.toLowerCase().includes("ikindi sünneti gibidir")
    ) {
      note = stripLeadingSymbols(trimmed);
    }
  }

  return {
    rekatLabel: step.rekatLabel,
    prefix,
    reads,
    tokens,
    sittingLabel,
    sittingLinks,
    endsWithSelam,
    intent,
    warning,
    note,
  };
}

export function groupPrayerSections(prayer: PrayerGuideItem): GroupedPrayerSection[] {
  const groups: GroupedPrayerSection[] = [];
  let current: GroupedPrayerSection | null = null;
  let sectionIndex = 0;

  for (const step of prayer.rekatFlow) {
    if (step.sectionTitle === "Namaz Tamamlandı" || step.rekatLabel.toLowerCase().includes("tesbihat")) {
      continue;
    }
    if (step.sectionTitle) {
      const metaObj: PrayerSectionInfo | undefined = prayer.sections[sectionIndex];
      sectionIndex += 1;
      const cleanTitle = step.sectionTitle.replace(/\s*\([^)]*\)\s*/g, " ").trim();
      const meta = metaObj?.typeLabel ?? "";
      const duplicateMeta =
        meta &&
        cleanTitle.toLocaleLowerCase("tr-TR").includes(meta.toLocaleLowerCase("tr-TR"));
      current = {
        title: cleanTitle,
        meta: duplicateMeta ? "" : meta,
        hasKamet: Boolean(metaObj?.hasKametBefore),
        intent: null,
        steps: [],
      };
      groups.push(current);
    }
    if (!current) continue;
    if (step.isKamet) {
      current.hasKamet = true;
      continue;
    }
    const parsed = parseRekatStep(step);
    if (parsed.intent && !current.intent) {
      current.intent = parsed.intent;
      parsed.intent = null;
    }
    current.steps.push(parsed);
  }

  return groups;
}

export function formatPrayerSummaryLine(prayer: PrayerGuideItem): string {
  const parts: string[] = [];
  for (const sec of prayer.sections) {
    if (sec.hasKametBefore) parts.push("Kamet");
    parts.push(sec.name.replace(/\s*Rekat\s*/i, " "));
  }
  return parts.join(" · ");
}

export type ReaderEntry = {
  id: string;
  title: string;
  tag: string;
  when?: string;
  turkishReading: string;
  turkishMeaning: string;
  arabic?: string;
};

export function resolveReaderEntry(ref: string): ReaderEntry | null {
  if (ref === "kamet") {
    return {
      id: "kamet",
      title: KAMET_INFO.title,
      tag: "Farz Öncesi · Tek Başına",
      when: `${KAMET_INFO.rule} ${KAMET_INFO.timing}`,
      turkishReading: KAMET_INFO.turkishReading,
      turkishMeaning: KAMET_INFO.turkishMeaning,
      arabic: KAMET_INFO.arabic,
    };
  }
  if (ref === "ayetel_kursi") {
    const ak = TESBIHAT_INFO.steps.find((s) => s.isAyatelKursi);
    if (!ak) return null;
    return {
      id: "ayetel_kursi",
      title: "Âyet-el Kürsî",
      tag: "Bakara, 255",
      when: ak.timing,
      turkishReading: ak.turkishReading,
      turkishMeaning: ak.turkishMeaning,
      arabic: ak.arabic,
    };
  }
  if (ref === "salli_barik") {
    const salli = NAMAZ_DUALARI.find((d) => d.id === "salli");
    const barik = NAMAZ_DUALARI.find((d) => d.id === "barik");
    if (!salli || !barik) return null;
    return {
      id: "salli_barik",
      title: "Allâhümme Salli & Bârik",
      tag: "Salavat",
      when: salli.whenRead,
      turkishReading: `${salli.turkishReading}\n\n${barik.turkishReading}`,
      turkishMeaning: `${salli.turkishMeaning}\n\n${barik.turkishMeaning}`,
      arabic: [salli.arabic, barik.arabic].filter(Boolean).join("\n\n"),
    };
  }
  if (ref === "rabbena") {
    const atina = NAMAZ_DUALARI.find((d) => d.id === "rabbena_atina");
    const agfirli = NAMAZ_DUALARI.find((d) => d.id === "rabbena_agfirli");
    if (!atina || !agfirli) return null;
    return {
      id: "rabbena",
      title: "Rabbenâ Duaları",
      tag: "Son Oturuş",
      when: atina.whenRead,
      turkishReading: `${atina.turkishReading}\n\n${agfirli.turkishReading}`,
      turkishMeaning: `${atina.turkishMeaning}\n\n${agfirli.turkishMeaning}`,
      arabic: [atina.arabic, agfirli.arabic].filter(Boolean).join("\n\n"),
    };
  }
  if (ref === "kunut") {
    const k1 = NAMAZ_DUALARI.find((d) => d.id === "kunut_1");
    const k2 = NAMAZ_DUALARI.find((d) => d.id === "kunut_2");
    if (!k1 || !k2) return null;
    return {
      id: "kunut",
      title: "Kunut Duaları (1 & 2)",
      tag: "Vitir 3. Rekat",
      when: `${k1.whenRead} Ezberlenene kadar yerine Rabbenâ âtinâ okunabilir.`,
      turkishReading: `Kunut 1:\n${k1.turkishReading}\n\nKunut 2:\n${k2.turkishReading}`,
      turkishMeaning: `Kunut 1:\n${k1.turkishMeaning}\n\nKunut 2:\n${k2.turkishMeaning}`,
      arabic: [k1.arabic, k2.arabic].filter(Boolean).join("\n\n"),
    };
  }
  const surah = ZAMMI_SURELER.find((s) => s.id === ref);
  if (surah) {
    return {
      id: surah.id,
      title: surah.title,
      tag: surah.order ? `Sure #${surah.order}` : surah.categoryLabel,
      when: surah.whenRead,
      turkishReading: surah.turkishReading,
      turkishMeaning: surah.turkishMeaning,
      arabic: surah.arabic,
    };
  }
  const dua = NAMAZ_DUALARI.find((d) => d.id === ref);
  if (dua) {
    return {
      id: dua.id,
      title: dua.title,
      tag: dua.categoryLabel,
      when: dua.whenRead,
      turkishReading: dua.turkishReading,
      turkishMeaning: dua.turkishMeaning,
      arabic: dua.arabic,
    };
  }
  if (ref.startsWith("tesbihat_")) {
    const idx = Number(ref.slice("tesbihat_".length));
    const step = TESBIHAT_INFO.steps[idx];
    if (!step) return null;
    return {
      id: ref,
      title: step.title,
      tag: step.isAyatelKursi ? "Bakara, 255" : "Tesbihat",
      when: step.timing,
      turkishReading: step.turkishReading,
      turkishMeaning: step.turkishMeaning,
      arabic: step.arabic,
    };
  }
  return null;
}

export function normalizeGuideSearchText(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/[âàá]/g, "a")
    .replace(/[îìíı]/g, "i")
    .replace(/[ûùúü]/g, "u")
    .replace(/ö/g, "o")
    .replace(/ş/g, "s")
    .replace(/ğ/g, "g")
    .replace(/ç/g, "c")
    .replace(/['’`-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function matchesGuideSearch(haystack: string, rawQuery: string): boolean {
  const q = normalizeGuideSearchText(rawQuery);
  if (!q) return false;
  const normalized = normalizeGuideSearchText(haystack);
  if (normalized.includes(q)) return true;
  return normalized.replace(/\s+/g, "").includes(q.replace(/\s+/g, ""));
}

export function getGuidePrayerById(id: string): PrayerGuideItem {
  return PRAYER_GUIDE_ITEMS.find((p) => p.id === id) ?? PRAYER_GUIDE_ITEMS[0];
}

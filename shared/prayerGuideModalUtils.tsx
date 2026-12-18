import {
  KAMET_INFO,
  NAMAZ_DUALARI,
  PRAYER_GUIDE_ITEMS,
  TESBIHAT_INFO,
  ZAMMI_SURELER,
} from "./prayerGuideData";
import {
  matchesGuideSearch,
  resolveReaderEntry,
  type GuideReadingRef,
} from "./prayerGuideHelpers";
import type { GuideListRow } from "./PrayerGuideParts";

export function SearchIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <line x1="20" y1="20" x2="16.2" y2="16.2" />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <line x1="2.5" y1="2.5" x2="9.5" y2="9.5" />
      <line x1="9.5" y1="2.5" x2="2.5" y2="9.5" />
    </svg>
  );
}

export function getReaderHeading(ref: GuideReadingRef): string {
  if (ref === "surah_picker") return "Zamm-ı Sure Seç";
  if (ref === "rules") return "Temel Kurallar";
  if (ref === "tesbihat") return "Tesbihat Sırası";
  return resolveReaderEntry(ref)?.title ?? "Okuma";
}

export function computeGuideSearchResults(q: string) {
  if (!q) return { prayers: [] as typeof PRAYER_GUIDE_ITEMS, items: [] as GuideListRow[] };
  const matches = (value: string) => matchesGuideSearch(value, q);
  const prayers = PRAYER_GUIDE_ITEMS.filter(
    (p) =>
      matches(p.title) ||
      matches(p.timeLabel) ||
      matches(p.description) ||
      p.stepByStep.some(matches),
  );
  const items: GuideListRow[] = [];
  if (
    "kamet".includes(q) ||
    matches(KAMET_INFO.title) ||
    matches(KAMET_INFO.turkishReading)
  ) {
    items.push({
      id: "kamet",
      title: KAMET_INFO.title,
      subtitle: KAMET_INFO.timing,
      badge: "Farz Öncesi",
    });
  }
  TESBIHAT_INFO.steps.forEach((st, idx) => {
    if (
      matches(st.title) ||
      matches(st.turkishReading) ||
      matches(st.turkishMeaning) ||
      (st.isAyatelKursi && (q.includes("ayet") || q.includes("kurs")))
    ) {
      items.push({
        id: st.isAyatelKursi ? "ayetel_kursi" : `tesbihat_${idx}`,
        title: st.title,
        subtitle: st.timing,
        badge: st.isAyatelKursi ? "Bakara 255" : "Tesbihat",
      });
    }
  });
  for (const s of ZAMMI_SURELER) {
    if (matches(s.title) || matches(s.turkishReading) || matches(s.turkishMeaning)) {
      items.push({ id: s.id, title: s.title, subtitle: s.whenRead, badge: "Sure" });
    }
  }
  for (const d of NAMAZ_DUALARI) {
    if (matches(d.title) || matches(d.turkishReading) || matches(d.turkishMeaning)) {
      items.push({ id: d.id, title: d.title, subtitle: d.whenRead, badge: "Dua" });
    }
  }
  return { prayers, items };
}

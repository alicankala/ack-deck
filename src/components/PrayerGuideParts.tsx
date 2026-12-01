import { useState } from "react";
import {
  KAMET_INFO,
  TESBIHAT_INFO,
  type SurahOrDua,
} from "../../shared/prayerGuideData";

type ReadingTab = "reading" | "meaning" | "arabic";

export function ReadingContentBox({
  arabic,
  turkishReading,
  turkishMeaning,
}: {
  arabic?: string;
  turkishReading: string;
  turkishMeaning: string;
}) {
  const [view, setView] = useState<ReadingTab>("reading");

  return (
    <div className="prayer-reading-section">
      <div className="prayer-reading-tabs" role="tablist" aria-label="Metin görünümü">
        <button
          type="button"
          role="tab"
          aria-selected={view === "reading"}
          className={`prayer-reading-tab ${view === "reading" ? "is-active" : ""}`}
          onClick={() => setView("reading")}
        >
          Okunuş
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === "meaning"}
          className={`prayer-reading-tab ${view === "meaning" ? "is-active" : ""}`}
          onClick={() => setView("meaning")}
        >
          Meal
        </button>
        {arabic && (
          <button
            type="button"
            role="tab"
            aria-selected={view === "arabic"}
            className={`prayer-reading-tab ${view === "arabic" ? "is-active" : ""}`}
            onClick={() => setView("arabic")}
          >
            Arapça
          </button>
        )}
      </div>

      {view === "reading" && (
        <div className="text-column">
          <pre className="reading-text">{turkishReading}</pre>
        </div>
      )}
      {view === "meaning" && (
        <div className="text-column meaning-col">
          <pre className="meaning-text">{turkishMeaning}</pre>
        </div>
      )}
      {view === "arabic" && arabic && (
        <div className="arabic-text" dir="rtl">
          {arabic}
        </div>
      )}
    </div>
  );
}

export function SurahOrDuaCard({
  item,
  expanded,
  onToggle,
}: {
  item: SurahOrDua;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <article className={`surah-card ${expanded ? "is-expanded" : ""}`}>
      <button
        type="button"
        className="surah-card-summary"
        onClick={onToggle}
        aria-expanded={expanded}
      >
        <div className="surah-title-meta">
          <span className="surah-badge">{item.categoryLabel}</span>
          <strong>{item.title}</strong>
        </div>
        <span className="expand-chevron" aria-hidden="true">
          {expanded ? "▴" : "▾"}
        </span>
      </button>

      {expanded && (
        <div className="surah-card-details">
          {item.whenRead && <p className="when-read-detail">📌 {item.whenRead}</p>}
          <ReadingContentBox
            arabic={item.arabic}
            turkishReading={item.turkishReading}
            turkishMeaning={item.turkishMeaning}
          />
        </div>
      )}
    </article>
  );
}

export function KametTesbihatTab({
  expandedItemIds,
  onToggle,
}: {
  expandedItemIds: Record<string, boolean>;
  onToggle: (id: string) => void;
}) {
  return (
    <div className="tab-pane-kamet">
      <p className="prayer-tab-hint">
        Okumak istediğiniz bölümü açmak için başlığa dokunun.
      </p>

      <article className="guide-accordion-card">
        <button
          type="button"
          className="guide-accordion-head"
          onClick={() => onToggle("kamet")}
          aria-expanded={Boolean(expandedItemIds.kamet)}
        >
          <div className="surah-title-meta">
            <span className="surah-badge">Farz Öncesi</span>
            <strong>🔔 {KAMET_INFO.title}</strong>
          </div>
          <span className="expand-chevron" aria-hidden="true">
            {expandedItemIds.kamet ? "▴" : "▾"}
          </span>
        </button>
        {expandedItemIds.kamet && (
          <div className="surah-card-details">
            <div className="guide-rule-box">
              <p>{KAMET_INFO.rule}</p>
              <p className="timing-hint">
                ⏰ <strong>Ne Zaman?:</strong> {KAMET_INFO.timing}
              </p>
            </div>
            <ReadingContentBox
              turkishReading={KAMET_INFO.turkishReading}
              turkishMeaning={KAMET_INFO.turkishMeaning}
            />
          </div>
        )}
      </article>

      <p className="prayer-tab-hint">📿 {TESBIHAT_INFO.title} — {TESBIHAT_INFO.rule}</p>

      <div className="tesbihat-steps-list">
        {TESBIHAT_INFO.steps.map((st, idx) => {
          const key = `tesbihat_${idx}`;
          const isOpen = Boolean(expandedItemIds[key]);
          return (
            <article
              key={key}
              className={`guide-accordion-card ${st.isAyatelKursi ? "is-ayatel-kursi" : ""}`}
            >
              <button
                type="button"
                className="guide-accordion-head"
                onClick={() => onToggle(key)}
                aria-expanded={isOpen}
              >
                <div className="surah-title-meta">
                  {st.isAyatelKursi && (
                    <span className="surah-badge is-highlight">Önemli</span>
                  )}
                  <strong>{st.title}</strong>
                </div>
                <span className="expand-chevron" aria-hidden="true">
                  {isOpen ? "▴" : "▾"}
                </span>
              </button>
              {isOpen && (
                <div className="surah-card-details">
                  {st.timing && <p className="when-read-detail">📌 {st.timing}</p>}
                  {st.isAyatelKursi && (
                    <div className="ayatel-kursi-badge">
                      ✨ <strong>Âyet-el Kürsî (Bakara Suresi 255. Ayet)</strong>
                      <p>
                        <em>
                          "Her farz namazın ardından Âyet-el Kürsî'yi okuyan kimsenin
                          cennete girmesine ancak ölüm engel olur."
                        </em>
                      </p>
                    </div>
                  )}
                  <ReadingContentBox
                    arabic={st.arabic}
                    turkishReading={st.turkishReading}
                    turkishMeaning={st.turkishMeaning}
                  />
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}

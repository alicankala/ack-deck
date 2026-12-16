import { Fragment, useState } from "react";
import {
  KAMET_INFO,
  PRAYER_GUIDE_RULES,
  TESBIHAT_INFO,
  ZAMMI_SURELER,
  type PrayerGuideItem,
} from "../../shared/prayerGuideData";
import {
  formatPrayerSummaryLine,
  groupPrayerSections,
  resolveReaderEntry,
  type GuideReadingRef,
} from "../../shared/prayerGuideHelpers";

export type ReadingMode = "reading" | "meaning" | "arabic";

export function ChevronRightIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="9 6 15 12 9 18" />
    </svg>
  );
}

export function BackArrowIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="15 18 9 12 15 6" />
    </svg>
  );
}

export function ReadingModeSwitch({
  mode,
  hasArabic,
  onChange,
}: {
  mode: ReadingMode;
  hasArabic: boolean;
  onChange: (next: ReadingMode) => void;
}) {
  return (
    <div className="pg-mode-switch" role="tablist" aria-label="Metin görünümü">
      <button
        type="button"
        role="tab"
        aria-selected={mode === "reading"}
        className={`pg-mode-btn ${mode === "reading" ? "is-active" : ""}`}
        onClick={() => onChange("reading")}
      >
        Okunuş
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === "meaning"}
        className={`pg-mode-btn ${mode === "meaning" ? "is-active" : ""}`}
        onClick={() => onChange("meaning")}
      >
        Meal
      </button>
      {hasArabic && (
        <button
          type="button"
          role="tab"
          aria-selected={mode === "arabic"}
          className={`pg-mode-btn ${mode === "arabic" ? "is-active" : ""}`}
          onClick={() => onChange("arabic")}
        >
          Arapça
        </button>
      )}
    </div>
  );
}

export function PrayerFlowView({
  prayer,
  isActivePrayer,
  onOpenReader,
}: {
  prayer: PrayerGuideItem;
  isActivePrayer: boolean;
  onOpenReader: (ref: GuideReadingRef) => void;
}) {
  const sections = groupPrayerSections(prayer);
  const summaryLine = formatPrayerSummaryLine(prayer);

  return (
    <div className="pg-flow">
      <header className="pg-prayer-head">
        <div className="pg-prayer-head-main">
          <div className="pg-prayer-title-row">
            <h3 className="pg-prayer-title">{prayer.title}</h3>
            <span className="pg-prayer-count">{prayer.totalRakats} Rekat</span>
            {isActivePrayer && <span className="pg-active-pill">Aktif vakit</span>}
          </div>
          <p className="pg-prayer-meta">
            {prayer.timeLabel} · {summaryLine}
          </p>
        </div>
        <button
          type="button"
          className="pg-rules-link-btn"
          onClick={() => onOpenReader("rules")}
        >
          Kurallar
        </button>
      </header>

      <div className="pg-sections">
        {sections.map((sec, sIdx) => (
          <section key={`${prayer.id}-sec-${sIdx}`} className="pg-section">
            {sec.hasKamet && (
              <button
                type="button"
                className="pg-kamet-strip"
                onClick={() => onOpenReader("kamet")}
              >
                <span className="pg-kamet-strip-text">
                  <strong>Kamet getirilir</strong>
                  <span>Farzdan önce, hafif sesle</span>
                </span>
                <span className="pg-kamet-strip-action">
                  Oku <ChevronRightIcon />
                </span>
              </button>
            )}

            <div className="pg-section-head">
              <h4 className="pg-section-title">{sec.title}</h4>
              {sec.meta && <span className="pg-section-meta">{sec.meta}</span>}
            </div>

            {sec.intent && (
              <p className="pg-section-intent">
                <span>Niyet:</span> {sec.intent}
              </p>
            )}

            <div className="pg-rekat-card">
              {sec.steps.map((step, stIdx) => (
                <div key={`${prayer.id}-${sIdx}-${stIdx}`} className="pg-rekat-row">
                  <div className="pg-rekat-top">
                    <span className="pg-rekat-label">{step.rekatLabel}</span>
                  </div>

                  {step.tokens.length > 0 && (
                    <div className="pg-reads-row">
                      {step.tokens.map((tok, rIdx) =>
                        tok.kind === "link" ? (
                          <button
                            key={`${tok.ref}-${rIdx}`}
                            type="button"
                            className="pg-read-chip"
                            onClick={() => onOpenReader(tok.ref)}
                          >
                            {tok.label}
                          </button>
                        ) : (
                          <span key={`txt-${rIdx}`} className="pg-read-step">
                            {tok.label}
                          </span>
                        ),
                      )}
                    </div>
                  )}

                  {step.sittingLabel && (
                    <div className="pg-sitting-row">
                      <span className="pg-sitting-label">{step.sittingLabel}:</span>
                      {step.sittingLinks.map((lnk, lIdx) => (
                        <Fragment key={`${lnk.ref}-${lIdx}`}>
                          {lIdx > 0 && <span className="pg-sitting-sep" aria-hidden="true">·</span>}
                          <button
                            type="button"
                            className="pg-inline-link"
                            onClick={() => onOpenReader(lnk.ref)}
                          >
                            {lnk.label}
                          </button>
                        </Fragment>
                      ))}
                      {step.endsWithSelam && <span className="pg-sitting-selam">· Selam</span>}
                    </div>
                  )}

                  {step.warning && <p className="pg-rekat-warn">{step.warning}</p>}
                  {!step.warning && step.note && <p className="pg-rekat-note">{step.note}</p>}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      <footer className="pg-after-bar">
        <span className="pg-after-label">Namaz bittiğinde</span>
        <div className="pg-after-actions">
          <button
            type="button"
            className="pg-read-chip"
            onClick={() => onOpenReader("tesbihat")}
          >
            Tesbihat Sırası
          </button>
        </div>
      </footer>
    </div>
  );
}

export function GuideRulesView() {
  return (
    <div className="pg-list-pane">
      <div className="pg-pane-head">
        <h3 className="pg-pane-title">Temel Kurallar</h3>
        <p className="pg-pane-sub">
          Diyanet kaynaklarına göre tek başına namaz kılanlar için özet referans.
        </p>
      </div>
      <div className="pg-rules-card">
        {PRAYER_GUIDE_RULES.map((rule) => (
          <div key={rule.id} className="pg-rule-item">
            <h4 className="pg-rule-title">{rule.title}</h4>
            <p className="pg-rule-body">{rule.body}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export type GuideListRow = {
  id: GuideReadingRef;
  title: string;
  subtitle?: string;
  badge?: string;
};

export function GuideItemList({
  title,
  subtitle,
  items,
  onSelect,
}: {
  title: string;
  subtitle?: string;
  items: GuideListRow[];
  onSelect: (id: GuideReadingRef) => void;
}) {
  return (
    <div className="pg-list-pane">
      <div className="pg-pane-head">
        <h3 className="pg-pane-title">{title}</h3>
        {subtitle && <p className="pg-pane-sub">{subtitle}</p>}
      </div>
      <div className="pg-list-card">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            className="pg-list-row"
            onClick={() => onSelect(item.id)}
          >
            <div className="pg-list-row-main">
              <div className="pg-list-row-top">
                <span className="pg-list-row-title">{item.title}</span>
                {item.badge && <span className="pg-list-row-badge">{item.badge}</span>}
              </div>
              {item.subtitle && <p className="pg-list-row-sub">{item.subtitle}</p>}
            </div>
            <span className="pg-list-row-action">
              Oku <ChevronRightIcon />
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function GuideTesbihatList({
  onSelect,
}: {
  onSelect: (id: GuideReadingRef) => void;
}) {
  const rows: GuideListRow[] = [
    {
      id: "kamet",
      title: KAMET_INFO.title,
      subtitle: KAMET_INFO.timing,
      badge: "Farz Öncesi",
    },
    ...TESBIHAT_INFO.steps.map((st, idx) => ({
      id: (st.isAyatelKursi ? "ayetel_kursi" : `tesbihat_${idx}`) as GuideReadingRef,
      title: st.title,
      subtitle: st.timing,
      badge: st.isAyatelKursi ? "Bakara 255" : undefined,
    })),
  ];

  return (
    <GuideItemList
      title="Kamet & Tesbihat"
      subtitle={TESBIHAT_INFO.rule}
      items={rows}
      onSelect={onSelect}
    />
  );
}

function TesbihatFullReader() {
  const [mode, setMode] = useState<ReadingMode>("reading");

  return (
    <div className="pg-reader-stack">
      <div className="pg-reader-meta-row">
        <span className="pg-reader-tag">Tek Başına · 6 Adım</span>
        <ReadingModeSwitch mode={mode} hasArabic={false} onChange={setMode} />
      </div>
      <p className="pg-reader-when">{TESBIHAT_INFO.rule}</p>

      <div className="pg-tesbihat-steps">
        {TESBIHAT_INFO.steps.map((step, idx) => (
          <div
            key={idx}
            className={`pg-tesbihat-step ${step.isAyatelKursi ? "is-featured" : ""}`}
          >
            <div className="pg-tesbihat-step-title">{step.title}</div>
            {step.timing && <div className="pg-tesbihat-step-sub">{step.timing}</div>}
            <div className="pg-reader-prose">
              {mode === "reading" ? step.turkishReading : step.turkishMeaning}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function GuideReaderBody({ readerRef }: { readerRef: GuideReadingRef }) {
  const [mode, setMode] = useState<ReadingMode>("reading");
  const zammiSurahs = ZAMMI_SURELER.filter((s) => s.id !== "fatiha");
  const [pickedSurahId, setPickedSurahId] = useState<string>("ihlas");

  if (readerRef === "rules") {
    return (
      <div className="pg-reader-stack">
        <p className="pg-reader-when">
          Diyanet kaynaklarına göre tek başına namaz kılanlar için özet referans.
        </p>
        <div className="pg-rules-card">
          {PRAYER_GUIDE_RULES.map((rule) => (
            <div key={rule.id} className="pg-rule-item">
              <h4 className="pg-rule-title">{rule.title}</h4>
              <p className="pg-rule-body">{rule.body}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (readerRef === "tesbihat") {
    return <TesbihatFullReader />;
  }

  if (readerRef === "surah_picker") {
    const selected = zammiSurahs.find((s) => s.id === pickedSurahId) ?? zammiSurahs[0];
    return (
      <div className="pg-reader-stack">
        <p className="pg-reader-when">
          Fatiha'dan sonra okumak istediğin kısa sureyi seç (tekrar besmele çekilmez).
        </p>
        <div className="pg-surah-pills" role="group" aria-label="Zamm-ı sure seçimi">
          {zammiSurahs.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`pg-surah-pill ${selected.id === s.id ? "is-selected" : ""}`}
              onClick={() => setPickedSurahId(s.id)}
            >
              {s.title.replace(" Suresi", "")}
            </button>
          ))}
        </div>

        <div className="pg-reader-meta-row">
          <span className="pg-reader-surah-name">{selected.title}</span>
          <ReadingModeSwitch mode={mode} hasArabic={Boolean(selected.arabic)} onChange={setMode} />
        </div>

        <div className="pg-reader-box">
          {mode === "arabic" && selected.arabic ? (
            <div className="pg-reader-arabic" dir="rtl">
              {selected.arabic}
            </div>
          ) : (
            <div className="pg-reader-prose">
              {mode === "reading" ? selected.turkishReading : selected.turkishMeaning}
            </div>
          )}
        </div>
      </div>
    );
  }

  const entry = resolveReaderEntry(readerRef);
  if (!entry) return null;

  const effectiveMode: ReadingMode = mode === "arabic" && !entry.arabic ? "reading" : mode;

  return (
    <div className="pg-reader-stack">
      <div className="pg-reader-meta-row">
        <span className="pg-reader-tag">{entry.tag}</span>
        <ReadingModeSwitch
          mode={effectiveMode}
          hasArabic={Boolean(entry.arabic)}
          onChange={setMode}
        />
      </div>

      {entry.when && <p className="pg-reader-when">{entry.when}</p>}

      <div className="pg-reader-box">
        {effectiveMode === "arabic" && entry.arabic ? (
          <div className="pg-reader-arabic" dir="rtl">
            {entry.arabic}
          </div>
        ) : (
          <div className="pg-reader-prose">
            {effectiveMode === "reading" ? entry.turkishReading : entry.turkishMeaning}
          </div>
        )}
      </div>
    </div>
  );
}

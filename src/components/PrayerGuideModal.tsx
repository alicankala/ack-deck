import { Fragment, useEffect, useId, useRef, useState } from "react";
import {
  KAMET_INFO,
  NAMAZ_DUALARI,
  PRAYER_GUIDE_ITEMS,
  TESBIHAT_INFO,
  ZAMMI_SURELER,
} from "../../shared/prayerGuideData";
import { KametTesbihatTab, SurahOrDuaCard } from "./PrayerGuideParts";

type TabKind = "rakats" | "kamet_tesbihat" | "surahs" | "duas";

function getChipClass(badge: string): string {
  const b = badge.toLowerCase();
  if (b.includes("kamet")) return "chip-kamet";
  if (b.includes("sübhaneke")) return "chip-intro";
  if (b.includes("fatiha")) return "chip-fatiha";
  if (b.includes("zamm-ı") || b.includes("sure")) return "chip-surah";
  if (
    b.includes("oturuş") ||
    b.includes("ettehiyyâtü") ||
    b.includes("salli") ||
    b.includes("bârik") ||
    b.includes("rabbenâ") ||
    b.includes("kunut")
  ) {
    return "chip-dua";
  }
  if (b.includes("tekbir") || b.includes("niyet")) return "chip-niyyah";
  if (b.includes("rükû") || b.includes("secde") || b.includes("selam")) return "chip-action";
  if (b.includes("tesbih")) return "chip-tesbih";
  return "chip-default";
}

export function PrayerGuideModal({ onClose }: { onClose: () => void }) {
  const [activeTab, setActiveTab] = useState<TabKind>("rakats");
  const [search, setSearch] = useState("");
  const [selectedPrayerId, setSelectedPrayerId] = useState<string>("fajr");
  const [stepViewMode, setStepViewMode] = useState<"flow" | "text">("flow");
  const [showRules, setShowRules] = useState(false);
  const [expandedItemIds, setExpandedItemIds] = useState<Record<string, boolean>>({});
  const contentRef = useRef<HTMLDivElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const q = search.trim().toLowerCase();
  const isSearchActive = Boolean(q);

  useEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0;
  }, [activeTab, selectedPrayerId, isSearchActive]);

  const toggleExpand = (id: string) => {
    setExpandedItemIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const matchedSurahs = ZAMMI_SURELER.filter(
    (s) =>
      !q ||
      s.title.toLowerCase().includes(q) ||
      s.turkishReading.toLowerCase().includes(q) ||
      s.turkishMeaning.toLowerCase().includes(q),
  );

  const matchedDuas = NAMAZ_DUALARI.filter(
    (d) =>
      !q ||
      d.title.toLowerCase().includes(q) ||
      d.turkishReading.toLowerCase().includes(q) ||
      d.turkishMeaning.toLowerCase().includes(q),
  );

  const matchedPrayers = PRAYER_GUIDE_ITEMS.filter(
    (p) =>
      !q ||
      p.title.toLowerCase().includes(q) ||
      p.description.toLowerCase().includes(q) ||
      p.stepByStep.some((s) => s.toLowerCase().includes(q)),
  );

  const autoExpandSearch = matchedSurahs.length + matchedDuas.length <= 2;
  const currentPrayer =
    PRAYER_GUIDE_ITEMS.find((p) => p.id === selectedPrayerId) || PRAYER_GUIDE_ITEMS[0];

  return (
    <div
      className="prayer-guide-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div className="prayer-guide-modal">
        <div className="prayer-guide-header">
          <div className="prayer-guide-title-box">
            <span className="prayer-guide-icon" aria-hidden="true">
              🕌
            </span>
            <div>
              <h2 id={titleId} className="prayer-guide-title">
                Namaz Kılavuzu & Rehberi
              </h2>
              <p className="prayer-guide-subtitle">
                Kamet, Âyet-el Kürsî, sünnet/farz rekatları ve zamm-ı sureler
              </p>
            </div>
          </div>
          <button
            type="button"
            className="prayer-guide-close"
            onClick={onClose}
            aria-label="Kapat"
          >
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
          </button>
        </div>

        <div className="prayer-guide-search-wrap">
          <span className="prayer-guide-search-icon" aria-hidden="true">
            🔍
          </span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Sure, dua, kamet veya namaz ara (örn. Ayetel Kürsi, Kamet, İkindi, Kevser)..."
            className="prayer-guide-search-input"
          />
          {search && (
            <button
              type="button"
              className="prayer-guide-search-clear"
              onClick={() => setSearch("")}
              aria-label="Aramayı temizle"
            >
              ✕
            </button>
          )}
        </div>

        {!isSearchActive && (
          <div className="prayer-guide-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "rakats"}
              className={`prayer-tab-btn ${activeTab === "rakats" ? "is-active" : ""}`}
              onClick={() => setActiveTab("rakats")}
            >
              🕋 Rekatlar & Kılınış
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "kamet_tesbihat"}
              className={`prayer-tab-btn ${activeTab === "kamet_tesbihat" ? "is-active" : ""}`}
              onClick={() => setActiveTab("kamet_tesbihat")}
            >
              📢 Kamet & Âyet-el Kürsî
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "surahs"}
              className={`prayer-tab-btn ${activeTab === "surahs" ? "is-active" : ""}`}
              onClick={() => setActiveTab("surahs")}
            >
              📖 Zamm-ı Sureler ({ZAMMI_SURELER.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "duas"}
              className={`prayer-tab-btn ${activeTab === "duas" ? "is-active" : ""}`}
              onClick={() => setActiveTab("duas")}
            >
              🤲 Namaz Duaları ({NAMAZ_DUALARI.length})
            </button>
          </div>
        )}

        <div className="prayer-guide-content" ref={contentRef}>
          {isSearchActive ? (
            <div className="prayer-guide-search-results">
              <div className="search-results-info">"{search}" için bulunan sonuçlar:</div>

              {matchedPrayers.length > 0 && (
                <div className="search-group">
                  <h4 className="search-group-title">🕌 Namazlar</h4>
                  {matchedPrayers.map((item) => (
                    <div key={item.id} className="prayer-card-summary">
                      <div className="prayer-card-header">
                        <strong>{item.title}</strong>
                        <span className="rakat-badge">{item.totalRakats} Rekat</span>
                      </div>
                      <p className="prayer-card-desc">{item.description}</p>
                      <div className="prayer-sections-pills">
                        {item.sections.map((sec, idx) => (
                          <span
                            key={idx}
                            className={`section-pill is-${sec.type} ${sec.hasKametBefore ? "has-kamet" : ""}`}
                          >
                            {sec.hasKametBefore && "🔔 Kamet ➔ "}
                            {sec.name} ({sec.typeLabel})
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {(q.includes("kamet") || q.includes("ayet") || q.includes("tesbih")) && (
                <div className="search-group">
                  <h4 className="search-group-title">📢 Kamet & Tesbihat</h4>
                  <div className="kamet-box highlight-card">
                    <strong>{KAMET_INFO.title}</strong>
                    <p>{KAMET_INFO.rule}</p>
                    <pre className="prayer-reading-box">{KAMET_INFO.turkishReading}</pre>
                  </div>
                  <div className="tesbihat-box highlight-card" style={{ marginTop: "8px" }}>
                    <strong>{TESBIHAT_INFO.title}</strong>
                    <p>{TESBIHAT_INFO.rule}</p>
                    <div className="tesbihat-step-item">
                      <strong>✨ Âyet-el Kürsî (Bakara 255)</strong>
                      <p>Tesbihten hemen önce okunur.</p>
                      <pre className="prayer-reading-box">
                        {TESBIHAT_INFO.steps.find((s) => s.isAyatelKursi)?.turkishReading}
                      </pre>
                    </div>
                  </div>
                </div>
              )}

              {matchedSurahs.length > 0 && (
                <div className="search-group">
                  <h4 className="search-group-title">📖 Zamm-ı Sureler</h4>
                  {matchedSurahs.map((surah) => (
                    <SurahOrDuaCard
                      key={surah.id}
                      item={surah}
                      expanded={expandedItemIds[surah.id] ?? autoExpandSearch}
                      onToggle={() => toggleExpand(surah.id)}
                    />
                  ))}
                </div>
              )}

              {matchedDuas.length > 0 && (
                <div className="search-group">
                  <h4 className="search-group-title">🤲 Dualar</h4>
                  {matchedDuas.map((dua) => (
                    <SurahOrDuaCard
                      key={dua.id}
                      item={dua}
                      expanded={expandedItemIds[dua.id] ?? autoExpandSearch}
                      onToggle={() => toggleExpand(dua.id)}
                    />
                  ))}
                </div>
              )}

              {matchedPrayers.length === 0 &&
                matchedSurahs.length === 0 &&
                matchedDuas.length === 0 && (
                  <div className="prayer-empty-search">
                    <p>Aramanızla eşleşen sure, dua veya namaz bulunamadı.</p>
                  </div>
                )}
            </div>
          ) : (
            <>
              {activeTab === "rakats" && (
                <div className="tab-pane-rakats">
                  <button
                    type="button"
                    className="prayer-rules-toggle"
                    onClick={() => setShowRules((v) => !v)}
                    aria-expanded={showRules}
                  >
                    <span>💡 Farz / Sünnet Kuralları</span>
                    <span className="expand-chevron" aria-hidden="true">
                      {showRules ? "▴" : "▾"}
                    </span>
                  </button>

                  {showRules && (
                    <div className="prayer-rule-banner">
                      <span className="banner-icon" aria-hidden="true">
                        💡
                      </span>
                      <div>
                        <strong>Farz ile Sünnet Arasındaki Temel Farklar:</strong>
                        <p>
                          • <strong>Zamm-ı Sure Kuralı:</strong> Sünnet namazlarda ve vitirde{" "}
                          <u>her rekatta</u> Fatiha'dan sonra zamm-ı sure okunur. Farz namazlarda
                          (öğle, ikindi, akşam, yatsı farzları) zamm-ı sure{" "}
                          <u>yalnızca ilk 2 rekatta</u> okunur; 3. ve 4. rekatlarda{" "}
                          <strong>sadece Fatiha</strong> okunur.
                          <br />• <strong>Kamet:</strong> Yalnızca <strong>Farz</strong> namazlara
                          başlamadan hemen önce erkekler tarafından okunur.
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="prayer-choice-bar">
                    {PRAYER_GUIDE_ITEMS.map((item) => (
                      <button
                        type="button"
                        key={item.id}
                        className={`prayer-choice-pill ${selectedPrayerId === item.id ? "is-selected" : ""}`}
                        onClick={() => setSelectedPrayerId(item.id)}
                      >
                        <strong className="prayer-pill-title">
                          <span className="pill-title-short">{item.title.replace(" Namazı", "")}</span>
                          <span className="pill-title-full">{item.title}</span>
                        </strong>
                        <small>{item.totalRakats} Rekat</small>
                      </button>
                    ))}
                  </div>

                  <div className="selected-prayer-card">
                    <div className="selected-prayer-head">
                      <h3 className="selected-prayer-title">
                        {currentPrayer.title}{" "}
                        <span className="total-rakat-tag">
                          Toplam {currentPrayer.totalRakats} Rekat
                        </span>
                      </h3>
                      <span className="selected-prayer-time">
                        🕒 Vakti: {currentPrayer.timeLabel}
                      </span>
                    </div>

                    <p className="selected-prayer-desc">{currentPrayer.description}</p>

                    <div className="prayer-summary-strip" aria-label="Kılınış özeti">
                      {currentPrayer.sections.map((sec, idx) => (
                        <Fragment key={idx}>
                          {idx > 0 && (
                            <span className="flow-arrow" aria-hidden="true">
                              →
                            </span>
                          )}
                          {sec.hasKametBefore && (
                            <>
                              <span className="prayer-summary-chip is-kamet">🔔 Kamet</span>
                              <span className="flow-arrow" aria-hidden="true">
                                →
                              </span>
                            </>
                          )}
                          <span className={`prayer-summary-chip is-${sec.type}`}>
                            {sec.name}
                          </span>
                        </Fragment>
                      ))}
                    </div>

                    <div className="prayer-steps-box">
                      <div className="steps-header-row">
                        <h4 className="sub-heading" style={{ margin: 0 }}>
                          Adım Adım Kılınış:
                        </h4>
                        <div className="steps-view-switcher" role="group" aria-label="Kılınış görünüm modu">
                          <button
                            type="button"
                            className={`view-switch-btn ${stepViewMode === "flow" ? "is-active" : ""}`}
                            onClick={() => setStepViewMode("flow")}
                          >
                            🔲 Görsel Akış
                          </button>
                          <button
                            type="button"
                            className={`view-switch-btn ${stepViewMode === "text" ? "is-active" : ""}`}
                            onClick={() => setStepViewMode("text")}
                          >
                            📝 Detaylı Cümleler
                          </button>
                        </div>
                      </div>

                      {stepViewMode === "flow" && currentPrayer.rekatFlow ? (
                        <div className="prayer-flow-list">
                          {currentPrayer.rekatFlow.map((step, idx) => (
                            <div
                              key={idx}
                              className={`prayer-flow-item ${step.isKamet ? "is-kamet-item" : ""}`}
                            >
                              {step.sectionTitle && (
                                <div className="flow-section-divider">
                                  <span className="divider-icon">🔹</span>
                                  <span className="divider-text">{step.sectionTitle}</span>
                                </div>
                              )}
                              <div className="flow-step-card">
                                <div className="flow-step-top">
                                  <strong className="flow-step-badge-label">
                                    {step.rekatLabel}
                                  </strong>
                                  {step.note && <span className="flow-step-note">{step.note}</span>}
                                </div>
                                <div className="flow-chips-row">
                                  {step.badges.map((badge, bIdx) => (
                                    <span key={bIdx} className="flow-chip-group">
                                      <span className={`flow-chip ${getChipClass(badge)}`}>
                                        {badge}
                                      </span>
                                      {bIdx < step.badges.length - 1 && (
                                        <span className="flow-arrow" aria-hidden="true">
                                          ➔
                                        </span>
                                      )}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <ol className="steps-ordered-list">
                          {currentPrayer.stepByStep.map((step, idx) => (
                            <li
                              key={idx}
                              className={step.includes("KAMET") ? "step-highlight-kamet" : ""}
                            >
                              {step}
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "kamet_tesbihat" && (
                <KametTesbihatTab expandedItemIds={expandedItemIds} onToggle={toggleExpand} />
              )}

              {activeTab === "surahs" && (
                <div className="tab-pane-surahs">
                  <p className="prayer-tab-hint">
                    📖 Fatiha'dan sonra en az 3 kısa ayet veya 1 uzun ayet okunur; okumak için sureye dokunun.
                  </p>
                  <div className="surahs-list">
                    {ZAMMI_SURELER.map((surah) => (
                      <SurahOrDuaCard
                        key={surah.id}
                        item={surah}
                        expanded={Boolean(expandedItemIds[surah.id])}
                        onToggle={() => toggleExpand(surah.id)}
                      />
                    ))}
                  </div>
                </div>
              )}

              {activeTab === "duas" && (
                <div className="tab-pane-duas">
                  <p className="prayer-tab-hint">
                    🤲 Namazın başlangıcında, oturuşlarda ve vitirde okunan dualar; okumak için seçin.
                  </p>
                  <div className="duas-list">
                    {NAMAZ_DUALARI.map((dua) => (
                      <SurahOrDuaCard
                        key={dua.id}
                        item={dua}
                        expanded={Boolean(expandedItemIds[dua.id])}
                        onToggle={() => toggleExpand(dua.id)}
                      />
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

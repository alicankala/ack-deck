import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  KAMET_INFO,
  NAMAZ_DUALARI,
  PRAYER_GUIDE_ITEMS,
  TESBIHAT_INFO,
  ZAMMI_SURELER,
} from "../../shared/prayerGuideData";
import {
  getGuidePrayerById,
  resolveReaderEntry,
  type GuidePrayerId,
  type GuideReadingRef,
} from "../../shared/prayerGuideHelpers";
import {
  BackArrowIcon,
  GuideItemList,
  GuideReaderBody,
  GuideRulesView,
  GuideTesbihatList,
  PrayerFlowView,
  type GuideListRow,
} from "./PrayerGuideParts";

type DesktopNav = GuidePrayerId | "tesbihat" | "surahs" | "duas" | "rules";
type MobileTab = "vakitler" | "metinler" | "tesbihat";

function SearchIcon() {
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

function CloseIcon() {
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

function getReaderHeading(ref: GuideReadingRef): string {
  if (ref === "surah_picker") return "Zamm-ı Sure Seç";
  if (ref === "rules") return "Temel Kurallar";
  if (ref === "tesbihat") return "Tesbihat Sırası";
  return resolveReaderEntry(ref)?.title ?? "Okuma";
}

export function PrayerGuideModal({
  onClose,
  initialPrayerId = "fajr",
  activePrayerId,
}: {
  onClose: () => void;
  initialPrayerId?: GuidePrayerId;
  activePrayerId?: GuidePrayerId | null;
}) {
  const [desktopNav, setDesktopNav] = useState<DesktopNav>(initialPrayerId);
  const [mobileTab, setMobileTab] = useState<MobileTab>("vakitler");
  const [mobilePrayerId, setMobilePrayerId] = useState<GuidePrayerId>(initialPrayerId);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [readerRef, setReaderRef] = useState<GuideReadingRef | null>(null);

  const mainRef = useRef<HTMLDivElement | null>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (readerRef) {
          setReaderRef(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, readerRef]);

  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [desktopNav, mobileTab, mobilePrayerId, search]);

  const q = search.trim().toLowerCase();
  const isSearchActive = Boolean(q);

  const surahRows = useMemo<GuideListRow[]>(
    () =>
      ZAMMI_SURELER.map((s) => ({
        id: s.id,
        title: s.title,
        subtitle: s.whenRead,
        badge: s.order ? `#${s.order}` : s.categoryLabel,
      })),
    [],
  );

  const duaRows = useMemo<GuideListRow[]>(
    () =>
      NAMAZ_DUALARI.map((d) => ({
        id: d.id,
        title: d.title,
        subtitle: d.whenRead,
        badge: d.categoryLabel,
      })),
    [],
  );

  const searchResults = useMemo(() => {
    if (!q) return { prayers: [] as typeof PRAYER_GUIDE_ITEMS, items: [] as GuideListRow[] };
    const prayers = PRAYER_GUIDE_ITEMS.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.stepByStep.some((s) => s.toLowerCase().includes(q)),
    );
    const items: GuideListRow[] = [];
    if (
      "kamet".includes(q) ||
      KAMET_INFO.title.toLowerCase().includes(q) ||
      KAMET_INFO.turkishReading.toLowerCase().includes(q)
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
        st.title.toLowerCase().includes(q) ||
        st.turkishReading.toLowerCase().includes(q) ||
        st.turkishMeaning.toLowerCase().includes(q) ||
        (st.isAyatelKursi && (q.includes("ayet") || q.includes("kürs") || q.includes("kurs")))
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
      if (
        s.title.toLowerCase().includes(q) ||
        s.turkishReading.toLowerCase().includes(q) ||
        s.turkishMeaning.toLowerCase().includes(q)
      ) {
        items.push({ id: s.id, title: s.title, subtitle: s.whenRead, badge: "Sure" });
      }
    }
    for (const d of NAMAZ_DUALARI) {
      if (
        d.title.toLowerCase().includes(q) ||
        d.turkishReading.toLowerCase().includes(q) ||
        d.turkishMeaning.toLowerCase().includes(q)
      ) {
        items.push({ id: d.id, title: d.title, subtitle: d.whenRead, badge: "Dua" });
      }
    }
    return { prayers, items };
  }, [q]);

  const currentDesktopPrayer =
    desktopNav === "fajr" ||
    desktopNav === "dhuhr" ||
    desktopNav === "asr" ||
    desktopNav === "maghrib" ||
    desktopNav === "isha"
      ? getGuidePrayerById(desktopNav)
      : null;

  const currentMobilePrayer = getGuidePrayerById(mobilePrayerId);

  const selectPrayerFromSearch = (id: GuidePrayerId) => {
    setSearch("");
    setMobileSearchOpen(false);
    setDesktopNav(id);
    setMobilePrayerId(id);
    setMobileTab("vakitler");
    setReaderRef(null);
  };

  const renderSearchPane = () => {
    const hasAny = searchResults.prayers.length > 0 || searchResults.items.length > 0;
    if (!hasAny) {
      return (
        <div className="pg-empty-search">
          "{search.trim()}" için eşleşen sure, dua veya vakit bulunamadı.
        </div>
      );
    }
    return (
      <div className="pg-search-results">
        {searchResults.prayers.length > 0 && (
          <div className="pg-list-pane">
            <div className="pg-pane-head">
              <h3 className="pg-pane-title">Vakitler</h3>
            </div>
            <div className="pg-list-card">
              {searchResults.prayers.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="pg-list-row"
                  onClick={() => selectPrayerFromSearch(p.id as GuidePrayerId)}
                >
                  <div className="pg-list-row-main">
                    <div className="pg-list-row-top">
                      <span className="pg-list-row-title">{p.title}</span>
                      <span className="pg-list-row-badge">{p.totalRakats} Rekat</span>
                    </div>
                    <p className="pg-list-row-sub">{p.timeLabel}</p>
                  </div>
                  <span className="pg-list-row-action">Aç</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {searchResults.items.length > 0 && (
          <GuideItemList
            title="Sureler, Dualar & Tesbihat"
            items={searchResults.items}
            onSelect={(id) => setReaderRef(id)}
          />
        )}
      </div>
    );
  };

  const toggleMobileSearch = () => {
    setMobileSearchOpen((prev) => {
      const next = !prev;
      if (!next) setSearch("");
      return next;
    });
  };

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
      <div className={`prayer-guide-modal pg-shell ${readerRef ? "has-reader" : ""}`}>
        {/* Tek İnce Üst Çubuk */}
        <div className="pg-header">
          <div className="pg-mobile-handle" aria-hidden="true" />
          <div className="pg-header-row">
            {readerRef ? (
              <button
                type="button"
                className="pg-mobile-back-btn"
                onClick={() => setReaderRef(null)}
              >
                <BackArrowIcon /> Geri
              </button>
            ) : null}

            <div className="pg-title-group">
              <h2 id={titleId} className="pg-title">
                {readerRef ? (
                  <>
                    <span className="pg-title-desktop">Namaz Kılavuzu</span>
                    <span className="pg-title-mobile">{getReaderHeading(readerRef)}</span>
                  </>
                ) : (
                  "Namaz Kılavuzu"
                )}
              </h2>
              <span className="pg-subtitle-desktop">Tek kişilik hızlı referans</span>
            </div>

            <div className="pg-header-actions">
              <div className="pg-desktop-search">
                <span className="pg-search-icon">
                  <SearchIcon />
                </span>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Sure, dua, kamet ara…"
                  className="pg-search-input"
                  aria-label="Namaz kılavuzunda ara"
                />
                {search && (
                  <button
                    type="button"
                    className="pg-search-clear"
                    onClick={() => setSearch("")}
                    aria-label="Aramayı temizle"
                  >
                    <CloseIcon />
                  </button>
                )}
              </div>

              {!readerRef && (
                <button
                  type="button"
                  className={`pg-mobile-search-toggle ${mobileSearchOpen ? "is-active" : ""}`}
                  onClick={toggleMobileSearch}
                  aria-label={mobileSearchOpen ? "Aramayı kapat" : "Ara"}
                  aria-pressed={mobileSearchOpen}
                >
                  <SearchIcon />
                </button>
              )}

              <button
                type="button"
                className="prayer-guide-close"
                onClick={onClose}
                aria-label="Kapat"
              >
                <CloseIcon />
              </button>
            </div>
          </div>

          {/* Mobil Arama veya 3 Temiz Sekme (Reader açıkken gizlenir) */}
          {!readerRef && (
            <div className="pg-mobile-subbar">
              {mobileSearchOpen ? (
                <div className="pg-mobile-search-box">
                  <span className="pg-search-icon">
                    <SearchIcon />
                  </span>
                  <input
                    ref={mobileSearchInputRef}
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Sure, dua, kamet veya vakit ara…"
                    className="pg-search-input pg-mobile-search-input"
                    aria-label="Namaz kılavuzunda ara"
                  />
                  {search && (
                    <button
                      type="button"
                      className="pg-search-clear"
                      onClick={() => setSearch("")}
                      aria-label="Aramayı temizle"
                    >
                      <CloseIcon />
                    </button>
                  )}
                </div>
              ) : (
                <div className="pg-mobile-tabs" role="tablist" aria-label="Kılavuz bölümleri">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mobileTab === "vakitler"}
                    className={`pg-mobile-tab ${mobileTab === "vakitler" ? "is-active" : ""}`}
                    onClick={() => setMobileTab("vakitler")}
                  >
                    Vakitler
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mobileTab === "metinler"}
                    className={`pg-mobile-tab ${mobileTab === "metinler" ? "is-active" : ""}`}
                    onClick={() => setMobileTab("metinler")}
                  >
                    Sure & Dua
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mobileTab === "tesbihat"}
                    className={`pg-mobile-tab ${mobileTab === "tesbihat" ? "is-active" : ""}`}
                    onClick={() => setMobileTab("tesbihat")}
                  >
                    Tesbihat
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Gövde: Masaüstünde 2 Sütun + Kaymasız Sağ Çekmece, Mobilde Ferah Tek Sütun */}
        <div className="pg-body">
          <aside className="pg-sidebar" aria-label="Namaz kılavuzu menüsü">
            <div className="pg-nav-group">
              <div className="pg-nav-heading">Vakitler</div>
              {PRAYER_GUIDE_ITEMS.map((item) => {
                const isSelected = !isSearchActive && desktopNav === item.id;
                const isCurrent = activePrayerId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`pg-nav-item ${isSelected ? "is-active" : ""}`}
                    onClick={() => {
                      setSearch("");
                      setDesktopNav(item.id as GuidePrayerId);
                      setMobilePrayerId(item.id as GuidePrayerId);
                      setReaderRef(null);
                    }}
                  >
                    <span className="pg-nav-label">
                      {isCurrent && <span className="pg-live-dot" aria-label="Aktif vakit" />}
                      <span>{item.title.replace(" Namazı", "")}</span>
                    </span>
                    <span className="pg-nav-badge">{item.totalRakats}</span>
                  </button>
                );
              })}
            </div>

            <div className="pg-nav-group pg-nav-group-bordered">
              <div className="pg-nav-heading">Kaynaklar</div>
              <button
                type="button"
                className={`pg-nav-item ${!isSearchActive && desktopNav === "tesbihat" ? "is-active" : ""}`}
                onClick={() => {
                  setSearch("");
                  setDesktopNav("tesbihat");
                  setReaderRef(null);
                }}
              >
                <span className="pg-nav-label">Kamet & Tesbihat</span>
              </button>
              <button
                type="button"
                className={`pg-nav-item ${!isSearchActive && desktopNav === "surahs" ? "is-active" : ""}`}
                onClick={() => {
                  setSearch("");
                  setDesktopNav("surahs");
                  setReaderRef(null);
                }}
              >
                <span className="pg-nav-label">Zamm-ı Sureler</span>
                <span className="pg-nav-badge">{ZAMMI_SURELER.length}</span>
              </button>
              <button
                type="button"
                className={`pg-nav-item ${!isSearchActive && desktopNav === "duas" ? "is-active" : ""}`}
                onClick={() => {
                  setSearch("");
                  setDesktopNav("duas");
                  setReaderRef(null);
                }}
              >
                <span className="pg-nav-label">Namaz Duaları</span>
                <span className="pg-nav-badge">{NAMAZ_DUALARI.length}</span>
              </button>
              <button
                type="button"
                className={`pg-nav-item ${!isSearchActive && desktopNav === "rules" ? "is-active" : ""}`}
                onClick={() => {
                  setSearch("");
                  setDesktopNav("rules");
                  setReaderRef(null);
                }}
              >
                <span className="pg-nav-label">Temel Kurallar</span>
              </button>
            </div>
          </aside>

          <div className="pg-main" ref={mainRef}>
            {/* Masaüstü İçerik */}
            <div className="pg-desktop-content">
              {isSearchActive ? (
                renderSearchPane()
              ) : currentDesktopPrayer ? (
                <PrayerFlowView
                  prayer={currentDesktopPrayer}
                  isActivePrayer={activePrayerId === currentDesktopPrayer.id}
                  onOpenReader={(ref) => setReaderRef(ref)}
                />
              ) : desktopNav === "tesbihat" ? (
                <GuideTesbihatList onSelect={(ref) => setReaderRef(ref)} />
              ) : desktopNav === "surahs" ? (
                <GuideItemList
                  title="Zamm-ı Sureler"
                  subtitle="Fatiha'dan sonra okunan kısa sureler; okumak için seçin."
                  items={surahRows}
                  onSelect={(ref) => setReaderRef(ref)}
                />
              ) : desktopNav === "duas" ? (
                <GuideItemList
                  title="Namaz Duaları"
                  subtitle="Başlangıç, oturuş ve vitir duaları; okumak için seçin."
                  items={duaRows}
                  onSelect={(ref) => setReaderRef(ref)}
                />
              ) : (
                <GuideRulesView />
              )}
            </div>

            {/* Mobil İçerik */}
            <div className="pg-mobile-content">
              {readerRef ? (
                <GuideReaderBody key={readerRef} readerRef={readerRef} />
              ) : isSearchActive ? (
                renderSearchPane()
              ) : mobileTab === "vakitler" ? (
                <div className="pg-mobile-vakitler">
                  <div className="pg-mobile-prayer-grid" role="tablist" aria-label="Namaz vakitleri">
                    {PRAYER_GUIDE_ITEMS.map((item) => {
                      const isSelected = mobilePrayerId === item.id;
                      const isCurrent = activePrayerId === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="tab"
                          aria-selected={isSelected}
                          className={`pg-mobile-prayer-btn ${isSelected ? "is-selected" : ""}`}
                          onClick={() => {
                            setMobilePrayerId(item.id as GuidePrayerId);
                            setDesktopNav(item.id as GuidePrayerId);
                          }}
                        >
                          <span className="pg-mobile-prayer-name">
                            {isCurrent && <span className="pg-live-dot" aria-hidden="true" />}
                            {item.title.replace(" Namazı", "")}
                          </span>
                          <span className="pg-mobile-prayer-count">{item.totalRakats}</span>
                        </button>
                      );
                    })}
                  </div>

                  <PrayerFlowView
                    prayer={currentMobilePrayer}
                    isActivePrayer={activePrayerId === currentMobilePrayer.id}
                    onOpenReader={(ref) => setReaderRef(ref)}
                  />
                </div>
              ) : mobileTab === "metinler" ? (
                <div className="pg-mobile-stack">
                  <GuideItemList
                    title="Zamm-ı Sureler"
                    subtitle="Fatiha ve kısa sureler."
                    items={surahRows}
                    onSelect={(ref) => setReaderRef(ref)}
                  />
                  <GuideItemList
                    title="Namaz Duaları"
                    subtitle="Sübhaneke, oturuş ve vitir duaları."
                    items={duaRows}
                    onSelect={(ref) => setReaderRef(ref)}
                  />
                </div>
              ) : (
                <div className="pg-mobile-stack">
                  <GuideTesbihatList onSelect={(ref) => setReaderRef(ref)} />
                  <GuideRulesView />
                </div>
              )}
            </div>
          </div>

          {/* Masaüstü Kaymasız Sağ Okuma Çekmecesi */}
          {readerRef && (
            <div
              className="pg-drawer-backdrop"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setReaderRef(null);
              }}
            >
              <div className="pg-drawer" role="region" aria-label={getReaderHeading(readerRef)}>
                <div className="pg-drawer-head">
                  <h3 className="pg-drawer-title">{getReaderHeading(readerRef)}</h3>
                  <button
                    type="button"
                    className="pg-drawer-close"
                    onClick={() => setReaderRef(null)}
                  >
                    Kapat ×
                  </button>
                </div>
                <div className="pg-drawer-body">
                  <GuideReaderBody key={readerRef} readerRef={readerRef} />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

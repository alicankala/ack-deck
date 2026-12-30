import { useEffect, useState } from "react";
import { Icon, type IconName } from "./Icon";

export type MobileTabId = "today" | "routine" | "sports";
export type MobileDrawerPageId = "notes" | "focus" | "subscriptions" | "media" | "ai" | "settings";

const primaryTabs: { id: MobileTabId; label: string; icon: IconName }[] = [
  { id: "today", label: "Plan", icon: "home" },
  { id: "routine", label: "Rutin", icon: "clock" },
  { id: "sports", label: "Spor", icon: "trophy" },
];

const drawerItems: { id: MobileDrawerPageId; label: string; desc: string; icon: IconName; tone: string }[] = [
  { id: "notes", label: "Notlar", desc: "Kişisel notlar ve ekler", icon: "note", tone: "accent" },
  { id: "focus", label: "Pomodoro", desc: "Odak sayacı ve geçmiş", icon: "clock", tone: "success" },
  { id: "subscriptions", label: "Abonelikler", desc: "Düzenli ödemeler ve bütçe", icon: "card", tone: "warning" },
  { id: "media", label: "Koleksiyon", desc: "Film, dizi, kitap, oyun", icon: "layers", tone: "purple" },
  { id: "ai", label: "ACK AI", desc: "Kişisel asistan", icon: "spark", tone: "accent" },
  { id: "settings", label: "Ayarlar", desc: "Tema, konum, bildirim ve kilit", icon: "settings", tone: "neutral" },
];

export function MobileNav({
  page,
  onChange,
}: {
  page: string;
  onChange: (page: string) => void;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  const isDrawerPage = drawerItems.some((item) => item.id === page) || page === "send";

  function handleSelect(target: string) {
    setDrawerOpen(false);
    onChange(target);
  }

  return (
    <>
      <div className="mobile-dock-wrap">
        <nav className="mobile-nav" aria-label="Ana menü">
          {primaryTabs.map((tab) => {
            const active =
              page === tab.id ||
              (tab.id === "today" && ["tasks", "plan", "calendar"].includes(page)) ||
              (tab.id === "routine" && page === "prayer");
            return (
              <button
                type="button"
                key={tab.id}
                className={`mobile-nav-btn ${active ? "is-active" : ""}`}
                aria-current={active ? "page" : undefined}
                onClick={() => handleSelect(tab.id)}
              >
                <Icon name={tab.icon} size={22} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          className={`mobile-more-fab ${isDrawerPage || drawerOpen ? "is-active" : ""}`}
          aria-label="Diğer ekranlar"
          aria-expanded={drawerOpen}
          aria-haspopup="dialog"
          onClick={() => setDrawerOpen((prev) => !prev)}
        >
          <Icon name="grid" size={20} />
        </button>
      </div>

      {drawerOpen && (
        <div
          className="mobile-more-backdrop"
          role="presentation"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="mobile-more-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Diğer ekranlar"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mobile-more-handle" aria-hidden="true" />
            <div className="mobile-more-list">
              {drawerItems.map((item) => {
                const active = page === item.id || (item.id === "media" && page === "send");
                return (
                  <button
                    type="button"
                    key={item.id}
                    className={`mobile-more-item ${active ? "is-active" : ""}`}
                    onClick={() => handleSelect(item.id)}
                  >
                    <span className={`mobile-more-icon tone-${item.tone}`}>
                      <Icon name={item.icon} size={19} />
                    </span>
                    <span className="mobile-more-text">
                      <strong>{item.label}</strong>
                      <small>{item.desc}</small>
                    </span>
                    <span className="mobile-more-chevron" aria-hidden="true">
                      <Icon name="chevron" size={16} />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

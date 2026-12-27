import type { WheelEvent } from "react";
import { Icon, type IconName } from "./Icon";

export type Page =
  | "home"
  | "tasks"
  | "calendar"
  | "notes"
  | "media"
  | "projects"
  | "ai"
  | "subscriptions"
  | "inbox"
  | "settings";

const navigationItems: { id: Page; label: string; icon: IconName }[] = [
  { id: "home", label: "Ana Sayfa", icon: "home" },
  { id: "notes", label: "Notlar", icon: "note" },
  { id: "media", label: "Koleksiyon", icon: "archive" },
  { id: "subscriptions", label: "Abonelikler", icon: "archive" },
  { id: "projects", label: "Atölye", icon: "folder" },
  { id: "inbox", label: "Gelenler", icon: "files" },
];

export function Sidebar({ activePage, onNavigate }: { activePage: Page; onNavigate: (page: Page) => void }) {
  const effectiveActive: Page = activePage === "tasks" ? "home" : activePage;
  const handleWheel = (e: WheelEvent<HTMLElement>) => {
    if (e.ctrlKey || e.deltaY === 0) return;
    const nav = e.currentTarget.querySelector(".sidebar-nav") as HTMLElement | null;
    if (nav && nav.scrollHeight > nav.clientHeight + 1) {
      const canScrollDown = e.deltaY > 0 && nav.scrollTop + nav.clientHeight < nav.scrollHeight - 1;
      const canScrollUp = e.deltaY < 0 && nav.scrollTop > 0;
      if (canScrollDown || canScrollUp) return;
    }
    const main = document.querySelector(".main-content") as HTMLElement | null;
    if (main && main.scrollHeight > main.clientHeight + 1) {
      main.scrollBy({ top: e.deltaY });
    }
  };
  return (
    <aside className="sidebar" onWheel={handleWheel}>
      <div className="brand" aria-label="ACKDeck" data-tauri-drag-region="deep">
        <img className="brand-mark" src="/ack-mark.svg" alt="ACK" />
        <div className="brand-copy">
          <strong>ACKDeck</strong>
        </div>
      </div>
      <nav className="sidebar-nav" aria-label="Ana menü">
        {navigationItems.map(item => (
          <button
            key={item.id}
            type="button"
            aria-label={item.label}
            title={item.label}
            className={`nav-item ${effectiveActive === item.id ? "active" : ""}`}
            aria-current={effectiveActive === item.id ? "page" : undefined}
            onClick={() => onNavigate(item.id)}
          >
            <Icon name={item.icon} size={19} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-line" />
        <button
          type="button"
          className={`nav-item ${activePage === "settings" ? "active" : ""}`}
          aria-label="Ayarlar"
          title="Ayarlar"
          aria-current={activePage === "settings" ? "page" : undefined}
          onClick={() => onNavigate("settings")}
        >
          <Icon name="settings" size={19} />
          <span>Ayarlar</span>
        </button>
      </div>
    </aside>
  );
}

import { Icon, type IconName } from "./Icon";

export type MobileTabId = "today" | "notes" | "media" | "send";

const tabs: { id: MobileTabId; label: string; icon: IconName }[] = [
  { id: "today", label: "Akış", icon: "checkCircle" },
  { id: "notes", label: "Notlar", icon: "note" },
  { id: "media", label: "Koleksiyon", icon: "archive" },
  { id: "send", label: "Gönder", icon: "send" },
];

export function MobileNav({
  page,
  onChange,
}: {
  page: string;
  onChange: (page: string) => void;
}) {
  return (
    <nav className="mobile-nav" aria-label="Ana menü">
      {tabs.map((tab) => {
        const active =
          page === tab.id ||
          (tab.id === "today" && ["tasks", "plan", "calendar"].includes(page)) ||
          (tab.id === "notes" && page === "subscriptions") ||
          (tab.id === "send" && ["send", "inbox", "settings", "work"].includes(page));
        return (
          <button
            type="button"
            key={tab.id}
            className={`mobile-nav-btn ${active ? "is-active" : ""}`}
            aria-current={active ? "page" : undefined}
            onClick={() => onChange(tab.id)}
          >
            <Icon name={tab.icon} size={24} />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

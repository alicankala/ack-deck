import { Icon, type IconName } from "./Icon";

export type MobileTabId = "today" | "routine" | "notes" | "send";

const tabs: { id: MobileTabId; label: string; icon: IconName }[] = [
  { id: "today", label: "Plan", icon: "calendar" },
  { id: "routine", label: "Rutin", icon: "clock" },
  { id: "notes", label: "Arşiv", icon: "archive" },
  { id: "send", label: "Motor", icon: "grid" },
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
          (tab.id === "routine" && ["routine", "focus", "prayer"].includes(page)) ||
          (tab.id === "notes" && (page === "subscriptions" || page === "media")) ||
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

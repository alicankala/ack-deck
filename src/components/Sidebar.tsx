import { useEffect, useRef, type WheelEvent } from "react";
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
  { id: "media", label: "Koleksiyon", icon: "layers" },
  { id: "subscriptions", label: "Abonelikler", icon: "creditCard" },
  { id: "projects", label: "Atölye", icon: "folder" },
  { id: "inbox", label: "Gelenler", icon: "files" },
];

export function Sidebar({ activePage, onNavigate }: { activePage: Page; onNavigate: (page: Page) => void }) {
  const effectiveActive: Page = activePage === "tasks" ? "home" : activePage;
  const scrollAnimRef = useRef<{
    rafId: number | null;
    targetTop: number;
    lastTime: number;
    lastAppliedTop: number;
    el: HTMLElement | null;
  }>({ rafId: null, targetTop: 0, lastTime: 0, lastAppliedTop: 0, el: null });

  useEffect(() => {
    const state = scrollAnimRef.current;
    return () => {
      if (state.rafId !== null) {
        cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
    };
  }, []);

  const handleWheel = (e: WheelEvent<HTMLElement>) => {
    if (e.ctrlKey || e.deltaY === 0) return;
    const nav = e.currentTarget.querySelector(".sidebar-nav") as HTMLElement | null;
    if (nav && nav.scrollHeight > nav.clientHeight + 1) {
      const canScrollDown = e.deltaY > 0 && nav.scrollTop + nav.clientHeight < nav.scrollHeight - 1;
      const canScrollUp = e.deltaY < 0 && nav.scrollTop > 0;
      if (canScrollDown || canScrollUp) return;
    }
    const main = document.querySelector(".main-content") as HTMLElement | null;
    if (!main || main.scrollHeight <= main.clientHeight + 1) return;

    const delta =
      e.deltaMode === 1
        ? e.deltaY * 32
        : e.deltaMode === 2
          ? e.deltaY * main.clientHeight
          : e.deltaY;

    const maxScroll = Math.max(0, main.scrollHeight - main.clientHeight);
    const state = scrollAnimRef.current;

    // Trackpad micro-deltas: direct 1:1 scroll without lag
    if (e.deltaMode === 0 && Math.abs(delta) < 40 && state.rafId === null) {
      main.scrollTop = Math.min(maxScroll, Math.max(0, main.scrollTop + delta));
      return;
    }

    if (state.rafId === null || state.el !== main) {
      state.targetTop = main.scrollTop;
      state.lastAppliedTop = main.scrollTop;
      state.el = main;
    }

    state.targetTop = Math.min(maxScroll, Math.max(0, state.targetTop + delta));

    if (state.rafId !== null) return;

    state.lastTime = performance.now();
    const step = (now: number) => {
      const el = state.el;
      if (!el) {
        state.rafId = null;
        return;
      }
      // Stop if something else scrolled .main-content externally
      if (Math.abs(el.scrollTop - state.lastAppliedTop) > 2) {
        state.rafId = null;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - state.lastTime) / 1000));
      state.lastTime = now;

      const diff = state.targetTop - el.scrollTop;
      if (Math.abs(diff) < 0.5) {
        el.scrollTop = state.targetTop;
        state.lastAppliedTop = el.scrollTop;
        state.rafId = null;
        return;
      }

      const factor = 1 - Math.exp(-15 * dt);
      el.scrollTop += diff * factor;
      state.lastAppliedTop = el.scrollTop;
      state.rafId = requestAnimationFrame(step);
    };

    state.rafId = requestAnimationFrame(step);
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

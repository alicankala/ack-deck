import { useState, useEffect } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { runDesktopSoftRefresh } from "../desktopRefresh";

import { Icon, type IconName } from "./Icon";
import { MechControlWidget } from "./MechControlWidget";
import type { Page } from "../navigation";

const navigationItems: { id: Page; label: string; icon: IconName }[] = [
  { id: "home", label: "Ana Sayfa", icon: "home" },
  { id: "notes", label: "Notlar", icon: "note" },
  { id: "media", label: "Koleksiyon", icon: "layers" },
  { id: "subscriptions", label: "Abonelikler", icon: "creditCard" },
  { id: "ai", label: "ACK AI", icon: "spark" },
];

export function TitleBar({ page, onNavigate, onNotice, leftSlot, children }: {
  leftSlot?: React.ReactNode;
  children?: React.ReactNode;
  page: Page;
  onNavigate: (page: Page) => void;
  onNotice?: (message: string) => void;
}) {
  const active = page === "tasks" || page === "calendar" ? "home" : page;
  const [isMaximized, setIsMaximized] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const inTauri = isTauri();

  useEffect(() => {
    if (!inTauri) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    try {
      const win = getCurrentWindow();
      win.isMaximized().then((max) => {
        if (!disposed) setIsMaximized(max);
      }).catch(() => {});
      win.onResized(() => {
        if (!disposed) {
          win.isMaximized().then((max) => {
            if (!disposed) setIsMaximized(max);
          }).catch(() => {});
        }
      }).then((u) => {
        if (disposed) {
          u();
        } else {
          unlisten = u;
        }
      }).catch(() => {});
    } catch {}
    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, [inTauri]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F5" || (e.ctrlKey && e.key.toLowerCase() === "r")) {
        e.preventDefault();
        setRefreshing(true);
        setTimeout(() => {
          window.location.reload();
        }, 180);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleRefresh = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (e.shiftKey) {
      setRefreshing(true);
      setTimeout(() => {
        window.location.reload();
      }, 180);
      return;
    }
    if (refreshing) return;
    setRefreshing(true);
    void runDesktopSoftRefresh(onNotice).finally(() => {
      setRefreshing(false);
    });
  };

  const handleMinimize = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!inTauri) return;
    try {
      await invoke("window_minimize");
    } catch {
      try {
        await getCurrentWindow().minimize();
      } catch {}
    }
  };

  const handleToggleMaximize = async (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!inTauri) return;
    try {
      const max = await invoke<boolean>("window_toggle_maximize");
      setIsMaximized(max);
    } catch {
      try {
        const win = getCurrentWindow();
        await win.toggleMaximize();
        setIsMaximized(await win.isMaximized());
      } catch {}
    }
  };

  const handleClose = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!inTauri) return;
    try {
      await invoke("window_close");
    } catch {
      try {
        await getCurrentWindow().close();
      } catch {}
    }
  };

  return (
    <header className="desktop-window-bar" aria-label="Pencere Çubuğu">
      <div className="window-left-slot">
        <div className="window-brand" data-tauri-drag-region="deep">
          <img src="/ack-mark.svg" alt="" /><strong>ACKDeck</strong>
        </div>
        {leftSlot}
        <div className="window-drag-region" data-tauri-drag-region="deep" />
      </div>
      <nav className="window-tabs" aria-label="Ana menü">
        {navigationItems.map(({ id, label, icon }) => (
          <button key={id} type="button" aria-label={label} title={label}
            aria-current={active === id ? "page" : undefined}
            onClick={() => onNavigate(id)}>
            <Icon name={icon} size={18} /><span>{label}</span>
          </button>
        ))}
      </nav>
      <div className="window-market-slot">
        <div className="window-drag-region" data-tauri-drag-region="deep" />
        {children}
        <MechControlWidget onNotice={onNotice} />
      </div>
      <div
        className="window-controls-cluster"
        aria-label="Pencere Kontrolleri"
      >
        <button type="button" className="window-ctrl-btn window-tool-btn" aria-label="Ayarlar" title="Ayarlar"
          aria-current={page === "settings" ? "page" : undefined} onClick={() => onNavigate("settings")}>
          <Icon name="settings" size={17} />
        </button>
        <button
          type="button"
          className={`window-ctrl-btn window-tool-btn btn-refresh ${refreshing ? "spinning" : ""}`}
          onClick={handleRefresh}
          disabled={refreshing}
          title="Yenile (Sert yenileme: Shift+Tık veya F5)"
          aria-label="Yenile"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M13.5 8a5.5 5.5 0 1 1-5.5-5.5c1.54 0 3.01.62 4.12 1.68L13.5 5.5" />
            <path d="M13.5 2.2v3.3h-3.3" />
          </svg>
        </button>
        <span className="window-controls-divider" aria-hidden="true" />
        <button
          type="button"
          className="window-ctrl-btn btn-min"
          onClick={handleMinimize}
          title="Simge Durumuna Küçült"
          aria-label="Küçült"
        >
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
            <line x1="2" y1="6.5" x2="11" y2="6.5" />
          </svg>
        </button>
        <button
          type="button"
          className="window-ctrl-btn btn-max"
          onClick={handleToggleMaximize}
          title={isMaximized ? "Önceki Boyut" : "Ekranı Kapla"}
          aria-label={isMaximized ? "Önceki Boyut" : "Ekranı Kapla"}
        >
          {isMaximized ? (
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="4" width="7" height="7" rx="1.2" />
              <path d="M4.2 4V2.8C4.2 2.25 4.65 1.8 5.2 1.8H10.2C10.75 1.8 11.2 2.25 11.2 2.8V7.8C11.2 8.35 10.75 8.8 10.2 8.8H9" />
            </svg>
          ) : (
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="2" width="9" height="9" rx="1.5" />
            </svg>
          )}
        </button>
        <button
          type="button"
          className="window-ctrl-btn btn-close"
          onClick={handleClose}
          title="Kapat"
          aria-label="Kapat"
        >
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" aria-hidden="true">
            <line x1="2.5" y1="2.5" x2="10.5" y2="10.5" />
            <line x1="10.5" y1="2.5" x2="2.5" y2="10.5" />
          </svg>
        </button>
      </div>
    </header>
  );
}

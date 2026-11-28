import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { availableMonitors, currentMonitor, getCurrentWindow, monitorFromPoint } from "@tauri-apps/api/window";
import {
  DISPLAY_SCALES,
  displayScaleFor,
  monitorKey,
  readDisplayPreferences,
  saveMonitorScale,
  stepDisplayScale,
  type DisplayPreferences,
  type DisplayScale,
} from "./displayScaleStore";
import { observeMonitor } from "./monitorObserver";

type DisplayState = {
  key: string | null;
  label: string;
  scale: DisplayScale;
  change: (scale: DisplayScale | null) => boolean;
  step: (delta: -1 | 1) => boolean;
};

const DisplayContext = createContext<DisplayState>({
  key: null,
  label: "Ekran bilgisi alınamadı",
  scale: 100,
  change: () => false,
  step: () => false,
});

export function useDisplayScale() {
  return useContext(DisplayContext);
}

export function DisplayScaleProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState<DisplayPreferences>(() => {
    try {
      return readDisplayPreferences();
    } catch {
      return { defaultScale: 100, monitors: {} };
    }
  });
  const [display, setDisplay] = useState({ key: null as string | null, label: "Ekran bilgisi alınıyor…" });
  const [zoomHud, setZoomHud] = useState<number | null>(null);
  const hudTimerRef = useRef<number | null>(null);

  const scale = displayScaleFor(preferences, display.key);
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const keyRef = useRef(display.key);
  keyRef.current = display.key;

  const showZoomHud = useCallback((nextScale: number) => {
    setZoomHud(nextScale);
    if (hudTimerRef.current !== null) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => {
      setZoomHud(null);
      hudTimerRef.current = null;
    }, 1100);
  }, []);

  useEffect(() => {
    return () => {
      if (hudTimerRef.current !== null) window.clearTimeout(hudTimerRef.current);
    };
  }, []);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--ui-scale", String(scale / 100));
    root.dataset.uiScale = String(scale);
    return () => {
      root.style.removeProperty("--ui-scale");
      delete root.dataset.uiScale;
    };
  }, [scale]);

  useEffect(() => {
    let win: ReturnType<typeof getCurrentWindow>;
    try {
      win = getCurrentWindow();
    } catch {
      setDisplay({ key: null, label: "Ekran bilgisi alınamadı" });
      return;
    }
    let active = true;
    let lastKey: string | null = null;
    const stop = observeMonitor(
      {
        read: async () => {
          try {
            const [position, size] = await Promise.all([win.outerPosition(), win.outerSize()]);
            return (await monitorFromPoint(position.x + size.width / 2, position.y + size.height / 2)) ?? (await currentMonitor());
          } catch {
            return currentMonitor();
          }
        },
        subscribe: changed => [win.onMoved(changed), win.onResized(changed), win.onScaleChanged(changed)],
      },
      monitor => {
        if (!monitor) {
          lastKey = null;
          setDisplay(old => (old.key === null && old.label === "Ekran bilgisi alınamadı" ? old : { key: null, label: "Ekran bilgisi alınamadı" }));
          return;
        }
        const key = monitorKey(monitor);
        if (lastKey === key) return;
        lastKey = key;
        setDisplay(old => (old.key === key ? old : { key, label: "Geçerli ekran" }));
        void availableMonitors()
          .then(monitors => {
            if (!active) return;
            const index = monitors.findIndex(item => monitorKey(item) === key);
            const label = index >= 0 ? `Ekran ${index + 1}` : "Geçerli ekran";
            setDisplay(old => (old.key === key && old.label !== label ? { key, label } : old));
          })
          .catch(() => {});
      },
    );
    return () => {
      active = false;
      stop();
    };
  }, []);

  const change = useCallback((value: DisplayScale | null) => {
    const activeKey = keyRef.current;
    if (!activeKey) return false;
    try {
      setPreferences(saveMonitorScale(activeKey, value));
      return true;
    } catch {
      return false;
    }
  }, []);

  const step = useCallback(
    (delta: -1 | 1) => {
      const next = stepDisplayScale(scaleRef.current, delta);
      if (next === scaleRef.current) {
        showZoomHud(next);
        return true;
      }
      const ok = change(next);
      if (ok) showZoomHud(next);
      return ok;
    },
    [change, showZoomHud],
  );

  useEffect(() => {
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey || event.altKey || !keyRef.current) return;
      if (event.deltaY === 0) return;
      event.preventDefault();
      step(event.deltaY < 0 ? 1 : -1);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.altKey || event.metaKey || !keyRef.current) return;
      if (event.key === "+" || event.key === "=" || event.code === "NumpadAdd") {
        event.preventDefault();
        step(1);
      } else if (event.key === "-" || event.key === "_" || event.code === "NumpadSubtract") {
        event.preventDefault();
        step(-1);
      } else if (event.key === "0" || event.code === "Numpad0") {
        event.preventDefault();
        if (change(null)) showZoomHud(100);
      }
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [change, showZoomHud, step]);

  return (
    <DisplayContext.Provider value={{ ...display, scale, change, step }}>
      {children}
      {zoomHud !== null && (
        <div className="display-scale-hud" role="status" aria-live="polite">
          Ölçek %{zoomHud}
          {zoomHud === DISPLAY_SCALES[0] ? " (Min)" : zoomHud === DISPLAY_SCALES[DISPLAY_SCALES.length - 1] ? " (Maks)" : ""}
        </div>
      )}
    </DisplayContext.Provider>
  );
}

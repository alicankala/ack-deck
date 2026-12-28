import "@fontsource-variable/inter";
import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { isDevPreviewEnabled } from "./devPreview";
import { MobileLockScreen } from "./MobileLockScreen";
import { initAutoLockListener, isSecurityLocked } from "./mobileSecurity";
import { prefetchState } from "./store";
import "./style.css";
import "./styles/mobile-lock.css";

const loadMobileApp = () => import("./MobileApp");
const MobileApp = lazy(loadMobileApp);

const initialLocked = !(import.meta.env.DEV && isDevPreviewEnabled()) && isSecurityLocked();
if (!initialLocked && !(import.meta.env.DEV && isDevPreviewEnabled())) {
  void loadMobileApp();
  void prefetchState().catch(() => {});
}

function Root() {
  const [isLocked, setIsLocked] = useState(initialLocked);
  const [hasUnlockedOnce, setHasUnlockedOnce] = useState(() => !initialLocked);

  useEffect(() => {
    const cleanup = initAutoLockListener();
    const handleLockState = () => {
      const locked = !(import.meta.env.DEV && isDevPreviewEnabled()) && isSecurityLocked();
      setIsLocked(locked);
      if (!locked) setHasUnlockedOnce(true);
    };
    window.addEventListener("ack-mobile-lock-state-changed", handleLockState);
    return () => {
      cleanup();
      window.removeEventListener("ack-mobile-lock-state-changed", handleLockState);
    };
  }, []);

  useEffect(() => {
    if (!isLocked || hasUnlockedOnce) return;
    // Start warming the main app chunk and local IndexedDB right after Face ID prompt fires
    const timer = window.setTimeout(() => {
      void loadMobileApp();
      void prefetchState().catch(() => {});
    }, 120);
    return () => window.clearTimeout(timer);
  }, [isLocked, hasUnlockedOnce]);

  return (
    <>
      {hasUnlockedOnce && (
        <Suspense
          fallback={
            <main className="mobile-app" style={{ background: "var(--app-bg)", minHeight: "100vh" }} />
          }
        >
          <MobileApp isLocked={isLocked} setIsLocked={setIsLocked} />
        </Suspense>
      )}
      {isLocked && (
        <MobileLockScreen
          onUnlock={() => {
            setHasUnlockedOnce(true);
            setIsLocked(false);
          }}
        />
      )}
    </>
  );
}

try {
  const t = localStorage.getItem("ack-deck.mobile-theme");
  if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t);
} catch {}

if ("serviceWorker" in navigator) {
  let pendingReload = false;
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker
    .register("/sw.js")
    .then(reg => {
      // Delay SW update check slightly so it never competes with first paint / Face ID
      window.setTimeout(() => void reg.update().catch(() => {}), 3000);
    })
    .catch(() => {});
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController) {
      pendingReload = true;
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (pendingReload && !document.hidden && !isSecurityLocked()) {
      pendingReload = false;
      window.location.reload();
    }
  });
}

createRoot(document.getElementById("root")!).render(<Root />);

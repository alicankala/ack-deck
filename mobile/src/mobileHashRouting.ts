import { useEffect, useRef } from "react";
import type { CloudRecord } from "../../shared/phone";

export function useMobileHashRouting(params: {
  setPage: (p: string) => void;
  setRoutineTab: (t: "daily" | "focus") => void;
  setNotesTab: (t: "notes" | "subscriptions" | "media") => void;
  setSendTab: (t: "deck" | "send" | "ai") => void;
  setNotificationTask: (id: string | null) => void;
}) {
  const { setPage, setRoutineTab, setNotesTab, setSendTab, setNotificationTask } = params;

  useEffect(() => {
    function handleHashRoute(urlOrHash?: string) {
      let hashStr = "";
      if (typeof urlOrHash === "string") {
        const idx = urlOrHash.indexOf("#");
        hashStr = idx !== -1 ? urlOrHash.slice(idx + 1) : urlOrHash;
      } else {
        hashStr = location.hash.startsWith("#") ? location.hash.slice(1) : location.hash;
      }
      if (!hashStr) return;

      if (hashStr === "prayer" || hashStr.startsWith("prayer")) {
        setPage("routine");
        setRoutineTab("focus");
        setTimeout(() => {
          document.querySelector(".mobile-prayer-card")?.scrollIntoView({ behavior: "smooth" });
        }, 200);
        return;
      }

      const urlParams = new URLSearchParams(hashStr);
      const task = urlParams.get("task");
      if (task) {
        setNotificationTask(task);
        setPage("today");
        return;
      }

      const p = urlParams.get("page");
      if (p === "prayer") {
        setPage("routine");
        setRoutineTab("focus");
        setTimeout(() => {
          document.querySelector(".mobile-prayer-card")?.scrollIntoView({ behavior: "smooth" });
        }, 200);
      } else if (p === "routine") {
        setPage("routine");
        setRoutineTab("daily");
      } else if (p === "focus" || p === "pomodoro") {
        setPage("routine");
        setRoutineTab("focus");
      } else if (p === "subscriptions") {
        setPage("notes");
        setNotesTab("subscriptions");
      } else if (p === "plan" || p === "calendar") {
        setPage("plan");
      } else if (p === "notes") {
        setPage("notes");
        setNotesTab("notes");
      } else if (p === "today" || p === "tasks") {
        setPage("today");
      } else if (p === "deck") {
        setPage("send");
        setSendTab("deck");
      } else if (p === "send") {
        setPage("send");
        setSendTab("send");
      } else if (p === "ai") {
        setPage("send");
        setSendTab("ai");
      } else if (p === "media") {
        setPage("notes");
        setNotesTab("media");
      } else if (p === "settings") {
        setPage("settings");
      }
    }

    function consumePendingNav(): Promise<string | null> {
      if (typeof indexedDB === "undefined") return Promise.resolve(null);
      return new Promise((resolve) => {
        try {
          const req = indexedDB.open("ack-deck-sw-nav", 1);
          req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains("nav")) req.result.createObjectStore("nav");
          };
          req.onsuccess = () => {
            try {
              const db = req.result;
              const tx = db.transaction("nav", "readwrite");
              const store = tx.objectStore("nav");
              const getReq = store.get("pending");
              getReq.onsuccess = () => {
                const val = getReq.result as { url?: string; at?: number } | undefined;
                if (val) store.delete("pending");
                tx.oncomplete = () => {
                  db.close();
                  if (val?.url && typeof val.at === "number" && Date.now() - val.at < 45_000) {
                    resolve(val.url);
                  } else {
                    resolve(null);
                  }
                };
              };
              getReq.onerror = () => { db.close(); resolve(null); };
            } catch {
              resolve(null);
            }
          };
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    }

    const raw = location.hash.startsWith("#") ? location.hash.slice(1) : location.hash;
    const urlParams = new URLSearchParams(raw);
    const hasRouteTarget = Boolean(
      urlParams.get("task") || urlParams.get("page") || raw.startsWith("pair="),
    );
    if (hasRouteTarget) {
      handleHashRoute();
    } else if (raw) {
      try {
        history.replaceState(null, "", location.pathname);
      } catch {}
    }

    const checkPendingNav = () => {
      void consumePendingNav().then((pendingUrl) => {
        if (pendingUrl) handleHashRoute(pendingUrl);
      });
    };
    checkPendingNav();

    const change = () => handleHashRoute();
    window.addEventListener("hashchange", change);
    const onVisibility = () => {
      if (document.visibilityState === "visible") checkPendingNav();
    };
    document.addEventListener("visibilitychange", onVisibility);
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === "ack-navigate" && typeof e.data?.url === "string") {
        handleHashRoute(e.data.url);
      }
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);

    // iOS standalone PWA keyboard guard: hide fixed bottom nav while typing
    // and settle viewport scroll offset after blur.
    let blurTimer: number | null = null;
    const isEditable = (el: EventTarget | null) =>
      el instanceof HTMLElement &&
      (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
    const viewport = window.visualViewport;
    let aiPage: HTMLElement | null = null;
    const resizeChat = () => {
      if (!aiPage || !viewport || viewport.scale !== 1) return;
      aiPage.style.setProperty("--ai-visible-height", viewport.height + "px");
      // The chat scrolls internally. Undo Safari's automatic document pan.
      if (window.scrollY) window.scrollTo(0, 0);
    };
    const releaseChat = () => {
      viewport?.removeEventListener("resize", resizeChat);
      viewport?.removeEventListener("scroll", resizeChat);
      aiPage?.style.removeProperty("--ai-visible-height");
      aiPage = null;
    };
    const onFocusIn = (e: FocusEvent) => {
      if (!isEditable(e.target)) return;
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
        blurTimer = null;
      }
      releaseChat();
      aiPage = (e.target as HTMLElement).closest(".ai-page .mobile-ai-composer")?.closest(".ai-page") ?? null;
      document.body.classList.add("ios-keyboard-open");
      if (aiPage) {
        viewport?.addEventListener("resize", resizeChat);
        viewport?.addEventListener("scroll", resizeChat);
        resizeChat();
      }
    };
    const onFocusOut = (e: FocusEvent) => {
      if (!isEditable(e.target)) return;
      blurTimer = window.setTimeout(() => {
        blurTimer = null;
        if (!isEditable(document.activeElement)) {
          document.body.classList.remove("ios-keyboard-open");
          if (aiPage?.isConnected) window.scrollTo(0, 0);
          releaseChat();
        }
      }, 120);
    };
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);

    return () => {
      releaseChat();
      if (blurTimer !== null) window.clearTimeout(blurTimer);
      document.body.classList.remove("ios-keyboard-open");
      window.removeEventListener("hashchange", change);
      document.removeEventListener("visibilitychange", onVisibility);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);
}

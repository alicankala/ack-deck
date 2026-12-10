import { useState, useEffect, useCallback } from "react";
import {
  fetchDormMenu,
  findMenuForDate,
  turkeyDateKey,
  type DailyMenu,
  loadDormMenuCache,
  isDormMenuFresh,
} from "../../shared/dormMenu";

export function MobileDormMenuCard() {
  const todayKey = turkeyDateKey();
  const [menu, setMenu] = useState<DailyMenu | null>(() => findMenuForDate(loadDormMenuCache(), todayKey));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async (force = false) => {
    const currentKey = turkeyDateKey();
    if (!force && isDormMenuFresh(currentKey)) {
      const cached = findMenuForDate(loadDormMenuCache(), currentKey);
      setMenu(cached);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const records = await fetchDormMenu(force);
      const current = findMenuForDate(records, currentKey);
      setMenu(current);
      if (!current) setError("Bugünün menüsü henüz girilmedi.");
    } catch {
      setError("Menü alınamadı.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const syncOrFetch = () => {
      const currentKey = turkeyDateKey();
      const cached = findMenuForDate(loadDormMenuCache(), currentKey);
      if (cached) {
        setMenu(cached);
        setError("");
      }
      if (!isDormMenuFresh(currentKey)) {
        void refresh(false);
      }
    };

    const syncFromCache = () => {
      const current = findMenuForDate(loadDormMenuCache(), turkeyDateKey());
      if (current) {
        setMenu(current);
        setError("");
      }
    };

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === "hidden") return;
      syncOrFetch();
    };

    syncOrFetch();

    const interval = window.setInterval(() => {
      if (document.visibilityState !== "hidden" && !isDormMenuFresh(turkeyDateKey())) {
        void refresh(false);
      }
    }, 60_000);

    const onForceRefresh = (event: Event) => {
      const task = refresh(true);
      (event as CustomEvent<{ register?: (p: Promise<unknown>) => void }>).detail?.register?.(task);
    };

    window.addEventListener("ack-dorm-menu-updated", syncFromCache);
    window.addEventListener("ack-dorm-menu-refresh", syncOrFetch);
    window.addEventListener("ack-mobile-force-refresh", onForceRefresh);
    window.addEventListener("focus", onVisibilityOrFocus);
    document.addEventListener("visibilitychange", onVisibilityOrFocus);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener("ack-dorm-menu-updated", syncFromCache);
      window.removeEventListener("ack-dorm-menu-refresh", syncOrFetch);
      window.removeEventListener("ack-mobile-force-refresh", onForceRefresh);
      window.removeEventListener("focus", onVisibilityOrFocus);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
    };
  }, [todayKey, refresh]);

  const dishIcons = ["🍲", "🥩", "🍚", "🥗", "🍮", "🍞", "🍎"];
  const displayDate = menu?.isFallback
    ? menu.date.split("-").reverse().join(".")
    : todayKey.split("-").reverse().join(".");

  return (
    <article className="mobile-dorm-menu-card" aria-label="Günün Yemek Menüsü">
      <div className="mobile-dorm-header">
        <div className="mobile-dorm-title-group">
          <span className="mobile-dorm-icon" aria-hidden="true">🍽️</span>
          <div>
            <h3>Günün Yemek Menüsü</h3>
            <span className="mobile-dorm-sub">
              {menu?.isFallback ? "Altınkalem · Son Menü" : "Altınkalem · Akşam"}
            </span>
          </div>
        </div>
        <span className="mobile-card-meta-pill">{displayDate}</span>
      </div>

      {menu && menu.dinnerDishes.length > 0 ? (
        <div className="mobile-dorm-dishes">
          {menu.dinnerDishes.map((dish, idx) => (
            <div key={idx} className="mobile-dorm-dish-row">
              <span className="dish-bullet" aria-hidden="true">
                {dishIcons[idx % dishIcons.length]}
              </span>
              <span className="dish-text">{dish}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="mobile-dorm-empty">
          <small>{error || (loading ? "Menü yükleniyor…" : "Bugünün menüsü henüz yayınlanmadı.")}</small>
        </div>
      )}
    </article>
  );
}

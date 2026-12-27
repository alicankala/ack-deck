import { useState, useEffect } from "react";
import { DormMenuIcon } from "../../shared/CardIcons";
import {
  fetchDormMenu,
  findMenuForDate,
  turkeyDateKey,
  type DailyMenu,
  loadDormMenuCache,
} from "../../shared/dormMenu";
import {
  fetchDormCaloriesForMenu,
  resolveMealCalories,
  type DormMealCalories,
} from "../../shared/mealCalories";
import { ensureDesktopDormFetcher } from "../dormMenuDesktop";
import { DESKTOP_WIDGETS_REFRESH_EVENT, type DesktopRefreshDetail } from "../desktopRefresh";

export function DormMenuCard() {
  const todayKey = turkeyDateKey();
  const [menu, setMenu] = useState<DailyMenu | null>(() => findMenuForDate(loadDormMenuCache(), todayKey));
  const [calories, setCalories] = useState<DormMealCalories | null>(() => {
    const initial = findMenuForDate(loadDormMenuCache(), todayKey);
    return initial && initial.dinnerDishes.length > 0
      ? resolveMealCalories(initial.date, initial.dinnerDishes)
      : null;
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const refresh = async (force = false) => {
    setLoading(true);
    setError("");
    try {
      ensureDesktopDormFetcher();
      const records = await fetchDormMenu(force);
      const current = findMenuForDate(records, turkeyDateKey());
      setMenu(current);
      if (!current) {
        setError("Bugünün menüsü henüz yayınlanmadı.");
      } else if (force && current.dinnerDishes.length > 0) {
        const resolved = resolveMealCalories(current.date, current.dinnerDishes);
        if (resolved?.source !== "ai") {
          const next = await fetchDormCaloriesForMenu(current.date, current.dinnerDishes);
          if (next) setCalories(next);
        }
      }
    } catch {
      setError("Yemek menüsü alınamadı.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let lastFetchedAt = Date.now();
    void refresh();
    const syncFromCache = () => {
      const current = findMenuForDate(loadDormMenuCache(), turkeyDateKey());
      if (current) {
        setMenu(current);
        setCalories(
          current.dinnerDishes.length > 0
            ? resolveMealCalories(current.date, current.dinnerDishes)
            : null,
        );
        setError("");
      }
    };
    const onFocus = () => {
      if (Date.now() - lastFetchedAt > 5 * 60 * 1000) {
        lastFetchedAt = Date.now();
        void refresh();
      }
    };
    const onForceRefresh = (event: Event) => {
      lastFetchedAt = Date.now();
      const task = refresh(true);
      (event as CustomEvent<DesktopRefreshDetail>).detail?.register?.(task);
    };
    const interval = window.setInterval(() => {
      if (document.hidden) return;
      lastFetchedAt = Date.now();
      void refresh();
    }, 30 * 60 * 1000);
    window.addEventListener("ack-dorm-menu-updated", syncFromCache);
    window.addEventListener("focus", onFocus);
    window.addEventListener(DESKTOP_WIDGETS_REFRESH_EVENT, onForceRefresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("ack-dorm-menu-updated", syncFromCache);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(DESKTOP_WIDGETS_REFRESH_EVENT, onForceRefresh);
    };
  }, [todayKey]);

  useEffect(() => {
    if (!menu || menu.dinnerDishes.length === 0) {
      setCalories(null);
      return;
    }
    const resolved = resolveMealCalories(menu.date, menu.dinnerDishes);
    setCalories(resolved);
    if (resolved?.source === "ai") return;
    let cancelled = false;
    void fetchDormCaloriesForMenu(menu.date, menu.dinnerDishes).then((next) => {
      if (!cancelled && next) setCalories(next);
    });
    return () => {
      cancelled = true;
    };
  }, [menu?.date, menu?.rawDinner]);

  const dishIcons = ["🍲", "🥩", "🍚", "🥗", "🍮", "🍞", "🍎"];

  return (
    <article className="surface dorm-menu-card" aria-label="Günün Yemek Menüsü">
      <div className="dorm-menu-header">
        <span className="dorm-menu-badge-icon" aria-hidden="true">
          <DormMenuIcon size={16} desktopScale />
        </span>
        <div className="dorm-menu-heading">
          <h3>Günün Yemek Menüsü</h3>
          <small className="dorm-menu-source">
            Altınkalem · {menu?.isFallback ? `Son Menü (${menu.date.split("-").reverse().join(".")})` : todayKey.split("-").reverse().join(".")}
          </small>
        </div>
        {calories && (
          <span
            className="dorm-calorie-total"
            title={calories.source === "ai" ? "Günlük yapay zeka tahmini (1 porsiyon)" : "Yaklaşık 1 porsiyon tahmini"}
          >
            {calories.source === "ai" ? `✦ ~${calories.totalKcal} kcal` : `~${calories.totalKcal} kcal`}
          </span>
        )}
      </div>

      {menu && menu.dinnerDishes.length > 0 ? (
        <div className="dorm-menu-body">
          <div className="dorm-dishes-list">
            {menu.dinnerDishes.map((dish, idx) => {
              const dishKcal = calories?.items[idx]?.kcal;
              return (
                <div key={idx} className="dorm-dish-item">
                  <span className="dorm-dish-icon" aria-hidden="true">
                    {dishIcons[idx % dishIcons.length]}
                  </span>
                  <span className="dorm-dish-name" title={dish}>{dish}</span>
                  {typeof dishKcal === "number" && (
                    <span className="dorm-dish-kcal">{dishKcal} kcal</span>
                  )}
                </div>
              );
            })}
          </div>
          {menu.breakfastDishes.length > 0 && (
            <div className="dorm-breakfast-section">
              <span className="dorm-sub-heading">Kahvaltı</span>
              <div className="dorm-dishes-list">
                {menu.breakfastDishes.map((dish, idx) => (
                  <div key={idx} className="dorm-dish-item">
                    <span className="dorm-dish-icon" aria-hidden="true">☕</span>
                    <span className="dorm-dish-name">{dish}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="dorm-menu-empty">
          <p>{error || (loading ? "Yemek menüsü yükleniyor…" : "Bugün için yayınlanmış menü bulunamadı.")}</p>
        </div>
      )}
    </article>
  );
}

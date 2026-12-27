import { useState, useEffect, useCallback } from "react";
import { DormMenuIcon } from "../../shared/CardIcons";
import { isDevPreviewEnabled } from "./devPreview";
import {
  fetchDormMenu,
  findMenuForDate,
  turkeyDateKey,
  type DailyMenu,
  loadDormMenuCache,
  isDormMenuFresh,
} from "../../shared/dormMenu";
import {
  fetchDormCaloriesForMenu,
  resolveMealCalories,
  type DormMealCalories,
} from "../../shared/mealCalories";

function buildDevPreviewMenu(dateKey: string): DailyMenu {
  const dinnerDishes = ["Ezogelin Çorbası", "Tavuk Sote", "Pirinç Pilavı", "Cacık"];
  return {
    date: dateKey,
    dinnerDishes,
    breakfastDishes: [],
    rawDinner: dinnerDishes.join("\n"),
    rawBreakfast: "",
    isToday: true,
    isFallback: false,
  };
}

export function MobileDormMenuCard() {
  const isDevPreview = import.meta.env.DEV && isDevPreviewEnabled();
  const todayKey = turkeyDateKey();
  const [menu, setMenu] = useState<DailyMenu | null>(() =>
    isDevPreview ? buildDevPreviewMenu(todayKey) : findMenuForDate(loadDormMenuCache(), todayKey),
  );
  const [calories, setCalories] = useState<DormMealCalories | null>(() => {
    const initial = isDevPreview ? buildDevPreviewMenu(todayKey) : findMenuForDate(loadDormMenuCache(), todayKey);
    return initial && initial.dinnerDishes.length > 0
      ? resolveMealCalories(initial.date, initial.dinnerDishes)
      : null;
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async (force = false) => {
    if (isDevPreview) {
      const preview = buildDevPreviewMenu(turkeyDateKey());
      setMenu(preview);
      setCalories(resolveMealCalories(preview.date, preview.dinnerDishes));
      return;
    }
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
      if (!current) {
        setError("Bugünün menüsü henüz girilmedi.");
      } else if (force && current.dinnerDishes.length > 0) {
        const resolved = resolveMealCalories(current.date, current.dinnerDishes);
        if (resolved?.source !== "ai") {
          const next = await fetchDormCaloriesForMenu(current.date, current.dinnerDishes);
          if (next) setCalories(next);
        }
      }
    } catch {
      setError("Menü alınamadı.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isDevPreview) return;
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
        setCalories(
          current.dinnerDishes.length > 0
            ? resolveMealCalories(current.date, current.dinnerDishes)
            : null,
        );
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

  useEffect(() => {
    if (!menu || menu.dinnerDishes.length === 0) {
      setCalories(null);
      return;
    }
    const resolved = resolveMealCalories(menu.date, menu.dinnerDishes);
    setCalories(resolved);
    if (resolved?.source === "ai" || isDevPreview) return;
    let cancelled = false;
    void fetchDormCaloriesForMenu(menu.date, menu.dinnerDishes).then((next) => {
      if (!cancelled && next) setCalories(next);
    });
    return () => {
      cancelled = true;
    };
  }, [menu?.date, menu?.rawDinner]);

  const dishIcons = ["🍲", "🥩", "🍚", "🥗", "🍮", "🍞", "🍎"];
  const displayDate = menu?.isFallback
    ? menu.date.split("-").reverse().join(".")
    : todayKey.split("-").reverse().join(".");

  return (
    <article className="mobile-dorm-menu-card" aria-label="Günün Yemek Menüsü">
      <div className="mobile-dorm-header">
        <div className="mobile-dorm-title-group">
          <span className="mobile-dorm-icon" aria-hidden="true">
            <DormMenuIcon size={17} />
          </span>
          <div>
            <h3>Günün Yemek Menüsü</h3>
            <span className="mobile-dorm-sub">
              Altınkalem · {menu?.isFallback ? `Son Menü (${displayDate})` : displayDate}
            </span>
          </div>
        </div>
        {calories && (
          <span
            className="mobile-dorm-calorie-total"
            title={calories.source === "ai" ? "Günlük yapay zeka tahmini (1 porsiyon)" : "Yaklaşık 1 porsiyon tahmini"}
          >
            {calories.source === "ai" ? `✦ ~${calories.totalKcal} kcal` : `~${calories.totalKcal} kcal`}
          </span>
        )}
      </div>

      {menu && menu.dinnerDishes.length > 0 ? (
        <div className="mobile-dorm-dishes">
          {menu.dinnerDishes.map((dish, idx) => {
            const dishKcal = calories?.items[idx]?.kcal;
            return (
              <div key={idx} className="mobile-dorm-dish-row">
                <span className="dish-bullet" aria-hidden="true">
                  {dishIcons[idx % dishIcons.length]}
                </span>
                <span className="dish-text">{dish}</span>
                {typeof dishKcal === "number" && (
                  <span className="dish-kcal">{dishKcal} kcal</span>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="mobile-dorm-empty">
          <small>{error || (loading ? "Menü yükleniyor…" : "Bugünün menüsü henüz yayınlanmadı.")}</small>
        </div>
      )}
    </article>
  );
}

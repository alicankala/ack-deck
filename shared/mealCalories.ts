export type DormDishCalorie = {
  dish: string;
  kcal: number;
};

export type DormMealCalories = {
  date: string;
  signature: string;
  totalKcal: number;
  items: DormDishCalorie[];
  source: "ai" | "estimate";
  updatedAt: number;
};

export const DORM_CALORIES_CACHE_KEY = "ack-deck.dorm-calories.v2";

type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

type FetchLike = (
  input: string,
  init?: { cache?: string; headers?: Record<string, string> },
) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

type BrowserLike = {
  localStorage?: StorageLike;
  dispatchEvent?: (event: unknown) => unknown;
  window?: BrowserLike;
  Event?: new (type: string) => unknown;
  fetch?: FetchLike;
};

const TR_MAP: Record<string, string> = {
  ç: "c",
  ğ: "g",
  ı: "i",
  İ: "i",
  ö: "o",
  ş: "s",
  ü: "u",
  Ç: "c",
  Ğ: "g",
  Ö: "o",
  Ş: "s",
  Ü: "u",
};

export function normalizeDishName(dish: string): string {
  return dish
    .replace(/[çğıİöşüÇĞÖŞÜ]/g, (ch) => TR_MAP[ch] ?? ch)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildMenuSignature(dishes: readonly string[]): string {
  const joined = dishes.map(normalizeDishName).filter(Boolean).join("|");
  let hash = 2166136261;
  for (let i = 0; i < joined.length; i += 1) {
    hash ^= joined.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function roundToFive(value: number): number {
  return Math.max(20, Math.min(1500, Math.round(value / 5) * 5));
}

const DISH_CALORIE_RULES: ReadonlyArray<readonly [RegExp, number]> = [
  // Çorbalar
  [/ezogelin|mercimek|tarhana|yayla|sehriye|domates|brokoli|mantar|dugun|tavuk suyu|iskembe|kelle paca|corba/, 155],
  // Pilav / Makarna / Hamur
  [/ic pilav|etli pilav|tavuklu pilav|ozbek pilav/, 340],
  [/pirinc pilav|tereyagli pilav|sehriyeli pilav|pilav/, 275],
  [/bulgur pilav|bulgur/, 245],
  [/manti/, 390],
  [/lazanya|fırın makarna|firin makarna|besamel/, 370],
  [/makarna|spagetti|eriste|penne|burgu|fettucini/, 275],
  [/su boreg|kol boreg|kiymali borek|peynirli borek|borek|pogaca|gozleme/, 330],
  [/pide|lahmacun|pizza/, 410],
  [/patates kizartma|cips/, 310],
  [/patates pure|pure/, 210],
  // Ana yemekler — Et & Köfte
  [/iskender|beyti|adana|urfa|ali nazik|hunkar begendi|kuzu tandir|kavurma/, 440],
  [/izgara kofte|kasap kofte|izmir kofte|kadibudu|dalyan kofte|haslama kofte|sulu kofte|kofte/, 350],
  [/tas kebab|orman kebab|islim kebab|patlican kebab|ciftlik kebab|kebab|kebap/, 375],
  [/et sote|dana sote|sac kavurma|tas kebabi|rosto|biftek|antrikot|guvec/, 365],
  [/karniyarik|imam bayildi|musakka|etli nohut|etli kuru fasulye|etli fasulye/, 335],
  [/kuru fasulye|nohut|barbunya|yesil mercimek/, 290],
  // Tavuk & Balık
  [/tavuk sote|tavuk guvec|tavuk sis|tavuk pirzola|tavuk but|tavuk kanat|tavuk doner|tavuk izgara|korili tavuk|tavuk/, 320],
  [/snitzel|schnitzel|cordon bleu|citir tavuk|nugget/, 390],
  [/somon|levrek|cupra|hamsi|mezgit|palamut|balik|ton balik/, 310],
  // Sebze & Zeytinyağlılar
  [/taze fasulye|ispanak|pirasa|kabak|bamya|bezelye|karnabahar|brokoli|turlu|kapuska|kereviz|enginar/, 210],
  [/biber dolma|yaprak sarma|sarma|dolma/, 265],
  [/mucver/, 260],
  // Yan ürünler & İçecekler
  [/cacik/, 95],
  [/ayran/, 75],
  [/mesrubat|kola|gazoz|fanta|sprite|meyve suyu|ice tea|soguk cay/, 90],
  [/yogurt/, 115],
  [/salata|coban salata|mevsim salata|akdeniz salata|marul|roka|piyaz/, 85],
  [/tursu|haydari|humus|ezme/, 90],
  [/komposto|hosaf/, 110],
  [/elma|portakal|mandalina|muz|armut|uzum|karpuz|kavun|cilek|meyve/, 85],
  // Tatlılar
  [/baklava|sobiyet|kadayif|kunefe|tulumba|lokma|revani|sekerpare|kalburabasti|kalbura|kemalpasa/, 350],
  [/sutlac|kazandibi|tavuk gogsu|muhallebi|keskul|puding|supangle|profiterol|tiramisu|trilece|magnolia|irmik helva|helva|asure/, 285],
  [/kek|pasta|brownie|kurabiye|tatli/, 310],
];

export function estimateDishCalories(dish: string): number {
  const norm = normalizeDishName(dish);
  if (!norm) return 180;
  for (const [pattern, kcal] of DISH_CALORIE_RULES) {
    if (pattern.test(norm)) return roundToFive(kcal);
  }
  return 230;
}

export function estimateMealCalories(
  date: string,
  dishes: readonly string[],
  now = Date.now(),
): DormMealCalories {
  const clean = dishes.map((d) => d.trim()).filter(Boolean);
  const items: DormDishCalorie[] = clean.map((dish) => ({
    dish,
    kcal: estimateDishCalories(dish),
  }));
  const totalKcal = items.reduce((sum, item) => sum + item.kcal, 0);
  return {
    date,
    signature: buildMenuSignature(clean),
    totalKcal,
    items,
    source: "estimate",
    updatedAt: now,
  };
}

export function sanitizeMealCalories(
  date: string,
  dishes: readonly string[],
  rawItems: unknown,
  source: "ai" | "estimate",
  now = Date.now(),
): DormMealCalories | null {
  const clean = dishes.map((d) => d.trim()).filter(Boolean);
  if (clean.length === 0 || !Array.isArray(rawItems)) return null;

  const byNorm = new Map<string, number>();
  const positional: number[] = [];

  for (const entry of rawItems) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const rawKcal = typeof obj.kcal === "number" ? obj.kcal : Number(obj.kcal);
    if (!Number.isFinite(rawKcal) || rawKcal < 20 || rawKcal > 1500) continue;
    const kcal = roundToFive(rawKcal);
    positional.push(kcal);
    if (typeof obj.dish === "string") {
      const key = normalizeDishName(obj.dish);
      if (key && !byNorm.has(key)) byNorm.set(key, kcal);
    }
  }

  let matchedCount = 0;
  const items: DormDishCalorie[] = clean.map((dish, idx) => {
    const key = normalizeDishName(dish);
    const direct = byNorm.get(key);
    if (direct !== undefined) {
      matchedCount += 1;
      return { dish, kcal: direct };
    }
    if (positional.length === clean.length && positional[idx] !== undefined) {
      matchedCount += 1;
      return { dish, kcal: positional[idx] };
    }
    return { dish, kcal: estimateDishCalories(dish) };
  });

  if (matchedCount === 0) return null;
  const totalKcal = items.reduce((sum, item) => sum + item.kcal, 0);
  return {
    date,
    signature: buildMenuSignature(clean),
    totalKcal,
    items,
    source,
    updatedAt: now,
  };
}

function getBrowserTarget(): BrowserLike {
  const g = globalThis as unknown as BrowserLike;
  return g.window ?? g;
}

function getStorage(): StorageLike | null {
  try {
    const target = getBrowserTarget();
    if (target.localStorage) return target.localStorage;
    const g = globalThis as unknown as BrowserLike;
    if (g.localStorage) return g.localStorage;
  } catch {}
  return null;
}

export function loadDormCaloriesCache(): Record<string, DormMealCalories> {
  try {
    const raw = getStorage()?.getItem(DORM_CALORIES_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, DormMealCalories>;
    }
  } catch {}
  return {};
}

export function saveDormCaloriesCache(entry: DormMealCalories): void {
  if (!entry || !entry.date || !entry.signature || !Array.isArray(entry.items) || entry.items.length === 0) {
    return;
  }
  try {
    const storage = getStorage();
    if (!storage) return;
    const map = loadDormCaloriesCache();
    const existing = map[entry.date];
    // Don't overwrite a valid AI estimate for the exact same menu with a fallback local estimate
    if (
      existing &&
      existing.signature === entry.signature &&
      existing.source === "ai" &&
      entry.source !== "ai"
    ) {
      return;
    }
    map[entry.date] = entry;
    // Keep only the most recent 14 days
    const keys = Object.keys(map).sort().reverse().slice(0, 14);
    const trimmed: Record<string, DormMealCalories> = {};
    for (const k of keys) trimmed[k] = map[k];
    storage.setItem(DORM_CALORIES_CACHE_KEY, JSON.stringify(trimmed));
    const target = getBrowserTarget();
    const globals = globalThis as unknown as BrowserLike;
    const EventCtor = target.Event ?? globals.Event;
    if (EventCtor && typeof target.dispatchEvent === "function") {
      target.dispatchEvent(new EventCtor("ack-dorm-menu-updated"));
    }
  } catch {}
}

export function getCachedMealCalories(
  date: string,
  dishes: readonly string[],
): DormMealCalories | null {
  if (!date || dishes.length === 0) return null;
  const entry = loadDormCaloriesCache()[date];
  if (!entry) return null;
  if (entry.signature !== buildMenuSignature(dishes)) return null;
  if (!Array.isArray(entry.items) || entry.items.length !== dishes.length) return null;
  return entry;
}

export function resolveMealCalories(
  date: string,
  dishes: readonly string[],
): DormMealCalories | null {
  if (!date || dishes.length === 0) return null;
  return getCachedMealCalories(date, dishes) ?? estimateMealCalories(date, dishes);
}

export function extractDormCaloriesPayload(payload: unknown): DormMealCalories | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const obj = payload as Record<string, unknown>;
  const cal = obj.calories;
  if (!cal || typeof cal !== "object" || Array.isArray(cal)) return null;
  const c = cal as Record<string, unknown>;
  if (
    typeof c.date !== "string" ||
    typeof c.signature !== "string" ||
    typeof c.totalKcal !== "number" ||
    !Array.isArray(c.items)
  ) {
    return null;
  }
  const source = c.source === "ai" ? "ai" : "estimate";
  return {
    date: c.date,
    signature: c.signature,
    totalKcal: c.totalKcal,
    items: c.items as DormDishCalorie[],
    source,
    updatedAt: typeof c.updatedAt === "number" ? c.updatedAt : Date.now(),
  };
}

let inflightCaloriesKey = "";
let inflightCaloriesPromise: Promise<DormMealCalories | null> | null = null;

export async function fetchDormCaloriesForMenu(
  date: string,
  dishes: readonly string[],
): Promise<DormMealCalories | null> {
  if (!date || dishes.length === 0) return null;
  const signature = buildMenuSignature(dishes);
  const cached = getCachedMealCalories(date, dishes);
  if (cached && cached.source === "ai") return cached;

  const key = `${date}:${signature}`;
  if (inflightCaloriesKey === key && inflightCaloriesPromise) {
    return inflightCaloriesPromise;
  }

  const target = getBrowserTarget();
  const globals = globalThis as unknown as BrowserLike;
  const fetchOwner = typeof target.fetch === "function" ? target : globals;
  if (typeof fetchOwner.fetch !== "function") return cached ?? estimateMealCalories(date, dishes);

  const task = (async () => {
    const urls = [
      "/api/dorm-menu",
      "https://ack-deck-phone.ack-deck-cloud.workers.dev/api/dorm-menu",
    ];
    for (const url of urls) {
      try {
        const res = await fetchOwner.fetch!(url, {
          cache: "no-store",
          headers: { Accept: "application/json" },
        });
        if (!res.ok) continue;
        const json: unknown = await res.json();
        const cal = extractDormCaloriesPayload(json);
        if (cal) {
          saveDormCaloriesCache(cal);
          if (cal.date === date && cal.signature === signature) return cal;
        }
      } catch {
        // Try next URL
      }
    }
    return getCachedMealCalories(date, dishes) ?? estimateMealCalories(date, dishes);
  })().finally(() => {
    if (inflightCaloriesKey === key) {
      inflightCaloriesKey = "";
      inflightCaloriesPromise = null;
    }
  });

  inflightCaloriesKey = key;
  inflightCaloriesPromise = task;
  return task;
}

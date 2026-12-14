import { findMenuForDate, turkeyDateKey, type DormMenuRecord } from "../../shared/dormMenu";
import {
  buildMenuSignature,
  estimateMealCalories,
  sanitizeMealCalories,
  type DormMealCalories,
} from "../../shared/mealCalories";
import { readDecryptedGeminiKey } from "./mobileAi";
import type { Env } from "./types";

const CALORIE_MODEL = "gemini-3.5-flash-lite";
const CALORIE_TTL_SECONDS = 48 * 3600;
const CALORIE_FAIL_COOLDOWN_SECONDS = 15 * 60;
const CALORIE_TIMEOUT_MS = 8000;

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  try {
    const parsed: unknown = JSON.parse(cleaned);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        const parsed: unknown = JSON.parse(cleaned.slice(start, end + 1));
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {}
    }
  }
  return null;
}

async function requestGeminiCalories(
  apiKey: string,
  date: string,
  dishes: readonly string[],
  now: number,
  fetcher: typeof fetch,
): Promise<DormMealCalories | null> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(CALORIE_MODEL)}:generateContent`;
  const prompt =
    "Aşağıdaki Türk yurt/yemekhane akşam yemeği menüsündeki her bir yemek için standart 1 porsiyon yaklaşık kalori (kcal) tahmini yap. " +
    "Sadece JSON dön, açıklama yazma. Format: {\"items\":[{\"dish\":\"yemek adı\",\"kcal\":250}]}. " +
    "Her kcal değeri 5'in katı tamsayı olsun. Yemekler:\n" +
    dishes.map((d, idx) => `${idx + 1}. ${d}`).join("\n");

  const res = await fetcher(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 512,
        responseMimeType: "application/json",
      },
    }),
    signal: AbortSignal.timeout(CALORIE_TIMEOUT_MS),
  });
  if (!res.ok) return null;

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string; thought?: boolean }>;
      };
    }>;
  };
  const replyText = (data.candidates?.[0]?.content?.parts ?? [])
    .filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text!)
    .join("")
    .trim();
  if (!replyText) return null;

  const parsed = extractJsonObject(replyText);
  if (!parsed) return null;
  return sanitizeMealCalories(date, dishes, parsed.items, "ai", now);
}

export async function getDormMenuCaloriesWithCache(
  env: Env,
  records: DormMenuRecord[],
  now = Date.now(),
  fetcher: typeof fetch = fetch,
): Promise<DormMealCalories | null> {
  if (!Array.isArray(records) || records.length === 0) return null;
  const todayKey = turkeyDateKey(new Date(now));
  const menu = findMenuForDate(records, todayKey);
  if (!menu || menu.dinnerDishes.length === 0) return null;

  const signature = buildMenuSignature(menu.dinnerDishes);
  const kvKey = `dorm-menu:calories:v1:${menu.date}:${signature}`;
  const failKey = `dorm-menu:calories:fail:${menu.date}:${signature}`;

  try {
    const cached = (await env.ATTACHMENTS.get(kvKey, "json")) as DormMealCalories | null;
    if (
      cached &&
      cached.date === menu.date &&
      cached.signature === signature &&
      Array.isArray(cached.items) &&
      cached.items.length === menu.dinnerDishes.length
    ) {
      return cached;
    }
  } catch {}

  try {
    const recentFail = await env.ATTACHMENTS.get(failKey);
    if (recentFail) {
      return estimateMealCalories(menu.date, menu.dinnerDishes, now);
    }
  } catch {}

  const apiKey = await readDecryptedGeminiKey(env);
  if (!apiKey) {
    return estimateMealCalories(menu.date, menu.dinnerDishes, now);
  }

  try {
    const aiResult = await requestGeminiCalories(apiKey, menu.date, menu.dinnerDishes, now, fetcher);
    if (aiResult) {
      try {
        await env.ATTACHMENTS.put(kvKey, JSON.stringify(aiResult), {
          expirationTtl: CALORIE_TTL_SECONDS,
        });
      } catch {}
      return aiResult;
    }
  } catch {}

  try {
    await env.ATTACHMENTS.put(failKey, "1", { expirationTtl: CALORIE_FAIL_COOLDOWN_SECONDS });
  } catch {}
  return estimateMealCalories(menu.date, menu.dinnerDishes, now);
}

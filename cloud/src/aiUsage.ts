import type { Env } from "./types";

export function cloudTodayDateKey(now = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export async function recordCloudAiUsage(env: Env, model: "fast" | "powerful"): Promise<void> {
  if (!env?.DB) return;
  try {
    const today = cloudTodayDateKey();
    let current = { date: today, fast: 0, powerful: 0 };
    const row = await env.DB.prepare("SELECT value FROM app_settings WHERE key='ai_cloud_usage'").first<{ value: string }>();
    if (row?.value) {
      try {
        const parsed = JSON.parse(row.value);
        if (parsed && parsed.date === today) {
          current = {
            date: today,
            fast: typeof parsed.fast === "number" ? parsed.fast : 0,
            powerful: typeof parsed.powerful === "number" ? parsed.powerful : 0,
          };
        }
      } catch {}
    }
    if (model === "fast") current.fast += 1;
    else current.powerful += 1;
    await env.DB.prepare(
      "INSERT INTO app_settings(key, value, updated_at) VALUES('ai_cloud_usage', ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
    )
      .bind(JSON.stringify(current), Date.now())
      .run();
  } catch (err) {
    console.warn("[Cloud AI Usage Record Error]", err);
  }
}

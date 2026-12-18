import { dormMenuMissingCooldownMs, findMenuForDate, turkeyDateKey, type DormMenuRecord } from "../../shared/dormMenu";
import type { Env } from "./types";

export async function readDormMenu(env: Env, now: number, force = false) {
  const key = "dorm-menu:cache";
  const cached = await env.ATTACHMENTS.get(key, "json").catch(() => null) as
    { fetchedAt: number; records: DormMenuRecord[] } | DormMenuRecord[] | null;
  const rows = Array.isArray(cached) ? cached : Array.isArray(cached?.records) ? cached.records : [];
  const fetchedAt = Array.isArray(cached) ? 0 : cached?.fetchedAt ?? 0;
  const today = turkeyDateKey(new Date(now));
  const menu = rows.length ? findMenuForDate(rows, today) : null;
  const freshFor = menu && !menu.isFallback && menu.date?.trim().startsWith(today) && menu.dinnerDishes.length
    ? 3 * 3600 * 1000 : dormMenuMissingCooldownMs(today, now, fetchedAt);
  if (!force && rows.length && now - fetchedAt < freshFor) return { records: rows, cached: true };
  try {
    const response = await fetch("https://altinkalemkarabuk.com/icerik/icerik.json", {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok) {
      const json = await response.json() as { records?: DormMenuRecord[]; menu?: { kayitlar?: DormMenuRecord[] } };
      const records = json.records ?? json.menu?.kayitlar;
      if (Array.isArray(records) && records.length) {
        await env.ATTACHMENTS.put(key, JSON.stringify({ fetchedAt: now, records }), { expirationTtl: 86400 }).catch(() => {});
        return { records, cached: false };
      }
    }
  } catch { /* Ağ hatasında eldeki son menü korunur. */ }
  return { records: rows, cached: true };
}

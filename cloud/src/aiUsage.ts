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

export async function readCloudAiUsage(env:Env) {
  const date=cloudTodayDateKey();
  try {
    const row=await env.DB.prepare("SELECT value FROM app_settings WHERE key='ai_cloud_usage'").first<{value:string}>();
    const data=JSON.parse(row?.value ?? "null");
    if (data?.date===date && Number.isSafeInteger(data.fast) && Number.isSafeInteger(data.powerful))
      return {date,fast:Number(data.fast),powerful:Number(data.powerful)};
  } catch {}
  return {date,fast:0,powerful:0};
}

export async function recordCloudAiUsage(env: Env, calls: "fast" | "powerful" | { fast: number; powerful: number }) {
  if (!env?.DB) return;
  const counts = typeof calls === "string" ? { fast: Number(calls === "fast"), powerful: Number(calls === "powerful") } : calls;
  try {
    const current = await readCloudAiUsage(env);
    current.fast += counts.fast;
    current.powerful += counts.powerful;
    await env.DB.prepare(
      "INSERT INTO app_settings(key, value, updated_at) VALUES('ai_cloud_usage', ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
    )
      .bind(JSON.stringify(current), Date.now())
      .run();
    return current;
  } catch (err) {
    console.warn("[Cloud AI Usage Record Error]", err);
  }
}

export async function saveDesktopUsage(env:Env, data:unknown) {
  const value=data as {date:string;fast:number;powerful:number};
  if (!value || value.date!==cloudTodayDateKey() || ![value.fast,value.powerful].every(n=>Number.isSafeInteger(n)&&n>=0)) return;
  try {
    await env.DB.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('ai_desktop_usage',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at")
      .bind(JSON.stringify({date:value.date,fast:value.fast,powerful:value.powerful}),Date.now()).run();
  } catch { /* Kota tahmini eşitlemeyi durdurmamalı. */ }
}

export async function combinedAiUsage(env:Env, cloud?:Awaited<ReturnType<typeof readCloudAiUsage>>) {
  const result=cloud ?? await readCloudAiUsage(env);
  try {
    const row=await env.DB.prepare("SELECT value FROM app_settings WHERE key='ai_desktop_usage'").first<{value:string}>();
    const desktop=JSON.parse(row?.value ?? "null");
    if (desktop?.date===result.date && Number.isSafeInteger(desktop.fast) && Number.isSafeInteger(desktop.powerful)) {
      return {date:result.date,fast:result.fast+desktop.fast,powerful:result.powerful+desktop.powerful};
    }
  } catch {}
  return result;
}

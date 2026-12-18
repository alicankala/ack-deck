import { id, object } from "../../../shared/phone";
import {
  AI_THREAD_TOMBSTONE_MS,
  MAX_AI_THREADS,
  isValidAiThreadTimestamp,
  sanitizeSharedAiThread,
  type SharedAiThread,
} from "../../../shared/aiThreads";
import { owner, rate, type RouteContext } from "../http";
import { combinedAiUsage, recordCloudAiUsage } from "../aiUsage";
import {
  clearEncryptedGeminiKey,
  hasEncryptedGeminiKey,
  runCloudMobileAiChat,
  type CloudAiAttachment,
  saveEncryptedGeminiKey,
} from "../mobileAi";
import { ApiError, jsonBody, reply } from "../security";
import { ensureSyncTables } from "../sync";
import type { Actor, Env } from "../types";

export async function handleAiRoutes(ctx: RouteContext, actor: Actor): Promise<Response | null> {
  const { request, path, now, env } = ctx;

  if (path === "/api/ai/status" && request.method === "GET") {
    const configured = await hasEncryptedGeminiKey(env);
    return reply({ configured,usage:await combinedAiUsage(env) });
  }

  if (path === "/api/ai/key" && request.method === "GET") {
    const configured = await hasEncryptedGeminiKey(env);
    return reply({ configured });
  }

  if (path === "/api/ai/key" && (request.method === "POST" || request.method === "DELETE")) {
    owner(actor);
    await ensureSyncTables(env);
    await rate(env, `ai-key:${actor.id}`, 10, 60);
    if (request.method === "DELETE") {
      await clearEncryptedGeminiKey(env);
      return reply({ ok: true, configured: false });
    }
    const body = await jsonBody(request);
    if (!object(body)) throw new ApiError(400, "İstek geçersiz.");
    if (body.clear === true) {
      await clearEncryptedGeminiKey(env);
      return reply({ ok: true, configured: false });
    }
    if (typeof body.apiKey !== "string") throw new ApiError(400, "Gemini API anahtarı girilmedi.");
    await saveEncryptedGeminiKey(env, body.apiKey);
    return reply({ ok: true, configured: true });
  }

  if (path === "/api/ai/chat" && request.method === "POST") {
    if (actor.owner) throw new ApiError(403, "Bu özellik mobil sohbet içindir.");
    await ensureSyncTables(env);
    await rate(env, `ai-chat:${actor.id}`, 20, 60);
    const body = await jsonBody(request, 12_000_000);
    if (!object(body)) throw new ApiError(400, "İstek geçersiz.");

    let prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    let history: Array<{ role: "user" | "model"; text: string }> = [];

    if (Array.isArray(body.messages) && body.messages.length > 0) {
      const msgs = body.messages.filter(
        (m: any) => object(m) && (m.role === "user" || m.role === "model") && typeof m.text === "string" && m.text.trim(),
      );
      const lastUser = [...msgs].reverse().find((m: any) => m.role === "user");
      if (lastUser && !prompt) prompt = lastUser.text.trim();
      const lastIdx = msgs.lastIndexOf(lastUser);
      history = (lastIdx >= 0 ? msgs.slice(0, lastIdx) : msgs).slice(-19);
    } else if (Array.isArray(body.history)) {
      history = body.history
        .filter((m: any) => object(m) && (m.role === "user" || m.role === "model") && typeof m.text === "string")
        .slice(-19);
    }

    if (!prompt || prompt.length > 8000 || new TextEncoder().encode(prompt).length > 8000) {
      throw new ApiError(400, "Mesaj metni geçersiz.");
    }

    const ALLOWED_ATTACHMENT_MIMES = new Set<CloudAiAttachment["mime"]>([
      "image/png",
      "image/jpeg",
      "image/webp",
      "application/pdf",
      "text/plain",
    ]);
    let attachment: CloudAiAttachment | null = null;
    if (body.attachment !== undefined && body.attachment !== null) {
      if (!object(body.attachment)) {
        throw new ApiError(400, "Ek dosya formatı geçersiz.");
      }
      const rawAtt = body.attachment as Record<string, unknown>;
      const attName = typeof rawAtt.name === "string" ? rawAtt.name.trim().slice(0, 160) : "";
      const attMime = typeof rawAtt.mime === "string" ? rawAtt.mime : "";
      const attData = typeof rawAtt.dataBase64 === "string" ? rawAtt.dataBase64.trim() : "";
      if (
        !attName ||
        !ALLOWED_ATTACHMENT_MIMES.has(attMime as CloudAiAttachment["mime"]) ||
        !attData ||
        attData.length > 11_184_812 || attData.length % 4 !== 0 ||
        (attData.length / 4 * 3 - (attData.endsWith("==") ? 2 : attData.endsWith("=") ? 1 : 0)) > (attMime==="text/plain" ? 128*1024 : 8*1024*1024) ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(attData)
      ) {
        throw new ApiError(400, "Yalnızca PNG, JPEG, WebP, PDF veya TXT (görsel ve PDF 8 MB, TXT 128 KB) eklenebilir.");
      }
      attachment = {
        name: attName,
        mime: attMime as CloudAiAttachment["mime"],
        dataBase64: attData,
      };
    }

    const modelChoice: "fast" | "powerful" = body.model === "powerful" ? "powerful" : "fast";
    const direct = await runCloudMobileAiChat(env, prompt, history, modelChoice, fetch, now, attachment);
    if (direct) {
      const usage = await recordCloudAiUsage(env, direct.callsByTier);
      return reply({
        ok: true,
        mode: "cloud",
        reply: direct.reply,
        modelUsed: direct.modelUsed,
        ...(direct.sources.length ? { sources: direct.sources } : {}),
        ...(direct.references.length ? { references: direct.references } : {}),
        usage: await combinedAiUsage(env, usage),
      });
    }

    throw new ApiError(400, "Mobil ACK AI için bulut anahtarı bulunamadı. Masaüstünde Gemini anahtarını ve bulut bağlantısını kontrol et.");
  }

  if (path === "/api/ai/threads" && request.method === "GET") {
    await ensureSyncTables(env);
    const minTombstone = now - AI_THREAD_TOMBSTONE_MS;
    const rows = await env.DB.prepare(
      "SELECT id, title, model, messages_json, created_at, updated_at, deleted FROM ai_threads WHERE deleted = 0 OR updated_at >= ? ORDER BY updated_at DESC LIMIT ?",
    )
      .bind(minTombstone, MAX_AI_THREADS * 2)
      .all<AiThreadRow>();

    const threads: SharedAiThread[] = [];
    for (const row of rows.results) {
      const clean = rowToSharedThread(row);
      if (clean) threads.push(clean);
    }
    return reply({ threads });
  }

  const aiThreadMatch = path.match(/^\/api\/ai\/threads\/([\w.-]{1,128})$/);
  if (aiThreadMatch && request.method === "PUT") {
    await ensureSyncTables(env);
    await rate(env, `ai-threads:${actor.id}`, 60, 60);
    const body = await jsonBody(request, 262_144);
    if (!object(body)) throw new ApiError(400, "Sohbet bilgileri geçersiz.");
    const clean = sanitizeSharedAiThread({ ...body, id: aiThreadMatch[1], deleted: false });
    if (!clean) throw new ApiError(400, "Sohbet bilgileri geçersiz.");

    await env.DB.prepare(
      "INSERT INTO ai_threads(id, title, model, messages_json, created_at, updated_at, deleted) VALUES(?, ?, ?, ?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET title=excluded.title, model=excluded.model, messages_json=excluded.messages_json, created_at=MIN(ai_threads.created_at, excluded.created_at), updated_at=excluded.updated_at, deleted=0 WHERE (ai_threads.deleted = 0 AND excluded.updated_at >= ai_threads.updated_at) OR (ai_threads.deleted = 1 AND excluded.updated_at > ai_threads.updated_at)",
    )
      .bind(
        clean.id,
        clean.title,
        clean.model ?? null,
        JSON.stringify(clean.messages),
        clean.createdAt,
        clean.updatedAt,
      )
      .run();
    return reply({ ok: true, thread: clean });
  }

  if (aiThreadMatch && request.method === "DELETE") {
    await ensureSyncTables(env);
    await rate(env, `ai-threads:${actor.id}`, 60, 60);
    const threadId = aiThreadMatch[1];
    const parsedDeletedAt = await parseDeletedAt(request, ctx.url);
    const effectiveDeletedAt = parsedDeletedAt ?? now;
    const write = await env.DB.prepare(
      "INSERT INTO ai_threads(id, title, model, messages_json, created_at, updated_at, deleted) VALUES(?, '', NULL, '[]', ?, ?, 1) ON CONFLICT(id) DO UPDATE SET title='', model=NULL, messages_json='[]', updated_at=excluded.updated_at, deleted=1 WHERE excluded.updated_at >= ai_threads.updated_at",
    )
      .bind(threadId, effectiveDeletedAt, effectiveDeletedAt)
      .run();
    if (!write.meta.changes) {
      const current = await env.DB.prepare(
        "SELECT id, title, model, messages_json, created_at, updated_at, deleted FROM ai_threads WHERE id = ?",
      )
        .bind(threadId)
        .first<AiThreadRow>();
      if (current && current.deleted === 0) {
        return reply({
          ok: false,
          deleted: false,
          conflict: true,
          thread: rowToSharedThread(current),
        });
      }
    }
    return reply({ ok: true, deleted: true, conflict: false });
  }

  return null;
}

type AiThreadRow = {
  id: string;
  title: string;
  model: string | null;
  messages_json: string;
  created_at: number;
  updated_at: number;
  deleted: number;
};

function rowToSharedThread(row: AiThreadRow): SharedAiThread | null {
  let messages: unknown = [];
  try {
    messages = row.deleted ? [] : JSON.parse(row.messages_json);
  } catch {}
  return sanitizeSharedAiThread({
    id: row.id,
    title: row.title,
    model: row.model ?? undefined,
    messages,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deleted: row.deleted === 1,
  });
}

async function parseDeletedAt(request: Request, url: URL): Promise<number | undefined> {
  const queryRaw = url.searchParams.get("deletedAt");
  if (queryRaw !== null) {
    if (!/^\d+$/.test(queryRaw)) throw new ApiError(400, "Silme zamanı geçersiz.");
    const parsed = Number(queryRaw);
    if (!isValidAiThreadTimestamp(parsed)) throw new ApiError(400, "Silme zamanı geçersiz.");
    return parsed;
  }
  const contentType = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (contentType === "application/json") {
    const body = await jsonBody(request, 4096);
    if (!object(body)) throw new ApiError(400, "Silme isteği geçersiz.");
    if (body.deletedAt !== undefined && body.deletedAt !== null) {
      if (!isValidAiThreadTimestamp(body.deletedAt)) {
        throw new ApiError(400, "Silme zamanı geçersiz.");
      }
      return body.deletedAt;
    }
  }
  return undefined;
}

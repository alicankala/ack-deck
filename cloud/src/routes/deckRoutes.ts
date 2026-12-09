import { sanitizeDeckState, validateDeckCommandInput, type DeckCommand, type DeckState } from "../../../shared/deck";
import { DESKTOP_ONLINE_THRESHOLD_MS, owner, rate, type RouteContext } from "../http";
import { ApiError, jsonBody, reply } from "../security";
import type { Actor, Env } from "../types";

const DECK_ACTIVE_TTL_MS = 90_000;
const DECK_COMMAND_TTL_MS = 60_000;

const ensuredDbs = new WeakSet<object>();

export async function ensureDeckTables(env: Env): Promise<void> {
  if (env.DB && ensuredDbs.has(env.DB as object)) return;
  try {
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS deck_state (id INTEGER PRIMARY KEY CHECK (id = 1), state_json TEXT NOT NULL DEFAULT '{}', active_until INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0)",
    ).run();
    await env.DB.prepare(
      "INSERT OR IGNORE INTO deck_state(id, state_json, active_until, updated_at) VALUES (1, '{}', 0, 0)",
    ).run();
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS deck_commands (id TEXT PRIMARY KEY, action TEXT NOT NULL, value INTEGER, created_at INTEGER NOT NULL, acked_at INTEGER)",
    ).run();
    await env.DB.prepare(
      "CREATE INDEX IF NOT EXISTS idx_deck_commands_pending ON deck_commands(acked_at, created_at)",
    ).run();
    if (env.DB) ensuredDbs.add(env.DB as object);
  } catch {}
}

export async function isDeckActive(env: Env, now: number): Promise<boolean> {
  try {
    const row = await env.DB.prepare("SELECT active_until FROM deck_state WHERE id=1").first<{
      active_until?: number;
    }>();
    return typeof row?.active_until === "number" && row.active_until > now;
  } catch {
    return false;
  }
}

function parseDeckState(raw: string | null | undefined, now: number): DeckState | null {
  if (!raw || raw === "{}") return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    const clean = sanitizeDeckState(parsed, now);
    if (!clean) return null;
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.updatedAt === "number" && Number.isFinite(obj.updatedAt)) {
      clean.updatedAt = obj.updatedAt;
    }
    return clean;
  } catch {
    return null;
  }
}

export async function handleDeckRoutes(ctx: RouteContext, actor: Actor): Promise<Response | null> {
  const { request, url, path, now, env } = ctx;
  if (!path.startsWith("/api/deck/")) return null;

  await ensureDeckTables(env);

  if (path === "/api/deck/state" && request.method === "GET") {
    const wake = url.searchParams.get("wake") === "1";
    if (wake) {
      await env.DB.prepare("UPDATE deck_state SET active_until=? WHERE id=1")
        .bind(now + DECK_ACTIVE_TTL_MS)
        .run();
    }
    const [pc, deck] = await Promise.all([
      env.DB.prepare("SELECT last_seen FROM desktop_state WHERE id=1").first<{ last_seen?: number }>(),
      env.DB.prepare("SELECT state_json, active_until, updated_at FROM deck_state WHERE id=1").first<{
        state_json?: string;
        active_until?: number;
        updated_at?: number;
      }>(),
    ]);
    const online = now - (pc?.last_seen ?? 0) < DESKTOP_ONLINE_THRESHOLD_MS;
    const activeUntil = deck?.active_until ?? 0;
    const state = parseDeckState(deck?.state_json, now);
    if (state && typeof deck?.updated_at === "number" && deck.updated_at > 0) {
      state.updatedAt = deck.updated_at;
    }
    return reply({
      ok: true,
      online,
      deckActive: activeUntil > now,
      state,
      now,
    });
  }

  if (path === "/api/deck/command" && request.method === "POST") {
    await rate(env, `deck:${actor.id}`, 300);
    const body = await jsonBody(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new ApiError(400, "Geçersiz Deck komutu.");
    }
    const record = body as Record<string, unknown>;
    const valid = validateDeckCommandInput(record.action, record.value);
    if (!valid) {
      throw new ApiError(400, "Desteklenmeyen veya geçersiz Deck komutu.");
    }

    const commandId = crypto.randomUUID();
    if (valid.action === "set_volume") {
      await env.DB.prepare("DELETE FROM deck_commands WHERE action='set_volume' AND acked_at IS NULL").run();
    }
    await env.DB.prepare(
      "INSERT INTO deck_commands(id, action, value, created_at) VALUES(?, ?, ?, ?)",
    )
      .bind(commandId, valid.action, valid.value, now)
      .run();
    await env.DB.prepare("UPDATE deck_state SET active_until=? WHERE id=1")
      .bind(now + DECK_ACTIVE_TTL_MS)
      .run();

    return reply({ ok: true, id: commandId, createdAt: now });
  }

  if (path === "/api/deck/poll" && request.method === "GET") {
    owner(actor);
    const expiryCutoff = now - DECK_COMMAND_TTL_MS;
    const cleanupCutoff = now - 300_000;
    await env.DB.prepare(
      "DELETE FROM deck_commands WHERE (acked_at IS NULL AND created_at < ?) OR (acked_at IS NOT NULL AND acked_at < ?)",
    )
      .bind(expiryCutoff, cleanupCutoff)
      .run();

    const [deckRow, rows] = await Promise.all([
      env.DB.prepare("SELECT active_until FROM deck_state WHERE id=1").first<{ active_until?: number }>(),
      env.DB.prepare(
        "SELECT id, action, value, created_at AS createdAt FROM deck_commands WHERE acked_at IS NULL AND created_at >= ? ORDER BY created_at ASC LIMIT 20",
      )
        .bind(expiryCutoff)
        .all<DeckCommand>(),
    ]);
    const activeUntil = deckRow?.active_until ?? 0;
    return reply({
      ok: true,
      deckActive: activeUntil > now,
      activeUntil,
      commands: rows.results ?? [],
      now,
    });
  }

  if (path === "/api/deck/state" && request.method === "POST") {
    owner(actor);
    const body = await jsonBody(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new ApiError(400, "Geçersiz Deck durumu.");
    }
    const obj = body as Record<string, unknown>;
    const clean = sanitizeDeckState(obj.state, now);
    if (!clean) {
      throw new ApiError(400, "Deck durumu doğrulanamadı.");
    }

    if (Array.isArray(obj.ackIds)) {
      const ids = obj.ackIds
        .filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 64)
        .slice(0, 30);
      for (const cmdId of ids) {
        await env.DB.prepare("UPDATE deck_commands SET acked_at=? WHERE id=? AND acked_at IS NULL")
          .bind(now, cmdId)
          .run();
      }
    }

    await env.DB.prepare("UPDATE deck_state SET state_json=?, updated_at=? WHERE id=1")
      .bind(JSON.stringify(clean), now)
      .run();
    await env.DB.prepare("UPDATE desktop_state SET last_seen=? WHERE id=1").bind(now).run();

    const deckActive = await isDeckActive(env, now);
    return reply({ ok: true, deckActive, now });
  }

  return null;
}

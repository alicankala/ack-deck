import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = new URL("../", import.meta.url);

async function loadDeckModule() {
  const result = await build({
    entryPoints: [fileURLToPath(new URL("src/routes/deckRoutes.ts", root))],
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "es2022",
  });
  return import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64"));
}

function createDeckMockDb(initialNow) {
  const deckState = { state_json: "{}", active_until: 0, updated_at: 0 };
  const desktopState = { last_seen: initialNow };
  const commands = [];

  return {
    deckState,
    commands,
    prepare(sql) {
      let bindings = [];
      const stmt = {
        bind(...args) {
          bindings = args;
          return stmt;
        },
        async run() {
          if (sql.includes("UPDATE deck_state SET active_until=?")) {
            deckState.active_until = bindings[0];
          } else if (sql.includes("DELETE FROM deck_commands WHERE action='set_volume'")) {
            for (let i = commands.length - 1; i >= 0; i--) {
              if (commands[i].action === "set_volume" && commands[i].acked_at === null) {
                commands.splice(i, 1);
              }
            }
          } else if (sql.includes("INSERT INTO deck_commands")) {
            commands.push({
              id: bindings[0],
              action: bindings[1],
              value: bindings[2],
              created_at: bindings[3],
              acked_at: null,
            });
          } else if (sql.includes("DELETE FROM deck_commands WHERE (acked_at IS NULL")) {
            const [expiryCutoff, cleanupCutoff] = bindings;
            for (let i = commands.length - 1; i >= 0; i--) {
              const c = commands[i];
              if ((c.acked_at === null && c.created_at < expiryCutoff) || (c.acked_at !== null && c.acked_at < cleanupCutoff)) {
                commands.splice(i, 1);
              }
            }
          } else if (sql.includes("UPDATE deck_commands SET acked_at=?")) {
            const [ackedAt, id] = bindings;
            const found = commands.find((c) => c.id === id && c.acked_at === null);
            if (found) found.acked_at = ackedAt;
          } else if (sql.includes("UPDATE deck_state SET state_json=?, updated_at=?")) {
            deckState.state_json = bindings[0];
            deckState.updated_at = bindings[1];
          } else if (sql.includes("UPDATE desktop_state SET last_seen=?")) {
            desktopState.last_seen = bindings[0];
          }
          return { success: true };
        },
        async first() {
          if (sql.includes("rate_limits")) return { count: 1 };
          if (sql.includes("FROM desktop_state")) return { ...desktopState };
          if (sql.includes("FROM deck_state")) return { ...deckState };
          return null;
        },
        async all() {
          if (sql.includes("FROM deck_commands")) {
            const cutoff = bindings[0] ?? 0;
            return {
              results: commands
                .filter((c) => c.acked_at === null && c.created_at >= cutoff)
                .map((c) => ({ id: c.id, action: c.action, value: c.value, createdAt: c.created_at })),
            };
          }
          return { results: [] };
        },
      };
      return stmt;
    },
  };
}

function createMemoryKv() {
  const map = new Map();
  return {
    async get(key) {
      return map.get(key) ?? null;
    },
    async put(key, value) {
      map.set(key, String(value));
    },
  };
}

test("deckRoutes: mobile wake, volume coalescing, owner poll/state round-trip, and invalid command rejection", async () => {
  const { handleDeckRoutes } = await loadDeckModule();
  const now = 1_750_000_000_000;
  const db = createDeckMockDb(now);
  const env = { DB: db, ATTACHMENTS: createMemoryKv() };
  const deviceActor = { owner: false, id: "dev-1" };
  const ownerActor = { owner: true, id: "owner" };

  const call = async (method, path, body, actor, ts = now) => {
    const url = new URL(`https://ack-deck-phone.example.workers.dev${path}`);
    const request = new Request(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return handleDeckRoutes({ request, url, path: url.pathname, now: ts, env }, actor);
  };

  // 1. Mobile wakes deck
  const wakeRes = await call("GET", "/api/deck/state?wake=1", null, deviceActor);
  assert.equal(wakeRes.status, 200);
  const wakeJson = await wakeRes.json();
  assert.equal(wakeJson.online, true);
  assert.equal(wakeJson.deckActive, true);

  // 2. Invalid action is rejected
  await assert.rejects(
    () => call("POST", "/api/deck/command", { action: "rm_rf" }, deviceActor),
    /Desteklenmeyen/,
  );

  // 3. Out-of-bounds volume is rejected
  await assert.rejects(
    () => call("POST", "/api/deck/command", { action: "set_volume", value: 150 }, deviceActor),
    /Desteklenmeyen/,
  );

  // 4. Rapid set_volume commands coalesce to the latest value
  await call("POST", "/api/deck/command", { action: "set_volume", value: 30 }, deviceActor, now + 100);
  await call("POST", "/api/deck/command", { action: "set_volume", value: 75 }, deviceActor, now + 200);
  await call("POST", "/api/deck/command", { action: "play_pause" }, deviceActor, now + 300);

  // 5. Device cannot poll owner route
  await assert.rejects(() => call("GET", "/api/deck/poll", null, deviceActor));

  // 6. Owner polls and receives coalesced volume (75) + play_pause
  const pollRes = await call("GET", "/api/deck/poll", null, ownerActor, now + 400);
  const pollJson = await pollRes.json();
  assert.equal(pollJson.deckActive, true);
  assert.equal(pollJson.commands.length, 2);
  assert.equal(pollJson.commands[0].action, "set_volume");
  assert.equal(pollJson.commands[0].value, 75);
  assert.equal(pollJson.commands[1].action, "play_pause");

  // 7. Owner posts updated state and acks commands
  const ackIds = pollJson.commands.map((c) => c.id);
  const stateRes = await call(
    "POST",
    "/api/deck/state",
    {
      ackIds,
      state: {
        volume: 75,
        muted: false,
        nowPlaying: { title: "Time", artist: "Hans Zimmer", status: "playing", source: "Spotify" },
        shutdownAt: now + 1_800_000,
      },
    },
    ownerActor,
    now + 500,
  );
  assert.equal(stateRes.status, 200);

  // 8. Mobile reads updated live state
  const liveRes = await call("GET", "/api/deck/state", null, deviceActor, now + 600);
  const liveJson = await liveRes.json();
  assert.equal(liveJson.state.volume, 75);
  assert.equal(liveJson.state.nowPlaying.title, "Time");
  assert.equal(liveJson.state.nowPlaying.source, "Spotify");
  assert.equal(liveJson.state.shutdownAt, now + 1_800_000);

  // 9. Subsequent poll returns 0 pending commands
  const poll2 = await (await call("GET", "/api/deck/poll", null, ownerActor, now + 700)).json();
  assert.equal(poll2.commands.length, 0);

  // 10. shutdown_now is accepted with null value
  const shutdownRes = await call("POST", "/api/deck/command", { action: "shutdown_now" }, deviceActor, now + 800);
  assert.equal(shutdownRes.status, 200);
  const poll3 = await (await call("GET", "/api/deck/poll", null, ownerActor, now + 900)).json();
  assert.equal(poll3.commands.length, 1);
  assert.equal(poll3.commands[0].action, "shutdown_now");
  assert.equal(poll3.commands[0].value, null);
});

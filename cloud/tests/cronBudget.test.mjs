import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = new URL("../", import.meta.url);

async function loadModule(relPath) {
  const result = await build({
    entryPoints: [fileURLToPath(new URL(relPath, root))],
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "es2022",
  });
  return import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64"));
}

function createCountingEnv({
  now,
  todayKey,
  seriesCount = 25,
  todayReleaseIndices = [0],
  includeTaskAndSub = true,
  includePrayer = true,
  includeStudy = true,
  includeMatch = true,
}) {
  const counts = { d1: 0, kv: 0, fetch: 0, push: 0 };
  const kvStore = new Map();
  const claimed = new Set();

  if (includeMatch) {
    kvStore.set(
      "matches:cache",
      JSON.stringify({
        updatedAt: now - 60_000,
        matches: [
          {
            id: "gs-test-1",
            team: "galatasaray",
            home: "Galatasaray",
            away: "Fenerbahçe",
            time: "10:35",
            timestampMs: now + 30 * 60_000,
            channels: ["beIN Sports 1"],
          },
        ],
      }),
    );
  }

  const seriesRows = Array.from({ length: seriesCount }, (_, i) => ({
    id: `series-${i + 1}`,
    data: JSON.stringify({
      id: `series-${i + 1}`,
      type: "series",
      title: `Test Series ${i + 1}`,
      status: "in_progress",
      imdbId: `tt10000${String(i + 1).padStart(2, "0")}`,
      createdAt: now - 1000,
      updatedAt: now - i,
    }),
  }));

  const dueTaskAndSubRows = includeTaskAndSub
    ? [
        {
          task_id: "task-1",
          kind: "tasks",
          generation: "task-1:occ:1",
          due_at: now - 1000,
          data: JSON.stringify({ text: "Raporu gönder", completed: false }),
          device_id: "dev-1",
          subscription: JSON.stringify({ endpoint: "https://push.example/1" }),
        },
        {
          task_id: "subscription:sub-1",
          kind: "subscriptions",
          generation: "sub-1:occ:1",
          due_at: now - 1000,
          data: JSON.stringify({ name: "Netflix", amount: 229.99, currency: "TRY", status: "active" }),
          device_id: "dev-1",
          subscription: JSON.stringify({ endpoint: "https://push.example/1" }),
        },
      ]
    : [];

  const studyProgramRows = includeStudy
    ? [
        {
          data: JSON.stringify({
            id: "prog-1",
            name: "Vize",
            startDate: "2026-01-01",
            endDate: null,
            timezone: "Europe/Istanbul",
            active: true,
            updatedAt: now,
            sessions: [
              {
                id: "sess-1",
                subject: "Matematik",
                topic: "Limit",
                weekdays: [1, 2, 3, 4, 5, 6, 7],
                time: "10:20",
                minutes: 50,
              },
            ],
          }),
        },
      ]
    : [];

  const prayerConfig = includePrayer
    ? JSON.stringify({
        city: "Ankara",
        latitude: 39.92077,
        longitude: 32.85411,
        notifyAtTime: true,
        notifyBeforeMinutes: 15,
      })
    : null;

  const activeDevices = [{ device_id: "dev-1", subscription: JSON.stringify({ endpoint: "https://push.example/1" }) }];

  function makeStmt(sql, binds = []) {
    const exec = (mode) => {
      counts.d1++;
      const s = sql.replace(/\s+/g, " ").trim();

      if (s.startsWith("SELECT prayer_config")) {
        return { prayer_config: prayerConfig, study_reminders: null, notification_preferences: null };
      }
      if (s.includes("FROM reminders r") && s.includes("LIMIT 5")) {
        return { results: dueTaskAndSubRows };
      }
      if (s.includes("SELECT r.task_id FROM reminders r")) {
        return { task_id: binds[1] };
      }
      if (s.startsWith("INSERT INTO reminder_deliveries")) {
        const key = `${binds[0]}:${binds[1]}`;
        if (claimed.has(key)) return null;
        claimed.add(key);
        return { generation: binds[0] };
      }
      if (s.startsWith("SELECT data FROM study_programs")) {
        return { results: studyProgramRows };
      }
      if (s.startsWith("SELECT data FROM study_attendance")) {
        return { results: [] };
      }
      if (s.startsWith("SELECT p.device_id, p.subscription FROM push_subscriptions")) {
        return { results: activeDevices };
      }
      if (s.startsWith("SELECT id, data FROM media_items WHERE kind='mediaItems'")) {
        return { results: seriesRows };
      }
      if (s.startsWith("SELECT r.*,t.data FROM reminders r")) {
        return { results: [] };
      }
      if (mode === "all") return { results: [] };
      if (mode === "first") return null;
      return { success: true };
    };

    return {
      bind(...args) {
        return makeStmt(sql, args);
      },
      async first() {
        return exec("first");
      },
      async all() {
        return exec("all");
      },
      async run() {
        return exec("run");
      },
    };
  }

  const DB = {
    prepare(sql) {
      return makeStmt(sql);
    },
    async batch(stmts) {
      // D1 batch counts as 1 subrequest in Cloudflare Workers
      counts.d1++;
      return stmts.map(() => ({ success: true }));
    },
  };

  const ATTACHMENTS = {
    async get(key, type) {
      counts.kv++;
      const val = kvStore.get(key);
      if (val === undefined) return null;
      return type === "json" ? JSON.parse(val) : val;
    },
    async put(key, value) {
      counts.kv++;
      kvStore.set(key, String(value));
    },
    async delete(key) {
      counts.kv++;
      kvStore.delete(key);
    },
  };

  const fetchedUrls = [];
  const mockFetch = async (url) => {
    counts.fetch++;
    fetchedUrls.push(String(url));
    const idxMatch = String(url).match(/tt10000(\d+)/);
    const idx = idxMatch ? Number(idxMatch[1]) - 1 : -1;
    const isToday = todayReleaseIndices.includes(idx);
    return new Response(
      JSON.stringify({
        _embedded: {
          nextepisode: {
            season: 2,
            number: idx + 1,
            name: `Episode ${idx + 1}`,
            airdate: isToday ? todayKey : "2026-12-30",
          },
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const mockSend = async () => {
    counts.push++;
    return new Response("", { status: 201 });
  };

  return {
    env: {
      DB,
      ATTACHMENTS,
      OWNER_SECRET: "test-secret-" + "x".repeat(40),
      VAPID_PUBLIC_KEY: "pub",
      VAPID_PRIVATE_KEY: "priv",
      VAPID_SUBJECT: "mailto:test@example.invalid",
    },
    counts,
    kvStore,
    fetchedUrls,
    mockFetch,
    mockSend,
  };
}

test("cron worst-case subrequest budget stays strictly under Cloudflare free tier limit (50)", async () => {
  const { runReminders } = await loadModule("src/reminders.ts");
  // 2026-06-21 10:05 Istanbul (inside 10:00-10:20 media release window)
  const now = Date.parse("2026-06-21T10:05:00+03:00");
  const todayKey = "2026-06-21";

  const ctx = createCountingEnv({
    now,
    todayKey,
    seriesCount: 25,
    todayReleaseIndices: [0],
    includeTaskAndSub: true,
    includePrayer: true,
    includeStudy: true,
    includeMatch: true,
  });

  await runReminders(ctx.env, ctx.mockSend, now, ctx.mockFetch);

  const totalSubrequests = ctx.counts.d1 + ctx.counts.kv + ctx.counts.fetch + ctx.counts.push;
  console.log(
    `[cron-budget] D1=${ctx.counts.d1}, KV=${ctx.counts.kv}, fetch=${ctx.counts.fetch}, push=${ctx.counts.push}, TOTAL=${totalSubrequests} (limit=50)`,
  );

  assert.ok(ctx.counts.fetch <= 8, `Expected at most 8 live TVMaze fetches, got ${ctx.counts.fetch}`);
  assert.ok(ctx.counts.kv <= 4, `Expected single-key KV cache (<=4 KV calls total), got ${ctx.counts.kv}`);
  assert.ok(
    totalSubrequests < 50,
    `Worst-case cron subrequests (${totalSubrequests}) must stay under 50 (D1=${ctx.counts.d1}, KV=${ctx.counts.kv}, fetch=${ctx.counts.fetch}, push=${ctx.counts.push})`,
  );
});

test("collectUpcomingMediaReleases uses single KV key + cursor pagination across runs", async () => {
  const { collectUpcomingMediaReleases, MEDIA_RELEASES_CACHE_KEY } = await loadModule("src/mediaReleases.ts");
  const now = Date.parse("2026-06-21T10:05:00+03:00");
  const ctx = createCountingEnv({
    now,
    todayKey: "2026-06-21",
    seriesCount: 20,
    todayReleaseIndices: [0, 10, 19],
    includeMatch: false,
  });

  // Run 1: fetches indices 0..7 (8 shows)
  await collectUpcomingMediaReleases(ctx.env, 8, ctx.mockFetch, now);
  assert.equal(ctx.counts.fetch, 8);
  assert.equal(ctx.kvStore.size, 1);
  assert.ok(ctx.kvStore.has(MEDIA_RELEASES_CACHE_KEY));
  assert.equal(JSON.parse(ctx.kvStore.get(MEDIA_RELEASES_CACHE_KEY)).cursor, 8);

  // Run 2: fetches indices 8..15 (8 shows)
  await collectUpcomingMediaReleases(ctx.env, 8, ctx.mockFetch, now + 60_000);
  assert.equal(ctx.counts.fetch, 16);
  assert.equal(JSON.parse(ctx.kvStore.get(MEDIA_RELEASES_CACHE_KEY)).cursor, 16);

  // Run 3: fetches remaining indices 16..19 (4 shows) and wraps cursor to 0
  await collectUpcomingMediaReleases(ctx.env, 8, ctx.mockFetch, now + 120_000);
  assert.equal(ctx.counts.fetch, 20);
  assert.equal(JSON.parse(ctx.kvStore.get(MEDIA_RELEASES_CACHE_KEY)).cursor, 0);

  // Run 4: all 20 shows fresh in cache -> 0 live fetches, 1 D1 + 1 KV get only
  const prevD1 = ctx.counts.d1;
  const prevKv = ctx.counts.kv;
  const releases = await collectUpcomingMediaReleases(ctx.env, 8, ctx.mockFetch, now + 180_000);
  assert.equal(ctx.counts.fetch, 20);
  assert.equal(ctx.counts.d1 - prevD1, 1);
  assert.equal(ctx.counts.kv - prevKv, 1);
  assert.equal(releases.length, 20);
});

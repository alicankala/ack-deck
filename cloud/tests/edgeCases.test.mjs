import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = new URL("../", import.meta.url);

async function loadCloudModule(relPath) {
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

function createMemoryKv() {
  const map = new Map();
  return {
    async get(key, type) {
      const raw = map.get(key);
      if (raw === undefined) return null;
      return type === "json" ? JSON.parse(raw) : raw;
    },
    async put(key, val) {
      map.set(key, String(val));
    },
    async delete(key) {
      map.delete(key);
    },
  };
}

function createSyncMockDb() {
  const state = {
    desktopState: {
      last_seen: 1000,
      prayer_config: null,
      study_reminders: null,
      notification_preferences: null,
    },
    appSettings: new Map(),
    aiSecret: null,
    changes: [],
    tables: {
      records: [],
      pomodoro_logs: [],
      media_items: [],
      study_attendance: [],
      prayer_logs: [],
      study_programs: [],
      subscriptions: [],
      projects: [],
    },
  };

  const makeStmt = (sql, binds = []) => ({
    bind(...args) {
      return makeStmt(sql, args);
    },
    async first() {
      if (sql.includes("FROM desktop_state")) {
        return { ...state.desktopState };
      }
      if (sql.includes("FROM app_settings")) {
        const val = state.appSettings.get("ai_cloud_usage");
        return val ? { value: val } : null;
      }
      if (sql.includes("FROM ai_secrets")) {
        return state.aiSecret;
      }
      const tblMatch = sql.match(/FROM\s+(\w+)\s+WHERE\s+kind=\?\s+AND\s+id=\?/i);
      if (tblMatch) {
        const rows = state.tables[tblMatch[1]] ?? [];
        return rows.find((r) => r.kind === binds[0] && r.id === binds[1]) ?? null;
      }
      return null;
    },
    async all() {
      if (sql.includes("FROM changes")) {
        const cursor = binds[0] ?? 0;
        return { results: state.changes.filter((c) => c.seq > cursor).slice(0, 40) };
      }
      return { results: [] };
    },
    async run() {
      if (sql.includes("UPDATE desktop_state SET last_seen=0")) {
        state.desktopState.last_seen = 0;
      } else if (sql.includes("UPDATE desktop_state SET last_seen=?, prayer_config=?, study_reminders=?")) {
        state.desktopState.last_seen = binds[0];
        state.desktopState.prayer_config = binds[1];
        state.desktopState.study_reminders = binds[2];
      } else if (sql.includes("UPDATE desktop_state SET last_seen=?, prayer_config=?")) {
        state.desktopState.last_seen = binds[0];
        state.desktopState.prayer_config = binds[1];
      } else if (sql.includes("UPDATE desktop_state SET last_seen=?, study_reminders=?")) {
        state.desktopState.last_seen = binds[0];
        state.desktopState.study_reminders = binds[1];
      } else if (sql.includes("UPDATE desktop_state SET last_seen=?")) {
        state.desktopState.last_seen = binds[0];
      } else if (sql.includes("UPDATE desktop_state SET notification_preferences=?")) {
        state.desktopState.notification_preferences = binds[0];
      } else if (sql.includes("UPDATE desktop_state SET study_reminders=?")) {
        state.desktopState.study_reminders = binds[0];
      } else if (sql.includes("UPDATE desktop_state SET prayer_config=?")) {
        state.desktopState.prayer_config = binds[0];
      } else if (sql.includes("UPDATE desktop_state SET note_order=?")) {
        state.desktopState.note_order = binds[0];
      }
      return { success: true };
    },
  });

  return {
    state,
    DB: {
      prepare(sql) {
        return makeStmt(sql);
      },
      async batch(stmts) {
        for (const s of stmts) await s.run();
        return [];
      },
    },
  };
}

test("syncRoutes: /api/heartbeat preserves newer cloud prayerConfig and handles offline=true", async () => {
  const { handleSyncRoutes } = await loadCloudModule("src/routes/syncRoutes.ts");
  const { state, DB } = createSyncMockDb();
  const now = 1_700_000_000_000;
  const newerCloudPrayer = {
    city: "İstanbul",
    latitude: 41.0082,
    longitude: 28.9784,
    notifyAtTime: true,
    notifyBeforeMinutes: 15,
    updatedAt: now + 50_000,
  };
  state.desktopState.prayer_config = JSON.stringify(newerCloudPrayer);

  const env = { DB, MEDIA: createMemoryKv(), OWNER_SECRET: "secret-" + "x".repeat(40) };
  const actor = { owner: true, id: "owner" };

  // Older desktop prayerConfig must NOT overwrite newer cloud prayerConfig
  const olderDesktopPrayer = {
    city: "Ankara",
    latitude: 39.91987,
    longitude: 32.85427,
    notifyAtTime: false,
    notifyBeforeMinutes: 0,
    updatedAt: now - 10_000,
  };
  const req1 = new Request("https://ack.example/api/heartbeat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prayerConfig: olderDesktopPrayer }),
  });
  const res1 = await handleSyncRoutes({ request: req1, url: new URL(req1.url), path: "/api/heartbeat", now, env }, actor);
  assert.equal(res1.status, 200);
  const body1 = await res1.json();
  assert.equal(body1.prayerConfig.city, "İstanbul");
  assert.equal(JSON.parse(state.desktopState.prayer_config).city, "İstanbul");

  // Offline heartbeat resets last_seen to 0 -> /api/status reports online: false
  const reqOffline = new Request("https://ack.example/api/heartbeat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ offline: true }),
  });
  const resOffline = await handleSyncRoutes(
    { request: reqOffline, url: new URL(reqOffline.url), path: "/api/heartbeat", now, env },
    actor,
  );
  assert.equal(resOffline.status, 200);
  assert.equal(state.desktopState.last_seen, 0);

  const reqStatus = new Request("https://ack.example/api/status", { method: "GET" });
  const resStatus = await handleSyncRoutes(
    { request: reqStatus, url: new URL(reqStatus.url), path: "/api/status", now, env },
    actor,
  );
  const statusBody = await resStatus.json();
  assert.equal(statusBody.online, false);
});

test("syncRoutes: /api/match-preferences merges cleanly, /api/study-reminders & /api/sync schema 5 vs 6 enforce bounds", async () => {
  const { handleSyncRoutes } = await loadCloudModule("src/routes/syncRoutes.ts");
  const { state, DB } = createSyncMockDb();
  const now = 1_700_000_000_000;
  const env = { DB, MEDIA: createMemoryKv(), OWNER_SECRET: "secret-" + "x".repeat(40) };
  const actor = { owner: true, id: "owner" };

  // Seed existing notification preferences
  state.desktopState.notification_preferences = JSON.stringify({ mobileMaster: true, mobileTasks: false });

  // Merge match preferences without clobbering mobileMaster/mobileTasks
  const reqPref = new Request("https://ack.example/api/match-preferences", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mobileMatches: false, matchLeadMinutes: 30 }),
  });
  const resPref = await handleSyncRoutes({ request: reqPref, url: new URL(reqPref.url), path: "/api/match-preferences", now, env }, actor);
  assert.equal(resPref.status, 200);
  const merged = (await resPref.json()).notificationPreferences;
  assert.equal(merged.mobileMaster, true);
  assert.equal(merged.mobileTasks, false);
  assert.equal(merged.mobileMatches, false);
  assert.equal(merged.matchLeadMinutes, 30);

  // Reject invalid matchLeadMinutes and unknown keys
  const reqBadLead = new Request("https://ack.example/api/match-preferences", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ matchLeadMinutes: 25 }),
  });
  await assert.rejects(
    handleSyncRoutes({ request: reqBadLead, url: new URL(reqBadLead.url), path: "/api/match-preferences", now, env }, actor),
    (err) => err.status === 400,
  );

  const reqBadKey = new Request("https://ack.example/api/match-preferences", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ unknownFlag: true }),
  });
  await assert.rejects(
    handleSyncRoutes({ request: reqBadKey, url: new URL(reqBadKey.url), path: "/api/match-preferences", now, env }, actor),
    (err) => err.status === 400,
  );

  // /api/study-reminders rejects invalid leadMinutes
  const reqBadStudy = new Request("https://ack.example/api/study-reminders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ studyReminders: [{ id: "prog-1", leadMinutes: 45 }] }),
  });
  await assert.rejects(
    handleSyncRoutes({ request: reqBadStudy, url: new URL(reqBadStudy.url), path: "/api/study-reminders", now, env }, actor),
    (err) => err.status === 400,
  );

  // /api/sync rejects negative cursor and filters pomodoroLogs on schema 5 vs 6
  const reqNegCursor = new Request("https://ack.example/api/sync?cursor=-1", { method: "GET" });
  await assert.rejects(
    handleSyncRoutes({ request: reqNegCursor, url: new URL(reqNegCursor.url), path: "/api/sync", now, env }, actor),
    (err) => err.status === 400,
  );

  state.changes.push(
    { seq: 1, kind: "tasks", record_id: "t1" },
    { seq: 2, kind: "pomodoroLogs", record_id: "2026-12-08" },
  );
  state.tables.records.push({
    kind: "tasks",
    id: "t1",
    version: 1,
    deleted: 0,
    updated_at: now,
    data: JSON.stringify({ text: "Test", completed: false }),
  });
  state.tables.pomodoro_logs.push({
    kind: "pomodoroLogs",
    id: "2026-12-08",
    version: 1,
    deleted: 0,
    updated_at: now,
    data: JSON.stringify({ id: "2026-12-08", date: "2026-12-08", sessions: 2, minutes: 50, updatedAt: now }),
  });

  const reqSchema5 = new Request("https://ack.example/api/sync?cursor=0", { headers: { "X-ACKDeck-Schema": "5" } });
  const body5 = await (await handleSyncRoutes({ request: reqSchema5, url: new URL(reqSchema5.url), path: "/api/sync", now, env }, actor)).json();
  assert.equal(body5.records.some((r) => r.kind === "pomodoroLogs"), false);
  assert.equal(body5.records.some((r) => r.kind === "tasks"), true);

  const reqSchema6 = new Request("https://ack.example/api/sync?cursor=0", { headers: { "X-ACKDeck-Schema": "6" } });
  const body6 = await (await handleSyncRoutes({ request: reqSchema6, url: new URL(reqSchema6.url), path: "/api/sync", now, env }, actor)).json();
  assert.equal(body6.records.some((r) => r.kind === "pomodoroLogs"), true);
});

test("reminders: notification preferences gate task delivery and HTTP status maps to retry/failed/deactivated", async () => {
  const { runReminders } = await loadCloudModule("src/reminders.ts");
  const now = 1_700_000_000_000;

  function makeReminderEnv({ prefs, dueRows }) {
    const deliveryUpdates = [];
    const deactivatedDevices = [];
    const DB = {
      prepare(sql) {
        const exec = (binds) => ({
          bind(...args) {
            return exec(args);
          },
          async first() {
            if (sql.includes("FROM desktop_state")) {
              return { prayer_config: null, study_reminders: null, notification_preferences: JSON.stringify(prefs) };
            }
            if (sql.includes("INSERT INTO reminder_deliveries")) {
              return { generation: binds[0] };
            }
            if (sql.includes("SELECT r.task_id FROM reminders")) {
              return { task_id: binds[1] };
            }
            return null;
          },
          async all() {
            if (sql.includes("FROM reminders r")) {
              return { results: dueRows };
            }
            return { results: [] };
          },
          async run() {
            if (sql.includes("UPDATE reminder_deliveries SET state=?")) {
              deliveryUpdates.push({ state: binds[0], generation: binds[2], deviceId: binds[3] });
            } else if (sql.includes("UPDATE push_subscriptions SET active=0")) {
              deactivatedDevices.push(binds[0]);
            }
            return { success: true };
          },
        });
        return exec([]);
      },
      async batch(stmts) {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        return out;
      },
    };
    return {
      env: { DB, MEDIA: createMemoryKv(), OWNER_SECRET: "secret-" + "x".repeat(40) },
      deliveryUpdates,
      deactivatedDevices,
    };
  }

  const baseRow = (id, gen) => ({
    task_id: id,
    kind: "tasks",
    generation: gen,
    due_at: now - 1000,
    data: JSON.stringify({ text: "Hatırlatma testi", completed: false }),
    device_id: "dev-1",
    subscription: JSON.stringify({ endpoint: "https://web.push.apple.com/test", keys: { p256dh: "a", auth: "b" } }),
  });

  // 1. mobileTasks=false suppresses task push completely
  const gated = makeReminderEnv({
    prefs: { mobileMaster: true, mobileTasks: false, mobileDormMenu: false, mobileMatches: false, mobilePrayers: false, mobileStudy: false },
    dueRows: [baseRow("t-gated", "t-gated:1")],
  });
  let sentCount = 0;
  await runReminders(gated.env, async () => {
    sentCount++;
    return new Response("", { status: 201 });
  }, now);
  assert.equal(sentCount, 0);

  // 2. Status mapping: 429 -> retry, 400 -> failed, 410 -> failed + deactivate subscription
  const statuses = [429, 400, 410];
  let idx = 0;
  const mapping = makeReminderEnv({
    prefs: { mobileMaster: true, mobileTasks: true, mobileDormMenu: false, mobileMatches: false, mobilePrayers: false, mobileStudy: false },
    dueRows: [baseRow("t1", "g-429"), baseRow("t2", "g-400"), baseRow("t3", "g-410")],
  });
  await runReminders(mapping.env, async () => new Response("", { status: statuses[idx++] }), now);
  assert.deepEqual(
    mapping.deliveryUpdates.map((u) => [u.generation, u.state]),
    [
      ["g-429", "retry"],
      ["g-400", "failed"],
      ["g-410", "failed"],
    ],
  );
  assert.deepEqual(mapping.deactivatedDevices, ["dev-1"]);
});

test("mobileAi: merges consecutive same-role turns, redacts API key, and rejects 401 without FAST_MODEL fallback", async () => {
  const { saveEncryptedGeminiKey, runCloudMobileAiChat } = await loadCloudModule("src/mobileAi.ts");
  let storedSecret = null;
  const DB = {
    prepare(sql) {
      const exec = (binds) => ({
        bind(...args) {
          return exec(args);
        },
        async first() {
          if (sql.includes("FROM ai_secrets")) return storedSecret;
          return null;
        },
        async all() {
          return { results: [] };
        },
        async run() {
          if (sql.includes("INSERT INTO ai_secrets")) {
            storedSecret = { iv: binds[0], cipher: binds[1], updated_at: binds[2] };
          }
          return { success: true };
        },
      });
      return exec([]);
    },
    async batch(stmts) {
      return Promise.all(stmts.map((s) => s.all()));
    },
  };
  const attachmentsKv = createMemoryKv();
  await attachmentsKv.put("matches:cache", JSON.stringify({ matches: [] }));
  const env = { DB, ATTACHMENTS: attachmentsKv, OWNER_SECRET: "owner-secret-" + "k".repeat(40) };
  const fakeApiKey = "AIzaSyTestSecretKey1234567890ABCDEF";
  await saveEncryptedGeminiKey(env, fakeApiKey);

  // 1. Consecutive user turns merge + API key is redacted in outgoing payload and returned reply
  const capturedBodies = [];
  const res = await runCloudMobileAiChat(
    env,
    `Anahtarım ${fakeApiKey} bunu özetle`,
    [
      { role: "user", text: "İlk mesaj" },
      { role: "user", text: `İkinci mesaj ${fakeApiKey}` },
    ],
    "fast",
    async (_url, init) => {
      capturedBodies.push(JSON.parse(init.body));
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: `Yanıt: ${fakeApiKey} alındı.` }] } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    },
  );
  assert.equal(capturedBodies.length, 1);
  // All consecutive user history + current user prompt must merge into ONE user entry
  assert.equal(capturedBodies[0].contents.length, 1);
  assert.equal(capturedBodies[0].contents[0].role, "user");
  const serializedReq = JSON.stringify(capturedBodies[0]);
  assert.equal(serializedReq.includes(fakeApiKey), false);
  assert.equal(serializedReq.includes("[gizli]"), true);
  assert.equal(res.reply.includes(fakeApiKey), false);
  assert.equal(res.reply.includes("[gizli]"), true);

  // 2. HTTP 401 on POWERFUL_MODEL throws ApiError(400) immediately without falling back to FAST_MODEL
  const calledUrls = [];
  await assert.rejects(
    runCloudMobileAiChat(env, "Merhaba", [], "powerful", async (url) => {
      calledUrls.push(String(url));
      return new Response("unauthorized", { status: 401 });
    }),
    (err) => err.status === 400,
  );
  assert.equal(calledUrls.length, 1);
  assert.ok(calledUrls[0].includes("gemini-3.8-flash"));

  // 3. Only read-only tool declarations are sent; no raw personal context is pre-stuffed on simple messages
  const readOnlyBodies = [];
  const readRes = await runCloudMobileAiChat(env, "Merhaba", [], "fast", async (_url, init) => {
    readOnlyBodies.push(JSON.parse(init.body));
    return new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: "Merhaba! Nasıl yardımcı olabilirim?" }] } }] }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  });
  assert.equal(readRes.reply, "Merhaba! Nasıl yardımcı olabilirim?");
  assert.equal(readOnlyBodies.length, 1);
  const declNames = readOnlyBodies[0].tools[0].functionDeclarations.map((d) => d.name);
  assert.ok(declNames.includes("get_overview") && declNames.includes("query_tasks") && declNames.includes("query_collection"));
  assert.equal(declNames.some((n) => /^(create|update|delete|execute|start)_/.test(n)), false);
  assert.deepEqual(readRes.sources, []);

  // 4. Write/disallowed function calls returned by the model are rejected without executing
  await assert.rejects(
    runCloudMobileAiChat(env, "Yarın saat 10:00'a ödev görevi ekle", [], "fast", async () =>
      new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ functionCall: { name: "create_task", args: { text: "Ödev" } } }] } }] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    ),
    (err) => err.status === 502,
  );
});

test("syncRoutes: /api/note-order, /api/heartbeat, and /api/status sync noteOrder by updatedAt without clobbering newer order", async () => {
  const { handleSyncRoutes } = await loadCloudModule("src/routes/syncRoutes.ts");
  const { state, DB } = createSyncMockDb();
  const now = 1_700_000_000_000;
  const env = { DB, MEDIA: createMemoryKv(), OWNER_SECRET: "secret-" + "x".repeat(40) };
  const phoneActor = { owner: false, id: "phone-1" };
  const ownerActor = { owner: true, id: "owner" };

  // 1. Mobile pushes a new noteOrder via /api/note-order
  const mobileOrder = { ids: ["n2", "n1", "n3"], updatedAt: now + 10_000 };
  const reqMobile = new Request("https://ack.example/api/note-order", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ noteOrder: mobileOrder }),
  });
  const resMobile = await handleSyncRoutes({ request: reqMobile, url: new URL(reqMobile.url), path: "/api/note-order", now, env }, phoneActor);
  assert.equal(resMobile.status, 200);
  const bodyMobile = await resMobile.json();
  assert.deepEqual(bodyMobile.noteOrder, mobileOrder);

  // 2. /api/status returns the synced noteOrder
  const reqStatus = new Request("https://ack.example/api/status", { method: "GET" });
  const resStatus = await handleSyncRoutes({ request: reqStatus, url: new URL(reqStatus.url), path: "/api/status", now, env }, phoneActor);
  assert.equal(resStatus.status, 200);
  const bodyStatus = await resStatus.json();
  assert.deepEqual(bodyStatus.noteOrder, mobileOrder);

  // 3. Older desktop heartbeat noteOrder must NOT overwrite newer mobile order and returns mobile's newer order
  const olderDesktopOrder = { ids: ["n1", "n2", "n3"], updatedAt: now + 1_000 };
  const reqHbOld = new Request("https://ack.example/api/heartbeat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ noteOrder: olderDesktopOrder }),
  });
  const resHbOld = await handleSyncRoutes({ request: reqHbOld, url: new URL(reqHbOld.url), path: "/api/heartbeat", now, env }, ownerActor);
  assert.equal(resHbOld.status, 200);
  const bodyHbOld = await resHbOld.json();
  assert.deepEqual(bodyHbOld.noteOrder, mobileOrder);
  assert.deepEqual(JSON.parse(state.desktopState.note_order), mobileOrder);

  // 4. Newer desktop heartbeat noteOrder updates cloud
  const newerDesktopOrder = { ids: ["n3", "n2", "n1"], updatedAt: now + 20_000 };
  const reqHbNew = new Request("https://ack.example/api/heartbeat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ noteOrder: newerDesktopOrder }),
  });
  const resHbNew = await handleSyncRoutes({ request: reqHbNew, url: new URL(reqHbNew.url), path: "/api/heartbeat", now, env }, ownerActor);
  assert.equal(resHbNew.status, 200);
  const bodyHbNew = await resHbNew.json();
  assert.deepEqual(bodyHbNew.noteOrder, newerDesktopOrder);
  assert.deepEqual(JSON.parse(state.desktopState.note_order), newerDesktopOrder);

  // 5. Invalid noteOrder (duplicate IDs) is rejected with 400
  const reqBad = new Request("https://ack.example/api/note-order", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ noteOrder: { ids: ["n1", "n1"], updatedAt: now + 30_000 } }),
  });
  await assert.rejects(
    () => handleSyncRoutes({ request: reqBad, url: new URL(reqBad.url), path: "/api/note-order", now, env }, phoneActor),
    (err) => err?.status === 400,
  );
});

test("Mobil AI eski kayıtları, Türkçe aramayı, silinmiş satırları ve D1 hatalarını ayırt eder", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { createCloudToolEnv } = await loadCloudModule("src/mobileAiTools.ts");
  const { executeReadTool } = await loadCloudModule("../shared/aiReadTools.ts");
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`
      CREATE TABLE records (kind TEXT, id TEXT, data TEXT, updated_at INTEGER, deleted INTEGER, PRIMARY KEY(kind,id));
      CREATE TABLE media_items AS SELECT * FROM records;
      WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<81)
        INSERT INTO records SELECT 'notes',printf('a%03d',i),'{"title":"Yeni","content":"Metin"}',i,0 FROM n;
      INSERT INTO records VALUES ('notes','z','{"title":"Eski","content":"İĞDE ağacı"}',0,0),
        ('notes','zz','{"title":"İğde","content":"Silindi"}',0,1);
      WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<201)
        INSERT INTO records SELECT 'tasks',printf('a%03d',i),'{"text":"Yeni","completed":false}',i,0 FROM n;
      INSERT INTO records VALUES ('tasks','z','{"text":"Eski görev","completed":false}',0,0);
      WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<501)
        INSERT INTO media_items SELECT 'mediaItems',printf('a%03d',i),'{"title":"Yeni"}',i,0 FROM n;
      INSERT INTO media_items VALUES ('mediaItems','z','{"title":"Eski film"}',0,0);
    `);
    const env = await createCloudToolEnv({ DB: { prepare(sql) {
      return { first: () => null, bind: (...args) => ({
        all: () => ({ success: true, results: db.prepare(sql).all(...args) }),
      }) };
    } } });
    const notes = args => executeReadTool({ name: "query_notes", args: { scope: "notes", ...args } }, env);
    assert.equal((await env.read("notes", { titlesOnly: true })).length, 82);
    const result = await notes({ query: "igde" });
    assert.equal(result.response.notes.totalMatched, 1);
    assert.equal(result.references[0].id, "z");
    assert.equal((await notes({ note_id: "z" })).response.notes.items[0].content, "İĞDE ağacı");
    assert.equal((await notes({ note_id: "z' OR 1=1 --" })).response.notes.totalMatched, 0);
    assert.equal((await env.read("tasks")).length, 202);
    assert.equal((await env.read("media")).length, 502);
    for (const name of ["query_tasks", "query_collection"]) {
      const old = await executeReadTool({ name, args: { query: "eski", include_stats: false } }, env);
      assert.equal(old.references[0].id, "z");
    }
    db.exec("DROP TABLE records");
    const failed = await notes({ query: "başka" });
    assert.ok(failed.response.warnings.length);
    assert.equal(failed.response.notes, undefined);
  } finally { db.close(); }
});

test("Masaüstü bağlantısı mobil ders ve maç ayarlarını ezmez, farklı dersleri birleştirir", async () => {
  const { handleSyncRoutes } = await loadCloudModule("src/routes/syncRoutes.ts");
  const { state, DB } = createSyncMockDb();
  const env = { DB, MEDIA: createMemoryKv(), OWNER_SECRET: "secret-" + "x".repeat(40) };
  const local = [{id:"a",leadMinutes:15},{id:"b",leadMinutes:30}];
  const remote = [{id:"a",leadMinutes:60},{id:"b",leadMinutes:15}];
  state.desktopState.study_reminders=JSON.stringify(remote);
  state.desktopState.notification_preferences=JSON.stringify({mobileMatches:false});
  const body = { studyReminders:local, notificationPreferences:{mobileMatches:true,mobileStudy:true},
    preferenceBase:{studyReminders:[local[0],remote[1]],notificationPreferences:{mobileMatches:true}} };
  const request = new Request("https://ack.example/api/heartbeat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const res = await handleSyncRoutes({request,url:new URL(request.url),path:"/api/heartbeat",now:1700000000000,env},{owner:true,id:"owner"});
  const data=await res.json();
  assert.deepEqual(data.studyReminders,[remote[0],local[1]]);
  assert.equal(data.notificationPreferences.mobileMatches,false);
  assert.equal(data.notificationPreferences.mobileStudy,true);
  assert.deepEqual(JSON.parse(state.desktopState.study_reminders),data.studyReminders);
});

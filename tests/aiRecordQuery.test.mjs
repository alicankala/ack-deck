import test from "node:test";
import assert from "node:assert/strict";
import { setupModules } from "./helpers.mjs";

const env = setupModules();
const { executeReadTool, boundToolResponse, ALLOWED_READ_TOOL_NAMES } = env.load("../shared/aiReadTools");
const { chatDestination } = env.load("../shared/aiChatSources");
const { sanitizeSharedAiMessages } = env.load("../shared/aiThreads");
const { newMediaItem } = env.load("../shared/media");
const { runDesktopAiChat } = env.load("desktopAiTools");

const media = Array.from({ length: 35 }, (_, i) => ({
  ...newMediaItem("movie"),
  id: "m" + i,
  title: "Örnek " + i,
  status: "completed",
  rating: 4,
  completedDate: "2024-01-05",
}));
media.push({
  ...newMediaItem("movie"),
  id: "m-interstellar",
  title: "Interstellar",
  rating: 10,
  status: "completed",
  completedDate: "2025-06-05",
  runs: [
    { isHistorical: true, historicalYear: 2018, rating: 6 },
    { end: "2025-06-05", rating: 10 },
  ],
});

const makeEnv = (data, extras = {}) => ({
  now: new Date(2026, 11, 17, 12),
  read: (key) => {
    if (typeof data[key] === "function") return data[key]();
    return data[key] ?? [];
  },
  ...extras,
});

test("query_collection tüm kayıtları, tekrar turlarını ve yıl aralığı istatistiklerini doğru döner", async () => {
  const toolEnv = makeEnv({ media });
  const all = await executeReadTool({ name: "query_collection", args: { media_type: "movie", include_stats: true } }, toolEnv);
  assert.equal(all.response.totalMatched, 36);
  assert.equal(all.response.stats.totalFinishes, 37);
  assert.equal(all.response.items[0].title, "Interstellar");
  assert.equal(all.references[0].id, "m-interstellar");
  assert.deepEqual(Array.from(all.sources), ["media"]);

  // Year range comparison (2024..2025) includes both years cleanly
  const range = await executeReadTool(
    { name: "query_collection", args: { media_type: "movie", year_from: "2024", year_to: "2025", include_stats: true } },
    toolEnv,
  );
  assert.equal(range.response.totalMatched, 36);
  const years = range.response.stats.byYear.map((y) => y.year);
  assert.ok(years.includes("2024") && years.includes("2025"));

  // Historical run lookup
  const hist = await executeReadTool({ name: "query_collection", args: { year: "2018" } }, toolEnv);
  assert.equal(hist.response.totalMatched, 1);
  assert.equal(hist.response.items[0].runs[0].rating, 6);
});

test("query_notes uzun notun sonundaki eşleşmeyi offset kaymadan ve gizli anahtarları temizleyerek döner", async () => {
  const longNote = {
    id: "n-uart",
    title: "Devreler & Notlar",
    content: ("# Başlık — Türkçe şğüöçı!\n" + "x".repeat(60) + "\n").repeat(25) + "Son satır: UART parola api_key=abcdefghijklmnop",
    updatedAt: 1000,
  };
  const res = await executeReadTool(
    { name: "query_notes", args: { scope: "notes", query: "UART" } },
    makeEnv({ notes: [longNote] }),
  );
  assert.equal(res.response.notes.totalMatched, 1);
  assert.match(res.response.notes.items[0].content, /UART/);
  assert.doesNotMatch(res.response.notes.items[0].content, /abcdefghijklmnop/);
  assert.equal(res.references[0].id, "n-uart");
});

test("query_tasks sınav, ödev ve tarih aralığı filtrelerini uygular ve priority döndürmez", async () => {
  const tasks = [
    { id: "t1", text: "[Quiz] Fizik", completed: false, dueDate: "2026-12-18" },
    { id: "t2", text: "[Ödev] Tarih", completed: false, dueDate: "2026-12-19" },
    { id: "t3", text: "[Final] Matematik", completed: false, dueDate: "2026-12-20" },
    { id: "t4", text: "Alışveriş", completed: true, dueDate: "2026-12-17" },
  ];
  const exams = await executeReadTool({ name: "query_tasks", args: { assessment: "exam" } }, makeEnv({ tasks }));
  assert.equal(exams.response.totalMatched, 2);
  assert.equal("priority" in exams.response.tasks[0], false);
  const hw = await executeReadTool({ name: "query_tasks", args: { assessment: "homework" } }, makeEnv({ tasks }));
  assert.equal(hw.response.totalMatched, 1);
  assert.equal(hw.response.tasks[0].id, "t2");
  const done = await executeReadTool({ name: "query_tasks", args: { status: "completed" } }, makeEnv({ tasks }));
  assert.equal(done.response.totalMatched, 1);
});

test("get_overview tek bir depo okunamasa bile diğer kaynaklarla eksiksiz özet döner", async () => {
  const res = await executeReadTool(
    { name: "get_overview", args: {} },
    makeEnv({
      tasks: [{ id: "t1", text: "Faturayı yatır", completed: false, dueDate: "2026-12-17" }],
      notes: () => { throw new Error("locked"); },
      projects: [{ id: "p1", name: "Atlas", description: "Proje", nextStep: "Deneme yap" }],
      media,
      scratches: [{ id: "s1", text: "Kargo takip" }],
    }),
  );
  assert.equal(res.response.counts.tasks, 1);
  assert.equal(res.response.counts.notes, null);
  assert.equal(res.response.counts.media, 36);
  assert.match(JSON.stringify(res.response.warnings), /notes okunamadı/);
  assert.equal(res.response.projects[0].nextStep, "Deneme yap");
  assert.equal(res.response.scratches[0], "Kargo takip");
});

test("Yalnızca salt-okunur araçlara izin verilir; yazma veya bilinmeyen araç reddedilir", async () => {
  assert.equal(ALLOWED_READ_TOOL_NAMES.has("create_task"), false);
  assert.equal(ALLOWED_READ_TOOL_NAMES.has("delete_note"), false);
  const blocked = await executeReadTool({ name: "create_task", args: { text: "hack" } }, makeEnv({}));
  assert.match(blocked.response.error, /desteklenmiyor/);
  const big = boundToolResponse({ huge: "x".repeat(20000) }, 2000);
  assert.equal(big.truncated, true);
});

test("runDesktopAiChat ilgisiz soruda sıfır kaynak döner, araçlı soruda thoughtSignature koruyarak 2 turda tamamlar", async () => {
  // 1. General question: no tool calls -> empty sources & references
  const plain = await runDesktopAiChat(
    [{ role: "user", text: "Merhaba" }],
    "fast",
    [],
    {
      toolEnv: makeEnv({ media }),
      sendStep: async (_m, _model, _ctx, _att, opts) => {
        assert.equal(opts.enableTools, true);
        return { text: "Merhaba! Nasıl yardımcı olabilirim?", model_used: "gemini-3.5-flash-lite" };
      },
    },
  );
  assert.equal(plain.text, "Merhaba! Nasıl yardımcı olabilirim?");
  assert.deepEqual(Array.from(plain.sources), []);
  assert.deepEqual(Array.from(plain.references), []);

  // 2. Multi-turn tool call: preserves model_content (thoughtSignature) and collects sources/references
  const seenSteps = [];
  const multi = await runDesktopAiChat(
    [{ role: "user", text: "Koleksiyonumda Interstellar kaç puan?" }],
    "powerful",
    [],
    {
      toolEnv: makeEnv({ media }),
      sendStep: async (_m, _model, _ctx, _att, opts) => {
        seenSteps.push(opts);
        if (seenSteps.length === 1) {
          return {
            text: "",
            model_used: "gemini-3.8-flash",
            tool_calls: [{ id: "fc-1", name: "query_collection", args: { query: "Interstellar" } }],
            model_content: {
              role: "model",
              parts: [
                { functionCall: { id: "fc-1", name: "query_collection", args: { query: "Interstellar" } }, thoughtSignature: "sig-xyz" },
              ],
            },
          };
        }
        return { text: "Interstellar kaydın 10/10 puanlı.", model_used: "gemini-3.8-flash" };
      },
    },
  );
  assert.equal(seenSteps.length, 2);
  assert.equal(seenSteps[1].forcedModel, "gemini-3.8-flash");
  assert.equal(seenSteps[1].toolTurns[0].parts[0].thoughtSignature, "sig-xyz");
  assert.equal(seenSteps[1].toolTurns[1].parts[0].functionResponse.id, "fc-1");
  assert.equal(seenSteps[1].toolTurns[1].parts[0].functionResponse.response.items[0].title, "Interstellar");
  assert.deepEqual(Array.from(multi.sources), ["media"]);
  assert.equal(multi.references[0].id, "m-interstellar");
  assert.match(multi.text, /10\/10/);
});

test("Ortak sayfa yönlendirmesi ve sohbet mesaj sanitizasyonu korunur", () => {
  assert.equal(chatDestination("Koleksiyonu aç!"), "media");
  assert.equal(chatDestination("Görevlere git"), "tasks");
  assert.equal(chatDestination("Ayarları açma"), undefined);
  const saved = sanitizeSharedAiMessages([
    {
      role: "model",
      text: "Yanıt",
      sources: ["media", "bilinmeyen"],
      references: [
        { source: "media", id: "m-interstellar", label: "Interstellar" },
        { source: "settings", id: "x", label: "Aç" },
      ],
    },
  ]);
  assert.equal(saved[0].sources.join(","), "media");
  assert.equal(saved[0].references.length, 1);
  assert.equal(saved[0].references[0].id, "m-interstellar");
});

test("İkinci turdaki Hızlı geçişi son yanıta taşınır, yeni soru Güçlü başlar", async () => {
  const models = ["gemini-3.8-flash", "gemini-3.5-flash-lite"];
  const steps = [];
  const sendStep = async (_messages, _model, _context, _files, options) => {
    const i = steps.push(options) - 1;
    if (i >= 2) return { text: "Bitti", model_used: models[1] };
    const call = { name: "query_tasks", id: "t" + i, args: {} };
    return {
      text: "", model_used: models[i], tool_calls: [call],
      model_content: { role: "model", parts: [{ thought: true, text: "..." }, { functionCall: call, thoughtSignature: "s" + i }] },
    };
  };
  const ask = () => runDesktopAiChat([{ role: "user", text: "Görevlerim" }], "powerful", [], { sendStep, toolEnv: makeEnv({}) });
  await ask();
  assert.deepEqual(steps.map(s => s.forcedModel), [undefined, ...models]);
  assert.deepEqual(steps.map(s => s.enableTools), [true, true, false]);
  for (const i of [0, 1]) {
    const parts = steps[2].toolTurns[2 * i].parts;
    assert.equal(parts[0].thought, true);
    assert.equal(parts[1].thoughtSignature, "s" + i);
  }
  await ask();
  assert.equal(steps[3].forcedModel, undefined);
});

test("UTC günü bitmeden İstanbul'daki yeni günün özeti verilir", async () => {
  const result = await executeReadTool({name:"get_overview",args:{}},
    makeEnv({}, { now: new Date("2026-12-17T21:15:00Z") }));
  assert.equal(result.response.today,"2026-12-18");
});

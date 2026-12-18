import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "..");
const nodeRequire = createRequire(import.meta.url);

function loadTs(relPath, mocks = {}) {
  const fullPath = path.join(root, relPath);
  const src = fs.readFileSync(fullPath, "utf8");
  const { outputText } = ts.transpileModule(src, {
    fileName: fullPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  const dir = path.dirname(fullPath);
  const req = (id) => {
    if (Object.prototype.hasOwnProperty.call(mocks, id)) return mocks[id];
    if (id.startsWith(".")) {
      const base = path.resolve(dir, id);
      for (const ext of ["", ".ts", ".tsx", ".js", ".json"]) {
        const candidate = base + ext;
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          if (candidate.endsWith(".json")) return JSON.parse(fs.readFileSync(candidate, "utf8"));
          return loadTs(path.relative(root, candidate), mocks);
        }
      }
    }
    return nodeRequire(id);
  };
  new Function("require", "module", "exports", outputText)(req, mod, mod.exports);
  return mod.exports;
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

function setupDesktopHarness({ initialConvs = [], phoneRequestImpl, phoneEnabled = true }) {
  const storage = createMemoryStorage();
  const prevWindow = globalThis.window;
  globalThis.window = { localStorage: storage };

  const convs = new Map(initialConvs.map((c) => [c.id, structuredClone(c)]));
  const emittedEvents = [];

  const syncMod = loadTs("src/aiThreadSync.ts", {
    "./events": {
      emitAppEvent: (name) => emittedEvents.push(name),
    },
    "./conversationStore": {
      loadConversations: async () => [...convs.values()],
      saveConversation: async (conv) => {
        convs.set(conv.id, structuredClone(conv));
      },
      deleteConversation: async (id) => {
        convs.delete(id);
      },
    },
    "./phoneClient": {
      phoneStatus: async () => ({ enabled: phoneEnabled, configured: phoneEnabled }),
      phoneRequest: phoneRequestImpl,
    },
  });

  return {
    syncMod,
    convs,
    storage,
    emittedEvents,
    cleanup: () => {
      globalThis.window = prevWindow;
    },
  };
}

test("shared/aiThreads: computeAiThreadDeleteAt handles clock skew and mergeAiThreads emits deleteRemote + clearDeletedIds", () => {
  const { computeAiThreadDeleteAt, mergeAiThreads } = loadTs("shared/aiThreads.ts");

  // Clock skew: remote thread updatedAt (5000) is ahead of local clock (4000)
  assert.equal(computeAiThreadDeleteAt(4000, 5000, 0), 5000);
  // Previous delete preserved if newer
  assert.equal(computeAiThreadDeleteAt(4000, 3000, 4500), 4500);

  // Local delete newer than remote -> deleteRemote carries exact deletedAt
  const retryRes = mergeAiThreads(
    [],
    [
      {
        id: "t-offline",
        title: "Eski",
        createdAt: 1000,
        updatedAt: 2000,
        messages: [{ role: "user", text: "hi" }],
      },
    ],
    { "t-offline": 3000 },
  );
  assert.deepEqual(retryRes.deleteRemote, [{ id: "t-offline", deletedAt: 3000 }]);
  assert.deepEqual(retryRes.deleteRemoteIds, ["t-offline"]);
  assert.equal(retryRes.saveLocal.length, 0);

  // Remote updated after local delete -> remote wins and stale local tombstone is cleared
  const newerRemoteRes = mergeAiThreads(
    [],
    [
      {
        id: "t-updated",
        title: "Yeni",
        createdAt: 1000,
        updatedAt: 4000,
        messages: [{ role: "user", text: "yeni mesaj" }],
      },
    ],
    { "t-updated": 3000 },
  );
  assert.deepEqual(newerRemoteRes.deleteRemote, []);
  assert.deepEqual(newerRemoteRes.clearDeletedIds, ["t-updated"]);
  assert.equal(newerRemoteRes.saveLocal.length, 1);
  assert.equal(newerRemoteRes.saveLocal[0].id, "t-updated");
});

test("desktop aiThreadSync: offline delete retry sends deletedAt and preserves newer messages on conflict + resyncs", async () => {
  const baseTs = Date.now() - 30_000;
  let online = false;
  let remoteThreads = [
    {
      id: "t-race",
      title: "Eski sohbet",
      createdAt: baseTs,
      updatedAt: baseTs + 1000,
      messages: [{ role: "user", text: "ilk mesaj" }],
    },
  ];
  const calls = [];
  let listCount = 0;

  const harness = setupDesktopHarness({
    initialConvs: [],
    phoneRequestImpl: async (op, body) => {
      calls.push({ op, body });
      if (!online) throw new Error("offline");
      if (op === "ai_threads_list") {
        listCount += 1;
        return { threads: structuredClone(remoteThreads) };
      }
      if (op === "ai_thread_delete") {
        // Simulate mobile concurrently updating the thread right before desktop's delayed DELETE arrives!
        const newerThread = {
          id: "t-race",
          title: "Mobilden güncellendi",
          createdAt: baseTs,
          updatedAt: Date.now() + 5000,
          messages: [
            { role: "user", text: "ilk mesaj" },
            { role: "user", text: "mobilden yeni mesaj" },
          ],
        };
        remoteThreads = [newerThread];
        if (body.deletedAt < newerThread.updatedAt) {
          return { ok: false, deleted: false, conflict: true, thread: newerThread };
        }
        return { ok: true, deleted: true, conflict: false };
      }
      return { ok: true };
    },
  });

  try {
    // 1. Desktop deletes offline -> fails silently, stores deletedAt in localStorage
    await harness.syncMod.deleteDesktopAiThreadRemote("t-race", baseTs + 1000);
    const savedMap = JSON.parse(harness.storage.getItem("ack-deck.ai-threads-deleted.v1"));
    assert.ok(typeof savedMap["t-race"] === "number" && savedMap["t-race"] >= baseTs + 1000);

    // 2. Desktop reconnects and syncs -> retries DELETE with original deletedAt -> hits conflict -> restores + resyncs!
    online = true;
    const changed = await harness.syncMod.syncDesktopAiThreads();
    assert.equal(changed, true);

    const deleteCalls = calls.filter((c) => c.op === "ai_thread_delete");
    assert.equal(deleteCalls.length, 2); // 1 offline attempt + 1 retry
    assert.equal(deleteCalls[1].body.deletedAt, savedMap["t-race"]);
    assert.equal(listCount, 2); // Initial sync + conflict re-sync pass

    // Newer mobile messages are restored locally and stale tombstone is cleared
    assert.equal(harness.convs.get("t-race")?.messages.length, 2);
    const afterMap = JSON.parse(harness.storage.getItem("ack-deck.ai-threads-deleted.v1"));
    assert.equal(afterMap["t-race"], undefined);
    assert.ok(harness.emittedEvents.includes("ack-conversations-changed"));
  } finally {
    harness.cleanup();
  }
});

test("desktop aiThreadSync: offline delete retry without conflict deletes cleanly and thread does not come back", async () => {
  const baseTs = Date.now() - 30_000;
  let online = false;
  let remoteThreads = [
    {
      id: "t-normal",
      title: "Silinecek",
      createdAt: baseTs,
      updatedAt: baseTs + 1000,
      messages: [{ role: "user", text: "sil beni" }],
    },
  ];

  const harness = setupDesktopHarness({
    initialConvs: [],
    phoneRequestImpl: async (op, body) => {
      if (!online) throw new Error("offline");
      if (op === "ai_threads_list") {
        return { threads: structuredClone(remoteThreads) };
      }
      if (op === "ai_thread_delete") {
        const current = remoteThreads.find((t) => t.id === body.id);
        if (current && body.deletedAt >= current.updatedAt) {
          remoteThreads = [{ ...current, deleted: true, messages: [], updatedAt: body.deletedAt }];
          return { ok: true, deleted: true, conflict: false };
        }
        return { ok: false, deleted: false, conflict: true, thread: current };
      }
      return { ok: true };
    },
  });

  try {
    await harness.syncMod.deleteDesktopAiThreadRemote("t-normal", baseTs + 1000);
    online = true;
    await harness.syncMod.syncDesktopAiThreads();
    assert.equal(harness.convs.has("t-normal"), false);
    assert.equal(remoteThreads[0].deleted, true);

    // Subsequent sync does not resurrect the deleted thread
    await harness.syncMod.syncDesktopAiThreads();
    assert.equal(harness.convs.has("t-normal"), false);
  } finally {
    harness.cleanup();
  }
});

test("desktop aiThreadSync: direct delete conflict clears tombstone and restores newer thread", async () => {
  const baseTs = Date.now() - 10_000;
  const newerThread = {
    id: "t-direct",
    title: "Mobilde güncellendi",
    createdAt: baseTs,
    updatedAt: Date.now() + 10_000,
    messages: [{ role: "user", text: "yeni" }],
  };
  let listCalls = 0;

  const harness = setupDesktopHarness({
    initialConvs: [],
    phoneRequestImpl: async (op, body) => {
      if (op === "ai_thread_delete") {
        assert.ok(typeof body.deletedAt === "number");
        return { ok: false, deleted: false, conflict: true, thread: newerThread };
      }
      if (op === "ai_threads_list") {
        listCalls += 1;
        return { threads: [newerThread] };
      }
      return { ok: true };
    },
  });

  try {
    await harness.syncMod.deleteDesktopAiThreadRemote("t-direct", baseTs);
    // Allow triggered background sync to settle
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(harness.convs.get("t-direct")?.messages[0]?.text, "yeni");
    const map = JSON.parse(harness.storage.getItem("ack-deck.ai-threads-deleted.v1"));
    assert.equal(map["t-direct"], undefined);
    assert.ok(listCalls >= 1);
  } finally {
    harness.cleanup();
  }
});

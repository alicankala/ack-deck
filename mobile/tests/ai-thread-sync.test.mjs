import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);

let moduleNonce = 0;

async function loadMobileAiClient() {
  const result = await build({
    entryPoints: [fileURLToPath(new URL("src/mobileAiClient.ts", root))],
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "es2022",
  });
  const code = result.outputFiles[0].text + `\n// nonce=${++moduleNonce}`;
  return import(
    "data:text/javascript;base64," +
      Buffer.from(code).toString("base64")
  );
}

function installLocalStorage() {
  const store = new Map();
  const prev = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
  return {
    store,
    restore: () => {
      globalThis.localStorage = prev;
    },
  };
}

test("mobileAiClient: offline delete retry preserves concurrent desktop update on conflict and resyncs", async () => {
  const { store, restore } = installLocalStorage();
  try {
    const client = await loadMobileAiClient();
    const state = { token: "tok-1", name: "iPhone", cursor: 0, records: [], queue: [], conflicts: [] };
    const baseTs = Date.now() - 20_000;

    // Seed an initial synced thread on mobile
    let remoteThreads = [
      {
        id: "t-mob-race",
        title: "İlk sohbet",
        createdAt: baseTs,
        updatedAt: baseTs + 1000,
        messages: [{ role: "user", text: "selam" }],
      },
    ];
    await client.syncMobileAiThreads(state, async (_s, path) => {
      if (path === "ai/threads") return { threads: structuredClone(remoteThreads) };
      return { ok: true };
    });
    assert.equal(client.getMobileAiSnapshot().threads.length, 1);

    // 1. Mobile deletes while offline -> remote DELETE throws, tombstone saved
    client.deleteMobileAiThread("t-mob-race", state, async () => {
      throw new Error("offline");
    });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(client.getMobileAiSnapshot().threads.length, 0);
    const deletedMap = JSON.parse(store.get("ack-deck.mobile-ai-threads-deleted.v1"));
    assert.ok(deletedMap["t-mob-race"] >= baseTs + 1000);

    // 2. Mobile reconnects and syncs -> retries DELETE with deletedAt -> desktop updated concurrently -> conflict!
    let listCalls = 0;
    let deletePathSeen = "";
    const newerThread = {
      id: "t-mob-race",
      title: "Masaüstünden güncellendi",
      createdAt: baseTs,
      updatedAt: Date.now() + 8000,
      messages: [
        { role: "user", text: "selam" },
        { role: "user", text: "masaüstü yeni mesaj" },
      ],
    };

    await client.syncMobileAiThreads(state, async (_s, path, options) => {
      if (path === "ai/threads") {
        listCalls += 1;
        return { threads: structuredClone(remoteThreads) };
      }
      if (options?.method === "DELETE") {
        deletePathSeen = path;
        remoteThreads = [newerThread];
        return { ok: false, deleted: false, conflict: true, thread: newerThread };
      }
      return { ok: true };
    });

    assert.ok(deletePathSeen.includes(`deletedAt=${deletedMap["t-mob-race"]}`));
    assert.equal(listCalls, 2); // initial sync + conflict re-sync pass
    const finalThreads = client.getMobileAiSnapshot().threads;
    assert.equal(finalThreads.length, 1);
    assert.equal(finalThreads[0].messages.length, 2);
    assert.equal(finalThreads[0].messages[1].text, "masaüstü yeni mesaj");
    const mapAfter = JSON.parse(store.get("ack-deck.mobile-ai-threads-deleted.v1"));
    assert.equal(mapAfter["t-mob-race"], undefined);
  } finally {
    restore();
  }
});

test("mobileAiClient: normal & offline delete without conflict stays deleted and does not resurrect", async () => {
  const { restore } = installLocalStorage();
  try {
    const client = await loadMobileAiClient();
    const state = { token: "tok-2", name: "iPhone", cursor: 0, records: [], queue: [], conflicts: [] };
    const baseTs = Date.now() - 20_000;

    let remoteThreads = [
      {
        id: "t-mob-del",
        title: "Silinecek",
        createdAt: baseTs,
        updatedAt: baseTs + 1000,
        messages: [{ role: "user", text: "sil" }],
      },
    ];

    await client.syncMobileAiThreads(state, async () => ({ threads: structuredClone(remoteThreads) }));
    assert.equal(client.getMobileAiSnapshot().threads.length, 1);

    // Offline delete
    client.deleteMobileAiThread("t-mob-del", state, async () => {
      throw new Error("offline");
    });
    await new Promise((r) => setTimeout(r, 15));

    // Reconnect and sync -> DELETE succeeds
    await client.syncMobileAiThreads(state, async (_s, path, options) => {
      if (path === "ai/threads") return { threads: structuredClone(remoteThreads) };
      if (options?.method === "DELETE") {
        const body = JSON.parse(options.body);
        remoteThreads = [{ ...remoteThreads[0], deleted: true, messages: [], updatedAt: body.deletedAt }];
        return { ok: true, deleted: true, conflict: false };
      }
      return { ok: true };
    });

    assert.equal(client.getMobileAiSnapshot().threads.length, 0);
    assert.equal(remoteThreads[0].deleted, true);

    // Next sync does not resurrect it
    await client.syncMobileAiThreads(state, async () => ({ threads: structuredClone(remoteThreads) }));
    assert.equal(client.getMobileAiSnapshot().threads.length, 0);
  } finally {
    restore();
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { setupModules } from './helpers.mjs';

const key = 'ack-deck.notes.v1';
const journal = 'ack-deck.restore-journal.v1';
const desktop = { closeToTray: false, startInTray: false, autoStart: false };

function runtime(disk, indexedDB = new IDBFactory(), initial = []) {
  const env = setupModules(initial, {
    tauri: true, indexedDB,
    invoke: async (command, args) => {
      if (command === 'load_unlimited_store') return disk.content ?? null;
      if (command === 'save_unlimited_store') {
        if (disk.write) await disk.write(JSON.parse(args.content));
        disk.content = args.content;
      }
    },
  });
  Object.defineProperty(env.storage, 'length', { get: () => env.values.size });
  env.storage.key = i => [...env.values.keys()][i];
  return { env, ...env.load('unlimitedStorage') };
}

test('Yeni sürümde silinen kayıt eski tarayıcı kopyasından veya yeniden açılışta geri gelmez', async () => {
  const db = new IDBFactory(), disk = {};
  const first = runtime(disk, db);
  const a = await first.initUnlimitedStorage();
  a.setItem(key, 'eski');
  await first.flushStorage(a);
  disk.content = JSON.stringify({ [first.STORAGE_REV_KEY]: String(Date.now() + 5000) });
  const second = runtime(disk, db, [[key, 'eski']]);
  const b = await second.initUnlimitedStorage();
  assert.equal(b.getItem(key), null);
  await second.flushStorage(b);
  const c = await runtime({}, db, [[key, 'eski']]).initUnlimitedStorage();
  assert.equal(c.getItem(key), null);
});

test('Yazımlar sıralıdır, hata uyarısı son sürüm kalıcı yazılınca kalkar', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const calls = [];
  const disk = { write: async data => {
    calls.push(data[key]);
    if (calls.length === 1) { await gate; throw Error('disk'); }
  } };
  const store = runtime(disk);
  const storage = await store.initUnlimitedStorage();
  storage.setItem(key, 'ilk');
  await Promise.resolve();
  storage.setItem(key, 'son');
  assert.deepEqual(calls, ['ilk']);
  release();
  await assert.rejects(store.flushStorage(storage));
  assert.ok(store.storageWarning());
  await store.flushStorage(storage);
  assert.deepEqual(calls, ['ilk', 'son']);
  assert.equal(store.storageWarning(), '');
});

test('Yazım tamamlanmadan kapanışta silme işlemi tekrar uygulanır', async () => {
  const disk = {};
  const first = runtime(disk);
  const a = await first.initUnlimitedStorage();
  a.setItem(key, 'eski');
  await first.flushStorage(a);
  a.removeItem(key);
  const copy = { content: disk.content };
  const next = runtime(copy, new IDBFactory(), [...first.env.values]);
  const b = await next.initUnlimitedStorage();
  assert.equal(b.getItem(key), null);
  await next.flushStorage(b);
  assert.equal(JSON.parse(copy.content)[key], undefined);
});

test('Kurtarma kaydı diske yazılamazsa geri yükleme başlamaz, kayıt korunur', async () => {
  const disk = { write: async () => { throw Error('disk'); } };
  const store = runtime(disk);
  const storage = await store.initUnlimitedStorage();
  const backup = store.env.load('backupStore');
  const input = backup.createBackup(desktop, '2.8.8', storage);
  const calls = [];
  try {
    await assert.rejects(backup.restoreBackup(input, true, desktop, storage, async cmd => calls.push(cmd)), /doğrulanamadı/);
    assert.deepEqual(calls, []);
    assert.ok(storage.getItem(journal));
  } finally {
    disk.write = null;
    await store.flushStorage(storage);
  }
  await backup.recoverPendingRestore(storage, async () => {});
  assert.equal(JSON.parse(disk.content)[journal], undefined);
});

test('Geri yükleme ve geri alma kesilirse açılışta aynı kurtarma kaydı kullanılır', async () => {
  const disk = {};
  const db = new IDBFactory();
  const store = runtime(disk, db);
  const storage = await store.initUnlimitedStorage();
  const backup = store.env.load('backupStore');
  const input = backup.createBackup(desktop, '2.8.8', storage);
  let savedJournal;
  await assert.rejects(backup.restoreBackup(input, true, desktop, storage, async () => {
    savedJournal = JSON.parse(disk.content)[journal];
    throw Error('Kesinti');
  }), /kurtarılamadı/);
  assert.ok(savedJournal);
  assert.equal(storage.getItem(journal), savedJournal);
  await assert.rejects(backup.restoreBackup(input, true, desktop, storage), /bekleyen/);
  const reopened = runtime(disk, db);
  const next = await reopened.initUnlimitedStorage();
  assert.equal(next.getItem(journal), savedJournal);
  await reopened.env.load('backupStore').recoverPendingRestore(next, async () => {});
  assert.equal(JSON.parse(disk.content)[journal], undefined);
});

test('Geçici disk hatası yeni değişiklik gerekmeden otomatik düzeltilir', async () => {
  let attempts = 0;
  const disk = { write: async () => { if (++attempts === 1) throw Error('disk'); } };
  const store = runtime(disk);
  const storage = await store.initUnlimitedStorage();
  storage.setItem(key, 'bekleyen');
  await assert.rejects(store.flushStorage(storage));
  for (let i = 0; i < 40 && store.storageWarning(); i++) await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(attempts, 2);
  assert.equal(JSON.parse(disk.content)[key], 'bekleyen');
  assert.equal(store.storageWarning(), '');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { setupModules } from './helpers.mjs';

const desktop = { closeToTray: true, startInTray: false, autoStart: false };
const note = { id: 'n1', title: 'Not', content: 'Eski', updatedAt: 1 };
const noop = async () => {};
const plain = obj => JSON.parse(JSON.stringify(obj));

test('Geri yükleme eski silme kuyruğunu çalıştırmadan önce buluttan okur ve farkları çakışma olarak tutar', async () => {
  const { storage, load } = setupModules();
  const backup = load('backupStore');
  const sync = load('phoneSync');
  const keys = load('phoneSyncKeys');
  storage.setItem(backup.BACKUP_KEYS.notes, JSON.stringify([note]));
  const input = backup.createBackup(desktop, '3.1.8');
  storage.setItem(keys.PHONE_SYNC_KEY, JSON.stringify({cursor: 50, base: {'notes:n2': {version: 2,local:'{}'}}, queue:[{deleted:true}]}));
  await backup.restoreBackup(input, true, desktop, storage, noop);
  await assert.rejects(sync.synchronizePhone(noop), /duraklatıldı/);
  storage.removeItem(keys.RESTORE_REVIEW_KEY);
  const records = ['n1','n2'].map(id => ({kind:'notes', id, version:2, updatedAt:2, deleted:false, data:{title:'Not',content:'Yeni',updatedAt:2}}));
  const ops = [];
  const result = await sync.synchronizePhone(async (op, body) => {
    ops.push(op);
    if (op === 'sync') return {records:body.cursor === 0 ? records : [],cursor:2,more:false};
    if (op === 'mutate') assert.fail('Buluta yazılmamalı');
    return {};
  });
  assert.equal(ops[0], 'sync');
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.conflicts[0].server.data.content, 'Yeni');
  assert.equal(result.conflicts[0].local.data.content, 'Eski');
  assert.equal(load('notesStore').loadNotes().notes.find(n => n.id === 'n2').content, 'Yeni');
  assert.equal(result.restorePull, undefined);
});

test('Bozuk satırlar canlı kayıtlara karışmadan yedeklenir, sıralama ve çöp kutusu geri gelir', async () => {
  const { storage, load } = setupModules();
  const b = load('backupStore');
  const k = b.HUB_BACKUP_KEYS;
  const trash = [{id:'trash1',source:'notes',deletedAt:Date.now(),record:note}];
  const order = {ids:['n1'],updatedAt:4};
  storage.setItem(k.trash, JSON.stringify(trash));
  storage.setItem(k.noteOrder, JSON.stringify(order));
  storage.setItem(b.BACKUP_KEYS.tasks, '[{"id":"bad"},null]');
  const input = b.createBackup(desktop,'3.1.8');
  assert.equal(input.data.tasks.length,0);
  assert.equal(input.data.recoveryRows.length,2);
  assert.equal(JSON.parse(storage.getItem(b.BACKUP_KEYS.tasks)).length,2);
  storage.setItem(k.trash, '[]');
  storage.removeItem(k.noteOrder);
  await b.restoreBackup(input,true,desktop,storage,noop);
  assert.deepEqual(JSON.parse(storage.getItem(k.trash)),trash);
  assert.deepEqual(JSON.parse(storage.getItem(k.noteOrder)),order);
  assert.deepEqual(plain(b.createBackup(desktop,'3.1.8').data.recoveryRows),plain(input.data.recoveryRows));
  input.data.tasks.push({id:'bad'});
  assert.throws(()=>b.parseBackup(JSON.stringify(input)),/geçersiz/);
});

test('Eşitleme durumu yazılamazsa eski durum ve kayıtlar geri alınır', async () => {
  let fail = false;
  const {storage,load} = setupModules([], {failWrite:key=> {
    if (fail && key === 'ack-deck.phone-sync.v1') { fail=false; return true; }
  }});
  const b=load('backupStore');
  const input=b.createBackup(desktop,'3.1.8');
  storage.setItem(b.BACKUP_KEYS.notes,JSON.stringify([note]));
  storage.setItem('ack-deck.phone-sync.v1','eski');
  fail=true;
  await assert.rejects(b.restoreBackup(input,true,desktop,storage,noop),/geri getirildi/);
  assert.equal(storage.getItem('ack-deck.phone-sync.v1'),'eski');
  assert.equal(storage.getItem('ack-deck.phone-restore-review.v1'),null);
  assert.deepEqual(JSON.parse(storage.getItem(b.BACKUP_KEYS.notes)),[note]);
});

test('Uzak düzenleme veya silme taslakla ezilmez, yalnız ekler değiştiyse korunur', () => {
  const {saveDraftVersion} = setupModules().load('notesStore');
  const remote = {...note,content:'Mobil'};
  const result=saveDraftVersion([remote],note,'Başlık','Yerel',3);
  assert.deepEqual(result.next[1],remote);
  assert.notEqual(result.saved.id,note.id);
  assert.equal(result.saved.content,'Yerel');
  assert.equal(saveDraftVersion([],note,'Başlık','Yerel',3).copy,true);
  const updated=saveDraftVersion([{...note,attachments:[]}],note,'Başlık','Yerel',3);
  assert.equal(updated.copy,false);
  assert.equal(updated.saved.attachments.length,0);
});

test('Çıkış kalıcı yazımı bekler, yazım hatasında kapanmaz', async () => {
  const env=setupModules();
  const exit=env.load('safeExit');
  const store=env.load('unlimitedStorage');
  let finish;
  store.flushStorage=()=>new Promise(resolve=>{finish=resolve});
  const pending=exit.prepareExit();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(env.calls.length,0);
  finish();
  await pending;
  assert.equal(env.calls[0].command,'window_close');
  assert.equal(env.calls[0].args.flushed,true);
  store.flushStorage=async()=>{throw Error('disk')};
  await assert.rejects(exit.prepareExit(),/disk/);
  assert.equal(env.calls.length,1);
});

test('Yeni boş yedek koleksiyonu boşaltır, alanı bulunmayan eski yedek korur ve eski tarihleri tamamlar',async()=>{
  const {storage,load}=setupModules();
  const b=load('backupStore');
  const key=b.HUB_BACKUP_KEYS.mediaItems;
  const empty=b.createBackup(desktop,'3.1.8');
  const row={id:'m1',title:'Dune',type:'movie',status:'planned'};
  storage.setItem(key,JSON.stringify([row]));
  const normalized=b.createBackup(desktop,'3.1.8');
  assert.ok(normalized.data.mediaItems[0].createdAt);
  assert.ok(normalized.data.mediaItems[0].updatedAt);
  const legacy=plain(empty);
  delete legacy.data.mediaItems;
  await b.restoreBackup(legacy,true,desktop,storage,noop);
  assert.equal(JSON.parse(storage.getItem(key)).length,1);
  await b.restoreBackup(empty,true,desktop,storage,noop);
  assert.deepEqual(JSON.parse(storage.getItem(key)),[]);
});

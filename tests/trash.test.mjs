import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { setupModules } from './helpers.mjs';

test('Koleksiyon, ders programı ve proje silinince Son Silinenler kutusuna düşer ve geri gelir', () => {
  const events = [];
  const env = setupModules([], { events });
  const mediaStore = env.load('mediaStore');
  const studyStore = env.load('studyProgramStore');
  const projectStore = env.load('projectStore');
  const trashStore = env.load('trashRestore');

  const now = Date.now();
  const film = {
    id: 'media-1',
    type: 'movie',
    title: 'Interstellar',
    status: 'completed',
    rating: 9,
    createdAt: now - 1000,
    updatedAt: now - 1000,
  };
  const program = {
    id: 'prog-1',
    name: 'Vize Hazırlık',
    startDate: '2026-12-15',
    endDate: '2026-12-22',
    timezone: 'Europe/Istanbul',
    active: true,
    sessions: [
      { id: 's1', subject: 'Devre Teorisi', topic: 'Kirchhoff', weekdays: [1, 3], time: '14:00', minutes: 60 },
    ],
    updatedAt: now - 1000,
  };
  const project = {
    id: 'proj-1',
    name: 'ACKDeck',
    description: 'Masaüstü uygulaması',
    folderPath: 'C:\\Projeler\\ack-deck',
  };

  assert.equal(mediaStore.saveMedia([film], mediaStore.loadMedia()), true);
  assert.equal(studyStore.saveStudyPrograms([program], studyStore.loadStudyPrograms()), true);
  assert.equal(projectStore.saveProjects([project], projectStore.loadProjectSnapshot()), true);

  assert.equal(mediaStore.saveMedia([], mediaStore.loadMedia()), true);
  assert.equal(studyStore.saveStudyPrograms([], studyStore.loadStudyPrograms()), true);
  assert.equal(projectStore.saveProjects([], projectStore.loadProjectSnapshot()), true);

  const trash = trashStore.loadTrash();
  assert.equal(trash.locked, false);
  assert.deepEqual(
    Array.from(trash.entries, (item) => item.source).sort(),
    ['mediaItems', 'projects', 'studyPrograms'],
  );

  for (const item of trash.entries) {
    assert.equal(trashStore.trashRecordExists(item), false);
    assert.equal(trashStore.restoreTrash(item.id, now + 5000), true);
  }

  assert.equal(mediaStore.loadMedia().entries.length, 1);
  assert.equal(mediaStore.loadMedia().entries[0].title, 'Interstellar');
  assert.equal(studyStore.loadStudyPrograms().entries.length, 1);
  assert.equal(studyStore.loadStudyPrograms().entries[0].name, 'Vize Hazırlık');
  assert.equal(projectStore.loadProjectSnapshot().entries.length, 1);
  assert.equal(projectStore.loadProjectSnapshot().entries[0].name, 'ACKDeck');
  assert.equal(trashStore.loadTrash().entries.length, 0);
});

test('clearTrash yerel çöp kutusundaki tüm kayıtları temizler', () => {
  const env = setupModules([]);
  const projectStore = env.load('projectStore');
  const trashStore = env.load('trashRestore');

  const p1 = { id: 'p1', name: 'A', description: '', folderPath: '' };
  const p2 = { id: 'p2', name: 'B', description: '', folderPath: '' };
  assert.equal(projectStore.saveProjects([p1, p2], projectStore.loadProjectSnapshot()), true);
  assert.equal(projectStore.saveProjects([], projectStore.loadProjectSnapshot()), true);
  assert.equal(trashStore.loadTrash().entries.length, 2);

  assert.equal(trashStore.clearTrash(), true);
  assert.equal(trashStore.loadTrash().entries.length, 0);
});

test('ACK AI sohbetleri IndexedDB çöp kutusuna düşer, boş sohbetler düşmez ve geri getirilebilir', async () => {
  const events = [];
  const env = setupModules([], { indexedDB: new IDBFactory(), events });
  const convStore = env.load('conversationStore');
  const aiSync = env.load('aiThreadSync');

  const now = Date.now();
  const fullThread = {
    id: 'thread-1',
    title: 'Devre analizi',
    createdAt: now - 5000,
    updatedAt: now - 1000,
    messages: [{ role: 'user', text: 'Kirchhoff akım yasasını açıkla' }],
  };
  const emptyThread = {
    id: 'thread-empty',
    title: 'Yeni sohbet',
    createdAt: now - 3000,
    updatedAt: now - 2000,
    messages: [],
  };

  await convStore.saveConversation(fullThread);
  await convStore.saveConversation(emptyThread);

  await convStore.deleteConversation(fullThread.id, now);
  await convStore.deleteConversation(emptyThread.id, now);

  const activeAfterDelete = await convStore.loadConversations();
  assert.equal(activeAfterDelete.length, 0);

  const trashAfterDelete = await convStore.loadConversationTrash(now + 1000);
  assert.equal(trashAfterDelete.length, 1);
  assert.equal(trashAfterDelete[0].id, 'thread-1');
  assert.equal(trashAfterDelete[0].conversation.title, 'Devre analizi');

  // Tombstone temizliği kontrolü
  env.storage.setItem('ack-deck.ai-threads-deleted.v1', JSON.stringify({ 'thread-1': now }));
  const restored = await convStore.restoreConversationTrash('thread-1', now + 2000);
  assert.ok(restored);
  assert.equal(restored.id, 'thread-1');
  aiSync.clearLocalAiThreadDelete(restored.id);
  const deletedMap = JSON.parse(env.storage.getItem('ack-deck.ai-threads-deleted.v1') ?? '{}');
  assert.equal('thread-1' in deletedMap, false);

  const activeAfterRestore = await convStore.loadConversations();
  assert.equal(activeAfterRestore.length, 1);
  assert.equal(activeAfterRestore[0].title, 'Devre analizi');
  assert.equal((await convStore.loadConversationTrash(now + 3000)).length, 0);

  // Yeniden silip clearConversationTrash ile boşaltma + 30 günü geçmiş kaydın otomatik süpürülmesi
  const expiredThread = {
    id: 'thread-expired',
    title: 'Eski sohbet',
    createdAt: now - 40 * 86400000,
    updatedAt: now - 40 * 86400000,
    messages: [{ role: 'user', text: 'Eski mesaj' }],
  };
  await convStore.saveConversation(expiredThread);
  await convStore.deleteConversation(expiredThread.id, now - 35 * 86400000);

  await convStore.deleteConversation('thread-1', now + 4000);
  const afterPrune = await convStore.loadConversationTrash(now + 5000);
  assert.equal(afterPrune.length, 1);
  assert.equal(afterPrune[0].id, 'thread-1');

  await convStore.clearConversationTrash();
  assert.equal((await convStore.loadConversationTrash(now + 6000)).length, 0);
});

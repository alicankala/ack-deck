import test from 'node:test';
import assert from 'node:assert/strict';
import { setupModules } from './helpers.mjs';

const env = setupModules();
const { studyBlocksInRange } = env.load('../shared/studyPrograms');
const {
  filterLessonsForTaskTab,
  groupCompletedTasksByMonth,
  groupLessonsByWeek,
  mergeLessonBlockLists,
} = env.load('../shared/taskFilters');

test('studyBlocksInRange program başlangıcından bugüne kadar tüm blokları haftalık sıfırlamadan üretir', () => {
  const program = {
    id: 'p1',
    name: 'Dönem Programı',
    startDate: '2026-12-01',
    endDate: '2026-12-31',
    timezone: 'Europe/Istanbul',
    active: true,
    sessions: [
      { id: 's1', subject: 'Devre Teorisi', topic: 'Analiz', weekdays: [2, 4], time: '14:00', minutes: 60 },
    ],
    updatedAt: Date.now(),
  };

  // 2026-12-01 Salı, 2026-12-03 Per, 2026-12-08 Sal, 2026-12-10 Per, 2026-12-15 Sal
  const blocks = studyBlocksInRange([program], '2026-12-15');
  assert.deepEqual(
    Array.from(blocks, (b) => b.date),
    ['2026-12-01', '2026-12-03', '2026-12-08', '2026-12-10', '2026-12-15'],
  );

  // Pasif program dahil edilmez
  const inactive = { ...program, id: 'p2', active: false };
  assert.equal(studyBlocksInRange([inactive], '2026-12-15').length, 0);
});

test('groupCompletedTasksByMonth güncel ayı açık, önceki ayları ve tarihsizleri kapalı gruplar', () => {
  const decTs = new Date('2026-12-14T10:00:00').getTime();
  const novTs = new Date('2026-11-20T10:00:00').getTime();
  const tasks = [
    { text: 'Aralık görevi', completed: true, lastCompletedAt: decTs },
    { text: 'Kasım görevi', completed: true, lastCompletedAt: novTs },
    { text: 'Eski tarihsiz', completed: true },
  ];

  const groups = groupCompletedTasksByMonth(tasks, '2026-12-15');
  assert.equal(groups.length, 3);
  assert.equal(groups[0].label, 'Bu Ay');
  assert.equal(groups[0].defaultOpen, true);
  assert.equal(groups[0].tasks.length, 1);

  assert.equal(groups[1].label, 'Kasım 2026');
  assert.equal(groups[1].defaultOpen, false);

  assert.equal(groups[2].label, 'Daha Eski');
  assert.equal(groups[2].defaultOpen, false);
});

test('groupLessonsByWeek haftalara böler, Bu Hafta açık gelir ve katılım özetini hesaplar', () => {
  const program = {
    id: 'p1',
    name: 'Genel',
    startDate: '2026-12-07',
    endDate: null,
    timezone: 'Europe/Istanbul',
    active: true,
    sessions: [
      { id: 's1', subject: 'Matematik', topic: '', weekdays: [1, 2], time: '14:00', minutes: 60 },
    ],
    updatedAt: Date.now(),
  };

  const rangeBlocks = studyBlocksInRange([program], '2026-12-15');
  const merged = mergeLessonBlockLists(rangeBlocks, []);
  const attendance = {
    'p1:s1:2026-12-14': { status: 'attended', at: Date.now() },
    'p1:s1:2026-12-07': { status: 'attended', at: Date.now() - 86400000 },
    'p1:s1:2026-12-08': { status: 'skipped', at: Date.now() - 86400000 },
  };
  const lessons = filterLessonsForTaskTab('lessons', [], merged, attendance, '2026-12-15');
  const groups = groupLessonsByWeek(lessons, attendance, '2026-12-15');

  assert.equal(groups.length, 2);
  assert.equal(groups[0].label, 'Bu Hafta');
  assert.equal(groups[0].defaultOpen, true);
  assert.equal(groups[0].attendedCount, 1);
  assert.equal(groups[0].totalCount, 2);

  assert.equal(groups[1].label, '7–13 Ara');
  assert.equal(groups[1].defaultOpen, false);
  assert.equal(groups[1].attendedCount, 1);
  assert.equal(groups[1].skippedCount, 1);
  assert.equal(groups[1].totalCount, 2);
});

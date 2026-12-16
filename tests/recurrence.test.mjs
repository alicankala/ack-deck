import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setupModules } from './helpers.mjs';

const env = setupModules();
const { recurrenceLabel, isRecurrenceExpired, validRecurrence, nextOccurrence } = env.load('../shared/recurrence');

const baseRule = (overrides = {}) => ({
  frequency: 'daily',
  interval: 1,
  weekdays: [3],
  dayOfMonth: 16,
  start: '2026-12-16',
  time: '09:00',
  timezone: 'Europe/Istanbul',
  endDate: null,
  count: null,
  ...overrides,
});

test('recurrenceLabel formats date ranges, last day, end dates, weekly and monthly rules cleanly', () => {
  assert.equal(recurrenceLabel(null), 'Tek sefer');

  // Date ranges
  assert.equal(
    recurrenceLabel(baseRule({ start: '2026-01-13', endDate: '2026-01-27' })),
    '13–27 Oca · Her gün',
  );
  assert.equal(
    recurrenceLabel(baseRule({ start: '2026-12-16', endDate: '2026-12-18' }), '2026-12-16'),
    '16–18 Ara · Her gün',
  );
  assert.equal(
    recurrenceLabel(baseRule({ start: '2026-12-16', endDate: '2026-12-18' }), '2026-12-18'),
    '16–18 Ara · Bugün son gün',
  );
  assert.equal(
    recurrenceLabel(baseRule({ start: '2026-12-16', endDate: '2026-12-16' }), '2026-12-16'),
    'Bugün son gün',
  );
  assert.equal(
    recurrenceLabel(baseRule({ start: '2026-11-29', endDate: '2026-12-02' })),
    '29 Kas–2 Ara · Her gün',
  );
  assert.equal(
    recurrenceLabel(baseRule({ start: '2026-12-30', endDate: '2027-01-02' })),
    '30 Ara 2026–2 Oca 2027 · Her gün',
  );

  // Infinite daily & legacy count
  assert.equal(recurrenceLabel(baseRule()), 'Her gün');
  assert.equal(recurrenceLabel(baseRule({ count: 5 })), 'Her gün · 5 kez');

  // Weekly single day vs multiple days vs weekdays/weekends + endDate
  assert.equal(
    recurrenceLabel(baseRule({ frequency: 'weekly', weekdays: [3] })),
    'Her Çarşamba',
  );
  assert.equal(
    recurrenceLabel(baseRule({ frequency: 'weekly', weekdays: [1, 2, 3, 4, 5] })),
    'Hafta içi',
  );
  assert.equal(
    recurrenceLabel(baseRule({ frequency: 'weekly', weekdays: [1, 2, 3, 4, 5], endDate: '2026-01-30', start: '2026-01-05' })),
    "Hafta içi · 30 Ocak'a kadar",
  );
  assert.equal(
    recurrenceLabel(baseRule({ frequency: 'weekly', weekdays: [1, 2, 3, 4, 5], endDate: '2026-01-30', start: '2026-01-05' }), '2026-01-30'),
    'Hafta içi · Bugün son gün',
  );
  assert.equal(
    recurrenceLabel(baseRule({ frequency: 'weekly', weekdays: [0, 6] })),
    'Hafta sonu',
  );
  assert.equal(
    recurrenceLabel(baseRule({ frequency: 'weekly', weekdays: [1, 3, 5], endDate: '2026-01-30', start: '2026-01-05' })),
    "Pzt · Çar · Cum · 30 Ocak'a kadar",
  );

  // Monthly Turkish ordinal suffixes
  assert.equal(recurrenceLabel(baseRule({ frequency: 'monthly', dayOfMonth: 1 })), "Her ayın 1'i");
  assert.equal(recurrenceLabel(baseRule({ frequency: 'monthly', dayOfMonth: 2 })), "Her ayın 2'si");
  assert.equal(recurrenceLabel(baseRule({ frequency: 'monthly', dayOfMonth: 3 })), "Her ayın 3'ü");
  assert.equal(recurrenceLabel(baseRule({ frequency: 'monthly', dayOfMonth: 6 })), "Her ayın 6'sı");
  assert.equal(recurrenceLabel(baseRule({ frequency: 'monthly', dayOfMonth: 10 })), "Her ayın 10'u");
  assert.equal(recurrenceLabel(baseRule({ frequency: 'monthly', dayOfMonth: 16 })), "Her ayın 16'sı");
  assert.equal(recurrenceLabel(baseRule({ frequency: 'monthly', dayOfMonth: 20 })), "Her ayın 20'si");
  assert.equal(recurrenceLabel(baseRule({ frequency: 'monthly', dayOfMonth: 30 })), "Her ayın 30'u");
  assert.equal(recurrenceLabel(baseRule({ frequency: 'monthly', dayOfMonth: 31 })), "Her ayın 31'i");
});

test('isRecurrenceExpired detects uncompleted recurring/range tasks past endDate', () => {
  const dec19 = Date.parse('2026-12-19T10:00:00+03:00');
  const dec18 = Date.parse('2026-12-18T10:00:00+03:00');
  const rule = baseRule({ start: '2026-12-16', endDate: '2026-12-18' });

  assert.equal(isRecurrenceExpired({ completed: false, recurrence: rule }, dec18), false);
  assert.equal(isRecurrenceExpired({ completed: false, recurrence: rule }, dec19), true);
  assert.equal(isRecurrenceExpired({ completed: true, recurrence: rule }, dec19), false);
  assert.equal(isRecurrenceExpired({ completed: false, recurrence: baseRule({ endDate: null }) }, dec19), false);
  assert.equal(isRecurrenceExpired({ completed: false, recurrence: null }, dec19), false);
});

test('date-range rule stays validRecurrence-compatible and ends inclusively on endDate', () => {
  const rangeRule = baseRule({ start: '2026-12-16', endDate: '2026-12-18' });
  assert.equal(validRecurrence(rangeRule), true);

  const occ1 = nextOccurrence(rangeRule, Date.parse('2026-12-15T21:00:00Z'));
  assert.equal(occ1?.date, '2026-12-16');
  const occ2 = nextOccurrence(rangeRule, occ1.at);
  assert.equal(occ2?.date, '2026-12-17');
  const occ3 = nextOccurrence(rangeRule, occ2.at);
  assert.equal(occ3?.date, '2026-12-18');
  const occ4 = nextOccurrence(rangeRule, occ3.at);
  assert.equal(occ4, null);
});

test('RecurrenceFields exposes 6 clean options and optional end date without custom/count clutter', () => {
  const src = readFileSync(new URL('../shared/RecurrenceFields.tsx', import.meta.url), 'utf8');
  assert.equal(src.includes('<option value="none">Tek sefer</option>'), true);
  assert.equal(src.includes('<option value="range">Tarih aralığı</option>'), true);
  assert.equal(src.includes('<option value="daily">Her gün</option>'), true);
  assert.equal(src.includes('<option value="weekdays">Hafta içi (Pzt–Cum)</option>'), true);
  assert.equal(src.includes('<option value="weekly">Haftalık</option>'), true);
  assert.equal(src.includes('<option value="monthly">Her ay</option>'), true);
  assert.equal(src.includes('value="custom"'), false);
  assert.equal(src.includes('Belirli sayıda tekrar'), false);
  assert.equal(src.includes('Bitiş tarihi (isteğe bağlı)'), true);
  assert.equal(src.includes('mode !== "range" && mode !== "daily"'), true);
  assert.equal(src.includes('Görevde görünecek:'), true);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as adhan from "adhan";
import { setupModules } from "./helpers.mjs";

const { TURKEY_CITIES, calculatePrayerTimes, lookupTurkeyCity } = setupModules([], { adhan }).load("../shared/prayerTimes");

function toMinutes(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const SEASONAL_DATES = [
  { label: "Kış Gündönümü", date: new Date("2026-12-21T12:00:00+03:00") },
  { label: "İlkbahar Ekinoksu", date: new Date("2026-03-21T12:00:00+03:00") },
  { label: "Yaz Gündönümü", date: new Date("2026-06-21T12:00:00+03:00") },
  { label: "Sonbahar Ekinoksu", date: new Date("2026-09-23T12:00:00+03:00") },
];

const CSV_PRAYER_COLUMNS = [
  { col: "imsak", key: "fajr", label: "İmsak" },
  { col: "gunes", key: "sunrise", label: "Güneş" },
  { col: "ogle", key: "dhuhr", label: "Öğle" },
  { col: "ikindi", key: "asr", label: "İkindi" },
  { col: "aksam", key: "maghrib", label: "Akşam" },
  { col: "yatsi", key: "isha", label: "Yatsı" },
];

const TOLERANCE_MIN = 1;

function parseDiyanetCsv() {
  const csvPath = new URL("./data/diyanet_2026.csv", import.meta.url);
  const raw = readFileSync(csvPath, "utf8").trim();
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const headers = lines[0].split(",").map((h) => h.trim());
  const rows = [];
  const missing = [];

  for (const line of lines.slice(1)) {
    const parts = line.split(",").map((p) => p.trim());
    const rec = Object.fromEntries(headers.map((h, idx) => [h, parts[idx] ?? ""]));
    const hasAllTimes = CSV_PRAYER_COLUMNS.every((c) => /^\d{2}:\d{2}$/.test(rec[c.col]));
    if (!hasAllTimes) {
      missing.push({ il: rec.il, tarih: rec.tarih });
    } else {
      rows.push(rec);
    }
  }
  return { rows, missing };
}

test("sıra ve biçim testi: TURKEY_CITIES (81+ il × 4 mevsim) geçerli HH:MM ve artan vakit sırası üretir", () => {
  const uniqueCities = [...new Map(Object.values(TURKEY_CITIES).map((c) => [c.city, c])).values()];
  assert.ok(uniqueCities.length >= 81, `Expected at least 81 unique Turkish cities, got ${uniqueCities.length}`);

  for (const season of SEASONAL_DATES) {
    for (const c of uniqueCities) {
      const info = calculatePrayerTimes(c.lat, c.lng, season.date, c.city);
      assert.equal(info.items.length, 6, `${c.city} (${season.label}) should have 6 prayers`);
      let prevMin = -1;
      for (const item of info.items) {
        assert.match(item.time, /^\d{2}:\d{2}$/, `${c.city} ${item.name} invalid format: ${item.time}`);
        const mins = toMinutes(item.time);
        assert.ok(mins > prevMin, `${c.city} (${season.label}) ${item.name} (${item.time}) not strictly after previous`);
        prevMin = mins;
      }
    }
  }
});

test("boylam tutarlılığı testi: Iğdır–Edirne öğle vakti farkı ~55–75 dk aralığındadır", () => {
  const igdir = lookupTurkeyCity("Iğdır");
  const edirne = lookupTurkeyCity("Edirne");
  assert.ok(igdir && edirne);

  for (const season of SEASONAL_DATES) {
    const east = calculatePrayerTimes(igdir.lat, igdir.lng, season.date, igdir.city);
    const west = calculatePrayerTimes(edirne.lat, edirne.lng, season.date, edirne.city);
    const eastDhuhr = toMinutes(east.items.find((i) => i.name === "dhuhr").time);
    const westDhuhr = toMinutes(west.items.find((i) => i.name === "dhuhr").time);
    const diff = westDhuhr - eastDhuhr;
    assert.ok(diff >= 55 && diff <= 75, `Expected 55..75 min solar span between Iğdır and Edirne (${season.label}), got ${diff}`);
  }
});

test("Diyanet CSV doğrulama testi (tests/data/diyanet_2026.csv, tolerans ±1 dk)", () => {
  const { rows, missing } = parseDiyanetCsv();
  assert.ok(rows.length > 0, "CSV içinde en az bir dolu resmi Diyanet satırı bulunmalı");

  const perPrayerAbsDiffs = Object.fromEntries(CSV_PRAYER_COLUMNS.map((c) => [c.col, []]));
  const failures = [];

  console.log("il,tarih,vakit,beklenen,hesaplanan,fark");
  for (const row of rows) {
    const city = lookupTurkeyCity(row.il);
    assert.ok(city, `TURKEY_CITIES içinde şehir bulunamadı: ${row.il}`);
    const info = calculatePrayerTimes(city.lat, city.lng, new Date(`${row.tarih}T12:00:00+03:00`), city.city);

    for (const colDef of CSV_PRAYER_COLUMNS) {
      const expected = row[colDef.col];
      const actualItem = info.items.find((i) => i.name === colDef.key);
      assert.ok(actualItem, `Missing ${colDef.key} for ${row.il}`);
      const diff = toMinutes(actualItem.time) - toMinutes(expected);
      const absDiff = Math.abs(diff);
      perPrayerAbsDiffs[colDef.col].push(absDiff);
      const diffStr = diff > 0 ? `+${diff}` : `${diff}`;
      console.log(`${row.il},${row.tarih},${colDef.col},${expected},${actualItem.time},${diffStr}`);
      if (absDiff > TOLERANCE_MIN) {
        failures.push(`${row.il} ${row.tarih} ${colDef.col}: beklenen ${expected}, hesaplanan ${actualItem.time} (fark=${diffStr} dk)`);
      }
    }
  }

  console.log("--- Vakit Bazında Sapma Özeti (mutlak dk) ---");
  for (const colDef of CSV_PRAYER_COLUMNS) {
    const arr = perPrayerAbsDiffs[colDef.col];
    console.log(`${colDef.col}: median=${median(arr)} dk, max=${Math.max(...arr)} dk (n=${arr.length})`);
  }

  if (missing.length > 0) {
    console.log(`--- Veri Eksik Satırlar (${missing.length}) ---`);
    for (const m of missing) {
      console.log(`veri eksik: ${m.il},${m.tarih}`);
    }
  }

  assert.equal(
    failures.length,
    0,
    `Tolerans (±${TOLERANCE_MIN} dk) aşıldı (${failures.length} vakit):\n${failures.join("\n")}`,
  );
});

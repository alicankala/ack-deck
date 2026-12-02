import assert from "node:assert/strict";
import test from "node:test";
import * as adhan from "adhan";
import { setupModules } from "./helpers.mjs";

const { TURKEY_CITIES, calculatePrayerTimes, lookupTurkeyCity } = setupModules([], { adhan }).load("../shared/prayerTimes");

function toMinutes(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

const SEASONAL_DATES = [
  { label: "Kış Gündönümü", date: new Date("2026-12-21T12:00:00+03:00") },
  { label: "İlkbahar Ekinoksu", date: new Date("2026-03-21T12:00:00+03:00") },
  { label: "Yaz Gündönümü", date: new Date("2026-06-21T12:00:00+03:00") },
  { label: "Sonbahar Ekinoksu", date: new Date("2026-09-23T12:00:00+03:00") },
];

// Verified official diyanet.gov.tr benchmark for Karabük (summer solstice 2026-06-21):
// Official Diyanet: İmsak 03:08, Güneş 05:10, Öğle 12:56, İkindi 16:57, Akşam 20:33, Yatsı 22:25
const DIYANET_VERIFIED_BENCHMARKS = [
  {
    city: "Karabük",
    date: "2026-06-21T12:00:00+03:00",
    expected: { fajr: "03:08", sunrise: "05:10", dhuhr: "12:56", asr: "16:57", maghrib: "20:33", isha: "22:25" },
    maxDiffMin: 2,
  },
];

test("all 81+ Turkish provinces in TURKEY_CITIES produce valid, strictly ordered prayer times across all 4 seasons", () => {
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

test("east-to-west longitude progression across Turkey matches solar offset (~55–75 min)", () => {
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

test("adhan Turkey method + Diyanet temkin matches official diyanet.gov.tr Karabük solstice times within <=2 min", () => {
  for (const b of DIYANET_VERIFIED_BENCHMARKS) {
    const city = lookupTurkeyCity(b.city);
    assert.ok(city, `Missing city ${b.city}`);
    const info = calculatePrayerTimes(city.lat, city.lng, new Date(b.date), city.city);
    for (const [key, expectedTime] of Object.entries(b.expected)) {
      const actual = info.items.find((i) => i.name === key);
      assert.ok(actual, `Missing ${key} for ${b.city}`);
      const delta = Math.abs(toMinutes(actual.time) - toMinutes(expectedTime));
      assert.ok(
        delta <= b.maxDiffMin,
        `${b.city} ${key} on ${b.date.slice(0, 10)}: expected ${expectedTime}, got ${actual.time} (delta=${delta}m > ${b.maxDiffMin}m)`,
      );
    }
  }
});

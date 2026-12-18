import { emitAppEvent } from "./events";
import { validScratch, type Scratch } from "../shared/phone";

const key = "ack-deck.scratches.v1";

export function readScratches(): Scratch[] {
  const rows: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]");
  if (!Array.isArray(rows) || !rows.every(validScratch) || new Set(rows.map(r => r.id)).size !== rows.length) {
    throw new Error("Yaz Dostum kayıtları okunamadı. Mevcut kayıtlar korunuyor.");
  }
  return rows;
}

export function writeScratch(id: string, data: Scratch | null) {
  const rows = readScratches().filter(row => row.id !== id);
  if (data) {
    if (data.id !== id || !validScratch(data)) throw new Error("Yaz Dostum kaydı geçersiz.");
    rows.push(data);
  }
  window.localStorage.setItem(key, JSON.stringify(rows));
  emitAppEvent("ack-scratches-changed");
  emitAppEvent("ack-data-changed");
}

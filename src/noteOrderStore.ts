import { invoke } from "@tauri-apps/api/core";
import {
  applyNoteOrderToList,
  shouldApplyRemoteNoteOrder,
  validNoteOrder,
  type NoteOrderState,
} from "../shared/noteOrder";
import { loadNotes, saveNotes } from "./notesStore";

export const NOTE_ORDER_STORAGE_KEY = "ack-deck.note-order.v1";

export function loadNoteOrder(): NoteOrderState | null {
  try {
    const raw = window.localStorage.getItem(NOTE_ORDER_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return validNoteOrder(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveNoteOrder(
  ids: readonly string[],
  options?: { syncRemote?: boolean; updatedAt?: number },
): NoteOrderState | null {
  try {
    const uniqueIds = Array.from(new Set(ids)).slice(0, 2000);
    const nextOrder: NoteOrderState = {
      ids: uniqueIds,
      updatedAt:
        typeof options?.updatedAt === "number" && Number.isFinite(options.updatedAt)
          ? options.updatedAt
          : Date.now(),
    };
    if (!validNoteOrder(nextOrder)) return null;
    window.localStorage.setItem(NOTE_ORDER_STORAGE_KEY, JSON.stringify(nextOrder));
    if (options?.syncRemote !== false) {
      void invoke("phone_request", { operation: "heartbeat", body: { noteOrder: nextOrder } }).catch(() => {});
    }
    return nextOrder;
  } catch {
    return null;
  }
}

export function applyRemoteNoteOrder(remote: unknown): boolean {
  const local = loadNoteOrder();
  if (!shouldApplyRemoteNoteOrder(local, remote)) return false;
  const loaded = loadNotes();
  if (loaded.error) return false;
  const reordered = applyNoteOrderToList(loaded.notes, remote.ids);
  const orderChanged = reordered.some((note, idx) => note.id !== loaded.notes[idx]?.id);
  if (orderChanged && !saveNotes(reordered)) return false;
  return saveNoteOrder(remote.ids, { syncRemote: false, updatedAt: remote.updatedAt }) !== null;
}

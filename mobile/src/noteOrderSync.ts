import { shouldApplyRemoteNoteOrder, validNoteOrder, type NoteOrderState } from "../../shared/noteOrder";
import { api, json, saveState, type MobileState } from "./store";

export async function reconcileMobileNoteOrder(
  current: MobileState,
  remoteNoteOrder: NoteOrderState | null | undefined,
  persist = saveState,
): Promise<MobileState> {
  if (current.noteOrderPending && current.noteOrder && typeof current.noteOrderUpdatedAt === "number") {
    try {
      const res = await api<{ ok: boolean; noteOrder?: NoteOrderState }>(
        current,
        "note-order",
        json({ noteOrder: { ids: current.noteOrder, updatedAt: current.noteOrderUpdatedAt } }),
      );
      const winning = res?.noteOrder && validNoteOrder(res.noteOrder) ? res.noteOrder : null;
      const updated: MobileState =
        winning && winning.updatedAt > current.noteOrderUpdatedAt
          ? { ...current, noteOrder: winning.ids, noteOrderUpdatedAt: winning.updatedAt, noteOrderPending: false }
          : { ...current, noteOrderPending: false };
      await persist(updated);
      return updated;
    } catch {
      return current;
    }
  }
  const localOrder = current.noteOrder
    ? { ids: current.noteOrder, updatedAt: current.noteOrderUpdatedAt ?? 0 }
    : null;
  if (remoteNoteOrder && shouldApplyRemoteNoteOrder(localOrder, remoteNoteOrder)) {
    const updated: MobileState = {
      ...current,
      noteOrder: remoteNoteOrder.ids,
      noteOrderUpdatedAt: remoteNoteOrder.updatedAt,
      noteOrderPending: false,
    };
    await persist(updated);
    return updated;
  }
  return current;
}

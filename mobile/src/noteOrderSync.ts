import { shouldApplyRemoteNoteOrder, validNoteOrder, type NoteOrderState } from "../../shared/noteOrder";
import { api, json, readState, saveState, type MobileState } from "./store";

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

export function pushMobileNoteOrder(
  state: MobileState,
  ids: string[],
  updatedAt: number,
  commit: (value: MobileState) => Promise<void>,
): void {
  void api<{ ok: boolean; noteOrder?: NoteOrderState }>(
    state,
    "note-order",
    json({ noteOrder: { ids, updatedAt } }),
  )
    .then(async (res) => {
      const fresh = await readState();
      if (fresh.noteOrderUpdatedAt !== updatedAt) return;
      const serverOrder = res?.noteOrder && validNoteOrder(res.noteOrder) ? res.noteOrder : null;
      const applied: MobileState =
        serverOrder && serverOrder.updatedAt > updatedAt
          ? { ...fresh, noteOrder: serverOrder.ids, noteOrderUpdatedAt: serverOrder.updatedAt, noteOrderPending: false }
          : { ...fresh, noteOrderPending: false };
      await commit(applied).catch(() => {});
    })
    .catch(() => {});
}

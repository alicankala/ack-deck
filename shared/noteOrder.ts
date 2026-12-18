export type NoteOrderState = {
  ids: string[];
  updatedAt: number;
};

const NOTE_ID_RE = /^[a-zA-Z0-9_.-]{1,128}$/;

export function validNoteOrder(value: unknown): value is NoteOrderState {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length !== 2 || !keys.includes("ids") || !keys.includes("updatedAt")) return false;
  if (!Array.isArray(obj.ids) || obj.ids.length > 2000) return false;
  if (
    typeof obj.updatedAt !== "number" ||
    !Number.isFinite(obj.updatedAt) ||
    obj.updatedAt < 0 ||
    obj.updatedAt > 8.64e15
  ) {
    return false;
  }
  const seen = new Set<string>();
  for (const id of obj.ids) {
    if (typeof id !== "string" || !NOTE_ID_RE.test(id) || seen.has(id)) return false;
    seen.add(id);
  }
  return true;
}

export function shouldApplyRemoteNoteOrder(
  local: NoteOrderState | null | undefined,
  remote: unknown,
): remote is NoteOrderState {
  if (!validNoteOrder(remote)) return false;
  if (!local) return true;
  return remote.updatedAt > local.updatedAt;
}

function noteUpdatedAt(item: { updatedAt?: number; data?: unknown }): number {
  if (typeof item.updatedAt === "number" && Number.isFinite(item.updatedAt)) return item.updatedAt;
  const d = item.data as { updatedAt?: unknown } | undefined;
  return typeof d?.updatedAt === "number" && Number.isFinite(d.updatedAt) ? d.updatedAt : 0;
}

export function applyNoteOrderToList<T extends { id: string; updatedAt?: number; data?: unknown }>(
  items: readonly T[],
  ids: readonly string[] | null | undefined,
): T[] {
  if (!ids || ids.length === 0) return [...items];
  const rank = new Map<string, number>();
  for (let i = 0; i < ids.length; i++) rank.set(ids[i], i);
  return [...items].sort((a, b) => {
    const ai = rank.get(a.id);
    const bi = rank.get(b.id);
    if (ai !== undefined && bi !== undefined) return ai - bi;
    if (ai === undefined && bi === undefined) return noteUpdatedAt(b) - noteUpdatedAt(a);
    return ai === undefined ? -1 : 1;
  });
}

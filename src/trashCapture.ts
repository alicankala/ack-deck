export const TRASH_KEY = "ack-deck.trash.v1";
export const TRASH_RETENTION = 30 * 86400000;

export const TRASH_SOURCES = [
  "tasks",
  "notes",
  "archive",
  "workspaces",
  "shortcuts",
  "subscriptions",
  "mediaItems",
  "studyPrograms",
  "projects",
] as const;

export type TrashSource = (typeof TRASH_SOURCES)[number];

export type TrashEnvelope<TRecord extends { id: string } = { id: string }> = {
  id: string;
  source: TrashSource;
  deletedAt: number;
  record: TRecord;
};

const TRASH_SOURCE_SET: ReadonlySet<string> = new Set(TRASH_SOURCES);
const TRASH_ITEM_KEYS = ["id", "source", "deletedAt", "record"].sort().join();

export function isTrashEnvelope(v: unknown): v is TrashEnvelope {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const t = v as Record<string, unknown>;
  if (Object.keys(t).sort().join() !== TRASH_ITEM_KEYS) return false;
  if (typeof t.id !== "string" || !t.id) return false;
  if (typeof t.source !== "string" || !TRASH_SOURCE_SET.has(t.source)) return false;
  if (
    typeof t.deletedAt !== "number" ||
    !Number.isSafeInteger(t.deletedAt) ||
    t.deletedAt < 0 ||
    t.deletedAt > 8.64e15
  ) {
    return false;
  }
  const r = t.record as Record<string, unknown> | null;
  return !!r && typeof r === "object" && !Array.isArray(r) && typeof r.id === "string" && !!r.id;
}

export function loadTrashEnvelopes(): { entries: TrashEnvelope[]; locked: boolean } {
  try {
    const raw = window.localStorage.getItem(TRASH_KEY);
    const rows: unknown = raw === null ? [] : JSON.parse(raw);
    if (
      !Array.isArray(rows) ||
      !rows.every(isTrashEnvelope) ||
      new Set(rows.map((r) => r.id)).size !== rows.length
    ) {
      throw Error();
    }
    return { entries: rows, locked: false };
  } catch {
    return { entries: [], locked: true };
  }
}

export function writeTrash(rows: TrashEnvelope[]): boolean {
  if (window.localStorage.getItem("ack-deck.restore-journal.v1") !== null) return false;
  try {
    window.localStorage.setItem(TRASH_KEY, JSON.stringify(rows));
    window.dispatchEvent(new Event("ack-trash-changed"));
    return true;
  } catch {
    return false;
  }
}

// Save a recovery copy before the active store deletes anything. Failed/quota
// writes block deletion. Interrupted/failed deletions leave a harmless copy;
// the recovery UI excludes records that are still in the active store.
export function captureDeleted(
  source: TrashSource,
  before: { id: string }[],
  after: { id: string }[],
  now = Date.now(),
): boolean {
  const removed = before.filter((r) => !after.some((v) => v.id === r.id));
  if (!removed.length) return true;
  const loaded = loadTrashEnvelopes();
  if (loaded.locked) return false;
  const additions = removed.map(
    (record) => ({ id: crypto.randomUUID(), source, record, deletedAt: now }) as TrashEnvelope,
  );
  if (!additions.every(isTrashEnvelope)) return false;
  const ids = new Set(removed.map((r) => r.id));
  return writeTrash([
    ...additions,
    ...loaded.entries.filter(
      (t) => t.deletedAt > now - TRASH_RETENTION && !(t.source === source && ids.has(t.record.id)),
    ),
  ]);
}

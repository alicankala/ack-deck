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

/** Case-insensitive Turkish search across a note's title and content. */
export function matchesNoteSearch(note: { title: string; content: string }, query: string): boolean {
  const search = query.trim().toLocaleLowerCase("tr-TR");
  if (!search) return true;
  return `${note.title} ${note.content}`.toLocaleLowerCase("tr-TR").includes(search);
}

/** Counts words, characters, and lines for a note body consistently across desktop and mobile. */
export function countNoteMetrics(content: string): { words: number; chars: number; lines: number } {
  const trimmed = content.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const lines = content ? content.split(/\r\n|\r|\n/).length : 0;
  return { words, chars: content.length, lines };
}

export const NOTE_TITLE_LIMIT = 200;
export const NOTE_AUTO_TITLE_LIMIT = 60;
export const NOTE_UNTITLED_FALLBACK = "Başlıksız Not";

/**
 * Resolves a note's title using the shared desktop/mobile rule:
 * - Preserves an explicit user title (clamped to 200 chars).
 * - If blank, derives up to 60 readable characters from content (collapsing whitespace/newlines)
 *   without altering the note body itself.
 * - Falls back to "Başlıksız Not" when no readable title can be derived.
 */
export function resolveNoteTitle(title: string, content: string): string {
  const cleanTitle = title.trim();
  if (cleanTitle) return cleanTitle.slice(0, NOTE_TITLE_LIMIT);
  const derived = content.replace(/\s+/g, " ").trim().slice(0, NOTE_AUTO_TITLE_LIMIT).trim();
  return derived || NOTE_UNTITLED_FALLBACK;
}

/** Validates and prepares note fields for saving while preserving body whitespace and line breaks. */
export function prepareNoteSave(
  title: string,
  content: string,
): { ok: true; value: { title: string; content: string } } | { ok: false; error: string } {
  if (!title.trim() && !content.trim()) {
    return { ok: false, error: "Not başlığı veya içeriği boş olamaz." };
  }
  return {
    ok: true,
    value: {
      title: resolveNoteTitle(title, content),
      content,
    },
  };
}

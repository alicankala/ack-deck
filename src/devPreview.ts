/**
 * Desktop-only DEV preview helper (?preview=1&theme=light|dark).
 *
 * Strictly isolated:
 * - Loaded via dynamic import ONLY when `import.meta.env.DEV && ?preview=1`.
 * - Replaces `window.localStorage` for this tab with an ephemeral in-memory Storage,
 *   so real desktop data (localStorage / IndexedDB / backups) is NEVER read or written.
 */
import { buildDevFixtureBundle, type DevFixtureAiMessage } from "../shared/devFixtures";

function createMemoryStorage(initial: Record<string, string>): Storage {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(String(key), String(value));
    },
  };
}

let cachedAiMessages: DevFixtureAiMessage[] = [];

export function getDesktopPreviewAiMessages(): DevFixtureAiMessage[] {
  return cachedAiMessages;
}

export function installDesktopDevPreview(): void {
  if (!import.meta.env.DEV || typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  if (params.get("preview") !== "1") return;

  const bundle = buildDevFixtureBundle();
  cachedAiMessages = bundle.aiMessages;

  const theme = params.get("theme");
  const initialTheme = theme === "light" || theme === "dark" ? theme : "dark";

  const memoryStorage = createMemoryStorage({
    "ack-deck.preferences.v1": JSON.stringify({ theme: initialTheme }),
    "ack-deck.scratches.v1": JSON.stringify(bundle.scratches),
    "ack-deck.tasks.v1": JSON.stringify(bundle.tasks),
    "ack-deck.study-programs.v1": JSON.stringify(bundle.studyPrograms),
    "ack-deck.notes.v1": JSON.stringify(bundle.notes),
    "ack-deck.media-entries.v1": JSON.stringify(bundle.mediaItems),
    "ack-deck.subscriptions.v1": JSON.stringify(bundle.subscriptions),
  });

  Object.defineProperty(window, "localStorage", {
    configurable: true,
    enumerable: true,
    value: memoryStorage,
  });

  if (theme === "light" || theme === "dark") {
    document.documentElement.dataset.theme = theme;
  }
}

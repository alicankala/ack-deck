export type Page =
  | "home"
  | "tasks"
  | "calendar"
  | "notes"
  | "media"
  | "ai"
  | "subscriptions"
  | "settings";

export type LegacyRoutePage = "projects" | "workspaces" | "tools" | "qr" | "ip" | "files" | "speed" | "pc" | "archive";
export type RoutePage = Page | LegacyRoutePage;

export type NavigationTarget = {
  page: RoutePage;
  id?: string;
  date?: string;
  intent?: "new-task" | "new-note" | "new-archive" | "start-speed";
};

export type NormalizedNavigationTarget = {
  page: Page;
  id?: string;
  date?: string;
  intent?: NavigationTarget["intent"];
};

const VALID_PAGES = new Set<Page>([
  "home",
  "tasks",
  "calendar",
  "notes",
  "media",
  "ai",
  "subscriptions",
  "settings",
]);

export function normalizeRoute(target: NavigationTarget): NormalizedNavigationTarget {
  const { page, id, date, intent } = target;
  if (!VALID_PAGES.has(page as Page)) return { page: "home" };
  return { page: page as Page, ...(id && { id }), ...(date && { date }), ...(intent && { intent }) };
}

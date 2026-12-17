import { chatDestination } from "../shared/aiChatSources";
import type { NavigationTarget } from "./navigation";
import { normalizeHub } from "./usageStore";
export function localAiDestination(text: string): NavigationTarget | null {
  const common = chatDestination(text);
  if (common) return {page:common};
  const term = normalizeHub(text.trim()).replace(/[’'.!?]/g, "").replace(/\s+/g, " ");
  const routes: [RegExp, NavigationTarget["page"]][] = [[/^qr(?:i|yi)?(?: aracini)? (ac|git)$/, "qr"], [/^(arsivi ac|arsive git)$/, "archive"], [/^(projeleri ac|projelere git)$/, "projects"], [/^(calisma alanlarini ac|calisma alanlarina git)$/, "workspaces"], [/^(kisayollari ac|kisayollara git)$/, "files"]];
  const route = routes.find(([pattern]) => pattern.test(term)); return route ? { page: route[1] } : null;
}

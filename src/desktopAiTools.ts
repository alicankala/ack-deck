import type { ChatLink } from "../shared/aiChatSources";
import {
  boundToolResponse,
  executeReadTool,
  type AiRecords,
  type AiToolEnv,
  type DesktopInfoKind,
  type LiveInfoKind,
} from "../shared/aiReadTools";
import { loadPomodoroLogs } from "../shared/pomodoroHistory";
import { groupStudyAttendanceByDay, loadStudyAttendanceSnapshot } from "../shared/studyAttendance";
import { ackReadTools, type AckSource } from "./ackIntegration";
import {
  sendGeminiMessage,
  type AiMessage,
  type AiModel,
  type AiReply,
  type GeminiStepOptions,
} from "./geminiClient";
import { loadMedia } from "./mediaStore";
import { loadNotes } from "./notesStore";
import { loadPrayerConfig, loadPrayerLogs } from "./prayerStore";
import { loadProjectSnapshot } from "./projectStore";
import { readScratches } from "./scratchStore";
import { loadStudyPrograms } from "./studyProgramStore";
import { loadSubscriptions } from "./subscriptionStore";
import { loadTasks } from "./taskStore";

function checked<T extends { locked?: boolean; warning?: string | null; error?: string | null }>(snapshot: T): T {
  if (snapshot.locked || snapshot.error) throw new Error("Kayıt okunamadı.");
  return snapshot;
}

const readers: { [K in keyof AiRecords]: () => AiRecords[K] } = {
  media: () => checked(loadMedia()).entries,
  tasks: () => checked(loadTasks()).entries,
  notes: () => checked(loadNotes()).notes,
  projects: () => checked(loadProjectSnapshot()).entries,
  subscriptions: () => checked(loadSubscriptions()).entries,
  studyprograms: () => checked(loadStudyPrograms()).entries,
  attendance: () => groupStudyAttendanceByDay(checked(loadStudyAttendanceSnapshot()).map),
  prayer: () => checked(loadPrayerLogs()).entries,
  pomodoro: () => checked(loadPomodoroLogs()).entries,
  scratches: readScratches,
};

export function createDesktopToolEnv(now = new Date()): AiToolEnv {
  let prayerConfig: AiToolEnv["prayerConfig"] = null;
  try {
    const c = loadPrayerConfig();
    prayerConfig = { city: c.city, latitude: c.latitude, longitude: c.longitude };
  } catch {}

  return {
    now,
    prayerConfig,
    read: <K extends keyof AiRecords>(key: K) => readers[key](),
    live: async (kind: LiveInfoKind, query = "") => {
      switch (kind) {
        case "weather": return ackReadTools.get_weather();
        case "rates": return ackReadTools.get_rates();
        case "matches": return ackReadTools.get_matches(query);
        case "standings": return ackReadTools.get_standings();
        case "dorm_menu": return ackReadTools.get_dorm_menu();
      }
    },
    desktop: async (kind: DesktopInfoKind, query = "") => {
      switch (kind) {
        case "archive": return ackReadTools.get_archive_entries(query);
        case "workspaces": return ackReadTools.search_workspaces(query);
        case "shortcuts": return ackReadTools.search_shortcuts(query);
        case "speed": return ackReadTools.get_last_speed_test();
        case "ip": return ackReadTools.get_ip_info(query);
        case "inbox": return ackReadTools.get_inbox();
        case "recent": return ackReadTools.get_recent_items();
      }
    },
  };
}

export type DesktopAiChatResult = {
  text: string;
  sources: AckSource[];
  references: ChatLink[];
};

const MAX_TOOL_ROUNDS = 4;

type StepFn = (
  messages: AiMessage[],
  model: AiModel,
  context?: never[],
  attachmentIds?: string[],
  options?: GeminiStepOptions,
) => Promise<AiReply>;

export async function runDesktopAiChat(
  messages: AiMessage[],
  model: AiModel,
  attachmentIds: string[] = [],
  deps?: {
    sendStep?: StepFn;
    toolEnv?: AiToolEnv;
    isCancelled?: () => boolean;
  },
): Promise<DesktopAiChatResult> {
  const sendStep = deps?.sendStep ?? sendGeminiMessage;
  const toolEnv = deps?.toolEnv ?? createDesktopToolEnv();
  const isCancelled = deps?.isCancelled ?? (() => false);

  const toolTurns: unknown[] = [];
  const usedSources = new Set<AckSource>();
  const collectedRefs: ChatLink[] = [];
  let forcedModel: string | undefined;

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const enableTools = round < MAX_TOOL_ROUNDS;
    const reply = await sendStep(messages, model, [], attachmentIds, {
      enableTools,
      toolTurns: toolTurns.length ? toolTurns : undefined,
      forcedModel,
    });
    if (isCancelled()) return { text: "", sources: [], references: [] };
    if (reply.model_used && !forcedModel) forcedModel = reply.model_used;

    const calls = reply.tool_calls ?? [];
    if (!calls.length || !enableTools) {
      return {
        text: reply.text.trim(),
        sources: [...usedSources],
        references: collectedRefs.slice(0, 5),
      };
    }

    const results = await Promise.all(
      calls.map(async (call) => {
        const res = await executeReadTool(call, toolEnv);
        for (const s of res.sources) usedSources.add(s as AckSource);
        for (const ref of res.references) {
          if (!collectedRefs.some((r) => r.source === ref.source && r.id === ref.id)) {
            collectedRefs.push(ref);
          }
        }
        return {
          functionResponse: {
            ...(call.id ? { id: call.id } : {}),
            name: call.name,
            response: boundToolResponse(res.response),
          },
        };
      }),
    );

    if (isCancelled()) return { text: "", sources: [], references: [] };

    const modelContent = reply.model_content ?? {
      role: "model",
      parts: calls.map((call) => ({
        functionCall: {
          ...(call.id ? { id: call.id } : {}),
          name: call.name,
          args: call.args ?? {},
        },
      })),
    };
    toolTurns.push(modelContent, { role: "user", parts: results });
  }

  throw new Error("Gemini bu mesaja yanıt üretemedi.");
}

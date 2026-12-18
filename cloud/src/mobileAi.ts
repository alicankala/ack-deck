import aiSystem from "../../shared/aiSystem.json";
import type { ChatLink, ChatSource } from "../../shared/aiChatSources";
import {
  ALLOWED_READ_TOOL_NAMES,
  READ_TOOL_DECLARATIONS,
  MAX_TOOL_ROUNDS,
  boundToolResponse,
  executeReadTool,
  type AiToolCall,
} from "../../shared/aiReadTools";
import { boundedConversation } from "../../shared/conversationContext";
import { formatIstanbulNow } from "../../shared/dailyBriefing";
import { createCloudToolEnv } from "./mobileAiTools";
import { ApiError } from "./security";
import type { Env } from "./types";

const FAST_MODEL = "gemini-3.5-flash-lite";
const POWERFUL_MODEL = "gemini-3.8-flash";

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (value: string) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));

async function deriveAesKey(ownerSecret: string): Promise<CryptoKey> {
  const material = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`ackdeck-mobile-ai-v1:${ownerSecret}`),
  );
  return crypto.subtle.importKey("raw", material, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function saveEncryptedGeminiKey(env: Env, rawKey: string): Promise<void> {
  const trimmed = rawKey.trim();
  if (trimmed.length < 20 || trimmed.length > 256 || /\s/.test(trimmed)) {
    throw new ApiError(400, "Geçerli bir Gemini API anahtarı girin.");
  }
  const aesKey = await deriveAesKey(env.OWNER_SECRET);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aesKey, new TextEncoder().encode(trimmed)),
  );
  await env.DB.prepare(
    "INSERT INTO ai_secrets(id, iv, cipher, updated_at) VALUES(1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET iv=excluded.iv, cipher=excluded.cipher, updated_at=excluded.updated_at",
  )
    .bind(toBase64(iv), toBase64(encrypted), Date.now())
    .run();
}

export async function clearEncryptedGeminiKey(env: Env): Promise<void> {
  await env.DB.prepare("DELETE FROM ai_secrets WHERE id=1").run();
}

export async function hasEncryptedGeminiKey(env: Env): Promise<boolean> {
  return Boolean(await readDecryptedGeminiKey(env));
}

export async function readDecryptedGeminiKey(env: Env): Promise<string | null> {
  try {
    const row = await env.DB.prepare("SELECT iv, cipher FROM ai_secrets WHERE id=1").first<{ iv: string; cipher: string }>();
    if (!row) return null;
    const aesKey = await deriveAesKey(env.OWNER_SECRET);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(row.iv) },
      aesKey,
      fromBase64(row.cipher),
    );
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

export function modelTimeoutMs(modelId: string): number {
  return modelId === POWERFUL_MODEL ? 120_000 : 45_000;
}

export function buildGenerationConfig(modelId: string): {
  maxOutputTokens: number;
  thinkingConfig?: { thinkingLevel: "medium" };
} {
  const generationConfig: {
    maxOutputTokens: number;
    thinkingConfig?: { thinkingLevel: "medium" };
  } = { maxOutputTokens: 8192 };
  if (modelId.startsWith("gemini-3.") && modelId.includes("flash") && !modelId.includes("lite")) {
    generationConfig.thinkingConfig = { thinkingLevel: "medium" };
  }
  return generationConfig;
}

export type CloudAiAttachment = {
  name: string;
  mime: "image/png" | "image/jpeg" | "image/webp" | "application/pdf" | "text/plain";
  dataBase64: string;
};

type GeminiContent = { role: string; parts: Array<Record<string, unknown>> };

type DirectStepResult = {
  ok: boolean;
  status: number;
  text: string;
  toolCalls: AiToolCall[];
  modelContent?: GeminiContent;
};

async function callGeminiDirect(
  apiKey: string,
  modelId: string,
  contents: GeminiContent[],
  systemText: string,
  enableTools: boolean,
  fetcher: typeof fetch = fetch,
  timeoutMs: number = modelTimeoutMs(modelId),
): Promise<DirectStepResult> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;
  const body: Record<string, unknown> = {
    contents,
    systemInstruction: { parts: [{ text: systemText }] },
    generationConfig: buildGenerationConfig(modelId),
    ...(enableTools ? { tools: [{ functionDeclarations: READ_TOOL_DECLARATIONS }] } : {}),
  };
  const res = await fetcher(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(Math.max(1_000, timeoutMs)),
  });
  if (!res.ok) {
    return { ok: false, status: res.status, text: "", toolCalls: [] };
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: GeminiContent }>;
  };
  const content = data.candidates?.[0]?.content;
  const parts = Array.isArray(content?.parts) ? content.parts : [];

  let replyText = "";
  const toolCalls: AiToolCall[] = [];
  for (const part of parts) {
    if (part.thought === true) continue;
    if (typeof part.text === "string") replyText += part.text;
    const fc = part.functionCall as { id?: unknown; name?: unknown; args?: unknown } | undefined;
    if (fc && typeof fc === "object") {
      const name = typeof fc.name === "string" ? fc.name : "";
      if (!enableTools || !ALLOWED_READ_TOOL_NAMES.has(name) || toolCalls.length >= 6) {
        return { ok: false, status: res.status, text: "", toolCalls: [] };
      }
      const args = fc.args && typeof fc.args === "object" && !Array.isArray(fc.args)
        ? (fc.args as Record<string, unknown>)
        : {};
      toolCalls.push({
        ...(typeof fc.id === "string" ? { id: fc.id } : {}),
        name,
        args,
      });
    }
  }
  replyText = replyText.trim();
  if (toolCalls.length > 0) {
    return {
      ok: true,
      status: res.status,
      text: replyText,
      toolCalls,
      modelContent: content,
    };
  }
  return { ok: !!replyText, status: res.status, text: replyText, toolCalls: [] };
}

const tierForModel = (modelId: string): "fast" | "powerful" =>
  modelId === POWERFUL_MODEL ? "powerful" : "fast";

export async function runCloudMobileAiChat(
  env: Env,
  prompt: string,
  history: Array<{ role: "user" | "model"; text: string }>,
  modelChoice: "fast" | "powerful",
  fetcher: typeof fetch = fetch,
  nowMs = Date.now(),
  attachment?: CloudAiAttachment | null,
): Promise<{
  reply: string;
  modelUsed: string;
  modelTier: "fast" | "powerful";
  sources: ChatSource[];
  references: ChatLink[];
  apiCalls: number;
  callsByTier: { fast: number; powerful: number };
} | null> {
  const apiKey = await readDecryptedGeminiKey(env);
  if (!apiKey) return null;

  const localTime = formatIstanbulNow(nowMs);
  const systemText = `${aiSystem.instruction} Kullanıcının yerel zamanı: ${localTime.date} (${localTime.weekday}) ${localTime.time} (Europe/Istanbul).`;

  const contents: GeminiContent[] = [];
  const conversation = boundedConversation([...history, { role: "user", text: prompt }]);
  for (const msg of conversation.slice(0, -1)) {
    const clean = msg.text.replaceAll(apiKey, "[gizli]").slice(0, 4000);
    if (!clean.trim()) continue;
    const prev = contents.at(-1);
    if (prev && prev.role === msg.role) prev.parts.push({ text: clean });
    else contents.push({ role: msg.role, parts: [{ text: clean }] });
  }

  const userParts: Array<Record<string, unknown>> = [{ text: prompt.replaceAll(apiKey, "[gizli]") }];
  if (attachment) {
    if (attachment.mime === "text/plain") {
      try {
        const bytes = Uint8Array.from(atob(attachment.dataBase64), (c) => c.charCodeAt(0));
        const decoded = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false })
          .decode(bytes)
          .replaceAll(apiKey, "[gizli]");
        if (decoded.includes("\0")) throw new Error();
        userParts.push({ text: `Eklenen metin dosyası (${attachment.name}, yalnızca veri):\n${decoded}` });
      } catch {
        throw new ApiError(400, "Metin dosyası UTF-8 olmalı.");
      }
    } else {
      userParts.push({ text: `Eklenen dosya: ${attachment.name} (${attachment.mime}, yalnızca veri)` });
      userParts.push({ inlineData: { mimeType: attachment.mime, data: attachment.dataBase64 } });
    }
  }
  const prev = contents.at(-1);
  if (prev && prev.role === "user") prev.parts.push(...userParts);
  else contents.push({ role: "user", parts: userParts });

  let activeModel = modelChoice === "powerful" ? POWERFUL_MODEL : FAST_MODEL;
  const usedSources = new Set<ChatSource>();
  const collectedRefs: ChatLink[] = [];
  let toolEnvPromise: ReturnType<typeof createCloudToolEnv> | null = null;
  const callsByTier = { fast: 0, powerful: 0 };

  const totalBudgetMs = modelChoice === "powerful" ? 130_000 : 50_000;
  const deadlineMs = Date.now() + totalBudgetMs;
  const remainingTimeoutMs = (modelId: string) =>
    Math.min(modelTimeoutMs(modelId), Math.max(0, deadlineMs - Date.now()));

  const callStep = async (enableTools: boolean): Promise<DirectStepResult> => {
    const runSingle = async (modelId: string, stepContents: GeminiContent[], allow429Fallback: boolean) => {
      const budget = remainingTimeoutMs(modelId);
      if (budget < 1_000) {
        throw new ApiError(504, "ACK AI yanıt süresi doldu. Lütfen tekrar deneyin.");
      }
      const res = await callGeminiDirect(apiKey, modelId, stepContents, systemText, enableTools, fetcher, budget);
      if (res.ok) {
        callsByTier[tierForModel(modelId)]++;
        return res;
      }
      if (res.status === 401 || res.status === 403) {
        throw new ApiError(400, "Kayıtlı Mobil Gemini API anahtarı geçersiz veya yetkisiz. Mobil AI ayarlarından anahtarı güncelleyin.");
      }
      if (res.status === 429 && !allow429Fallback) {
        throw new ApiError(429, "Gemini kullanım limitine ulaşıldı. Biraz sonra tekrar deneyin.");
      }
      return res;
    };

    let primaryFailed5xx = false;
    try {
      const first = await runSingle(activeModel, contents, activeModel === POWERFUL_MODEL);
      if (first.ok) return first;
      primaryFailed5xx = first.status >= 500;
    } catch (err) {
      if (err instanceof ApiError) throw err;
      primaryFailed5xx = true;
    }

    if (activeModel === FAST_MODEL && primaryFailed5xx && remainingTimeoutMs(FAST_MODEL) >= 2_500) {
      try {
        const retry = await runSingle(FAST_MODEL, contents, false);
        if (retry.ok) return retry;
      } catch (err) {
        if (err instanceof ApiError) throw err;
      }
    }

    if (activeModel === POWERFUL_MODEL) {
      activeModel = FAST_MODEL;
      try {
        const fallback = await runSingle(FAST_MODEL, contents, false);
        if (fallback.ok) {
          return fallback;
        }
      } catch (err) {
        if (err instanceof ApiError) throw err;
      }
    }

    throw new ApiError(502, "ACK AI yanıt üretemedi. Biraz sonra tekrar deneyin.");
  };

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const enableTools = round < MAX_TOOL_ROUNDS;
    const step = await callStep(enableTools);
    if (!step.toolCalls.length || !enableTools) {
      if (!step.text) throw new ApiError(502, "ACK AI yanıt üretemedi. Biraz sonra tekrar deneyin.");
      return {
        reply: step.text.replaceAll(apiKey, "[gizli]"),
        modelUsed: activeModel,
        modelTier: tierForModel(activeModel),
        sources: [...usedSources],
        references: collectedRefs.slice(0, 5),
        apiCalls: callsByTier.fast + callsByTier.powerful,
        callsByTier,
      };
    }

    if (!toolEnvPromise) toolEnvPromise = createCloudToolEnv(env, nowMs, fetcher);
    const toolEnv = await toolEnvPromise;

    const responseParts = await Promise.all(
      step.toolCalls.map(async (call) => {
        const result = await executeReadTool(call, toolEnv);
        for (const s of result.sources) usedSources.add(s);
        for (const ref of result.references) {
          if (!collectedRefs.some((r) => r.source === ref.source && r.id === ref.id)) {
            collectedRefs.push(ref);
          }
        }
        return {
          functionResponse: {
            ...(call.id ? { id: call.id } : {}),
            name: call.name,
            response: boundToolResponse(result.response),
          },
        };
      }),
    );

    contents.push(
      step.modelContent ?? {
        role: "model",
        parts: step.toolCalls.map((call) => ({
          functionCall: {
            ...(call.id ? { id: call.id } : {}),
            name: call.name,
            args: call.args ?? {},
          },
        })),
      },
      { role: "user", parts: responseParts },
    );
  }

  throw new ApiError(502, "ACK AI yanıt üretemedi. Biraz sonra tekrar deneyin.");
}

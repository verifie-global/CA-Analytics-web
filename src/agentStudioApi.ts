import { request, type RequestError } from "./api";
import type { AppSettings } from "./types";

export type StudioLanguage = "en" | "hy" | "ru";
export const quickReplies = ["greeting", "thanks", "soundCheck", "wellbeing", "identity"] as const;
export type QuickReply = typeof quickReplies[number];
export type StudioCompany = { id: number; name: string };
export type VoiceSettings = {
  pauseMode: "adaptive" | "standard"; allowInterruptions: boolean;
  knowledgeAnswers: boolean; cacheAnswers: boolean; matchWithModel: boolean;
};
export const voiceDefaults = (): VoiceSettings => ({
  pauseMode: "adaptive", allowInterruptions: true, knowledgeAnswers: true, cacheAnswers: true, matchWithModel: true,
});
export type AgentDraft = {
  name: string;
  description: string;
  personality: string;
  systemInstructions: string;
  businessObjective: string;
  supportedLanguages: StudioLanguage[];
  defaultLanguage: StudioLanguage;
  autoDetectLanguage: boolean;
  greeting: Record<StudioLanguage, string>;
  goodbye: Record<StudioLanguage, string>;
  commonPhrases?: { language: StudioLanguage; text: string; quickReply?: QuickReply }[];
  temperature: number;
  maxTurns: number;
  maxDurationSeconds: number;
  fallback: "clarify" | "transfer" | "end";
  transferTarget: string;
  recordingPolicy: "off" | "explicitConsent";
  processingMode: "localOnly" | "approvedExternal";
  voiceEngine: "company" | "pocket" | "higgs";
  voiceId?: string | null;
  asrEngine?: "default" | "tinyasr" | "tensorrt" | null;
  asrDecoder?: keyof typeof asrDecoders | null;
  phoneModel?: keyof typeof phoneModels | null;
  voiceSettings?: VoiceSettings | null;
  model: string;
};

export const asrDecoders = {
  greedy: "A · Greedy",
  beam4: "B · Beam 4",
  beam4_nlm: "C · Beam 4 + NLM86M",
  beam8_nlm: "D · Beam 8 + NLM86M",
} as const;

export const phoneModels = {
  "google/gemini-3.5-flash-lite": "Gemini 3.5 Flash Lite",
  "google/gemini-3.5-flash": "Gemini 3.5 Flash",
  "openai/gpt-5.4-mini": "GPT-5.4 Mini",
  "qwen/qwen3-30b-a3b-instruct-2507": "Qwen3 30B A3B Instruct",
} as const;

export type StudioAgent = {
  id: string; companyId: number; revision: number; archived: boolean;
  createdAt: string; updatedAt: string; draft: AgentDraft;
};
export type StudioAudit = {
  action: "created" | "updated" | "archived" | "restored";
  actorUserId: number; revision: number; occurredAt: string;
};

export function newAgentDraft(language: StudioLanguage): AgentDraft {
  return {
    name: "", description: "", personality: "", systemInstructions: "", businessObjective: "",
    supportedLanguages: [language], defaultLanguage: language, autoDetectLanguage: true,
    greeting: { en: "", hy: "", ru: "" }, goodbye: { en: "", hy: "", ru: "" },
    temperature: 0.2, maxTurns: 50, maxDurationSeconds: 900,
    fallback: "clarify", transferTarget: "", recordingPolicy: "off",
    processingMode: "localOnly", voiceEngine: "company", model: "", voiceSettings: voiceDefaults(),
  };
}

export class StudioError extends Error {
  constructor(public readonly status: number, public readonly code: string) {
    super(code);
    this.name = "StudioError";
  }
}

async function call<T>(settings: AppSettings, companyId: number, suffix: string, options?: RequestInit,
  readBody?: (response: Response) => Promise<T>) {
  if (!Number.isSafeInteger(companyId) || companyId < 1) throw new StudioError(400, "invalid_company");
  try {
    return await request<T>(settings, `/api/companies/${companyId}/agent-studio/${suffix}`, {
      cache: "no-store", credentials: "omit", redirect: "error", ...options,
    }, undefined, readBody);
  } catch (error) {
    if (options?.signal?.aborted) throw error;
    const { status, code } = error as RequestError;
    throw new StudioError(status || 0, code || "request_failed");
  }
}

export { call as callStudio };

export const listStudioCompanies = (settings: AppSettings, signal?: AbortSignal) =>
  call<StudioCompany[]>(settings, Number(settings.companyId), "companies", { signal });

export async function listStudioAgents(settings: AppSettings, companyId: number, signal?: AbortSignal) {
  const agents = await call<StudioAgent[]>(settings, companyId, "agents", { signal });
  if (agents.some(agent => agent.companyId !== companyId)) throw new StudioError(403, "invalid_company");
  return agents;
}

const agentPath = (id: string) => `agents/${encodeURIComponent(id)}`;
// The effective line is bound to the published agent. Only use its read-only
// timing hint. Never merge a refreshed server draft into an in-progress edit.
export async function liveQuestionPause(settings: AppSettings, id: string, signal: AbortSignal) {
  const companyId = Number(settings.companyId);
  const view = await call<Pick<StudioAgent, "id" | "companyId" | "archived"> & { liveQuestionPauseMs?: number }>(
    settings, companyId, agentPath(id), { signal });
  return view.id === id && view.companyId === companyId && view.archived === false &&
    (view.liveQuestionPauseMs === 100 || view.liveQuestionPauseMs === 200) ? view.liveQuestionPauseMs : undefined;
}

export const getStudioHistory = (settings: AppSettings, companyId: number, id: string, signal?: AbortSignal) =>
  call<StudioAudit[]>(settings, companyId, agentPath(id) + "/history", { signal });

async function write(
  settings: AppSettings, companyId: number, agent: StudioAgent | null,
  suffix: string, init: RequestInit,
) {
  if (agent && agent.companyId !== companyId) throw new StudioError(403, "invalid_company");
  const result = await call<StudioAgent>(settings, companyId, suffix, init);
  if (result.companyId !== companyId || (agent && result.id !== agent.id)) {
    throw new StudioError(409, "invalid_response");
  }
  return result;
}

export function saveStudioAgent(
  settings: AppSettings, companyId: number, draft: AgentDraft, existing: StudioAgent | null, requestId: string,
) {
  return write(settings, companyId, existing, existing ? agentPath(existing.id) : "agents", {
    method: existing ? "PUT" : "POST",
    headers: {
      "Content-Type": "application/json",
      ...(existing ? { "If-Match": `"${existing.revision}"` } : { "Idempotency-Key": requestId }),
    },
    body: JSON.stringify(draft),
  });
}

export function setStudioArchived(settings: AppSettings, companyId: number, agent: StudioAgent, archived: boolean) {
  return write(settings, companyId, agent, agentPath(agent.id) + (archived ? "/archive" : "/restore"), {
    method: "POST", headers: { "If-Match": `"${agent.revision}"` },
  });
}

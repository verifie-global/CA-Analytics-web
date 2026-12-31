import type { AppSettings } from "./types";
import { callStudio, StudioError, type StudioAgent } from "./agentStudioApi";
import { isCompanyAdmin } from "./permissions";

export type Release = {
  version: number; name: string; agentRevision: number; workflowRevision: number;
  mode: "workflow" | "conversation"; useLlm: boolean; usesTools: boolean;
  createdAt: string; createdBy: number;
};
export type Channels = { apiEnabled: boolean; widgetEnabled: boolean; origins: string[] };
export type Deployment = Channels & {
  revision: number; agentRevision: number; workflowRevision: number;
  publicId: string | null; active: boolean; version: number | null;
  hasKey: boolean; versions: Release[]; reserve900?: boolean;
};
export type SocialSource = "whatsapp-live" | "messenger-live" | "telegram-voice";
export type CallSourceKind = "sip" | "asterisk-live" | "sip-account" | SocialSource;
export type SipLine = {
  preset: "viva" | "generic"; server: string; username: string; extension: string;
  operator: string | null; port: number; transport: "udp" | "tcp"; maxCalls: number;
};
export type CallSource = {
  provider: CallSourceKind; state: "free" | "assigned" | "occupied"; version: number;
  sip?: SipLine | null; gatewayConfigured?: boolean; configured?: boolean;
  registration?: "off" | "pending" | "registered" | "offline" | "failed" | "expired";
  enabled: boolean; line: string; language: string; hasKey: boolean; hasPassword: boolean;
  published: boolean; accountId?: string | null; testedAt?: string | null; status?: string | null;
};
export type SourceAction = "save" | "replace" | "test" | "enable" | "disable" | "remove";
export type SourceChange = {
  action: SourceAction; revision: number; version: number;
  line?: string; language?: string; studioKey?: string; password?: string; sip?: SipLine;
};
export type Candidate = Pick<Deployment, "revision" | "agentRevision" | "workflowRevision">
  & Pick<Release, "mode" | "useLlm"> & { allowTools: boolean };
export type Validation = {
  validationId: string; scope?: string;
  valid: boolean; issues: string[]; externalProvider: string | null; tools: string[]; knowledgeCount: number;
};
export type Conversation = {
  id: string; version: number; channel: "api" | "widget"; language: string;
  status: string; turns: number; startedAt: string; updatedAt: string;
};
export type Activity = {
  total: number; completed: number; active: number; averageTurns: number; averageLatencyMs: number;
  items: Conversation[];
};
export type VoiceTiming = {
  waitMs: number; silenceMs: number; recognitionMs: number; llmMs?: number | null;
  synthesisMs: number; cached: boolean; streamed: boolean;
  endpoint?: {targetMs?: number | null; reason: string; retries: number; recoveryMs?: number | null} | null;
};
export type Transcript = {
  conversation: Conversation;
  messages: {role: string; text: string; at: string; latencyMs: number; voiceTiming?: VoiceTiming | null}[];
};

export const pageSize = 25;
export function studioDeploymentApi(settings: AppSettings, agent: StudioAgent) {
  const path = "agents/" + encodeURIComponent(agent.id) + "/deployment";
  function call<T>(suffix: string, signal: AbortSignal, payload?: object) {
    if (Number(settings.companyId) !== agent.companyId || !isCompanyAdmin(settings) || !settings.accessToken)
      throw new StudioError(403, "invalid_company");
    return callStudio<T>(settings, agent.companyId, path + suffix, payload ? {
      signal, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
    } : { signal });
  }
  return {
    get: (signal: AbortSignal) => call<Deployment>("", signal),
    sources: (signal: AbortSignal) => call<CallSource[]>("/call-sources", signal),
    source: (signal: AbortSignal, provider: CallSourceKind, change: SourceChange) =>
      call<CallSource>("/call-sources/" + provider, signal, change),
    validateReserve900: (signal: AbortSignal, draft: Candidate) =>
      call<Validation>("/reserve-900/validate", signal, draft),
    publishReserve900: (signal: AbortSignal, draft: Candidate, validationId: string) =>
      call<Deployment>("/reserve-900/publish", signal, {...draft, validationId}),
    validate: (signal: AbortSignal, draft: Candidate) => call<Validation>("/validate", signal, draft),
    publish: (signal: AbortSignal, draft: Candidate, validationId: string) =>
      call<Deployment>("/publish", signal, {...draft, validationId}),
    channels: (signal: AbortSignal, revision: number, config: Channels) =>
      call<Deployment>("/channels", signal, {revision, ...config}),
    change: (signal: AbortSignal, revision: number, action: "activate" | "pause" | "revoke-key") =>
      call<Deployment>("/" + action, signal, {revision}),
    rollback: (signal: AbortSignal, revision: number, version: number) =>
      call<Deployment>("/rollback", signal, {revision, version}),
    key: (signal: AbortSignal, revision: number) =>
      call<{deployment: Deployment; key: string}>("/key", signal, {revision}),
    activity: (signal: AbortSignal, page: number) =>
      call<Activity>("/conversations?offset=" + page * pageSize + "&limit=" + pageSize, signal),
    transcript: async (signal: AbortSignal, id: string) => {
      const result = await call<Transcript>("/conversations/" + encodeURIComponent(id), signal);
      if (result.conversation.id !== id) throw new StudioError(409, "invalid_response");
      return result;
    },
  };
}

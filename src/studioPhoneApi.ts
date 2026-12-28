import { callStudio, StudioError, type QuickReply, type StudioAgent, type StudioLanguage } from "./agentStudioApi";
import type { ChatReply } from "./studioChatApi";
import { phonePcmType, phoneScope, readPhonePcm } from "./studioPhonePcm";
import type { AppSettings } from "./types";

export type CallDirection = "inbound" | "outbound";
type ConversationProbe = "greeting" | "soundCheck" | "deviceIssue";
export type QuickProbe = ConversationProbe | "detailedIssue";
import { phoneModels } from "./agentStudioApi";

export const isPhoneRoute = (route?: string | null) => !!route &&
  Object.keys(phoneModels).some(model => route === "openrouter/" + model);
export const geminiRoute = "openrouter/google/gemini-3.5-flash-lite";
export type PhoneStart = {
  agentRevision: number; workflowRevision: number; language: StudioLanguage;
  direction: CallDirection; voiceConsent: boolean;
} & ({ mode?: "workflow"; useLlm?: false; externalConsent?: false; quickProbe?: "deviceIssue"; prepareWorkflow?: true } |
  { mode: "hybrid"; useLlm: true; externalConsent: true; consentRoute: string;
    earlyModel?: true; quickProbe?: "deviceIssue" | "detailedIssue"; prepareWorkflow?: true } |
  { mode: "conversation"; workflowRevision: 0; useLlm: boolean; externalConsent: boolean; consentRoute?: string;
    earlyModel?: true; quickProbe?: ConversationProbe });

export type ServerCheckResult = {
  totalMs: number; pauseMs: number; asrMs: number; replyMs: number; audioMs: number; fullMs: number;
  modelMs: number | null; cacheHits: number | null; contextMs: number | null; stopToFinalMs: number | null;
  transcript: string; reply: string; reused: boolean; early: string; source: string;
};

// One fixed synthetic phrase per request. Audio, ASR and the timing clock stay on the server.
export async function checkOnServer(settings: AppSettings, agent: StudioAgent, signal: AbortSignal,
    language: "hy" | "ru", workflowRevision: number, quickProbe: "deviceIssue" | "detailedIssue") {
  const body: PhoneStart = {
    agentRevision: agent.revision, workflowRevision, direction: "inbound", language, voiceConsent: true,
    mode: "hybrid", useLlm: true, externalConsent: true, consentRoute: geminiRoute, earlyModel: true,
    prepareWorkflow: true, quickProbe,
  };
  const result = await callStudio<ServerCheckResult>(settings, agent.companyId,
    "agents/" + encodeURIComponent(agent.id) + "/chat/phone/server-check", {
      method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
  const valid = (n: number) => Number.isSafeInteger(n) && n >= 0;
  if (!result || ![result.totalMs, result.pauseMs, result.asrMs, result.replyMs, result.audioMs, result.fullMs].every(valid) ||
    ![result.modelMs, result.cacheHits, result.contextMs, result.stopToFinalMs].every(n => n == null || valid(n)) ||
    typeof result.reused !== "boolean" || typeof result.transcript !== "string" || typeof result.reply !== "string")
    throw new StudioError(502, "invalid_check");
  return result;
}

const outcomes = [
  "busy", "noAnswer", "abandoned", "hangup", "completed", "declined", "cancelled", "limit", "transferred", "timeout",
] as const;
export const mockActions = ["mockTool", "success", "error"] as const;
export type MockAction = typeof mockActions[number];
export type PhoneEvent = (
  | { kind: "answer" | "busy" | "noAnswer" | "hangup" | "transfer" | "transferred" | "unavailable" }
  | { kind: "speech"; value: string; streamSpeech?: boolean }
  | { kind: "speech"; listenId: string; streamSpeech: true; value?: never }
  | { kind: "dtmf"; value: string }
  | { kind: "action"; value: MockAction }
) & { preSpeak?: true };

export type EarlyModelTiming = {
  serverFinal?: boolean | null;
  earlyModelStatus?: "reused" | "discarded" | "unavailable" | "skipped" | null;
  earlyModelReason?: "exact" | "formatting" | "partialChanged" | "finalChanged" | "eventChanged" |
    "contextChanged" | "expired" | "noPartial" | "ineligible" | "unstable" | "provider" | "notStarted" | null;
  earlyModelChange?: "addedWords" | "removedWords" | "differentWords" | "punctuation" | "question" | "protected" | null;
  earlyModelTrigger?: "pause" | "endpoint" | "final" | null;
  earlyModelPauseMs?: number | null;
  modelLeadMs?: number | null;
};

// Always replace all timing fields, including when the next reply has no diagnostics.
export function earlyModelTiming(result: EarlyModelTiming, enabled: boolean): EarlyModelTiming {
  const { serverFinal, earlyModelStatus, earlyModelReason, earlyModelChange, earlyModelTrigger, earlyModelPauseMs, modelLeadMs } =
    enabled ? result : {};
  return { serverFinal, earlyModelStatus, earlyModelReason, earlyModelChange, earlyModelTrigger, earlyModelPauseMs, modelLeadMs };
}

export type PhoneCall = EarlyModelTiming & {
  sessionId: string; sequence: number; direction: CallDirection;
  state: "ringing" | "connected" | "transferring" | "ended";
  reason: typeof outcomes[number] | null;
  ringMs: number; talkMs: number; remainingMs: number; turns: number; reply: ChatReply | null;
  speechLeadMs?: number | null;
  quickReply?: QuickReply | null;
};

export function studioPhoneApi(settings: AppSettings, agent: StudioAgent) {
  const chat = "agents/" + encodeURIComponent(agent.id) + "/chat/";
  const root = chat + "phone/";
  async function submit(
    path: string, signal: AbortSignal, body: PhoneStart | (PhoneEvent & { sessionId: string; sequence: number }),
    direction: CallDirection, current?: PhoneCall,
  ) {
    function validate(next: PhoneCall) {
      if (!next?.sessionId || next.direction !== direction ||
        ![next.ringMs, next.talkMs, next.remainingMs, next.turns].every(n => Number.isSafeInteger(n) && n >= 0) ||
        !["ringing", "connected", "transferring", "ended"].includes(next.state) ||
        (current ? next.sessionId !== current.sessionId || next.sequence !== current.sequence + 1
          : next.sequence !== 0 || next.state !== "ringing") ||
        (next.reply && next.reply.sessionId !== next.sessionId) ||
        (next.state === "ringing" && next.reply) || (next.state === "connected" && !next.reply) ||
        (next.reason && !outcomes.some(value => value === next.reason))) {
        throw new StudioError(409, "stale_session");
      }
    }
    const guided = "kind" in body && body.preSpeak &&
      (body.kind === "answer" || body.kind === "speech" || body.kind === "dtmf" || body.kind === "action")
        ? body.kind : undefined;
    const streaming = current && (guided || ("kind" in body && body.kind === "speech" && body.streamSpeech === true));
    const next = await callStudio<PhoneCall>(settings, agent.companyId, root + path, {
      method: "POST", signal, body: JSON.stringify(body),
      headers: { "Content-Type": "application/json", ...(streaming ? { Accept: phonePcmType } : {}) },
    }, streaming ? async response => {
      const type = response.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
      if (type === phonePcmType) return readPhonePcm(response, signal, phoneScope(settings, agent), current, validate, guided);
      if (type === "application/json") return response.json();
      void response.body?.cancel().catch(() => {});
      throw new Error("Unexpected phone response");
    } : undefined);
    validate(next);
    return next;
  }
  return {
    // A page refresh can otherwise cancel the final close. Ownership and expiry remain server-enforced.
    close: (sessionId: string) => callStudio<void>(settings, agent.companyId, chat + "close", {
      method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true,
      body: JSON.stringify({ sessionId }),
    }),
    start: (signal: AbortSignal, input: PhoneStart) => submit("start", signal, input, input.direction),
    event: (signal: AbortSignal, call: PhoneCall, event: PhoneEvent) =>
      submit("event", signal, { sessionId: call.sessionId, sequence: call.sequence, ...event }, call.direction, call),
  };
}

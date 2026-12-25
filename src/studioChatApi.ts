import type { AppSettings } from "./types";
import { callStudio, type StudioAgent, type StudioLanguage } from "./agentStudioApi";
import type { FlowKind } from "./studioFlowModel";
import { claimPhonePcm, hasPhonePcm, phoneScope } from "./studioPhonePcm";

export type ChatOptions = { serverCheck?: boolean; consentRoute?: string|null; agentRevision:number; workflowRevision:number; workflowValid:boolean; knowledgeReady?:boolean; llmReady:boolean; model:string|null; external:boolean; provider:string|null; reason:string|null; voiceReady?:boolean; voiceReason?:string|null; voiceEngine?:string|null; };
export type ChatStart = { agentRevision:number; workflowRevision:number; mode:"workflow"|"conversation"; language:StudioLanguage; useLlm:boolean; externalConsent:boolean; voiceConsent?:boolean };
export type CallScenario = "ring" | "immediate" | "abandon";
export type IncomingResult = {
  source: "preloaded" | "prepared" | "live" | "abandoned";
  ringMs: number; setupMs: number; firstPacketMs: number | null; firstSignalMs: number | null;
  packets: number; codec: string; sampleRate: number; frameMs: number;
};
export type ChatTurn = { sessionId:string; turn:number; text?:string; action?:string };
export type KnowledgeCitation = { baseId:string; documentId:string; revision:number; chunk:number; title:string; language:StudioLanguage; sourceUrl:string|null; excerpt:string; score:number };
export type ChatReply = { clipId?:string; sessionId:string; turn:number; language:StudioLanguage; messages:string[]; status:"waiting"|"completed"|"cancelled"|"limit"; actions:string[]; intent:string; source:"local"|"llm"|"fallback"|"knowledge"; citation?:KnowledgeCitation|null; variables:Record<string,string>; steps:ChatStep[]; elapsedMs:number; llmMs:number; inputTokens:number|null; outputTokens:number|null; costUsd:number|null; visitorEcho?:string|null };
export type ChatStep = { nodeId:string; label:string; kind:FlowKind; port:string|null };

export type SpeechTiming = Partial<Record<"start" | "headers" | "pcm" | "voiced" | "lead" | "parts" | "hits", number>>;

// Only keep numeric counters. Never surface raw response headers in call history.
export function readSpeechTiming(value: string | null): SpeechTiming | undefined {
  if (!value || value.length > 256) return;
  const result: SpeechTiming = {};
  for (const field of value.split(";")) {
    const match = /^(start|headers|pcm|voiced|lead|parts|hits)=(\d{1,7})$/.exec(field.trim());
    if (!match) return;
    const key = match[1] as keyof SpeechTiming;
    if (result[key] != null) return;
    result[key] = Number(match[2]);
  }
  if (result.parts === 0 || (result.hits ?? 0) > (result.parts ?? 0)) return;
  return result;
}

export function studioChatApi(settings: AppSettings, agent: StudioAgent) {
  const root = "agents/" + encodeURIComponent(agent.id) + "/chat";
  const post = <T>(path: string, signal: AbortSignal, input: unknown) =>
    callStudio<T>(settings, agent.companyId, root + "/" + path, {
      method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
    });
  return {
    options: (signal: AbortSignal, phone = false) => callStudio<ChatOptions>(settings, agent.companyId, phone ? root + "?phone=true" : root, {signal}),
    preload: (signal: AbortSignal, input: Pick<ChatStart, "agentRevision" | "workflowRevision" | "mode" | "language"> & {voiceConsent:true}) =>
      callStudio<ReadableStream<Uint8Array> | undefined>(settings, agent.companyId, root + "/preload", {
        method: "POST", signal, headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
        body: JSON.stringify(input),
      }, async response => {
        if (response.headers.get("content-type")?.split(";")[0] !== "application/x-ndjson" || !response.body)
          throw new Error("Expected verified speech");
        return response.body;
      }),
    incoming: (signal: AbortSignal, input: Pick<ChatStart, "agentRevision" | "workflowRevision" | "mode" | "language"> &
      {voiceConsent: true; scenario: CallScenario}) => post<IncomingResult>("incoming-test", signal, input),
    start: (signal: AbortSignal, input: ChatStart) => post<ChatReply>("start", signal, input),
    turn: (signal: AbortSignal, input: ChatTurn) => post<ChatReply>("turn", signal, input),
    listen: (signal: AbortSignal, {sessionId,turn}: ChatReply) =>
      post<{ticket:string; listenId?:string | null; canWarmDuringPlayback?:boolean}>("listen", signal, {sessionId,turn}),
    streamUrl() {
      const url = new URL(settings.baseUrl.replace(/\/+$/, "") + "/api/agent-studio/voice-stream", location.href);
      if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
        throw new Error("A secure origin is required");
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      return url.href;
    },
    pcm: async (signal: AbortSignal, reply: ChatReply, source?: (value: string | null) => void,
      onHeaders?: (timing?: SpeechTiming, headersAt?: number) => void) => {
      if (hasPhonePcm(reply)) return claimPhonePcm(reply, signal, phoneScope(settings, agent), source,
        (at, timing) => onHeaders?.(readSpeechTiming(timing), at));
      const {sessionId,turn} = reply;
      return callStudio<ReadableStream<Uint8Array> | undefined>(settings, agent.companyId, root + "/speak", {
        method: "POST", signal, headers: { "Content-Type": "application/json", Accept: "application/octet-stream" },
        body: JSON.stringify({sessionId, turn}),
      }, async response => {
        source?.(response.headers.get("X-Studio-Speech"));
        if (response.headers.get("content-type")?.split(";")[0] !== "application/octet-stream" || !response.body)
          throw new Error("Expected PCM stream");
        onHeaders?.(readSpeechTiming(response.headers.get("X-Studio-Timing")));
        return response.body;
      });
    },
    transcribe: (signal: AbortSignal, reply: ChatReply, audio: Blob) =>
      callStudio<{text: string}>(settings, agent.companyId,
        root + "/transcribe?sessionId=" + encodeURIComponent(reply.sessionId) + "&turn=" + reply.turn,
        { method: "POST", signal, headers: { "Content-Type": "audio/wav" }, body: audio }),
    speak: (signal: AbortSignal, {sessionId, turn}: ChatReply, source?: (value: string | null) => void) =>
      callStudio<Blob | undefined>(settings, agent.companyId, root + "/speak", {
        method: "POST", signal, headers: { "Content-Type": "application/json", Accept: "audio/wav" },
        body: JSON.stringify({sessionId, turn}),
      }, async response => {
        source?.(response.headers.get("X-Studio-Speech"));
        if (response.headers.get("content-type")?.split(";")[0] !== "audio/wav") throw new Error("Unexpected audio");
        const blob = await response.blob();
        if (blob.size <= 44 || blob.size > 4320044) throw new Error("Invalid audio size");
        return blob;
      }),
    close: (signal: AbortSignal, sessionId: string) => post<void>("close", signal, { sessionId }),
  };
}

import type { AppSettings } from "./types";
import { callStudio, type StudioAgent, type StudioLanguage } from "./agentStudioApi";
import type { FlowKind } from "./studioFlowModel";

export type ChatOptions = { agentRevision:number; workflowRevision:number; workflowValid:boolean; llmReady:boolean; model:string|null; external:boolean; provider:string|null; reason:string|null; };
export type ChatStart = { agentRevision:number; workflowRevision:number; mode:"workflow"|"conversation"; language:StudioLanguage; useLlm:boolean; externalConsent:boolean };
export type ChatTurn = { sessionId:string; turn:number; text?:string; action?:string };
export type ChatReply = { sessionId:string; turn:number; language:StudioLanguage; messages:string[]; status:"waiting"|"completed"|"cancelled"|"limit"; actions:string[]; intent:string; source:"local"|"llm"|"fallback"; variables:Record<string,string>; steps:ChatStep[]; elapsedMs:number; llmMs:number; inputTokens:number|null; outputTokens:number|null; costUsd:number|null; visitorEcho?:string|null };
export type ChatStep = { nodeId:string; label:string; kind:FlowKind; port:string|null };

export function studioChatApi(settings: AppSettings, agent: StudioAgent) {
  const root = "agents/" + encodeURIComponent(agent.id) + "/chat";
  const post = <T>(path: string, signal: AbortSignal, input: unknown) =>
    callStudio<T>(settings, agent.companyId, root + "/" + path, {
      method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
    });
  return {
    options: (signal: AbortSignal) => callStudio<ChatOptions>(settings, agent.companyId, root, {signal}),
    start: (signal: AbortSignal, input: ChatStart) => post<ChatReply>("start", signal, input),
    turn: (signal: AbortSignal, input: ChatTurn) => post<ChatReply>("turn", signal, input),
    close: (signal: AbortSignal, sessionId: string) => post<void>("close", signal, { sessionId }),
  };
}

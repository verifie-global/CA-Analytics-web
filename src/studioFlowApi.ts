import { request } from "./api";
import type { StudioAgent, StudioLanguage } from "./agentStudioApi";
import type { AppSettings } from "./types";
import type { FlowRecord, FlowIssue, FlowSimulation, WorkflowDocument } from "./studioFlowModel";

export function workflowApi(settings: AppSettings, agent: StudioAgent) {
  const root = "/api/companies/" + agent.companyId + "/agent-studio/agents/" + encodeURIComponent(agent.id) + "/workflow";
  function call<T>(path: string, method: string, signal: AbortSignal, data?: unknown, revision?: number) {
    return request<T>(settings, root + path, {
      method, signal, cache: "no-store", credentials: "omit", redirect: "error",
      headers: { "Content-Type": "application/json",
        ...(path === "/publish" ? { "X-Agent-Revision": String(agent.revision) } : {}), ...(revision == null ? {} : { "If-Match": '"' + revision + '"' }) },
      body: typeof data === "string" ? data : JSON.stringify(data),
    });
  }
  return {
    get: (signal: AbortSignal) => call<FlowRecord>("", "GET", signal),
    save: (signal: AbortSignal, doc: WorkflowDocument, revision: number) =>
      call<FlowRecord>("", "PUT", signal, doc, revision),
    publish: (signal: AbortSignal, revision: number) =>
      call<FlowRecord>("/publish", "POST", signal, undefined, revision),
    rollback: (signal: AbortSignal, revision: number, source: number) =>
      call<FlowRecord>("/rollback", "POST", signal, { revision: source }, revision),
    validate: (signal: AbortSignal, doc: WorkflowDocument | string) =>
      call<{ issues: FlowIssue[] }>("/validate", "POST", signal, doc),
    simulate: (signal: AbortSignal, document: WorkflowDocument, inputs: string[], language?: StudioLanguage) =>
      call<FlowSimulation>("/simulate", "POST", signal, { document, inputs, language }),
  };
}

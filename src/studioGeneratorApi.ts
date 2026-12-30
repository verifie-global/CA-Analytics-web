import { callStudio, StudioError, type AgentDraft, type StudioAgent, type StudioLanguage } from "./agentStudioApi";
import type { FlowVariable, WorkflowDocument } from "./studioFlowModel";
import { fileSupported, type FaqPreview } from "./studioKnowledgeApi";
import type { ImportedOperation } from "./studioOpenApi";
import type { ToolDraft } from "./studioToolsApi";
import type { AppSettings } from "./types";

export type GeneratorOptions = {
  agentRevision: number; workflowRevision: number; modelReady: boolean; model: string | null; external: boolean;
  bases: { id: string; name: string; revision: number; approved: number }[];
};
export type Proposal = {
  proposalId: string; expiresAt: string; draft: AgentDraft; document: WorkflowDocument; previous: WorkflowDocument | null;
  intents: string[]; examples: { title: string; turns: string[] }[];
  tools: { alias: string; method: string; description: string; inputs: FlowVariable[] }[];
  bases: string[]; documentPreview: string | null; engine: "local" | "model";
  faqPreview?: FaqPreview | null;
};
export type Materials = {
  file?: File; bases: string[]; spec?: { name: string; operations: ImportedOperation[]; baseUrl: string }; selected: string[];
};
export type GeneratorInput = {
  prompt: string; name: string; language: StudioLanguage; useModel: boolean; consent: boolean; materials: Materials;
  faqMode?: boolean;
};

export function isHttpsBase(value: string) {
  return /^https:\/\/[a-z\d.-]+(?::\d{1,5})?(?:\/[a-z\d._~/-]*)?$/i.test(value)
    && value.length <= 512 && !/(?:^|\/)\.\.?(?:\/|$)|\/\//.test(value.slice(8));
}

export function readUpload(file: File, signal: AbortSignal, kind: "text" | "data") {
  return new Promise<string>((resolve, reject) => {
    signal.throwIfAborted();
    const reader = new FileReader();
    const cancel = () => reader.abort();
    signal.addEventListener("abort", cancel, { once: true });
    reader.onloadend = () => {
      signal.removeEventListener("abort", cancel);
      const data = typeof reader.result === "string" && reader.result;
      if (!data || reader.error) reject(new StudioError(400, "invalid_file"));
      else resolve(kind === "text" ? data : data.slice(data.indexOf(",") + 1));
    };
    if (kind === "text") reader.readAsText(file);
    else reader.readAsDataURL(file);
  });
}

// Keep the response structure and output pointers, but never upload scalar sample values.
function mockResponse(body: string) {
  if (!body) return "";
  return JSON.stringify(JSON.parse(body), (_, value: unknown) => {
    if (typeof value === "string") return "mock";
    if (typeof value === "number") return 1;
    if (typeof value === "boolean") return true;
    return value;
  });
}

export function selectedTools({ spec, selected }: Materials): ToolDraft[] {
  return selected.map(alias => {
    const draft = spec?.operations.find(op => op.draft.alias === alias)?.draft;
    if (!draft || !spec) throw new StudioError(400, "invalid_tool");
    const baseUrl = isHttpsBase(draft.baseUrl) ? draft.baseUrl : spec.baseUrl.trim().replace(/\/$/, "");
    if (!isHttpsBase(baseUrl)) throw new StudioError(400, "invalid_tool");
    return { ...draft, baseUrl, username: draft.auth === "basic" ? "mock" : "", mockBody: mockResponse(draft.mockBody) };
  });
}

export function studioGeneratorApi(settings: AppSettings, companyId: number, agent?: StudioAgent) {
  const root = "agents/generator";
  function send<T>(path: string, data: unknown, signal: AbortSignal) {
    signal.throwIfAborted();
    return callStudio<T>(settings, companyId, root + path, {
      method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
    });
  }

  return {
    async options(signal: AbortSignal) {
      if (agent && agent.companyId !== companyId) throw new StudioError(403, "invalid_company");
      const suffix = agent ? "?agentId=" + encodeURIComponent(agent.id) : "";
      return callStudio<GeneratorOptions>(settings, companyId, root + "/options" + suffix, { signal });
    },
    async preview(options: GeneratorOptions, input: GeneratorInput, signal: AbortSignal) {
      const { prompt, name, language, useModel, consent, materials } = input;
      const { file, bases } = materials;
      const { agentRevision, workflowRevision, modelReady, external } = options;
      if (useModel && (!modelReady || (external && !consent))) throw new StudioError(409, "llm_unavailable");
      if (!agent && file && !fileSupported(file)) throw new StudioError(400, "invalid_file");
      const tools = agent ? [] : selectedTools(materials);
      return send<Proposal>("/preview", {
        agentId: agent?.id, agentRevision, workflowRevision, prompt: prompt.trim(), language,
        ...(!agent && input.faqMode && { faqMode: true }),
        useModel, model: useModel ? options.model : undefined, externalConsent: useModel && external && consent,
        name: !agent && name.trim() || undefined, bases: agent ? [] : bases, tools,
        ...(!agent && file && { fileName: file.name, fileBase64: await readUpload(file, signal, "data") }),
      }, signal);
    },
    async apply(proposalId: string, signal: AbortSignal, faqLines?: number[]) {
      const result = await send<StudioAgent>("/apply", { proposalId, ...(faqLines?.length && { faqLines }) }, signal);
      if (result.companyId !== companyId || (agent && result.id !== agent.id))
        throw new StudioError(409, "invalid_response");
      return result;
    },
  };
}

import { callStudio, StudioError, type StudioAgent, type StudioLanguage } from "./agentStudioApi";
import type { AppSettings } from "./types";

export const sourceKinds = ["article", "faq", "file", "website"] as const;
export type SourceKind = typeof sourceKinds[number];
export type Source = {
  id: string; revision: number; title: string; language: StudioLanguage; kind: SourceKind;
  tag: string; sourceUrl: string | null; status: "draft" | "approved" | "withdrawn";
  approvedRevision: number | null; updatedAt: string;
};
export type Version = Source & { text: string; question: string | null };
export type FaqItem = { question: string; answer: string; line: number };
export type FaqPreview = { items: FaqItem[]; duplicates: number; conflicts: number; omitted: number; filteredLines?: number[] };
export type FaqInput = {
  baseId?: string; baseRevision?: number; name?: string; assigned?: boolean;
  sourceId?: string; sourceRevision?: number; title?: string; language?: StudioLanguage;
  text?: string; fileName?: string; fileBase64?: string;
};
export type BaseInput = { name: string; threshold: number; assigned: boolean };
export type Base = BaseInput & { id: string; revision: number; documents: Source[] };
export type SourceInput = {
  title: string; language: StudioLanguage; kind: SourceKind; tag: string;
  text: string; question: string; sourceUrl: string; file?: File;
};
export type SearchInput = { query: string; language: StudioLanguage; tag: string };
export type KnowledgeMatch = {
  title: string; documentId: string; revision: number; language: StudioLanguage;
  excerpt: string; score: number; sourceUrl: string | null; chunk: number;
};

export const fileTypes = ".pdf,.docx,.xlsx,.txt,.csv";
export function fileSupported(file: File) {
  const dot = file.name.lastIndexOf(".");
  return dot > 0 && file.name.length <= 240 && fileTypes.split(",").includes(file.name.slice(dot).toLowerCase())
    && file.size > 0 && file.size <= 4 * 1024 * 1024;
}

export function sourceLink(value: string) {
  if (!/^https:\/\//i.test(value) || /[?#\\\s]/.test(value)) return null;
  try {
    const url = new URL(value);
    const dns = url.hostname && !url.hostname.includes(":") && !/^[\d.]+$/.test(url.hostname);
    return dns && value.length <= 1400 && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function readKnowledgeFile(file: File | undefined, signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    signal.throwIfAborted();
    if (!file || !fileSupported(file)) throw new StudioError(400, "invalid_file");
    const reader = new FileReader();
    const cancel = () => reader.abort();
    signal.addEventListener("abort", cancel, { once: true });
    reader.onloadend = () => {
      signal.removeEventListener("abort", cancel);
      const body = typeof reader.result === "string" && reader.result.split(",")[1];
      if (!body || reader.error) reject(new StudioError(400, "invalid_file"));
      else resolve(body);
    };
    reader.readAsDataURL(file);
  });
}

export function studioKnowledgeApi(settings: AppSettings, agent: StudioAgent) {
  const root = "agents/" + encodeURIComponent(agent.id) + "/knowledge";
  const segment = (id: string) => "/" + encodeURIComponent(id);
  const documents = (id: string) => segment(id) + "/documents";
  function send<T>(path: string, data: unknown, signal: AbortSignal, method = "POST") {
    return callStudio<T>(settings, agent.companyId, root + path, {
      method, signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
    });
  }
  return {
    previewFaqs: (input: FaqInput, signal: AbortSignal) => send<FaqPreview>("/faq-preview", input, signal),
    saveFaqs: (input: FaqInput, selected: number[], signal: AbortSignal) =>
      send<{ id: string; count: number }>("/faq-drafts", { ...input, selected }, signal),
    list: (signal: AbortSignal) => callStudio<{ bases: Base[] }>(settings, agent.companyId, root, { signal }),
    saveBase: (base: Base | undefined, input: BaseInput, signal: AbortSignal) =>
      send<{ id: string }>(base ? segment(base.id) : "",
        { ...input, name: input.name.trim(), revision: base?.revision }, signal, base ? "PUT" : "POST"),
    history: (base: Base, id: string, signal: AbortSignal) =>
      callStudio<{ versions: Version[] }>(settings, agent.companyId,
        root + documents(base.id) + segment(id), { signal }),
    saveSource: async (base: Base, original: Source | undefined, input: SourceInput, signal: AbortSignal) => {
      const { kind, title, tag, language } = input;
      const contents = kind === "file"
        ? { fileName: input.file?.name, fileBase64: await readKnowledgeFile(input.file, signal) }
        : { text: input.text.trim(), question: kind === "faq" ? input.question.trim() : undefined,
            sourceUrl: kind === "website" ? input.sourceUrl.trim() : undefined };
      signal.throwIfAborted();
      return send<{ id: string }>(documents(base.id), {
        id: original?.id, revision: original?.revision, kind, title: title.trim(), tag: tag.trim(), language, ...contents,
      }, signal);
    },
    review: (base: Base, latest: Source, action: "approve" | "withdraw", signal: AbortSignal) =>
      send<void>(documents(base.id) + segment(latest.id) + "/" + action, { revision: latest.revision }, signal),
    search: (base: Base, input: SearchInput, signal: AbortSignal) =>
      send<{ matches: KnowledgeMatch[] }>(segment(base.id) + "/search", {
        query: input.query.trim(), language: input.language, tag: input.tag.trim() || undefined,
      }, signal),
  };
}

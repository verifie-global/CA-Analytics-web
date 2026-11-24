import type { SttProvider } from "./types";

export const sttProviderLabels = {
  custom: "SatisfAI STT service",
  gcp: "Google Cloud",
  openai: "OpenAI",
  vertex: "Google Cloud Gemini (Vertex AI)",
} as const satisfies Record<SttProvider, string>;

export const datasetSttProviderLabels = {
  ...sttProviderLabels,
  custom: "Custom",
  gcp: "Google Cloud (GCP)",
} as const;

export const isSttProvider = (value: unknown): value is SttProvider =>
  typeof value === "string" && Object.hasOwn(sttProviderLabels, value);

export const vertexFlashModel = "gemini-3.8-flash";
const vertexRetiredModelId = "gemini-2.5-pro";
export const vertexRetiredModel = `google/${vertexRetiredModelId}`;

export const normalizeVertexModelId = (model: string | null): string | null =>
  model?.replace(/^google\//, "") ?? null;

export function vertexModelLabel(model: string | null) {
  switch (normalizeVertexModelId(model)) {
    case vertexFlashModel: return "Gemini 3.8 Flash (Recommended)";
    case vertexRetiredModelId: return "Gemini 2.5 Pro (Retired)";
    default: return null;
  }
}

export const isRetiredVertexModel = (model: string | null): boolean =>
  normalizeVertexModelId(model) === vertexRetiredModelId;

export const isRetiredVertexModelError = (message: string): boolean =>
  /\bgemini[-\s]+2\.5[-\s]+pro\b/i.test(message) &&
  /\b(?:404|not[ _-]+found|unavailable|not available|retired|discontinued|does not exist|no longer (?:available|served|supported)|not supported)\b/i.test(message);

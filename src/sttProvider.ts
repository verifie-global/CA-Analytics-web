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

export const vertexCompatibilityModel = "google/gemini-2.5-pro";
export const vertexDefaultModel = "gemini-2.5-pro";

export const isVertexCompatibilityModel = (model: string | null): model is typeof vertexCompatibilityModel | typeof vertexDefaultModel =>
  model === vertexCompatibilityModel || model === vertexDefaultModel;

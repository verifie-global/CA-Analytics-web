import { request } from "./api";
import type { AppSettings, LocaleCode } from "./types";

export type Changes = Partial<Record<LocaleCode, string[]>>;
export type TranslationStyle = "professional" | "banking" | "friendly";
export type PreviewInput = {
  version: number; source: LocaleCode; target: LocaleCode; style: TranslationStyle; fields: string[];
};
export type Suggestions = Record<string, string>;
export type TranslationPreview = (input: PreviewInput, signal: AbortSignal) => Promise<Suggestions>;

export function translationPreview(settings: AppSettings, path: string): TranslationPreview {
  return async (input, signal) => {
    const result = await request<{ version: number; target: string; texts: Suggestions }>(settings, path, {
      method: "POST", cache: "no-store", signal,
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
    });
    if (result.version !== input.version || result.target !== input.target || !result.texts ||
        input.fields.some(key => typeof result.texts[key] !== "string" || !result.texts[key].trim()))
      throw new Error("Incomplete translation");
    return result.texts;
  };
}

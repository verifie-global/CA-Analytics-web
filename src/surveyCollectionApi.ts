import { request } from "./api";
import { translationPreview, type Changes } from "./surveyTranslationApi";
import type { Answer, Question } from "./surveyDesign";
import type { AppSettings, LocaleCode } from "./types";

export type Translation = { name: string; blocks?: Record<string, string>; questions: Pick<Question, "id" | "prompt" | "options">[] };
export type Translations = Partial<Record<LocaleCode, Translation>>;
export type Languages = { version: number; translations: Translations; stale: boolean; changed?: Changes };
export type SurveyLink = {
  id: string; version: number; createdAt: string; expiresAt: string; submittedAt: string | null;
  openedAt?: string | null;
  status: "active" | "opened" | "revoked" | "expired" | "submitted";
};
export function canRevokeLink(link: SurveyLink) {
  return link.status === "active" || link.status === "opened";
}
export type IssuedLink = { token: string; link: SurveyLink };
export type SurveyResults = {
  version: number; versions: number[]; issued: number; submitted: number;
  nps: number | null; csat: number | null; ces: number | null; friendliness: number | null;
  questions: (Pick<Question, "id" | "type" | "prompt" | "options"> & { count: number; score: number | null })[];
};
export type SurveyResponse = {
  id: string; language: LocaleCode; submittedAt: string;
  answers: { questionId: string; value: Answer }[];
};
type Page<T> = { items: T[]; total: number };

export function surveyCollectionApi(settings: AppSettings, id: string) {
  const root = `/api/companies/${encodeURIComponent(settings.companyId)}/surveys/${encodeURIComponent(id)}`;
  const get = <T>(path: string, signal: AbortSignal, query?: Record<string, string>) =>
    request<T>(settings, root + path, { cache: "no-store", signal }, query && new URLSearchParams(query));
  const send = <T>(path: string, method: "POST" | "PUT", body: object) =>
    request<T>(settings, root + path, {
      cache: "no-store", method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
  return {
    previewTranslation: translationPreview(settings, root + "/translations/preview"),
    languages: (signal: AbortSignal) => get<Languages>("/translations", signal),
    save: (version: number, translations: Translations) => send<Languages>("/translations", "PUT", { version, translations }),
    issue: (version: number, expiresInDays: number) => send<IssuedLink>("/links?compact=true", "POST", { version, expiresInDays }),
    revoke: (linkId: string) => send<void>(`/links/${encodeURIComponent(linkId)}/revoke`, "POST", {}),
    links: (signal: AbortSignal) => get<Page<SurveyLink>>("/links", signal, { limit: "10" }),
    results: (signal: AbortSignal, version?: number) =>
      get<SurveyResults>("/results", signal, version == null ? undefined : { version: String(version) }),
    responses: (signal: AbortSignal, version: number, page: number) =>
      get<Page<SurveyResponse>>("/responses", signal, { version: String(version), page: String(page) }),
  };
}

export type CollectionApi = ReturnType<typeof surveyCollectionApi>;

import { request } from "./api";
import type { Question } from "./surveyDesign";
import type { SurveyAppearance, SurveyImages, SurveyUploads } from "./surveyAppearance";
import type { AppSettings, LocaleCode } from "./types";

export type SurveyDraft = {
  name: string;
  description: string;
  defaultLanguage: LocaleCode;
};

export type PublicationStatus = "draft" | "published" | "unpublishedChanges" | "archived";

export type Survey = SurveyDraft & {
  id: string;
  status: "draft" | "archived";
  publicationStatus?: PublicationStatus;
  publishedVersion?: number | null;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type SurveyList = { items: Survey[]; total: number };
export type SurveyFilter = { status: Survey["status"]; page: number; q: string };
export const surveyPageSize = 25;

const root = (settings: AppSettings) =>
  `/api/companies/${encodeURIComponent(settings.companyId)}/surveys`;

export type SurveyDesign = { survey: Survey; questions: Question[]; appearance?: SurveyAppearance; images?: SurveyImages };
const designPath = (settings: AppSettings, id: string) =>
  `${root(settings)}/${encodeURIComponent(id)}/design`;

export function getDesign(settings: AppSettings, id: string, signal: AbortSignal) {
  return request<SurveyDesign>(settings, designPath(settings, id), { signal, cache: "no-store" });
}

export function saveDesign(settings: AppSettings, survey: Survey, questions: Question[],
  appearance?: SurveyAppearance, uploads?: SurveyUploads) {
  return request<SurveyDesign>(settings, designPath(settings, survey.id), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version: survey.version, questions, appearance, uploads }),
  });
}

export async function getSurveys(settings: AppSettings, filter: SurveyFilter, signal: AbortSignal) {
  const query = new URLSearchParams({
    status: filter.status, page: String(filter.page), size: String(surveyPageSize),
  });
  if (filter.q) query.set("q", filter.q);
  const result = await request<SurveyList>(settings, root(settings), { signal, cache: "no-store" }, query);
  if (!Array.isArray(result?.items) || !Number.isInteger(result.total) || result.total < 0)
    throw new Error("Invalid survey list");
  return result;
}

export function saveSurvey(settings: AppSettings, draft: SurveyDraft, original?: Survey) {
  const path = original ? `${root(settings)}/${encodeURIComponent(original.id)}` : root(settings);
  return request<Survey>(settings, path, {
    method: original ? "PUT" : "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: draft.name.trim(), description: draft.description.trim(),
      defaultLanguage: draft.defaultLanguage, version: original?.version,
    }),
  });
}

export function publishSurvey(settings: AppSettings, survey: Survey) {
  return request<Survey>(settings, `${root(settings)}/${encodeURIComponent(survey.id)}/publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version: survey.version }),
  });
}

export function changeSurveyStatus(settings: AppSettings, survey: Survey) {
  const action = survey.status === "draft" ? "archive" : "restore";
  return request<Survey>(settings, `${root(settings)}/${encodeURIComponent(survey.id)}/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version: survey.version }),
  });
}

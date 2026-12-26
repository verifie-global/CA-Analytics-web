import { request } from "./api";
import type { AppSettings } from "./types";

export type AnalyticsMetrics = {
  issued: number; submitted: number; responseRate: number | null;
  nps: number | null; csat: number | null; ces: number | null; friendliness: number | null;
};
export type AnalyticsPeriod = { from: string; to: string; metrics: AnalyticsMetrics };
export type AnalyticsSegment = { key: string; metrics: AnalyticsMetrics };
export type AnalyticsFeedback = {
  new: number; inProgress: number; resolved: number; overdue: number; causes: Record<string, number>;
};
export type SurveyAnalytics = {
  from: string; to: string; previousFrom: string; previousTo: string;
  surveyId: string | null; version: number | null; channel: string | null;
  options: { id: string; name: string; archived: boolean; versions: number[] }[];
  current: AnalyticsMetrics; previous: AnalyticsMetrics; trend: AnalyticsPeriod[];
  surveys: AnalyticsSegment[]; channels: AnalyticsSegment[] | null;
  languages: Record<string, number>; ratings: Record<string, number[]>; feedback: AnalyticsFeedback | null;
};
export type AnalyticsFilters = {
  from: string; to: string; surveyId: string; version: string; channel: string;
};

export function recentPeriod(days: number, today = new Date()) {
  const from = new Date(today);
  from.setUTCDate(from.getUTCDate() - days + 1);
  return { from: from.toISOString().slice(0, 10), to: today.toISOString().slice(0, 10) };
}

export async function getSurveyAnalytics(settings: AppSettings, filters: AnalyticsFilters, signal: AbortSignal) {
  const query = new URLSearchParams({ from: filters.from, to: filters.to });
  if (filters.surveyId) {
    query.set("surveyId", filters.surveyId);
    if (filters.version) query.set("version", filters.version);
  }
  if (filters.channel) query.set("channel", filters.channel);
  const url = "/api/companies/" + encodeURIComponent(settings.companyId) + "/surveys/analytics";
  const result = await request<SurveyAnalytics>(settings, url, { signal, cache: "no-store" }, query);
  if (!result?.current || !result.previous || !Array.isArray(result.options) || !Array.isArray(result.trend) ||
    !Array.isArray(result.surveys) || !result.ratings || !result.languages) throw new Error("Invalid survey analytics");
  return result;
}

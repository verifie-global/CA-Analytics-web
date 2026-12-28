import { request } from "./api";
import type { AppSettings } from "./types";
import type { IssuedLink, SurveyLink } from "./surveyCollectionApi";

export const channels = ["manual", "email", "sms", "push"] as const;
export const statuses = ["active", "opened", "submitted", "expired", "revoked"] as const satisfies readonly SurveyLink["status"][];
export const dateFields = ["createdFrom", "createdTo", "submittedFrom", "submittedTo"] as const;
export const personalFields = ["branch", "employee", "transaction"] as const;
export const campaignFields = ["campaign", "service", ...personalFields] as const;
export function visibleFields(responses: boolean) {
  return responses ? campaignFields : (["campaign", "service"] as const);
}
type Channel = typeof channels[number];
type CampaignField = typeof campaignFields[number];
export type LinkFilters = Partial<Record<"q" | "version" | "channel" | "status" | CampaignField |
  typeof dateFields[number], string>>;
export type LinkRow = SurveyLink & Record<"customer" | CampaignField, string | null> & { channel: Channel | null };
export type LinkPage = {
  items: LinkRow[]; total: number;
  summary: Record<"total" | Exclude<SurveyLink["status"], "opened">, number> & { opened?: number };
  versions: number[]; currentVersion: number;
};
export type LinkDetails = Pick<SurveyLink, "id" | "version" | "createdAt" | "openedAt" | "expiresAt" | "submittedAt"> & {
  revokedAt: string | null; language: string | null;
  delivery: null | {
    channel: Channel; campaign: string; provider: string | null; status: string;
    claimedAt: string | null; sentAt: string | null; remindedAt: string | null; failureCode: string | null;
  };
  answers: null | { question: string; answer: string }[];
};

export function linkQuery(filters: LinkFilters, page: number, size: number, campaigns: boolean, responses: boolean) {
  const query = new URLSearchParams({ page: String(page), size: String(size) });
  const keys: (keyof LinkFilters)[] = ["q", "version", "status", ...dateFields];
  if (campaigns) keys.push("channel", ...visibleFields(responses));
  for (const key of keys) {
    const value = filters[key]?.trim();
    if (value) query.set(key, value);
  }
  return query;
}

export function managementApi(settings: AppSettings, id: string) {
  const root = "/api/companies/" + encodeURIComponent(settings.companyId) + "/surveys/" + encodeURIComponent(id) + "/links";
  const get = <T>(path: string, signal: AbortSignal, query?: URLSearchParams) =>
    request<T>(settings, root + path, { cache: "no-store", signal }, query);
  const post = <T>(path: string, body: object) =>
    request<T>(settings, root + path, {
      method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
  // Keep searches containing customer or transaction data out of request URLs and access logs.
  function search<T>(path: string, query: URLSearchParams, signal: AbortSignal) {
    if (!["q", ...campaignFields].some(key => query.has(key))) return get<T>(path, signal, query);
    const values: Record<string, string | number> = {};
    query.forEach((value, key) => { values[key] = ["page", "size", "version"].includes(key) ? Number(value) : value; });
    return request<T>(settings, root + path, {
      method: "POST", cache: "no-store", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(values),
    });
  }
  return {
    list: (query: URLSearchParams, signal: AbortSignal) => search<LinkPage>("/manage", query, signal),
    export: (query: URLSearchParams, signal: AbortSignal) =>
      search<Pick<LinkPage, "items" | "total">>("/manage/export", query, signal),
    details: (linkId: string, signal: AbortSignal) => get<LinkDetails>("/" + encodeURIComponent(linkId) + "/details", signal),
    revoke: (ids: string[]) => post<{ revoked: number }>("/revoke", { ids, confirmed: true }),
    reissue: (linkId: string, version: number, expiresInDays: number) =>
      post<IssuedLink>("/" + encodeURIComponent(linkId) + "/reissue?compact=true", { version, expiresInDays, confirmed: true }),
  };
}

function csvCell(value: string | number | null | undefined) {
  const clean = String(value ?? "").replace(/[\r\n\t]/g, " ");
  const safe = /^[\s\u0000-\u001f\u200B-\u200F]*[=+@\-＝＋＠－]/u.test(clean) ? "'" + clean : clean;
  return '"' + safe.replaceAll('"', '""') + '"';
}

// Whitelist columns by permission. Raw URLs, tokens, and response content never belong in this export.
export function linksCsv(rows: LinkRow[], campaigns: boolean, responses: boolean) {
  const keys: (keyof LinkRow)[] = ["id", "version", "status", "createdAt", "expiresAt", "submittedAt", "openedAt"];
  if (campaigns) keys.push("customer", "channel", ...visibleFields(responses));
  return "\uFEFF" + [keys.join(","), ...rows.map(row => keys.map(key => csvCell(row[key])).join(","))].join("\r\n") + "\r\n";
}

export function downloadLinks(rows: LinkRow[], campaigns: boolean, responses: boolean, id: string) {
  const url = URL.createObjectURL(new Blob([linksCsv(rows, campaigns, responses)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "survey-links-" + id + ".csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

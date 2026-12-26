import { request } from "./api";
import type { AppSettings, LocaleCode } from "./types";

export type Campaign = {
  id: string; name: string; surveyVersion: number;
  status: "draft" | "scheduled" | "running" | "paused" | "cancelled" | "completed";
  expiresInDays: number; reminderAfterDays: number | null;
  startsAt: string | null; createdAt: string; updatedAt: string; version: number;
  total: number; sent: number; reminded: number; submitted: number; failed: number; pending: number;
};
export type Recipient = { email: string; name: string; language: LocaleCode };
type Delivery = Recipient & {
  id: string; sentAt: string | null; remindedAt: string | null;
  status: "pending" | "sending" | "sent" | "failed" | "reminding" | "reminded" | "reminderFailed" |
    "skipped" | "submitted" | "revoked" | "expired";
};
export type Preview = {
  total: number; recipients: Recipient[];
  errors: { row: number; code: "empty" | "size" | "limit" | "header" | "csv" | "columns" |
    "email" | "duplicate" | "name" | "language" }[];
};
type Draft = { name: string; surveyVersion: number; csv: string; expiresInDays: number; reminderAfterDays: number | null };
type Page<T> = { items: T[]; total: number; mailReady: boolean };
export type Details = Page<Delivery> & { campaign: Campaign };
export type Action = "start" | "pause" | "resume" | "cancel";

export function surveyCampaignApi(settings: AppSettings, surveyId: string) {
  const root = "/api/companies/" + encodeURIComponent(settings.companyId) + "/surveys/" +
    encodeURIComponent(surveyId) + "/campaigns";
  function get<T>(path: string, page: number, signal: AbortSignal) {
    return request<T>(settings, root + path, { cache: "no-store", signal }, new URLSearchParams({ page: String(page) }));
  }
  function send<T>(path: string, body: object) {
    return request<T>(settings, root + path, {
      method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
  }
  return {
    list: (page: number, signal: AbortSignal) => get<Page<Campaign>>("", page, signal),
    details: (id: string, page: number, signal: AbortSignal) => get<Details>("/" + encodeURIComponent(id), page, signal),
    preview: (surveyVersion: number, csv: string) => send<Preview>("/preview", { surveyVersion, csv }),
    create: (draft: Draft) => send<Campaign>("", draft),
    transition: (campaign: Campaign, action: Action, startsAt?: string | null) =>
      send<Campaign>("/" + encodeURIComponent(campaign.id) + "/" + action, action === "start"
        ? { version: campaign.version, confirmed: true, startsAt: startsAt ?? null }
        : { version: campaign.version }),
  };
}

export type CampaignApi = ReturnType<typeof surveyCampaignApi>;

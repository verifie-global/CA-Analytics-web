import { request } from "./api";
import { translationPreview, type Changes } from "./surveyTranslationApi";
import type { AppSettings, LocaleCode } from "./types";

export const channels = ["email", "sms", "push"] as const;
export type Channel = typeof channels[number];
export type Integrations = {
  mailReady: boolean; smsReady: boolean; pushReady: boolean; s3Ready: boolean;
  smsProviders?: string[]; pushProviders?: string[]; defaultSmsProvider?: string | null;
  defaultPushProvider?: string | null; providerLabels?: Record<string, string>;
};
export function providerNames(config: Integrations, channel: Channel) {
  if (!canDeliver(config, channel)) return [];
  return channel === "sms" ? config.smsProviders ?? [] : channel === "push" ? config.pushProviders ?? [] : [];
}
export function providerLabel(name: string, config: Integrations, locale: LocaleCode) {
  if (name.startsWith("custom:")) {
    const prefix = { en: "Custom API", hy: "Անհատական API", ru: "Собственный API" }[locale];
    // A removed route or an older revision has no current label. Never reuse the new revision's name.
    const label = config.providerLabels?.[name]?.trim();
    return prefix + " · " + (label || { en: "Unavailable", hy: "Անհասանելի", ru: "Недоступен" }[locale]);
  }
  return name === "NikitaMobile" ? "Nikita Mobile" : name;
}
export const destination = { email: "email", sms: "phone", push: "customerId" } as const;
export const channelLabel = { email: "emailChannel", sms: "sms", push: "push" } as const;
export const setupMessage = { email: "noMail", sms: "noSms", push: "noPush" } as const;
export function canDeliver(config: Integrations, channel: Channel = "email") {
  return channel === "email" ? config.mailReady === true : channel === "sms" ? config.smsReady === true :
    channel === "push" && config.pushReady === true;
}

export type Campaign = {
  skipQuarantined?: boolean; quarantineMinutes?: number; quarantined?: number;
  id: string; name: string; surveyVersion: number; channel?: Channel; deliveryProvider?: string | null;
  status: "draft" | "scheduled" | "running" | "paused" | "cancelled" | "completed";
  expiresInDays: number; reminderAfterDays: number | null;
  startsAt: string | null; createdAt: string; updatedAt: string; version: number;
  total: number; sent: number; reminded: number; submitted: number; failed: number; pending: number;
};
export type Recipient = { email: string; phone?: string | null; customerId?: string | null; name: string; language: LocaleCode };
type Delivery = Recipient & {
  id: string; sentAt: string | null; remindedAt: string | null;
  status: "pending" | "sending" | "sent" | "failed" | "reminding" | "reminded" | "reminderFailed" |
    "skipped" | "submitted" | "revoked" | "expired";
};
export type Preview = {
  total: number; recipients: Recipient[]; sourceVersion?: string;
  errors: { row: number; code: "empty" | "size" | "limit" | "header" | "csv" | "columns" |
    "email" | "phone" | "customerId" | "channel" | "duplicate" | "name" | "language" }[];
};
type Source = { csv: string; s3Key?: never } | { s3Key: string; csv?: never };
type Draft = { skipQuarantined?: boolean; quarantineMinutes?: number; name: string; surveyVersion: number; channel: Channel; expiresInDays: number; reminderAfterDays: number | null } &
  ({ csv: string; s3Key?: never; sourceVersion?: never } | { s3Key: string; sourceVersion: string; csv?: never });
type Page<T> = Integrations & { items: T[]; total: number };
export type Details = Page<Delivery> & { campaign: Campaign };
export type Action = "start" | "pause" | "resume" | "cancel";

export type MessageFields = {
  sms: string; smsReminder: string; subject: string; heading: string; body: string; button: string;
  footer: string; accent: string; reminderSubject: string; reminderBody: string;
};
export type TemplateOverrides = Partial<Record<LocaleCode, Partial<MessageFields>>>;
export type CampaignTemplates = {
  sourceLanguage?: LocaleCode; changed?: Changes;
  version: number; templates: TemplateOverrides; defaults: Record<LocaleCode, MessageFields>;
};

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
    root,
    previewTranslation: translationPreview(settings, root + "/templates/preview-translation"),
    templates: (signal: AbortSignal) =>
      request<CampaignTemplates>(settings, root + "/templates", { cache: "no-store", signal }),
    saveTemplates: (version: number, templates: TemplateOverrides, sourceLanguage?: LocaleCode) =>
      request<CampaignTemplates>(settings, root + "/templates", {
        method: "PUT", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version, templates, sourceLanguage }),
      }),
    list: (page: number, signal: AbortSignal) => get<Page<Campaign>>("", page, signal),
    details: (id: string, page: number, signal: AbortSignal) => get<Details>("/" + encodeURIComponent(id), page, signal),
    preview: (surveyVersion: number, channel: Channel, source: Source) =>
      send<Preview>("/preview", { surveyVersion, channel, ...source }),
    create: (draft: Draft) => send<Campaign>("", draft),
    transition: (campaign: Campaign, action: Action, startsAt?: string | null, provider?: string) =>
      send<Campaign>("/" + encodeURIComponent(campaign.id) + "/" + action, action === "start"
        ? { version: campaign.version, confirmed: true, startsAt: startsAt ?? null, provider }
        : { version: campaign.version }),
  };
}

export type CampaignApi = ReturnType<typeof surveyCampaignApi>;

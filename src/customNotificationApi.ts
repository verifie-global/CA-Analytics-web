import { request } from "./api";
import type { AppSettings } from "./types";

export type NotificationSpec = {
  name: string; channel: "sms" | "push"; environment: "sandbox" | "production";
  url: string; method: "POST" | "PUT"; timeoutSeconds: number;
  auth: "none" | "bearer" | "apiKey" | "basic" | "oauth2"; headerName: string; username: string;
  tokenUrl?: string; clientId?: string; scope?: string; certificateAlias?: string;
  maxRetries?: number; retryStatuses?: number[]; idempotencyHeader?: string;
  senderId: string; body: string; acceptedStatuses: number[]; successPath: string;
  successValue: string; messageIdPath: string; errorPath: string;
};
export type NotificationDraft = {
  spec: NotificationSpec; secret: string; headers: { key: string; value: string }[];
  enabled: boolean; makeDefault: boolean;
};
export type NotificationProfile = {
  id: string; revision: number; spec: NotificationSpec; hasSecret: boolean; headerNames: string[];
  enabled: boolean; makeDefault: boolean; approved: boolean;
};
export type NotificationSettings = {
  version: number; canStoreSecrets: boolean; smsEnabled: boolean; pushEnabled: boolean;
  pushDeliveryEnabled: boolean; infobipConfigured: boolean; profiles: NotificationProfile[];
  certificates?: { sms: string[]; push: string[] };
};

export function defaultSpec(channel: "sms" | "push"): NotificationSpec {
  const body = channel === "sms" ? {
    mobileNumber: "{{phone}}", message: "{{message}}", language: "{{language}}", requestId: "{{deliveryId}}",
  } : {
    customerId: "{{customerId}}", notification: { title: "{{title}}", body: "{{message}}" },
    data: { type: "SURVEY", url: "{{surveyUrl}}" }, requestId: "{{deliveryId}}",
  };
  return {
    channel, name: "", environment: "sandbox", url: "", method: "POST", timeoutSeconds: 10,
    auth: "bearer", headerName: "", username: "", senderId: "", body: JSON.stringify(body, null, 2),
    acceptedStatuses: [200, 202], successPath: "$.success", successValue: "true", messageIdPath: "", errorPath: "",
  };
}

export function draftFor(profile?: NotificationProfile, channel: "sms" | "push" = "sms"): NotificationDraft {
  const raw = profile?.spec;
  const spec = raw ? { ...raw, headerName: raw.headerName ?? "", username: raw.username ?? "",
    tokenUrl: raw.tokenUrl ?? "", clientId: raw.clientId ?? "", scope: raw.scope ?? "",
    certificateAlias: raw.certificateAlias ?? "", maxRetries: raw.maxRetries ?? 0,
    retryStatuses: raw.retryStatuses ?? [], idempotencyHeader: raw.idempotencyHeader ?? "",
    senderId: raw.senderId ?? "", messageIdPath: raw.messageIdPath ?? "", errorPath: raw.errorPath ?? "" }
    : defaultSpec(channel);
  return { spec, headers: (profile?.headerNames ?? []).map(key => ({ key, value: "" })),
    secret: "", enabled: !!profile?.enabled, makeDefault: !!profile?.makeDefault };
}

function payload(draft: NotificationDraft, version: number) {
  const { spec, headers, enabled, makeDefault, secret } = draft;
  const keys = headers.map(row => row.key.trim().toLowerCase());
  if (keys.some(key => !key) || keys.length !== new Set(keys).size) throw { code: "headers" };
  return { version, spec: { ...spec, name: spec.name.trim(), url: spec.url.trim(),
    headerName: spec.auth === "apiKey" ? spec.headerName.trim() : "",
    clientId: spec.auth === "oauth2" ? spec.clientId?.trim() : undefined,
    tokenUrl: spec.auth === "oauth2" ? spec.tokenUrl?.trim() : undefined,
    scope: spec.auth === "oauth2" ? spec.scope?.trim() : undefined,
    username: spec.auth === "basic" ? spec.username.trim() : "" },
    headers: Object.fromEntries(headers.map(h => [h.key.trim(), h.value || null])),
    secret: spec.auth === "none" ? null : secret || null, enabled, makeDefault: enabled && makeDefault };
}

export function notificationApi(settings: AppSettings, signal: AbortSignal) {
  const base = "/api/companies/" + encodeURIComponent(settings.companyId) + "/notification-apis";
  const route = (id: string) => base + "/" + encodeURIComponent(id);
  const init = { cache: "no-store", signal } as const;
  const headers = { "Content-Type": "application/json" };
  return {
    read: () => request<NotificationSettings>(settings, base, init),
    save: (id: string, draft: NotificationDraft, version: number) =>
      request<NotificationSettings>(settings, route(id), { ...init, method: "PUT", headers,
        body: JSON.stringify(payload(draft, version)) }),
    remove: (id: string, version: number) =>
      request<NotificationSettings>(settings, route(id), { ...init, method: "DELETE" },
        new URLSearchParams({ version: String(version) })),
    check: (id: string, draft: NotificationDraft, version: number, sampleStatus?: number, sampleResponse?: string) =>
      request<{ approved: boolean; accepted: boolean | null }>(settings, route(id) + "/validate", {
        ...init, method: "POST", headers,
        body: JSON.stringify({ ...payload(draft, version), sampleStatus, sampleResponse }),
      }),
  };
}

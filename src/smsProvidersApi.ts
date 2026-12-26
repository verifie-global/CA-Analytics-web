import { request } from "./api";
import type { AppSettings } from "./types";

export type SmsProvider = {
  name: string;
  source: "company" | "server" | "none" | "pending";
  configured: boolean;
  deliveryAvailable?: boolean;
  enabled: boolean;
  fields: { key: string; secret: boolean; required: boolean; choices: string[] }[];
  values: Record<string, string>;
  storedSecrets: string[];
};

export type SmsSettings = {
  version: number;
  deliveryEnabled: boolean;
  canStoreSecrets: boolean;
  defaultProvider: string | null;
  providers: SmsProvider[];
};

export type SmsChange = {
  version: number;
  enabled: boolean;
  makeDefault: boolean;
  values: Record<string, string>;
};

export type SmsTest = { version: number; send: boolean; recipient?: string; confirmed?: boolean };
export type SmsLogs = {
  page: number;
  total: number;
  items: {
    provider: string;
    kind: "test" | "invitation" | "reminder";
    status: "accepted" | "failed" | "blocked" | "unknown";
    createdAt: string;
  }[];
};

export function smsProvidersApi(settings: AppSettings) {
  const base = `/api/companies/${encodeURIComponent(settings.companyId)}/sms-providers`;
  const provider = (name: string) => base + "/" + encodeURIComponent(name);
  const headers = { "Content-Type": "application/json" };
  return {
    read: (signal: AbortSignal) =>
      request<SmsSettings>(settings, base, { signal, cache: "no-store" }),
    save: (name: string, input: SmsChange, signal: AbortSignal) =>
      request<SmsSettings>(settings, provider(name), {
        method: "PUT", headers, body: JSON.stringify(input), signal, cache: "no-store",
      }),
    remove: (name: string, version: number, signal: AbortSignal) =>
      request<SmsSettings>(settings, provider(name), { method: "DELETE", signal, cache: "no-store" },
        new URLSearchParams({ version: String(version) })),
    test: (name: string, input: SmsTest, signal: AbortSignal) =>
      request<{ status: "valid" | "accepted" }>(settings, provider(name) + "/test", {
        method: "POST", headers, body: JSON.stringify(input), signal, cache: "no-store",
      }),
    logs: (page: number, signal: AbortSignal) =>
      request<SmsLogs>(settings, base + "/logs", { signal, cache: "no-store" },
        new URLSearchParams({ page: String(page) })),
  };
}

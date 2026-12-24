import { request } from "./api";
import type { AppSettings } from "./types";

export type SmtpConfiguration = {
  enabled: boolean;
  host: string;
  port: number;
  security: "starttls" | "tls";
  senderEmail: string;
  senderName: string;
  username: string;
};

export type SmtpSettings = SmtpConfiguration & {
  version: number;
  source: "company" | "server" | "none";
  configured: boolean;
  hasPassword: boolean;
  canStorePassword: boolean;
  serverDefaultAvailable: boolean;
  testRecipient: string | null;
};

export type SmtpUpdate = SmtpConfiguration & {
  version: number;
  password?: string;
  clearPassword?: boolean;
};

const path = (settings: AppSettings) =>
  `/api/companies/${encodeURIComponent(settings.companyId)}/smtp-settings`;
const json = { "Content-Type": "application/json" };

export const getSmtpSettings = (settings: AppSettings, signal: AbortSignal) =>
  request<SmtpSettings>(settings, path(settings), { signal, cache: "no-store" });

export const saveSmtpSettings = (settings: AppSettings, update: SmtpUpdate, signal: AbortSignal) =>
  request<SmtpSettings>(settings, path(settings), {
    method: "PUT", signal, headers: json, body: JSON.stringify(update), cache: "no-store",
  });

export const testSmtpSettings = (settings: AppSettings, version: number, sendEmail: boolean, signal: AbortSignal) =>
  request<{ ok: boolean }>(settings, path(settings) + "/test", {
    method: "POST", signal, headers: json, body: JSON.stringify({ version, sendEmail }), cache: "no-store",
  });

export const removeSmtpSettings = (settings: AppSettings, version: number, signal: AbortSignal) =>
  request<SmtpSettings>(settings, path(settings), { method: "DELETE", signal, cache: "no-store" },
    new URLSearchParams({version: String(version)}));

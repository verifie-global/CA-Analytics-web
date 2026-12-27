import { request } from "./api";
import type { AppSettings } from "./types";
import type { Channel } from "./surveyCampaignApi";

export type Source = {
  id: string; version: number; surveyVersion: number; name: string; provider: string;
  kind: "folder" | "s3" | "partner"; channel: Channel;
  folder: string; format: "contacts" | "satisfai";
  expiresInDays: number; reminderAfterDays: number | null; intervalMinutes: number; enabled: boolean;
};
export type Feed = Source & { hasKey: boolean; lastCheckedAt: string | null; lastResult: string | null };
export type Sources = {
  smsProviders: string[]; pushProviders: string[]; providerLabels: Record<string, string>; mailReady: boolean;
  folderReady: boolean; s3Ready: boolean; items: Feed[];
  history: { sourceId: string; at: string; status: string; count: number; code?: string; campaignId?: string }[];
};
export type ScanResult = { created: number; rejected: number; skipped: number };
export function newSource(surveyVersion: number): Source {
  return { id: crypto.randomUUID(), version: 0, surveyVersion, name: "", provider: "", kind: "folder", channel: "email",
    folder: "", format: "contacts", expiresInDays: 7, reminderAfterDays: null, intervalMinutes: 15, enabled: false };
}

export function sourceApi(settings: AppSettings, surveyId: string, signal: AbortSignal) {
  const base = "/api/companies/" + encodeURIComponent(settings.companyId) + "/surveys/" +
    encodeURIComponent(surveyId) + "/campaigns/sources";
  const init = { signal, cache: "no-store" } as const;
  function send<T>(source: Source, action: string, fields?: object) {
    return request<T>(settings, base + "/" + encodeURIComponent(source.id) + action, {
      ...init, method: fields ? "PUT" : "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fields ?? { version: source.version }),
    });
  }
  return {
    list: () => request<Sources>(settings, base, init),
    save: (source: Source, surveyVersion: number) => {
      const { name, kind, channel, version, expiresInDays, reminderAfterDays, enabled } = source;
      return send<Feed>(source, "", {
        name: name.trim(), kind, channel, version, surveyVersion, expiresInDays, reminderAfterDays, enabled,
        provider: channel === "email" ? "" : source.provider,
        folder: kind === "partner" ? "" : source.folder,
        format: kind === "partner" ? "contacts" : source.format,
        intervalMinutes: kind === "partner" ? 0 : source.intervalMinutes,
      });
    },
    scan: (source: Source) => send<ScanResult>(source, "/scan"),
    rotate: (source: Source) => send<{ key: string }>(source, "/rotate"),
    revoke: (source: Source) => send<object>(source, "/revoke"),
  };
}

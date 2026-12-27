import { request } from "./api";
import type { AppSettings } from "./types";
import type { ScanResult, Sources } from "./surveyImportApi";

export type Method = 1 | 2 | 3;
export type Route = {
  service: string; method: Method; surveyId: string; surveyVersion: number; provider: string;
};
export type Integration = {
  id: string; version: number; name: string; kind: "partner" | "folder" | "s3";
  folder: string; intervalMinutes: number; quarantineDays: number; expiresInDays: number;
  enabled: boolean; routes: Route[]; useServiceCodes?: boolean;
};
export type NpsFeed = Integration & {
  hasKey: boolean; lastCheckedAt: string | null; lastResult: string | null;
};
type Entry = {
  sourceId: string; at: string; status: "created" | "rejected" | "duplicate" | "quarantined" | "skipped"; code: string;
  service?: string | null; branchIndex?: string | null; employeeEmail?: string | null; method?: Method | null;
  transactionID?: string | null; trackingID?: string | null; serviceDate?: string | null;
  transactionAmount?: string | null; surveyId?: string | null; campaignId?: string | null;
};
export type NpsData = Omit<Sources, "items" | "history"> & {
  serviceCodeCount?: number;
  items: NpsFeed[]; surveys: { id: string; name: string; version: number; ready: boolean }[]; history: Entry[];
};
export type Credentials = { key: string; secret: string };

export const routeChannels = { 1: "sms", 2: "push", 3: "email" } as const;
export const newRoute = (): Route => ({ service: "", method: 1, surveyId: "", surveyVersion: 0, provider: "" });
export function integrationMode(kind: Integration["kind"]) {
  const shared = kind !== "partner";
  return { kind, enabled: false, folder: "", intervalMinutes: shared ? 15 : 0,
    useServiceCodes: shared, routes: shared ? [] : [newRoute()] };
}

export function newIntegration(kind: Integration["kind"] = "partner"): Integration {
  return { id: crypto.randomUUID(), version: 0, name: "", quarantineDays: 0, expiresInDays: 7, ...integrationMode(kind) };
}

export function validImportFolder(value: string) {
  return value === "" || value.length <= 240 && value.split("/").every(segment =>
    /^[A-Za-z0-9_ .-]+$/.test(segment) && segment.trim() === segment && !segment.endsWith(".") &&
    !/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(segment.split(".")[0].trimEnd()));
}

export function npsApi(settings: AppSettings, signal: AbortSignal) {
  const base = "/api/companies/" + encodeURIComponent(settings.companyId) + "/surveys/nps-integrations";
  const init = { signal, cache: "no-store" } as const;
  function send<T>(feed: Integration, action: string, fields?: object) {
    return request<T>(settings, base + "/" + encodeURIComponent(feed.id) + action, {
      ...init, method: fields ? "PUT" : "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fields ?? { version: feed.version }),
    });
  }
  return {
    list: () => request<NpsData>(settings, base, init),
    save: (feed: Integration) => {
      const { version, name, kind, enabled, intervalMinutes, folder, quarantineDays, expiresInDays, routes } = feed;
      return send<NpsFeed>(feed, "", {
        version, name: name.trim(), kind, enabled, quarantineDays, expiresInDays,
        intervalMinutes: kind === "partner" ? 0 : intervalMinutes, folder: kind === "partner" ? "" : folder,
        ...(feed.useServiceCodes && { useServiceCodes: true }),
        routes: routes.map(({ service, method, surveyId, surveyVersion, provider }) =>
          ({ service: service.trim(), method, surveyId, surveyVersion, provider: method === 3 ? "" : provider })),
      });
    },
    scan: (feed: Integration) => send<ScanResult>(feed, "/scan"),
    rotate: (feed: Integration) => send<Credentials>(feed, "/rotate"),
    revoke: (feed: Integration) => send<object>(feed, "/revoke"),
  };
}

import { request } from "./api";
import type { AppSettings } from "./types";

export const statuses = ["processing", "completed", "partial", "failed", "skipped"] as const;
type Status = typeof statuses[number];
type Kind = "folder" | "s3";

export type ScanSource = {
  id: string; name: string; kind: Kind; routed: boolean; surveyId: string | null;
  enabled: boolean; intervalMinutes: number; nextRun: string | null;
  lastCheckedAt: string | null; lastResult: string | null;
};

export type ImportRun = {
  id: string; revision: number; sourceId: string; sourceName: string; kind: Kind;
  routed: boolean; format: "nps" | "contacts" | "satisfai"; surveyId: string | null;
  surveyName: string | null; fileName: string; historical: boolean; status: Status; code: string | null;
  total: number; processed: number; accepted: number; rejected: number; skipped: number;
  sent: number; failed: number; pending: number;
  startedAt: string; finishedAt: string | null; updatedAt: string;
  retryable: boolean; retryCount: number; retriedAt: string | null;
};

export type ImportRecord = {
  row: number | null; status: string; code: string | null; service: string | null; channel: string | null;
  surveyName: string | null; campaignId: string | null; delivery: string | null; failureCode: string | null;
  transactionId: string | null; retryable: boolean;
};
export type RunList = {
  items: ImportRun[]; total: number; summary: Record<"total" | Status, number>;
  sources: ScanSource[]; surveys: { id: string; name: string }[]; alerts: ImportRun[];
};
export type RunDetails = { run: ImportRun; items: ImportRecord[]; total: number };
export type Filters = Partial<Record<"q" | "sourceId" | "surveyId" | "kind" | "from" | "to", string>>;
export type Search = { filters: Filters; status: Status | ""; page: number; size: number };

function params({ filters, status, page, size }: Search) {
  const query = new URLSearchParams({ page: String(page), size: String(size) });
  for (const [key, value] of Object.entries({ ...filters, status })) {
    if (value?.trim()) query.set(key, value.trim());
  }
  return query;
}

export function monitorApi(settings: AppSettings) {
  const base = "/api/companies/" + encodeURIComponent(settings.companyId) + "/surveys/import-monitor";
  const get = <T>(suffix: string, query: URLSearchParams, signal: AbortSignal) =>
    request<T>(settings, base + suffix, { signal, cache: "no-store" }, query);
  return {
    list: (search: Search, signal: AbortSignal) => get<RunList>("", params(search), signal),
    details: (id: string, page: number, issues: boolean, signal: AbortSignal) => {
      const query = new URLSearchParams({ page: String(page), size: "25" });
      if (issues) query.set("issuesOnly", "true");
      return get<RunDetails>("/" + encodeURIComponent(id), query, signal);
    },
    export: (search: Search, signal: AbortSignal) =>
      get<Pick<RunList, "items" | "total">>("/export", params({ ...search, page: 1 }), signal),
    retry: (run: ImportRun, row: number | null, signal: AbortSignal) =>
      request<{ code: string }>(settings, base + "/" + encodeURIComponent(run.id) + "/retry", {
        method: "POST", signal, cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmed: true, revision: run.revision, row }),
      }),
  };
}

function cell(value: ImportRun[keyof ImportRun]) {
  const clean = String(value ?? "").replace(/[\r\n\t]/g, " ");
  const safe = /^[\s\u0000-\u001f\u200B-\u200F]*[=+@\-＝＋＠－]/u.test(clean) ? "'" + clean : clean;
  return '"' + safe.replaceAll('"', '""') + '"';
}

// File summaries only. Never include customer fields, source paths or transaction payloads.
export function importsCsv(items: ImportRun[]) {
  const columns: (keyof ImportRun)[] = [
    "id", "fileName", "sourceName", "kind", "format", "surveyName", "status", "code",
    "startedAt", "finishedAt", "updatedAt", "total", "processed", "accepted", "rejected",
    "skipped", "sent", "failed", "pending", "retryCount", "retriedAt",
  ];
  return "\uFEFF" + [columns.join(","), ...items.map(item =>
    columns.map(key => cell(item[key])).join(","))].join("\r\n") + "\r\n";
}

export function downloadImports(items: ImportRun[]) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob([importsCsv(items)], { type: "text/csv;charset=utf-8" }));
  link.href = url;
  link.download = "survey-imports.csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

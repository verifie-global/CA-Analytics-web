import type { AppSettings } from "./types";
import { request } from "./api";

export const severities = ["critical", "high", "medium", "low"] as const;
export type Severity = typeof severities[number];
export type AlertDetection = "keywords" | "verify" | "semantic";
export type AlertStatus = "open" | "acknowledged" | "resolved" | "falsePositive";
export type AlertFilters = {
  page?: number; size?: number; severity?: string; status?: string; ruleId?: number;
  conversationId?: string; mine?: boolean; q?: string; id?: number;
};
export type AlertItem = {
  detection?: AlertDetection; confidence?: number | null;
  id: number; version: number; ruleId: number; name: string; severity: Severity;
  status: AlertStatus; actionText: string; assignedToId: number | null;
  conversationId: string; agent: string | null; term: string; speaker: string;
  count: number; startSeconds: number | null; excerpt: string | null;
  createdAt: string; dueAt: string; escalatedAt: string | null;
  acknowledgedAt: string | null; resolvedAt: string | null; unread: boolean;
};
export type AlertUser = { id: number; name: string };
export type AlertPage = {
  items: AlertItem[]; total: number; users: AlertUser[];
  stats: {
    open: number; critical: number; overdue: number; resolved: number;
    falsePositive: number; unread: number; averageAckMinutes: number | null;
  };
};
export type AlertAction = {
  version: number; action: "assign" | "acknowledge" | "resolve" | "falsePositive" | "read";
  assignedToId?: number | null; note?: string;
};
export type AlertRule = {
  detection?: AlertDetection; intent?: string; minConfidence?: number;
  id: number; version: number; name: string; enabled: boolean; severity: Severity;
  actionText: string; terms: string[]; exclude: string[]; logic: "any" | "all" | "absent";
  match: "contains" | "phrase" | "fuzzy"; minCount: number; speaker: "any" | "customer" | "agent";
  language: string; department: string; agent: string; channel: string; sentiment: string;
  maxQa: number | null; maxSatisfaction: number | null; startTime: string; endTime: string;
  timeZone: string; slaMinutes: number; assigneeId: number | null; escalateToId: number | null;
  recipientIds: number[]; email: boolean; destinationIds: number[];
};
export type AlertDirectory = {
  rules: AlertRule[]; destinations: {id: number; name: string; platform: string}[]; emailConfigured: boolean;
};
export type AlertSimulation = {
  scanned: number; matched: number; skipped: number; unavailable: number;
  hits: {
    conversationId: string; createdAt: string; term: string; speaker: string;
    startSeconds: number | null; excerpt: string | null; confidence: number | null;
  }[];
};
export type AlertEvent = {
  id: number; createdAt: string; alertId: number | null; name: string;
  action: string; actor: string; note: string | null;
};

const root = (settings: AppSettings) =>
  `/api/companies/${encodeURIComponent(settings.companyId)}/alerts`;

export function fetchAlerts(settings: AppSettings, filters: AlertFilters = {}, signal?: AbortSignal) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value != null && value !== "" && value !== false) query.set(key, String(value));
  }
  return request<AlertPage>(settings, root(settings), { signal, cache: "no-store" }, query);
}

export function fetchAlertRules(settings: AppSettings, signal?: AbortSignal) {
  return request<AlertDirectory>(settings, root(settings) + "/rules", { signal, cache: "no-store" });
}

export function fetchAlertHistory(settings: AppSettings, signal?: AbortSignal, alertId?: number) {
  return request<{items: AlertEvent[]}>(settings, root(settings) + "/history", { signal, cache: "no-store" },
    alertId ? new URLSearchParams({alertId: String(alertId)}) : undefined);
}

const jsonPost = (body: AlertRule | AlertAction | {rule: AlertRule; limit: number}): RequestInit => ({
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

export function saveAlertRule(settings: AppSettings, rule: AlertRule) {
  return request<AlertRule>(settings, root(settings) + "/rules", jsonPost(rule));
}

export function simulateAlertRule(settings: AppSettings, rule: AlertRule, limit: number, signal: AbortSignal) {
  return request<AlertSimulation>(settings, root(settings) + "/simulate",
    { ...jsonPost({rule, limit}), signal, cache: "no-store" });
}

export function updateAlert(settings: AppSettings, id: number, changes: AlertAction) {
  return request<{ok: true}>(settings, root(settings) + "/" + id + "/actions", jsonPost(changes));
}

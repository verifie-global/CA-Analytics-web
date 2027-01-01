import type { AppSettings } from "./types";

export type Permissions = Record<string, "read" | "write">;

export const isCompanyAdmin = (session: AppSettings) =>
  !session.apiToken && session.userId != null && session.userRole?.toLowerCase() === "admin";

// Service tokens have no personal profile. Their UI is limited to integration features.
const partner: Permissions = {
  calls: "write", audio: "read", exports: "read", reports: "read", ask: "write",
  "calls.details": "write", "calls.upload": "write", "exports.calls": "read", "exports.qa": "read",
  "qaReviews.corrections": "read", "qaReviews.recalculation": "read",
  qaReviews: "read", transcription: "write", demoCalls: "write",
};

export function permits(session: AppSettings, component: string, action: "read" | "write" = "read",
  modules?:import("./AddOns").AddOnAccess | null) {
  modules ??= session.addOnAccess;
  if (modules) {
    if(component==="alerts.churn" && !modules.churn)return false;
    const root=component.split(".")[0];
    if ((root==="qaProfile" || root==="qaReviews" || component==="exports.qa" || component==="processingSettings.qaEvaluation") && !modules.autoQa) return false;
    if ((root==="knowledgeBase" || root==="knowledgeChecks") && !modules.knowledgeChecks) return false;
    if ((root==="alerts" || root==="workflows") && !modules[root]) return false;
  }
  if (!session.accessToken) return false;
  if (isSettingsPermission(component)) {
    if (session.apiToken || session.userId == null || String(session.companyId) !== "1") return false;
  } else if (isCompanyAdmin(session)) return true;
  const grants = session.apiToken ? partner : session.permissions;
  const grant = grants?.[component];
  return grant === "write" || (grant === "read" && action === "read");
}

export const isSettingsPermission = (key: string) =>
  /^(processingSettings|smtpSettings|smsSettings)(\.|$)/.test(key);

export function canOpenSettings(session: AppSettings) {
  // The root can be implied by one child or overridden by all of them.
  return ["smtpSettings", "smsSettings", "processingSettings.stt", "processingSettings.diarization",
    "processingSettings.redaction", "processingSettings.asrCorrection", "processingSettings.qaEvaluation",
    "processingSettings.analysis", "processingSettings.presentations"].some(key => permits(session, key));
}

export function parsePermissions(value: unknown): Permissions {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const grants: Permissions = {};
  for (const [key, access] of Object.entries(value)) {
    if (access === "read" || access === "write") grants[key] = access;
  }
  return grants;
}

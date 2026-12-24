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

export function permits(session: AppSettings, component: string, action: "read" | "write" = "read") {
  if (!session.accessToken) return false;
  if (isCompanyAdmin(session)) return true;
  const grants = session.apiToken ? partner : session.permissions;
  const grant = grants?.[component];
  return grant === "write" || (grant === "read" && action === "read");
}

export function parsePermissions(value: unknown): Permissions {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const grants: Permissions = {};
  for (const [key, access] of Object.entries(value)) {
    if (access === "read" || access === "write") grants[key] = access;
  }
  return grants;
}

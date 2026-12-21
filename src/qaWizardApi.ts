import { request } from "./api";
import type { AppSettings } from "./types";
import { payload, type WizardDraft, type WizardSnapshot } from "./qaWizardProfile";

export type WizardCompany = { id: number; name: string };
export type WizardGenerator = { provider: string; model: string; available: boolean };

const path = (id: number) => {
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid company ID.");
  return `/api/companies/${id}/qa-profile/wizard`;
};

// Only the request path uses the selected company. The bearer session always stays with its owner.
const options = { cache: "no-store", redirect: "error", credentials: "omit" } as const;
const json = (body: unknown) => ({
  ...options, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

export const getWizardCompanies = (settings: AppSettings, signal?: AbortSignal) =>
  request<WizardCompany[]>(settings, path(Number(settings.companyId)) + "/companies", { ...options, signal });

async function readProfile(settings: AppSettings, id: number, init: RequestInit) {
  const profile = await request<WizardSnapshot>(settings, path(id), init);
  if (profile.companyId !== id) throw new Error("The profile belongs to a different company.");
  return profile;
}

export const getWizardProfile = (settings: AppSettings, id: number, signal?: AbortSignal) =>
  readProfile(settings, id, { ...options, signal });

export const getWizardGenerator = (settings: AppSettings, id: number) =>
  request<WizardGenerator>(settings, path(id) + "/generator", options);

export function extractWizardScript(settings: AppSettings, id: number, file: File, signal?: AbortSignal) {
  const body = new FormData();
  body.append("file", file);
  return request<{ text: string }>(settings, path(id) + "/extract", { ...options, method: "POST", body, signal });
}

export const generateWizardDraft = (settings: AppSettings, id: number, input: {
  scripts: string[]; language: string; profileName?: string; instructions?: string;
  expectedProvider: string; expectedModel: string;
}) => request<unknown>(settings, path(id) + "/generate", { ...json(input), method: "POST" });

export function saveWizardProfile(settings: AppSettings, snapshot: WizardSnapshot, draft: WizardDraft, enabled: boolean) {
  return readProfile(settings, snapshot.companyId, {
    ...json({ ...payload(draft, enabled), expectedUpdatedAt: snapshot.updatedAt ?? null }),
    method: "PUT",
  });
}

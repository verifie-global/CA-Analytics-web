import { request } from "./api";
import type { AppSettings } from "./types";

export type GroupAccess = "none" | "read" | "write";

export type GroupDraft = {
  name: string;
  userIds: number[];
  permissions: Record<string, GroupAccess>;
};

export type AccessGroup = GroupDraft & { id: string; version: number; memberCount?: number; hasSettings?: boolean };
export type GroupDirectory = {
  users: { id: number; email: string; fullName: string | null; isActive: boolean }[];
  components: string[];
  canDelegateSettings?: boolean;
  parents?: Record<string, string>;
  readOnlyComponents?: string[];
  groups: AccessGroup[];
};

const root = (settings: AppSettings) =>
  `/api/companies/${encodeURIComponent(settings.companyId)}/access-groups`;

export async function getGroups(settings: AppSettings, signal: AbortSignal) {
  const data = await request<GroupDirectory>(settings, root(settings), { signal, cache: "no-store" });
  if (!Array.isArray(data?.components) || !Array.isArray(data.groups) || !Array.isArray(data.users))
    throw new Error("Invalid group directory");
  return data;
}

export function saveGroup(settings: AppSettings, draft: GroupDraft, group?: AccessGroup) {
  const path = group ? `${root(settings)}/${encodeURIComponent(group.id)}` : root(settings);
  return request<AccessGroup>(settings, path, {
    method: group ? "PUT" : "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: draft.name.trim(), permissions: draft.permissions, userIds: draft.userIds,
      version: group?.version,
    }),
  });
}

export function deleteGroup(settings: AppSettings, group: AccessGroup) {
  return request<void>(settings, `${root(settings)}/${encodeURIComponent(group.id)}`,
    { method: "DELETE" }, new URLSearchParams({ version: String(group.version) }));
}

import { useCallback, useEffect, useRef, useState } from "react";
import type { AppSettings } from "./types";
import { permits } from "./permissions";
import { clearDatasetWorkspace, createDatasetWorkspace, type DatasetWorkspace } from "./datasetStudioTypes";

type Access = {
  scope: string;
  status: "allowed" | "denied";
  workspace: DatasetWorkspace;
};

// App resolves /auth/me before setting authenticated. Key all drafts and audio by that identity.
export function useDatasetStudioAccess(settings: AppSettings, authenticated: boolean) {
  const allowed = authenticated && permits(settings, "annotations") &&
    permits(settings, "audio") && permits(settings, "calls");
  const scope = JSON.stringify([settings.baseUrl, settings.accessToken, settings.companyId, settings.userId, allowed]);
  const [access, setAccess] = useState<Access | null>(null);
  const current = useRef<Access | null>(null);

  useEffect(() => {
    if (!authenticated) return;
    const next: Access = { scope, status: allowed ? "allowed" : "denied", workspace: createDatasetWorkspace() };
    current.current = next;
    setAccess(next);
    return () => {
      clearDatasetWorkspace(next.workspace);
      if (current.current?.workspace === next.workspace) current.current = null;
    };
  }, [authenticated, allowed, scope]);

  const revoke = useCallback(() => {
    const active = current.current;
    if (!active || active.scope !== scope) return;
    clearDatasetWorkspace(active.workspace);
    const denied: Access = { ...active, status: "denied" };
    current.current = denied;
    setAccess(denied);
  }, [scope]);

  const matches = authenticated && access?.scope === scope;
  return {
    status: matches ? access.status : "loading" as const,
    workspace: matches ? access.workspace : null,
    revoke,
  };
}

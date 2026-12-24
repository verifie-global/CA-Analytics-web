// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useDatasetStudioAccess } from "./useDatasetStudioAccess";
import type { AppSettings } from "./types";
import type { AnnotationDraft } from "./datasetStudioTypes";

const settings: AppSettings = { baseUrl: "https://api.example.test", accessToken: "account-a", apiToken: "", companyId: "42", userId: 7, permissions: { annotations: "read", calls: "read", audio: "read" } };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Dataset Studio identity and cache lifetime", () => {
  it.each(["annotations", "audio", "calls"])("requires the %s permission", key => {
    const permissions = { ...settings.permissions };
    delete permissions[key];
    const { result } = renderHook(() => useDatasetStudioAccess({ ...settings, permissions }, true));
    expect(result.current.status).toBe("denied");
  });

  it.each(["accessToken", "userId", "companyId"] as const)("clears old drafts and cancels pending work when %s changes", async (field) => {
    const { result, rerender } = renderHook(({ context }) => useDatasetStudioAccess(context, true), { initialProps: { context: settings } });
    await waitFor(() => expect(result.current.status).toBe("allowed"));
    const previous = result.current.workspace!;
    previous.sessionId = "old-session";
    previous.drafts.set("clip", { text: "Private old-account transcript" } as AnnotationDraft);
    rerender({ context: { ...settings, [field]: field === "userId" ? 8 : "account-b" } });
    expect(previous.revoked).toBe(true);
    expect(previous.controller.signal.aborted).toBe(true);
    expect(previous.sessionId).toBe("");
    expect(previous.drafts.size).toBe(0);
    await waitFor(() => expect(result.current.status).toBe("allowed"));
    expect(result.current.workspace).not.toBe(previous);
    expect(result.current.workspace!.drafts.size).toBe(0);
  });

  it("revokes the workspace when permission changes in the same account", () => {
    const { result, rerender } = renderHook(({ context }) => useDatasetStudioAccess(context, true), { initialProps: { context: settings } });
    const previous = result.current.workspace!;
    rerender({ context: { ...settings, permissions: {} } });
    expect(result.current.status).toBe("denied");
    expect(previous.revoked).toBe(true);
    expect(previous.controller.signal.aborted).toBe(true);
  });
});

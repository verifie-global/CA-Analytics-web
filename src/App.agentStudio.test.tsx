// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App, { getRouteFromPath } from "./App";
import { I18nProvider, LOCALE_STORAGE_KEY } from "./i18n";

function mount(role: string, path = "/") {
  window.history.replaceState({}, "", path);
  const identity = { companyId: 42, companyName: "Example", userId: 17, userRole: role, preferredLocale: "en" };
  localStorage.setItem(LOCALE_STORAGE_KEY, "en");
  localStorage.setItem("ca-analytics-settings", JSON.stringify({
    ...identity, companyId: "42", baseUrl: "https://api.example.test", apiToken: "", accessToken: "test-user",
  }));
  const api = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname;
    if (path === "/api/auth/me") return Response.json(identity);
    if (path.endsWith("/dashboard/layouts")) return Response.json({ version: 0, selected: "", boards: [] });
    if (path.endsWith("/dashboard")) return Response.json({ asOf: new Date().toISOString(), days: [], unresolved: [], agents: [], departments: [], languages: [] });
    if (path.endsWith("/users")) return Response.json({}, { status: role === "Admin" ? 200 : 403 });
    if (path.endsWith("/stt-settings")) return Response.json({ companyId: 42, provider: "custom", defaultLanguage: "auto" });
    if (path.endsWith("/agent-studio/companies")) return Response.json([{ id: 42, name: "Example" }]);
    if (path.endsWith("/agent-studio/agents")) return Response.json([]);
    if (path.endsWith("/calls/filter-options")) return Response.json({ agents: [], customers: [] });
    return Response.json({ items: [], total: 0 });
  });
  vi.stubGlobal("fetch", api);
  render(<I18nProvider><App /></I18nProvider>);
  return api;
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({}, "", "/");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Agent Studio in CallAnalytics", () => {
  it("keeps existing routes intact and protects unsaved drafts on in-app navigation", async () => {
    expect(getRouteFromPath("/settings/workflow-automations")).toBe("workflow-automations");
    expect(getRouteFromPath("/agent-studio/")).toBe("agent-studio");
    const api = mount("Admin");
    const nav = within(await screen.findByRole("navigation"));
    fireEvent.click(await nav.findByRole("button", { name: "Agent Studio" }));
    fireEvent.click(await screen.findByRole("button", { name: "Create first agent" }, { timeout: 10000 }));
    fireEvent.change(screen.getByLabelText("Agent name"), { target: { value: "Local draft" } });
    const discardDialog = () => within(screen.getByRole("dialog", { name: "Discard changes" }));
    fireEvent.click(screen.getByRole("button", { name: "Log out" }));
    fireEvent.click(discardDialog().getByRole("button", { name: "Cancel" }));
    expect(screen.getByDisplayValue("Local draft")).toBeTruthy();
    fireEvent.click(nav.getByRole("button", { name: "Dashboard" }));
    fireEvent.click(discardDialog().getByRole("button", { name: "Cancel" }));
    expect(window.location.pathname).toBe("/agent-studio");
    expect(screen.getByDisplayValue("Local draft")).toBeTruthy();
    fireEvent.click(nav.getByRole("button", { name: "Dashboard" }));
    fireEvent.click(discardDialog().getByRole("button", { name: "Discard changes" }));
    await waitFor(() => expect(window.location.pathname).toBe("/dashboard"));
    expect(await screen.findByRole("heading",{name:"Dashboard"})).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.mock.calls.some(([url]) => String(url).endsWith("/api/companies/42/agent-studio/agents"))).toBe(true);
  }, 20000);

  it("denies a non-admin direct entry without retrieving agent drafts", async () => {
    const api = mount("User", "/agent-studio");
    expect(await screen.findByRole("heading", { name: "Permission denied" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Agent Studio" })).toBeNull();
    expect(api.mock.calls.some(([url]) => String(url).includes("/agent-studio/"))).toBe(false);
  });
});

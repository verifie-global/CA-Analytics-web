// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App, { getRouteFromPath } from "./App";
import { I18nProvider } from "./i18n";

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const connectorCatalog = [{
  provider: "chat2desk",
  displayName: "Chat2Desk",
  documentationUrl: "https://docs.example.test/chat2desk",
  messageEvents: ["inbox"],
  conversationEvents: ["close_dialog"],
  supportsHistoryApi: true,
  historyValidationNote: "Manual history check.",
  securityValidationNote: "Manual security check.",
}];

const mockAppApi = (role: "Admin" | "User", permissions: Record<string, string>) => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/api/auth/me")) return json({ companyId: 42, userId: 7, userRole: role, permissions });
    if (url.endsWith("/api/localization/options")) {
      return json({
        defaultLocale: "en",
        supportedLocales: [
          { code: "en", englishName: "English", nativeName: "English", textDirection: "ltr" },
        ],
      });
    }
    if (url.endsWith("/api/v1/admin/connectors/catalog") || url.endsWith("/api/v1/admin/connectors/")) {
      return json([]);
    }
    if (url.endsWith("/api/v1/admin/text-connectors/poc/catalog")) {
      return json({ items: connectorCatalog });
    }
    if (url.endsWith("/api/v1/admin/text-connectors/accounts")) {
      return json({ items: [] });
    }
    if (url.endsWith("/api/companies/42/users")) {
      return role === "Admin" ? json({ items: [] }) : json({ message: "Forbidden" }, 403);
    }
    if (url.includes("/calls/filter-options")) return json({ agents: [], customers: [] });
    if (url.includes("/qa-scoring-settings")) return json({});
    if (url.includes("/calls")) return json({ items: [], page: 1, pageSize: 10, total: 0 });
    return json({});
  }));
};

const saveSession = (role: "Admin" | "User") => {
  localStorage.setItem("ca-analytics-settings", JSON.stringify({
    baseUrl: "https://api.example.test",
    companyId: "42",
    apiToken: "",
    accessToken: "jwt-token",
    userRole: role,
    preferredLocale: "en",
  }));
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({}, "", "/");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mount(path: string, role: "Admin" | "User", permissions: Record<string, string> = {}) {
  saveSession(role);
  mockAppApi(role, permissions);
  window.history.replaceState({}, "", path);
  render(<I18nProvider><App /></I18nProvider>);
}

const connectorRequests = () => vi.mocked(fetch).mock.calls
  .map(([url]) => String(url))
  .filter(url => url.includes("/admin/connectors/") || url.includes("/admin/text-connectors/"));

describe("Connectors navigation and routing", () => {
  it("keeps one active menu entry, existing links and unsaved drafts across tab changes", async () => {
    mount("/admin/text-connectors/poc", "Admin");
    expect(getRouteFromPath(window.location.pathname)).toBe("text-connector-poc");
    await screen.findByRole("heading", { name: "No text connector accounts" });
    const nav = within(screen.getByRole("navigation"));
    const menu = nav.getByRole("button", { name: "Connectors" });
    expect(menu.classList.contains("nav-item-active")).toBe(true);
    expect(nav.queryByRole("button", { name: /^(text|voice) connectors$/i })).toBeNull();
    expect(screen.getByRole("heading", { name: "Connectors" })).toBeTruthy();
    expect(screen.getByRole("tablist", { name: "Connectors" })).toBeTruthy();
    const text = screen.getByRole("tab", { name: "Text", selected: true });
    const voice = screen.getByRole("tab", { name: "Voice", selected: false });
    expect(connectorRequests().some(url => url.includes("/admin/connectors/"))).toBe(false);

    fireEvent.click(menu);
    expect(window.location.pathname).toBe("/admin/text-connectors/poc");
    fireEvent.click(screen.getAllByRole("button", { name: "Create account" })[0]);
    fireEvent.change(screen.getByLabelText("Display name *"), { target: { value: "Support" } });
    fireEvent.keyDown(text, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(voice);
    expect(window.location.pathname).toBe("/admin/voice-connectors");
    await screen.findByRole("heading", { name: "No recording sources available" });
    expect(screen.getByRole("tabpanel", { name: "Voice" })).toBeTruthy();
    expect(screen.queryByRole("tabpanel", { name: "Text" })).toBeNull();
    expect(menu.classList.contains("nav-item-active")).toBe(true);
    fireEvent.click(text);
    expect(window.location.pathname).toBe("/admin/text-connectors");
    expect(screen.getByRole("textbox", { name: "Display name *" })).toHaveProperty("value", "Support");
    expect(connectorRequests().filter(url => url.endsWith("/accounts"))).toHaveLength(1);
  });

  it.each([
    ["voiceConnectors", "Voice", "/admin/voice-connectors", "/admin/text-connectors", "No recording sources available"],
    ["textConnectors", "Text", "/admin/text-connectors", "/admin/voice-connectors", "No text connector accounts"],
  ])("opens only the allowed channel for a %s reader", async (grant, label, path, denied, empty) => {
    mount(denied, "User", { [grant]: "read" });
    await screen.findByRole("heading", { name: "Permission denied" });
    expect(connectorRequests()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Connectors" }));
    expect(window.location.pathname).toBe(path);
    await screen.findByRole("heading", { name: empty });
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(screen.getByRole("tab", { name: label, selected: true })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Create account" })).toBeNull();
    expect(connectorRequests().every(url => url.includes(label === "Voice" ? "/admin/connectors/" : "/admin/text-connectors/"))).toBe(true);
  });

  it("opens Voice first for a user with both grants and handles browser history", async () => {
    mount("/calls", "User", { calls: "read", voiceConnectors: "read", textConnectors: "read" });
    fireEvent.click(await screen.findByRole("button", { name: "Connectors" }));
    expect(window.location.pathname).toBe("/admin/voice-connectors");
    await screen.findByRole("heading", { name: "No recording sources available" });
    window.history.replaceState({}, "", "/admin/text-connectors");
    fireEvent(window, new PopStateEvent("popstate"));
    await screen.findByRole("heading", { name: "No text connector accounts" });
    expect(screen.getByRole("tab", { name: "Text", selected: true })).toBeTruthy();
  });

  it.each(["/admin/voice-connectors", "/admin/text-connectors"])("denies %s without either grant", async path => {
    mount(path, "User");
    await screen.findByRole("heading", { name: "Permission denied" });
    expect(screen.queryByRole("button", { name: "Connectors" })).toBeNull();
    expect(screen.queryByRole("tablist", { name: "Connectors" })).toBeNull();
    expect(connectorRequests()).toHaveLength(0);
  });
});

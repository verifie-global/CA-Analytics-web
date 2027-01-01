// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App, { getRouteFromPath } from "./App";
import { I18nProvider, LOCALE_STORAGE_KEY } from "./i18n";

const route = "/admin/processing-settings";
const settingsEndpoint = "https://api.example.test/api/companies/1/processing-settings";
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { "Content-Type": "application/json" },
});

const stage = {
  url: null,
  model: null,
  engine: null,
  hasApiKey: false,
  apiKeyConfigured: false,
  apiKeyDisabled: false,
  defaultUrl: null,
  defaultModel: null,
  defaultEngine: null,
};

function mockApi(userRole: string, userId: string, adminProbeStatus: number, permissions = {}, companyId = 1) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/platform/access")) return json({ allowed: userId === "17", role: "Owner" });
    if (url.endsWith("/api/auth/me")) {
      return userId
        ? json({ companyId, companyName: "SatisfAI", userRole, userId: Number(userId), preferredLocale: "en", permissions })
        : json({ message: "Forbidden" }, 403);
    }
    if (url === settingsEndpoint || url.startsWith(`${settingsEndpoint}?`)) {
      return json({
        companyId,
        version: 3,
        sttProvider: "custom",
        stt: stage,
        diarization: stage,
        redaction: { ...stage, defaultEngine: "builtin" },
        asrCorrection: stage,
        qaEvaluation: stage,
        analysis: stage,
        presentations: { ...stage, inheritsAnalysis: true },
      });
    }
    if (url.endsWith("/stt-settings")) {
      return json({ companyId, provider: "custom", model: null, defaultLanguage: "auto", enableAudioEnhancement: true });
    }
    if (url.endsWith("/sms-providers")) return json({
      version: 0, deliveryEnabled: false, canStoreSecrets: true, defaultProvider: null,
      providers: [{ name: "Dexatel", configured: false, enabled: false, source: "none", fields: [], values: {}, storedSecrets: [] }],
    });
    if (url.includes("/sms-providers/logs")) return json({ page: 1, total: 0, items: [] });
    if (url.endsWith("/notification-apis")) return json({
      version: 0, profiles: [], smsEnabled: false, pushEnabled: false, canStoreSecrets: true,
      pushDeliveryEnabled: false, infobipConfigured: false,
    });
    if (url.endsWith("/users")) return json({ items: [] }, adminProbeStatus);
    if (url.endsWith("/localization/options")) {
      return json({
        defaultLocale: "en",
        supportedLocales: [{ code: "en", englishName: "English", nativeName: "English", textDirection: "ltr" }],
      });
    }
    if (url.includes("/calls/filter-options")) return json({ agents: [], customers: [] });
    if (url.includes("/calls?")) return json({ items: [], page: 1, pageSize: 10, total: 0 });
    return json({});
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function saveSession(userRole: string, apiToken: string, userId: string, companyId = "1", permissions = {}) {
  localStorage.setItem(LOCALE_STORAGE_KEY, "en");
  localStorage.setItem("ca-analytics-settings", JSON.stringify({
    baseUrl: "https://api.example.test",
    companyId,
    accessToken: "existing-session-jwt",
    apiToken,
    userRole,
    userId,
    permissions,
    preferredLocale: "en",
  }));
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({}, "", "/");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Processing settings navigation and access", () => {
  it("opens from the admin navigation and loads through the existing company session", async () => {
    saveSession("Admin", "", "17");
    const fetchMock = mockApi("Admin", "17", 200, {
      "processingSettings.analysis": "write", "processingSettings.presentations": "write", smsSettings: "write",
    });
    const user = userEvent.setup();

    render(<I18nProvider><App /></I18nProvider>);
    const nav = await screen.findByRole("navigation", undefined, { timeout: 5000 });
    const processing = await within(nav).findByRole("button", { name: /^Settings$/i }, { timeout: 5000 });
    await user.click(processing);
    expect(processing.classList.contains("nav-item-active")).toBe(true);
    expect(processing.getAttribute("aria-current")).toBe("page");
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);

    expect(window.location.pathname).toBe(route);
    expect(getRouteFromPath(route)).toBe("processing-settings");
    expect(await screen.findByRole("heading", { name: /^Processing settings$/i }, { timeout: 5000 })).toBeTruthy();
    await screen.findByRole("form", { name: "Presentation AI" });
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([request, init]) =>
        String(request).split("?")[0] === settingsEndpoint &&
        new Headers(init?.headers).get("Authorization") === "Bearer existing-session-jwt"
      )).toBe(true);
    }, { timeout: 5000 });
    expect(fetchMock.mock.calls.some(([request]) => String(request).includes("/api/auth/login"))).toBe(false);
    await user.click(screen.getByRole("button", { name: "SMS Providers" }));
    expect(window.location.hash).toBe("#sms");
    expect(await screen.findByText("SMS delivery is disabled")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Test SMS" }).hasAttribute("disabled")).toBe(true);
  }, 10000);

  it("falls back to the dashboard without a settings shortcut for a tenant admin", async () => {
    saveSession("Admin", "", "17", "42");
    const api = mockApi("Admin", "17", 200, {}, 42);
    window.history.replaceState({}, "", "/company-settings");
    render(<I18nProvider><App /></I18nProvider>);
    expect(getRouteFromPath("/company-settings")).toBe("dashboard");
    const nav = await screen.findByRole("navigation");
    expect(within(nav).getByRole("button", { name: /User Management/i })).toBeTruthy();
    expect(within(nav).queryByRole("button", { name: /Company Settings/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Settings$/i })).toBeNull();
    expect(api.mock.calls.some(([url]) => /\/(platform\/access|stt-settings|processing-settings)/.test(String(url)))).toBe(false);
  });

  it("opens only Presentation AI for staff with that delegated grant", async () => {
    saveSession("User", "", "18");
    const api = mockApi("User", "18", 403, { "processingSettings.presentations": "write" });
    window.history.replaceState({}, "", route);
    render(<I18nProvider><App /></I18nProvider>);
    const presentation = await screen.findByRole("form", { name: "Presentation AI" });
    expect((within(presentation).getByLabelText("Model ID") as HTMLInputElement).disabled).toBe(false);
    expect(screen.queryByRole("form", { name: "Satisfaction and call analysis" })).toBeNull();
    expect(api.mock.calls.some(([url]) => String(url).includes("/stt-settings"))).toBe(false);
  });

  it.each(["User","Admin"])("blocks old notification grants for %s without platform access", async role => {
    // Only current, explicitly delegated staff grants are returned by /auth/me.
    saveSession(role, "", "18", "1", { smsSettings: "write" });
    const api = mockApi(role, "18", 403, role === "Admin" ? { smsSettings: "write" } : {});
    window.history.replaceState({}, "", route + "#sms");
    render(<I18nProvider><App /></I18nProvider>);
    await screen.findByRole("heading", { name: /^Permission denied$/i });
    expect(api.mock.calls.some(([url]) => String(url).includes("/sms-providers"))).toBe(false);
  });

  it.each([
    { credential: "staff member", role: "User", apiToken: "", userId: "18", probeStatus: 403 },
    { credential: "company API token", role: "Admin", apiToken: "partner-token", userId: "", probeStatus: 200 },
  ])("denies the direct settings route for a $credential", async ({ role, apiToken, userId, probeStatus }) => {
    saveSession(role, apiToken, userId);
    const fetchMock = mockApi(role, userId, probeStatus);
    window.history.replaceState({}, "", route);

    render(<I18nProvider><App /></I18nProvider>);

    expect(await screen.findByRole("heading", { name: /^Permission denied$/i }, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Settings$/i })).toBeNull();
    expect(fetchMock.mock.calls.some(([request]) => String(request).split("?")[0] === settingsEndpoint)).toBe(false);
  });
});

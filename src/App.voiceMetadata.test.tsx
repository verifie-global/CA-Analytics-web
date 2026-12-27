// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { I18nProvider } from "./i18n";
import { voiceCallLabels, voiceDuration, voiceProviderName } from "./VoiceCallDetails";

const options = { timeout: 30000 };
const voiceMetadata = {
  provider: "asterisk", conversationId: "original-ref", recordingId: "recording-ref", agentId: "employee-ref",
  agentName: "Agent One", agentPhone: "2311", customerName: "Sample Customer", customerPhone: "234567891",
  customerId: "customer-ref", queueName: "Payments", department: "Support", legCount: 2, isInbound: false,
  startedAt: "2026-12-01T08:00:00Z", endedAt: "2026-12-01T08:02:07Z",
  durationSeconds: 127, waitSeconds: 0, talkSeconds: 94,
  legs: [
    { agentName: "Initial agent", queueName: "Intake", startedAt: "2026-12-01T08:00:00Z" },
    { agentName: "Agent One", agentPhone: "2311", queueName: "Payments", department: "Support" },
  ],
};
const item = {
  conversationId: "internal-key", conversationName: "Payment follow-up", status: "Completed",
  modality: "voice", source: "audio", createdUtc: "2026-12-02T10:00:00Z", durationSeconds: 95, voiceMetadata,
};

function mount(withDetails: boolean) {
  window.history.replaceState({}, "", "/calls");
  const permissions = { calls: "read", ...(withDetails && { "calls.details": "read" }) };
  localStorage.setItem("ca-analytics-settings", JSON.stringify({
    baseUrl: "https://api.example.test", companyId: "42", apiToken: "", accessToken: "test-session",
    userRole: "User", preferredLocale: "en",
  }));
  const requests: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const { pathname } = new URL(String(input));
    requests.push(pathname);
    if (pathname === "/api/auth/me") return Response.json({ companyId: 42, userId: 7, userRole: "User", permissions });
    if (pathname === "/api/localization/options") return Response.json({
      defaultLocale: "en",
      supportedLocales: [{ code: "en", englishName: "English", nativeName: "English", textDirection: "ltr" }],
    });
    if (pathname.endsWith("/calls/filter-options")) return Response.json({ agents: [], customers: [] });
    if (pathname.endsWith("/calls/internal-key")) return Response.json({ ...item, analysis: {}, segments: [] });
    if (pathname === "/api/companies/42/calls") return Response.json({ items: [item], page: 1, pageSize: 10, total: 1 });
    return Response.json({});
  }));
  render(<I18nProvider><App /></I18nProvider>);
  return requests;
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({}, "", "/");
  vi.unstubAllGlobals();
});

describe("synchronized call display", () => {
  it("renders names and timing in the existing grid without revealing identifiers, numbers or transfer details", async () => {
    const requests = mount(false);
    const name = await screen.findByText("Payment follow-up", {}, options);
    const row = name.closest<HTMLElement>('[role="row"]')!;
    const grid = within(row);
    expect(grid.getByText("Asterisk / FreePBX")).toBeTruthy();
    expect(grid.getByText("Agent One")).toBeTruthy();
    expect(grid.getByText("Customer · Sample Customer")).toBeTruthy();
    expect(grid.getByText("Payments · Support")).toBeTruthy();
    expect(grid.getByText("Call legs · 2")).toBeTruthy();
    expect(grid.getByText("Call · 02:07")).toBeTruthy();
    expect(row.textContent).not.toMatch(/2311|234567891|original-ref|recording-ref|customer-ref|employee-ref|Initial agent/);
    fireEvent.click(row);
    expect(requests).not.toContain("/api/companies/42/calls/internal-key");
    expect(screen.queryByText("Provider call details")).toBeNull();
  });

  it("loads authorized details by internal ID, shows separate durations and preserves the transfer sequence", async () => {
    const requests = mount(true);
    const name = await screen.findByText("Payment follow-up", {}, options);
    fireEvent.click(name.closest<HTMLElement>('[role="row"]')!);
    const facts = await screen.findByRole("region", { name: "Provider call details" }, options);
    expect(requests).toContain("/api/companies/42/calls/internal-key");
    expect(requests.some(url => url.includes("original-ref"))).toBe(false);
    const detail = within(facts);
    expect(detail.getByText("original-ref")).toBeTruthy();
    expect(detail.getByText("recording-ref")).toBeTruthy();
    expect(detail.getByText("Call duration").nextElementSibling?.textContent).toBe("02:07");
    expect(detail.getByText("Wait time").nextElementSibling?.textContent).toBe("00:00");
    expect(detail.getByText("Talk time").nextElementSibling?.textContent).toBe("01:34");
    expect(detail.getByText("Recording duration").nextElementSibling?.textContent).toBe("01:35");
    expect(facts.textContent).toContain("customer-ref");
    expect(facts.textContent).toContain("234567891");
    const timeline = detail.getByRole("list", { name: "Transfer timeline" });
    const legs = within(timeline).getAllByRole("listitem");
    expect(legs).toHaveLength(2);
    expect(legs[0].textContent).toContain("Initial agent");
    expect(legs[1].textContent).toContain("Payments");
    expect(legs[1].textContent).toContain("2311");
  });

  it("maps provider IDs and localized labels and handles missing durations", () => {
    expect(voiceProviderName("genesys")).toBe("Genesys Cloud");
    expect(voiceProviderName("oktell")).toBe("Oktell");
    expect(voiceProviderName(undefined)).toBe("");
    expect(voiceCallLabels("hy").queue).toBe("Հերթ");
    expect(voiceCallLabels("ru").customer).toBe("Клиент");
    expect(voiceDuration(3659)).toBe("01:00:59");
    expect(voiceDuration(undefined)).toBe("—");
  });
});

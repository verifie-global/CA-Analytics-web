// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import App from "./App";
import { I18nProvider } from "./i18n";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const base = "/api/companies/42/calls";
const flagged = {
  conversationId: "call-1", conversationName: "Fee discussion", status: "Completed",
  createdUtc: "2026-12-01T09:00:00Z", modality: "text", knowledgeContradictionCount: 1,
};
const clear = { ...flagged, conversationId: "call-2", conversationName: "Card replacement", knowledgeContradictionCount: null };

function mount(options: { noMatches?: boolean; partner?: boolean; failFilter?: boolean } = {}) {
  const settings = {
    baseUrl: "https://api.example.test", companyId: "42", apiToken: options.partner ? "api-key" : "",
    accessToken: "token", userRole: "Admin", userId: options.partner ? null : 5, preferredLocale: "en",
  };
  const requests: URL[] = [];
  localStorage.setItem("ca-analytics-settings", JSON.stringify(settings));
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    requests.push(url);
    const path = url.pathname;
    if (path.endsWith("/products")) return Response.json({status:"legacy",analytics:true,voice:true,addOns:null});
    if (path === "/api/auth/me" || path === "/api/auth/token") return Response.json({ ...settings, permissions: { calls: "read", knowledgeChecks: "read", knowledgeBase: "read" } });
    if (path === base) {
      const only = url.searchParams.get("onlyKnowledgeIssues") === "true";
      if (only && options.failFilter) return Response.json({ message: "Unavailable" }, { status: 500 });
      const items = only ? options.noMatches ? [] : [flagged] : [flagged, clear];
      return Response.json({ items, page: 1, total: items.length, pageSize: 10 });
    }
    if (path === base + "/call-1") return Response.json({ ...flagged, transcript: "Example" });
    if (path === base + "/call-1/knowledge-check") {
      expect(init?.method ?? "GET").toBe("GET");
      return Response.json({
        status: "completed", isStale: false, conversationId: "call-1", knowledgeVersion: 1,
        findings: [
          { turn: 3, quote: "There is no fee", verdict: "contradicted", sourceTitle: "Price list", sourceQuote: "Annual fee 100 AMD", explanation: "This card has a fee." },
          { turn: 4, quote: "Unconfirmed statement", verdict: "unverified" },
          { turn: 5, quote: "Correct statement", verdict: "supported" },
        ],
      });
    }
    return Response.json({});
  }));
  render(<I18nProvider><App /></I18nProvider>);
  return requests;
}

const getToggle = () => screen.getByRole("checkbox", { name: "Knowledge issues only" });

it("marks only current problem calls and opens the contradiction with its evidence on demand", async () => {
  const requests = mount();
  const row = (await screen.findByText("Fee discussion", {}, { timeout: 6000 })).closest('[role="row"]')!;
  expect(screen.getAllByText(/Knowledge issues · 1/)).toHaveLength(1);
  expect(requests.filter(url => url.pathname.endsWith("/knowledge-check"))).toHaveLength(0);
  fireEvent.click(within(row as HTMLElement).getByText(/Knowledge issues · 1/));
  expect(await screen.findByText("There is no fee")).toBeTruthy();
  expect(screen.getByText("Annual fee 100 AMD")).toBeTruthy();
  expect(screen.queryByText("Unconfirmed statement")).toBeNull();
  expect(screen.queryByText("Correct statement")).toBeNull();
  expect(requests.filter(url => url.pathname.endsWith("/knowledge-check"))).toHaveLength(1);
  fireEvent.click(screen.getByText("Card replacement"));
  await waitFor(() => expect(screen.queryByText("There is no fee")).toBeNull());
});

it("applies the issue filter with the current search once without loading dashboard data, and clears it", async () => {
  const requests = mount();
  await screen.findByText("Card replacement", {}, { timeout: 6000 });
  fireEvent.change(screen.getByPlaceholderText("Search transcript or metadata"), { target: { value: "fee" } });
  fireEvent.click(getToggle());
  await waitFor(() => expect(screen.queryByText("Card replacement")).toBeNull());
  const filtered = requests.filter(url => url.pathname === base && url.searchParams.get("onlyKnowledgeIssues") === "true");
  expect(filtered).toHaveLength(1);
  expect(requests.some(url => url.pathname.endsWith("/dashboard"))).toBe(false);
  for (const url of filtered) {
    expect(url.searchParams.get("Search")).toBe("fee");
    expect(url.searchParams.get("Page")).toBe("1");
  }
  fireEvent.click(getToggle());
  expect(await screen.findByText("Card replacement")).toBeTruthy();
  expect(requests.filter(url => url.pathname === base).at(-1)?.searchParams.has("onlyKnowledgeIssues")).toBe(false);
});

it("explains a filtered empty result without reporting missing account assignments", async () => {
  mount({ noMatches: true });
  await screen.findByText("Card replacement", {}, { timeout: 6000 });
  fireEvent.click(getToggle());
  expect(await screen.findByText("No knowledge issues found")).toBeTruthy();
  expect(screen.queryByText("No calls loaded yet")).toBeNull();
});

it("keeps the previous result and toggle when a filter request fails", async () => {
  mount({ failFilter: true });
  await screen.findByText("Card replacement", {}, { timeout: 6000 });
  fireEvent.click(getToggle());
  await waitFor(() => expect((getToggle() as HTMLInputElement).checked).toBe(false));
  expect(screen.getByText("Card replacement")).toBeTruthy();
});

it("does not offer policy review to partner sessions", async () => {
  mount({ partner: true });
  await screen.findByText("Card replacement", {}, { timeout: 6000 });
  expect(screen.queryByText("Knowledge issues only")).toBeNull();
  expect(screen.queryByText(/Knowledge issues · 1/)).toBeNull();
});

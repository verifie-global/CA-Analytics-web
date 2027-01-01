// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import App from "./App";
import { DashboardPage } from "./DashboardPage";
import { range } from "./dashboardModel";
import { I18nProvider } from "./i18n";
import type { AppSettings } from "./types";

const settings: AppSettings = { baseUrl: "https://example.test", companyId: "1", userId: 1, userRole: "User",
  accessToken: "test", apiToken: "", permissions: { calls: "read", surveys: "read" } };
const current = { issued: 8, submitted: 6, responseRate: 75, nps: -50, csat: 80, ces: null, friendliness: null };
const previous = { ...current, issued: 4, submitted: 2, responseRate: 50, nps: 0 };
const empty = { ...current, issued: 0, submitted: 0, nps: null, responseRate: null, csat: null };
const summary = { current, previous, options: [], ...range(90), previousFrom: range(180).from, previousTo: range(91).from,
  trend: [{ from: range(90).from, to: range(90).to, metrics: current }], surveys: [], ratings: {}, languages: {},
  channels: null, feedback: null };
const region = () => screen.queryByRole("region", { name: "Survey analytics" });
const timeout = { timeout: 10000 };

function mockApi(analytics: () => Response | Promise<Response> = () => Response.json(summary), selected = "") {
  const calls: { query: URLSearchParams; signal?: AbortSignal | null }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(String(input));
    if (pathname === "/api/auth/me") return Response.json({ ...settings, companyId: 1 });
    if (pathname.endsWith("/dashboard/layouts")) return Response.json({ version: 0, selected, boards: [] });
    if (pathname.endsWith("/dashboard/operations"))
      return Response.json({ targets: [], shares: [], groups: [], schedules: [],
        shared: selected ? [{ name: "Review", token: "review", targets: [], tiles: [{ kind: "calls", width: 3 }] }] : [] });
    if (pathname.endsWith("/dashboard")) return Response.json({
      asOf: new Date().toISOString(), days: [{ day: range(7).to, calls: 25, completed: 22, failed: 3 }],
      quality: [], unresolved: [], agents: [], departments: [{ name: "Cards", count: 3 }], languages: [], topics: [],
    });
    if (pathname === "/api/companies/1/surveys/analytics") {
      calls.push({ query: searchParams, signal: init?.signal });
      return analytics();
    }
    return Response.json({ items: [], total: 0 });
  }));
  return calls;
}

function openDashboard(session = settings) {
  render(<DashboardPage settings={session} onExplore={vi.fn()} onChurn={vi.fn()} onUnauthorized={vi.fn()} />);
}
function openApp(path: string) {
  window.history.replaceState({}, "", path);
  localStorage.setItem("ca-analytics-settings", JSON.stringify(settings));
  render(<I18nProvider><App /></I18nProvider>);
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState({}, "", "/");
});

it("shows six survey measures, distinguishes missing scores and keeps call filters separate", async () => {
  const calls = mockApi();
  openDashboard();
  await screen.findByText("Links issued");
  const card = region()!;
  expect([...card.querySelectorAll("dd strong")].map(el => el.textContent)).toEqual(["8", "6", "75%", "-50", "80%", "—"]);
  expect(within(card).getByText("+25 pp")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Departments"), { target: { value: "Cards" } });
  await screen.findByText("Company-wide · Call filters do not apply");
  expect(calls).toHaveLength(1);
  expect(Object.fromEntries(calls[0].query)).toEqual({ from: range(90).from, to: range(90).to });
  await waitFor(() => expect(screen.getByRole("button", { name: "Refresh" }).hasAttribute("disabled")).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(calls).toHaveLength(2));
});

it("opens the full report for the exact dashboard dates and clears the link when leaving analytics", async () => {
  const calls = mockApi();
  openApp("/dashboard");
  await screen.findByText("Links issued", {}, timeout);
  fireEvent.change(screen.getByLabelText("Period"), { target: { value: "7" } });
  const dates = { from: range(7).from, to: range(7).to };
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(Object.fromEntries(calls[1].query)).toEqual(dates);
  await screen.findByText("Links issued", {}, timeout);
  fireEvent.click(screen.getByRole("button", { name: "View report" }));
  await screen.findByLabelText("Trend metric", {}, timeout);
  expect(window.location.pathname).toBe("/surveys");
  expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual({ tab: "analytics", ...dates });
  expect(Object.fromEntries(calls.at(-1)!.query)).toEqual(dates);
  fireEvent.click(screen.getByRole("button", { name: "Active" }));
  expect(window.location.search).toBe("");
}, 20000);

it("uses the normal report period for malformed deep links", async () => {
  const calls = mockApi();
  openApp("/surveys?tab=analytics&from=2024-02-31&to=2024-03-05");
  await waitFor(() => expect(calls.length).toBeGreaterThan(0), timeout);
  expect(Object.fromEntries(calls[0].query)).toEqual({ from: range(30).from, to: range(30).to });
}, 15000);

it.each([
  ["calls-only accounts", { ...settings, permissions: { calls: "read" as const } }, ""],
  ["service tokens", { ...settings, apiToken: "partner" }, ""],
  ["shared dashboards", settings, "@shared-review"],
] as const)("never requests survey data for %s", async (_, session, selected) => {
  const calls = mockApi(undefined, selected);
  openDashboard(session);
  await screen.findByRole("option", { name: "Cards" });
  if (selected) expect(screen.getByDisplayValue(/Shared.*Review/i)).toBeTruthy();
  expect(region()).toBeNull();
  expect(calls).toHaveLength(0);
});

it("cancels an outstanding survey request on date change and allows an independent retry", async () => {
  let attempt = 0;
  const calls = mockApi(() => {
    if (++attempt === 1) return new Promise<Response>(() => {});
    if (attempt === 2) return new Response(null, { status: 503 });
    return Response.json({ ...summary, current: empty, previous: empty });
  });
  openDashboard();
  await waitFor(() => expect(calls).toHaveLength(1));
  fireEvent.change(screen.getByLabelText("Period"), { target: { value: "30" } });
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(calls[0].signal?.aborted).toBe(true);
  expect(await screen.findByText("No links in this period")).toBeTruthy();
  expect(calls).toHaveLength(3);
  expect(screen.getByRole("option", { name: "Cards" })).toBeTruthy();
});

it("hides results if the server denies survey access while leaving the call dashboard available", async () => {
  const calls = mockApi(() => new Response(null, { status: 403 }));
  openDashboard();
  await waitFor(() => expect(calls).toHaveLength(1));
  await waitFor(() => expect(region()).toBeNull());
  expect(screen.getByRole("option", { name: "Cards" })).toBeTruthy();
});

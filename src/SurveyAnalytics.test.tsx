// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { request } from "./api";
import { surveyAnalyticsCsv } from "./surveyAnalyticsCsv";
import { recentPeriod } from "./surveyAnalyticsApi";
import { SurveysPage } from "./SurveysPage";
import type { AppSettings } from "./types";

vi.mock("./api", () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const reader: AppSettings = {
  baseUrl: "https://example.test", companyId: "24", userId: 1, userRole: "User",
  apiToken: "", accessToken: "test", permissions: { surveys: "read" },
};
const analyst: AppSettings = { ...reader,
  permissions: { surveys: "read", surveyResponses: "read", surveyFeedback: "read", surveyCampaigns: "read", exports: "read" },
};
const path = "/api/companies/24/surveys/analytics";
const first = { id: crypto.randomUUID(), name: "Counter experience", archived: false, versions: [4, 2] };
const second = { id: crypto.randomUUID(), name: "Previous questionnaire", archived: true, versions: [3] };
const current = { issued: 8, submitted: 6, responseRate: 75, nps: -50, csat: 80, ces: null, friendliness: null };
const previous = { ...current, issued: 4, submitted: 2, responseRate: 50, nps: 0 };
const empty = { issued: 0, submitted: 0, responseRate: null, nps: null, csat: null, ces: null, friendliness: null };
const dashboard = {
  from: "2024-05-01", to: "2024-05-30", previousFrom: "2024-04-01", previousTo: "2024-04-30",
  surveyId: null, version: null, channel: null, options: [first, second], current, previous,
  trend: [
    { from: "2024-05-01", to: "2024-05-01", metrics: empty },
    { from: "2024-05-02", to: "2024-05-02", metrics: current },
  ],
  surveys: [{ key: first.id, metrics: current }], languages: { en: 4, hy: 2 },
  ratings: { nps: [0, 1, 0, 1, 0, 1, 1, 1, 0, 0, 1], csat: [0, 0, 1, 1, 3], ces: [0, 0, 0, 0, 0, 0, 0],
    friendliness: [0, 0, 0, 0, 0] },
  channels: null, feedback: null,
};
const permitted = { ...dashboard,
  channels: [{ key: "email", metrics: current }],
  feedback: { new: 2, inProgress: 3, resolved: 1, overdue: 1, causes: { process: 3, service: 1 } },
};
const list = { items: [], total: 0 };
const timeout = { timeout: 10000 };
const onUnauthorized = vi.fn();
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const calls = () => api.mock.calls.filter(([, url]) => url === path);
const query = () => Object.fromEntries(calls().at(-1)![3]!);
const days = () => (Date.parse(query().to) - Date.parse(query().from)) / 86400000 + 1;
const loaded = () => screen.findByLabelText("Trend metric", {}, timeout);

async function open(settings = reader) {
  api.mockResolvedValueOnce(list);
  const rendered = render(<SurveysPage settings={settings} onUnauthorized={onUnauthorized} />);
  await screen.findByText("No active surveys yet", {}, timeout);
  expect(calls()).toHaveLength(0);
  return rendered;
}

afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("Survey analytics", () => {
  it("anchors periods in UTC across local midnight and leap days", () => {
    expect(recentPeriod(7, new Date("2024-03-01T01:00:00+04:00")))
      .toEqual({ from: "2024-02-23", to: "2024-02-29" });
  });

  it("exports the selected aggregates with safe survey labels and genuine negative numbers", () => {
    const csv = surveyAnalyticsCsv({ ...permitted, options: [{ ...first, name: '  =SUM("x")\nBranch, A' }, second] });
    expect(csv).toContain('"current","2024-05-01","2024-05-30"');
    expect(csv).toContain('"previous","2024-04-01","2024-04-30"');
    expect(csv).toContain('"\'  =SUM(""x"") Branch, A"');
    expect(csv).toContain(",8,6,75,-50,80,,");
    expect(csv).not.toContain(second.name);
    expect(csv).not.toContain(first.id);
    expect(csv.split("\r\n").filter(row => row.startsWith('"trend"'))).toHaveLength(2);
  });

  it("requires survey access even for users who can export and read individual responses", () => {
    render(<SurveysPage settings={{ ...reader, permissions: { exports: "read", surveyResponses: "read" } }}
      onUnauthorized={onUnauthorized} />);
    expect(screen.queryByRole("button", { name: "Analytics" })).toBeNull();
    expect(api).not.toHaveBeenCalled();
  });

  it("loads only on demand and explores score trends and distributions locally", async () => {
    await open();
    // The reader must not see restricted panels even if a stale payload still includes them.
    api.mockResolvedValueOnce(permitted);
    click("Analytics");
    await loaded();
    expect(Object.keys(query()).sort()).toEqual(["from", "to"]);
    expect(days()).toBe(30);
    expect(calls()[0][2]?.cache).toBe("no-store");
    expect(screen.getByText("+25 pp")).toBeTruthy();
    expect(screen.getByText("Rating distribution · NPS")).toBeTruthy();
    change("Trend metric", "nps");
    const bars = within(screen.getByRole("group", { name: "NPS" })).getAllByRole("button");
    expect(bars[1].getAttribute("aria-label")).toContain("-50");
    fireEvent.keyDown(bars[1], { key: "ArrowLeft" });
    expect(bars[0].getAttribute("aria-pressed")).toBe("true");
    expect(bars[0].getAttribute("aria-label")).toContain("—");
    click(/^CSAT/);
    expect(screen.getByText("Rating distribution · CSAT")).toBeTruthy();
    change("Trend metric", "ces");
    expect(screen.getByText(/No ratings for this metric/)).toBeTruthy();
    expect(calls()).toHaveLength(1);
    expect(screen.queryByLabelText("Delivery channel")).toBeNull();
    expect(screen.queryByText("By delivery channel")).toBeNull();
    expect(screen.queryByText("Root causes")).toBeNull();
    expect(screen.queryByRole("button", { name: "Export CSV" })).toBeNull();
  });

  it("combines the survey, published version, channel and period filters and clears stale versions", async () => {
    await open(analyst);
    api.mockImplementation(async (_, __, ___, params) => ({
      ...permitted, surveyId: params?.get("surveyId") ?? null,
      version: Number(params?.get("version")) || null, channel: params?.get("channel") ?? null,
    }));
    click("Analytics");
    await loaded();
    expect(screen.getByText("By delivery channel")).toBeTruthy();
    expect(screen.getByText("Root causes")).toBeTruthy();
    expect(button("Export CSV")).toBeTruthy();
    click(first.name);
    await loaded();
    expect(query().surveyId).toBe(first.id);
    change("Version", "2");
    await loaded();
    change("Delivery channel", "email");
    await loaded();
    change("Period", "7");
    await loaded();
    expect(days()).toBe(7);
    expect(query()).toMatchObject({ surveyId: first.id, version: "2", channel: "email" });
    change("Survey", second.id);
    await loaded();
    expect(query().surveyId).toBe(second.id);
    expect(query()).not.toHaveProperty("version");
    click("Reset filters");
    await loaded();
    expect(Object.keys(query()).sort()).toEqual(["from", "to"]);
    expect(days()).toBe(30);
    expect(calls().every(([, , init]) => (init?.method ?? "GET") === "GET")).toBe(true);
  });

  it("applies a valid custom range only on request and distinguishes an empty cohort", async () => {
    await open();
    api.mockResolvedValueOnce(dashboard).mockResolvedValueOnce({ ...dashboard, current: empty, surveys: [] });
    click("Analytics");
    await loaded();
    change("Period", "custom");
    change("From", "2024-03-01");
    change("To", "2024-02-29");
    click("Apply");
    expect(calls()).toHaveLength(1);
    change("To", "2025-04-01");
    click("Apply");
    expect(calls()).toHaveLength(1);
    change("To", "2024-03-31");
    expect(calls()).toHaveLength(1);
    click("Apply");
    await screen.findByText("No links in this period", {}, timeout);
    expect(query()).toEqual({ from: "2024-03-01", to: "2024-03-31" });
    expect(screen.queryByLabelText("Trend metric")).toBeNull();
  });

  it("aborts requests and ignores late dashboard responses when the company changes", async () => {
    const { rerender } = await open(analyst);
    let resolve!: (report: typeof permitted) => void;
    const pending = new Promise<typeof permitted>(done => { resolve = done; });
    api.mockReturnValueOnce(pending).mockResolvedValueOnce(list);
    click("Analytics");
    await waitFor(() => expect(calls()).toHaveLength(1), timeout);
    const signal = calls()[0][2]?.signal;
    rerender(<SurveysPage settings={{ ...reader, companyId: "25" }} onUnauthorized={onUnauthorized} />);
    await screen.findByText("No active surveys yet", {}, timeout);
    expect(signal?.aborted).toBe(true);
    await act(async () => { resolve(permitted); await pending; });
    expect(screen.queryByText(first.name)).toBeNull();
    expect(screen.queryByText("Root causes")).toBeNull();
    expect(api.mock.calls.at(-1)?.[1]).toBe("/api/companies/25/surveys");
  });

  it("allows retry after a server error and returns an expired session to the shell", async () => {
    await open();
    api.mockRejectedValueOnce({ status: 500 }).mockRejectedValueOnce({ status: 401 });
    click("Analytics");
    await screen.findByRole("alert", {}, timeout);
    click("Try again");
    await waitFor(() => expect(onUnauthorized).toHaveBeenCalledOnce(), timeout);
    expect(calls()).toHaveLength(2);
  });
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { request } from "./api";
import type { AppSettings } from "./types";
import { SurveysPage } from "./SurveysPage";
import SurveyImportMonitor from "./SurveyImportMonitor";
import { importsCsv, type ImportRun, type RunList, type RunDetails } from "./surveyImportMonitorApi";

vi.mock("./api", () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const base = "/api/companies/24/surveys/import-monitor";
const reader: AppSettings = {
  baseUrl: "https://example.test", companyId: "24", userId: 1, userRole: "User", apiToken: "",
  accessToken: "test", permissions: { surveys: "read", surveyCampaigns: "read" },
};
const writer: AppSettings = { ...reader,
  permissions: { surveys: "write", surveyCampaigns: "write", surveyResponses: "read", exports: "read" },
};
const startedAt = "2026-02-01T08:00:00Z";
const run: ImportRun = {
  id: "i1", sourceId: "s1", revision: 3, sourceName: "Main", fileName: "orders.csv", kind: "s3",
  format: "nps", routed: true, historical: false, surveyId: null, surveyName: null,
  status: "partial", code: "unknownRoute", total: 3, processed: 3, accepted: 2, rejected: 1, skipped: 0,
  sent: 1, failed: 1, pending: 0, startedAt, finishedAt: "2026-02-01T08:00:04Z", updatedAt: startedAt,
  retryCount: 0, retryable: false, retriedAt: null,
};
const list: RunList = {
  total: 26, items: [run], alerts: [run], surveys: [{ id: "a", name: "Counter" }],
  sources: [{ id: "s1", name: "Main", kind: "s3", enabled: true, surveyId: null, routed: true,
    intervalMinutes: 60, lastCheckedAt: startedAt, lastResult: "unavailable", nextRun: "2026-02-01T09:00:00Z" }],
  summary: { total: 26, partial: 1, failed: 1, completed: 23, processing: 1, skipped: 0 },
};
const details: RunDetails = {
  run, total: 1, items: [{ row: 3, transactionId: "trans-12", status: "rejected", code: "unknownRoute",
    service: "POS", channel: "sms", retryable: true, campaignId: null, delivery: null, failureCode: null, surveyName: null }],
};
const query = () => Object.fromEntries(api.mock.calls.at(-1)![3]!);
const button = (name: string) => screen.getByRole("button", { name });
const files = () => screen.findByRole("table", { name: "File history" }, { timeout: 10000 });
const posts = () => api.mock.calls.filter(([, , init]) => init?.method === "POST");
async function open(settings = reader, detail = details) {
  api.mockResolvedValueOnce(list).mockResolvedValue(detail);
  render(<SurveyImportMonitor settings={settings} onUnauthorized={vi.fn()}/>);
  fireEvent.click(within(await files()).getByRole("button", { name: "orders.csv" }));
  await screen.findByText("POS");
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  window.history.replaceState(null, "", "/surveys");
});

describe("Import Monitor", () => {
  it("enters the permitted tab directly without fetching the survey list and exits to Active", async () => {
    window.history.replaceState(null, "", "/surveys?tab=imports");
    api.mockResolvedValueOnce(list).mockResolvedValue({ items: [], total: 0 });
    render(<SurveysPage settings={reader} onUnauthorized={vi.fn()} />);
    await files();
    expect(button("Import Monitor").getAttribute("aria-current")).toBe("page");
    expect(api.mock.calls.map(([, path]) => path)).toEqual([base]);
    expect(screen.getByText("Import alerts · 2")).toBeTruthy();
    fireEvent.click(screen.getByText("Sources & schedules · 1"));
    expect(screen.getByText("Next scan")).toBeTruthy();
    expect(screen.getByText("Hourly")).toBeTruthy();
    expect(screen.queryByText("Export CSV")).toBeNull();
    fireEvent.click(button("Active"));
    await screen.findByText("No active surveys yet");
    expect(window.location.search).toBe("");
  });

  it("opens shared company routing without loading or editing an individual survey", async () => {
    window.history.replaceState(null, "", "/surveys?tab=sources");
    const sources = { items: [], history: [], folderReady: true, s3Ready: true, mailReady: true,
      surveys: [{ id: "a", name: "Branch", version: 2, ready: true }], smsProviders: [], pushProviders: [] };
    api.mockResolvedValueOnce(sources).mockResolvedValueOnce(list);
    render(<SurveysPage settings={reader} onUnauthorized={vi.fn()} />);
    await screen.findByText("No import sources yet.", {}, { timeout: 10000 });
    expect(button("Import Sources").getAttribute("aria-current")).toBe("page");
    expect(screen.queryByRole("button", { name: "New source" })).toBeNull();
    expect(api.mock.calls.map(([, path]) => path)).toEqual(["/api/companies/24/surveys/nps-integrations"]);
    fireEvent.click(button("Import Monitor"));
    await files();
    expect(window.location.search).toBe("?tab=imports");
    expect(posts()).toHaveLength(0);
  });

  it("protects unsaved shared routes when switching tabs", async () => {
    window.history.replaceState(null, "", "/surveys?tab=sources");
    api.mockResolvedValue({ items: [], history: [], folderReady: true, s3Ready: true, mailReady: true,
      surveys: [], smsProviders: [], pushProviders: [] });
    const dirty = vi.fn();
    render(<SurveysPage settings={writer} onUnauthorized={vi.fn()} onDirtyChange={dirty} />);
    fireEvent.click(await screen.findByRole("button", { name: "New source" }));
    expect(dirty).toHaveBeenCalledWith(true);
    fireEvent.click(button("Import Monitor"));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(window.location.search).toBe("?tab=sources");
    expect(api).toHaveBeenCalledTimes(1);
  });

  it("does not load the monitor from a deep link without campaign access", async () => {
    window.history.replaceState(null, "", "/surveys?tab=imports");
    api.mockResolvedValue({ items: [], total: 0 });
    render(<SurveysPage settings={{ ...reader, permissions: { surveys: "read" } }} onUnauthorized={vi.fn()} />);
    await screen.findByText("No active surveys yet");
    expect(screen.queryByText("Import Monitor")).toBeNull();
    expect(screen.queryByText("Import Sources")).toBeNull();
    expect(api.mock.calls.some(([, path]) => path === base)).toBe(false);
  });

  it("distinguishes an empty import history from a filter with no matching files", async () => {
    api.mockResolvedValue({ ...list, sources: [], alerts: [], items: [], total: 0,
      summary: { ...list.summary, total: 0, partial: 0, failed: 0, processing: 0, completed: 0 } });
    render(<SurveyImportMonitor settings={reader} onUnauthorized={vi.fn()} />);
    await screen.findByRole("heading", { name: "No files imported yet" });
    fireEvent.change(screen.getByLabelText("Source type"), { target: { value: "s3" } });
    fireEvent.click(button("Apply"));
    await screen.findByRole("heading", { name: "No matching files" });
    expect(query().kind).toBe("s3");
    fireEvent.click(button("Reset filters"));
    await screen.findByRole("heading", { name: "No files imported yet" });
    expect(query().kind).toBeUndefined();
    expect(posts()).toHaveLength(0);
  });

  it("keeps file filters across pagination and handles the export limit", async () => {
    api.mockResolvedValue(list);
    render(<SurveyImportMonitor settings={writer} onUnauthorized={vi.fn()} />);
    await files();
    fireEvent.click(button("Failed 1"));
    await files();
    fireEvent.change(screen.getByLabelText("Search by file name"), { target: { value: " daily " } });
    fireEvent.click(button("More filters"));
    fireEvent.change(screen.getByLabelText("From (UTC)"), { target: { value: "2026-01-01" } });
    fireEvent.click(button("Apply"));
    await files();
    fireEvent.click(button("Next"));
    await files();
    expect(query()).toEqual({ page: "2", size: "25", status: "failed", q: "daily", from: "2026-01-01" });
    api.mockRejectedValueOnce({ status: 422 });
    fireEvent.click(button("Export CSV"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/5,000/);
    expect(api.mock.calls.at(-1)![1]).toBe(base + "/export");
    expect(query().q).toBe("daily");
    expect(posts()).toHaveLength(0);
  });

  it("restricts transaction IDs and retries and supports row filtering", async () => {
    await open();
    expect(screen.queryByText("trans-12")).toBeNull();
    expect(screen.queryByText(/Retry/)).toBeNull();
    fireEvent.click(screen.getByLabelText("Issues only"));
    await screen.findByText("POS");
    expect(query()).toEqual({ page: "1", size: "25", issuesOnly: "true" });
    expect(posts()).toHaveLength(0);
  });

  it("distinguishes skipped routing rows from failures without offering retries", async () => {
    const skipped = { ...details.items[0], status: "skipped", transactionId: null, retryable: false };
    await open(writer, {
      run: { ...run, status: "skipped", code: null, skipped: 3, rejected: 0, accepted: 0, sent: 0, failed: 0 },
      total: 3, items: [
        { ...skipped, row: 1, code: "unmappedService" },
        { ...skipped, row: 2, service: "A", code: "unmappedMethod", channel: "push" },
        { ...skipped, row: 3, service: "A", code: "missingMethod", channel: null },
      ],
    });
    const rows = within(screen.getByRole("table", { name: "Rows" }));
    expect(rows.getAllByText("Skipped")).toHaveLength(3);
    expect(rows.getByText("Unmapped service")).toBeTruthy();
    expect(rows.getByText("No delivery rule for this service")).toBeTruthy();
    expect(rows.getByText("Missing delivery method").closest("tr")?.textContent).not.toContain("SMS");
    expect(screen.queryByRole("button", { name: /Retry/ })).toBeNull();
    expect(posts()).toHaveLength(0);
  });

  it("requires explicit confirmation for a row and refreshes on stale revision", async () => {
    await open(writer);
    expect(screen.getByText("trans-12")).toBeTruthy();
    fireEvent.click(button("Retry row 3"));
    expect(screen.getByRole("dialog").textContent).toContain("automatically");
    fireEvent.click(button("Cancel"));
    expect(posts()).toHaveLength(0);
    fireEvent.click(button("Retry row 3"));
    api.mockRejectedValueOnce({ status: 409 });
    fireEvent.click(button("Retry row"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/source changed/);
    expect(posts()).toHaveLength(1);
    expect(posts()[0][1]).toBe(base + "/i1/retry");
    expect(JSON.parse(String(posts()[0][2]?.body))).toEqual({ row: 3, confirmed: true, revision: 3 });
    expect(api.mock.calls.at(-1)![1]).toBe(base + "/i1");
  });

  it("does not offer retries for earlier imports", async () => {
    await open(writer, { ...details, run: { ...run, historical: true, fileName: "", retryable: true } });
    expect(screen.getByText("Earlier import")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Retry/ })).toBeNull();
  });

  it("refreshes visible data only, honors pause, and never sends a POST in the background", async () => {
    vi.useFakeTimers();
    const visible = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    api.mockResolvedValue(list);
    await act(async () => { render(<SurveyImportMonitor settings={reader} onUnauthorized={vi.fn()} />); });
    async function tick() { await act(async () => { await vi.advanceTimersByTimeAsync(15000); }); }
    await tick();
    expect(api).toHaveBeenCalledTimes(2);
    visible.mockReturnValue("hidden");
    await tick();
    expect(api).toHaveBeenCalledTimes(2);
    visible.mockReturnValue("visible");
    fireEvent.click(screen.getByLabelText("Auto-refresh every 15 s"));
    await tick();
    expect(api).toHaveBeenCalledTimes(2);
    expect(api.mock.calls.every(([, , init]) => init?.cache === "no-store")).toBe(true);
    expect(posts()).toHaveLength(0);
  });

  it("exports file summaries only and neutralizes spreadsheet formulas", () => {
    const fixture = { ...run, fileName: ' =TEST("x")\n.csv', sourceName: "\t@bad", address: "excluded-value" };
    const csv = importsCsv([fixture]);
    expect(csv).toContain('"\' =TEST(""x"") .csv"');
    expect(csv).toContain('"\' @bad"');
    expect(csv).not.toContain("excluded-value");
    expect(csv.split("\r\n")).toHaveLength(3);
  });
});

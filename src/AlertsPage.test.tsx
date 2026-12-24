// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { request } from "./api";
import { AlertsPage } from "./AlertsPage";
import { blankRule } from "./AlertRuleEditor";
import { alertMessages } from "./alertMessages";
import type { AlertItem, AlertPage, AlertDirectory } from "./alertsApi";
import type { AppSettings } from "./types";

vi.mock("./api", () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const settings: AppSettings = {companyId: "23", companyName: "Example", accessToken: "test", userId: 5,
  apiToken: "", baseUrl: "https://example.test", userRole: "Admin"};
const props = {settings, onUnauthorized: vi.fn(), onOpenCall: vi.fn(), onChange: vi.fn()};
const root = "/api/companies/23/alerts";
const item: AlertItem = {
  id: 21, version: 3, ruleId: 1, name: "Cash review", severity: "critical",
  actionText: "Verify dispute", status: "open", assignedToId: null, conversationId: "abc",
  agent: "Sam", term: "stolen card", speaker: "customer", count: 1, startSeconds: 12.5,
  excerpt: "My card was stolen", createdAt: "2026-02-04T00:00:00Z", dueAt: "2026-02-04T01:00:00Z",
  acknowledgedAt: null, escalatedAt: null, resolvedAt: null, unread: false,
};
const rule = {...blankRule(), id: 1, version: 2, name: "Card dispute", terms: ["stolen"], enabled: true};
const directory: AlertDirectory = {rules: [rule], emailConfigured: true,
  destinations: [{id: 60, name: "Fraud", platform: "Jira"}]};
const page: AlertPage = {
  total: 1, items: [item], users: [{id: 42, name: "Anna"}],
  stats: {open: 1, critical: 1, overdue: 1, resolved: 0, falsePositive: 0, unread: 1, averageAckMinutes: null},
};
function responses(result = page) {
  api.mockImplementation(async (_, path, init) => {
    if (init?.method === "POST") return {ok: true};
    if (path === root) return result;
    if (path === root + "/rules") return directory;
    if (path === root + "/history") return {items: [{id: 9, alertId: 21, name: item.name,
      createdAt: item.createdAt, action: "assigned", actor: "Anna", note: "For review"}]};
    throw new Error("Unexpected endpoint " + path);
  });
}
const posted = () => api.mock.calls.filter(call => call[2]?.method === "POST")
  .map(call => [call[1], JSON.parse(String(call[2]?.body))]);
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", {name}));
const set = (name: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(name), {target: {value}});
beforeEach(() => responses());
afterEach(() => {cleanup(); localStorage.clear(); vi.resetAllMocks();});

describe("AlertsPage", () => {
  it("guards tenant data, nested tabs and detail controls", async () => {
    const user: AppSettings = {...settings, userRole: "User", permissions: {alerts: "read"}};
    const {rerender} = render(<AlertsPage {...props} settings={user}/>);
    expect(api).not.toHaveBeenCalled();
    rerender(<AlertsPage {...props} settings={{...user, permissions: {alerts: "read", calls: "read"}}}/>);
    fireEvent.click(await screen.findByText(item.name));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.queryByText("Acknowledge")).toBeNull();
    expect(screen.queryByText(item.term)).toBeNull();
    expect(screen.queryByText("Rules")).toBeNull();
    expect(screen.queryByText("History")).toBeNull();
    expect(screen.queryByText("Notifications")).toBeNull();
    expect(api.mock.calls.map(call => call[1])).toEqual([root]);
    rerender(<AlertsPage {...props} settings={{...user, companyId: "99"}}/>);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(item.name)).toBeNull();
  });

  it("filters by severity, pages and searches on the server", async () => {
    responses({...page, total: 40});
    render(<AlertsPage {...props}/>);
    fireEvent.click(await screen.findByText("Critical and active"));
    await screen.findByText(item.name);
    const query = () => api.mock.calls.filter(call => call[1] === root).at(-1)?.[3];
    expect(query()?.get("severity")).toBe("critical");
    expect(query()?.get("status")).toBe("active");
    click("Next");
    await waitFor(() => expect(query()?.get("page")).toBe("2"));
    fireEvent.change(screen.getByRole("searchbox"), {target: {value: "Բանկ"}});
    click("Search alerts");
    await waitFor(() => expect(query()?.get("q")).toBe("Բանկ"));
    expect(query()?.get("page")).toBe("1");
  });

  it("opens an unread deep link, records a read and passes the exact recording offset", async () => {
    responses({...page, items: [{...item, unread: true}]});
    render(<AlertsPage {...props} initialId={21}/>);
    await screen.findByRole("dialog");
    expect(api.mock.calls.some(call => call[3]?.get("id") === "21")).toBe(true);
    await waitFor(() => expect(posted()).toEqual([[root + "/21/actions", {version: 3, action: "read"}]]));
    click(/Open call/);
    expect(props.onOpenCall).toHaveBeenCalledWith("abc", 12.5);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([["Acknowledge","acknowledge"], ["Resolve","resolve"], ["Mark as false positive","falsePositive"],
    ["Assign","assign"]])("submits %s with the original version and note", async (button, action) => {
    render(<AlertsPage {...props}/>);
    fireEvent.click(await screen.findByText(item.name));
    if (action === "assign") set("Assigned to", "42");
    set("Review note", "Verified");
    click(button);
    await waitFor(() => expect(posted()).toEqual([[root + "/21/actions", {
      action, note: "Verified", version: 3, ...(action === "assign" && {assignedToId: 42}),
    }]]));
    expect(await screen.findByText("Changes saved.")).toBeTruthy();
  });

  it("keeps legacy rules local until explicit review and imports disabled", async () => {
    localStorage.setItem("ca-analytics-keyword-rules", JSON.stringify([
      {phrase: "փոխանցում", actionText: "Check", enabled: true, alertLabel: "Transfers"},
    ]));
    render(<AlertsPage {...props}/>);
    await screen.findByText(item.name);
    expect(screen.queryByText("Transfers")).toBeNull();
    click("Rules");
    await screen.findByText(rule.name);
    click("Import browser rules");
    expect(posted()).toEqual([]);
    click(/Transfers/);
    expect(screen.getByDisplayValue("փոխանցում")).toBeTruthy();
    expect(screen.queryByLabelText("Enable rule for new conversations")).toBeNull();
    click("Save disabled copy");
    await waitFor(() => expect(posted()).toEqual([[root + "/rules", expect.objectContaining({
      terms: ["փոխանցում"], name: "Transfers", enabled: false, actionText: "Check", id: 0,
    })]]));
    expect(localStorage.getItem("ca-analytics-keyword-rules")).toContain("Transfers");
  });

  it("creates a multilingual scoped rule, deduplicating terms and using an explicit toggle", async () => {
    render(<AlertsPage {...props}/>);
    await screen.findByText(item.name);
    click("Create rule");
    set("Rule name", "Dispute");
    set("Keywords or phrases", " dispute \nվեճ\ndispute");
    set("Exclude phrases", "resolved");
    set("Speaker", "customer");
    set("Language", "hy");
    set("Maximum satisfaction score", "4");
    fireEvent.click(screen.getByLabelText("Enable rule for new conversations"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", {name: "Create rule"}));
    await waitFor(() => expect(posted()).toEqual([[root + "/rules", expect.objectContaining({
      name: "Dispute", enabled: true, terms: ["dispute", "վեճ"], exclude: ["resolved"], speaker: "customer",
      maxSatisfaction: 4, language: "hy",
    })]]));
  });

  it("saves recipients, escalation, workflow delivery and SLA without altering filters", async () => {
    render(<AlertsPage {...props}/>);
    click("Notifications");
    await screen.findByText(rule.name);
    click("Configure");
    set("Escalate to", "42");
    set(/Acknowledgement SLA/, "5");
    fireEvent.click(screen.getByRole("checkbox", {name: "Anna"}));
    fireEvent.click(screen.getByLabelText("Email recipients"));
    fireEvent.click(screen.getByLabelText(/Fraud/));
    click("Save changes");
    await waitFor(() => expect(posted()).toEqual([[root + "/rules", {
      ...rule, recipientIds: [42], destinationIds: [60], escalateToId: 42, slaMinutes: 5, email: true,
    }]]));
  });

  it("shows permitted history and exposes localized labels", async () => {
    render(<AlertsPage {...props}/>);
    click("History");
    await screen.findByText("For review");
    expect(screen.getByText("Assigned")).toBeTruthy();
    expect(alertMessages("hy")("rules")).toBe("Կանոններ");
    expect(alertMessages("ru")("history")).toBe("История");
  });
});

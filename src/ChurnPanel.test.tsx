// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AlertsPage } from "./AlertsPage";
import { request } from "./api";
import type { ChurnPage } from "./ChurnPanel";
import type { AppSettings } from "./types";
import { churnMessages } from "./churnMessages";

vi.mock("./api", () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const settings: AppSettings = {
  companyId: "23", companyName: "Example", accessToken: "test", userId: 5, apiToken: "",
  baseUrl: "https://example.test", userRole: "User",
  permissions: {alerts: "read", calls: "read", "calls.details": "read", "alerts.churn": "read"},
};
const props = {settings, onUnauthorized: vi.fn(), onOpenCall: vi.fn()};
const path = "/api/companies/23/alerts/churn";
const at = "2026-12-24T09:00:00Z";
const customer = "ID ••••A123";
const page: ChurnPage = {
  days: 30, asOf: at, limited: true, scannedCalls: 5000, unlinkedCalls: 2, unscoredCalls: 4,
  high: 26, medium: 0, low: 0, total: 26, page: 1, size: 25,
  items: [{customer, score: 80, band: "high", calls: 2, lastAt: at, customerTextCalls: 1,
    factors: [{code: "exit", points: 70, conversationId: "evidence"}, {code: "negative", points: 10, conversationId: "recent"}],
    history: [{conversationId: "recent", at, sentiment: "negative", satisfaction: 4, unresolved: true, customerText: false}],
  }],
};
const churnRequests = () => api.mock.calls.filter(call => call[1] === path);
const query = () => churnRequests().at(-1)?.[3];
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", {name}));
const show = async () => {
  render(<AlertsPage {...props}/>);
  await screen.findByText("No alerts yet");
  click("Churn risk");
};

beforeEach(() => {
  api.mockImplementation(async (_, url) => url === path ? page : {stats: {open: 0, critical: 0, overdue: 0,
    resolved: 0, falsePositive: 0, averageAckMinutes: null}, items: [], users: [], total: 0});
});
afterEach(() => {cleanup(); vi.resetAllMocks();});

describe("Churn risk", () => {
  it("requires both nested grants, loads on demand and clears customer data on scope change", async () => {
    const group = {alerts: "read", calls: "read"} as const;
    const {rerender} = render(<AlertsPage {...props} settings={{...settings, permissions: {...group, "calls.details": "read"}}}/>);
    expect(screen.queryByText("Churn risk")).toBeNull();
    rerender(<AlertsPage {...props} settings={{...settings, permissions: {...group, "alerts.churn": "read"}}}/>);
    expect(screen.queryByText("Churn risk")).toBeNull();
    rerender(<AlertsPage {...props}/>);
    await screen.findByText("No alerts yet");
    expect(churnRequests()).toHaveLength(0);
    click("Churn risk");
    await screen.findByText(customer);
    expect(churnRequests()[0][2]?.cache).toBe("no-store");
    rerender(<AlertsPage {...props} settings={{...settings, companyId: "91", permissions: group}}/>);
    expect(screen.queryByText(customer)).toBeNull();
    await screen.findByText("No alerts yet");
  });

  it("opens factor evidence and historical calls without mutating alerts", async () => {
    await show();
    await screen.findByText(/Only the latest 5,000/);
    expect(screen.getByText(/No customer link 2/)).toBeTruthy();
    click(customer);
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("+70")).toBeTruthy();
    expect(dialog.getByText(/Satisfaction 4\/10/)).toBeTruthy();
    click(/Open call · Intent to leave/);
    expect(props.onOpenCall).toHaveBeenCalledWith("evidence", null);
    click(customer);
    click(/Open call · recent/);
    expect(props.onOpenCall).toHaveBeenCalledWith("recent", null);
    expect(api.mock.calls.some(call => call[2]?.method === "POST")).toBe(false);
  });

  it("resets pagination on filter changes, preserves filters on refresh and handles empty results", async () => {
    await show();
    await screen.findByText(customer);
    expect(query()?.get("days")).toBe("30");
    click("Next");
    await waitFor(() => expect(query()?.get("page")).toBe("2"));
    await screen.findByText(customer);
    click(/^High risk/);
    await waitFor(() => expect(query()?.get("band")).toBe("high"));
    expect(query()?.get("page")).toBe("1");
    await screen.findByText(customer);
    fireEvent.change(screen.getByLabelText("Period"), {target: {value: "7"}});
    await screen.findByText(customer);
    api.mockResolvedValueOnce({...page, high: 0, total: 0, items: []});
    click("Refresh");
    await screen.findByText("No customers to score");
    expect(query()?.get("days")).toBe("7");
    expect(query()?.get("band")).toBe("high");
    expect(screen.queryByText(customer)).toBeNull();
  });

  it("retries errors and passes authentication failures to the session", async () => {
    await show();
    await screen.findByText(customer);
    api.mockRejectedValueOnce({status: 503});
    click("Refresh");
    await screen.findByText("Could not load churn scores.");
    expect(screen.queryByText(customer)).toBeNull();
    api.mockRejectedValueOnce({status: 401});
    click("Try again");
    await waitFor(() => expect(props.onUnauthorized).toHaveBeenCalledTimes(1));
    api.mockRejectedValueOnce({status: 403});
    click("Try again");
    await screen.findByText("You no longer have access to this item.");
  });

  it("includes Armenian and Russian labels", () => {
    expect(churnMessages("hy")("title")).toBe("Հեռանալու ռիսկ");
    expect(churnMessages("ru")("title")).toBe("Риск оттока");
  });
});


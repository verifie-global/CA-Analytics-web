// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { request } from "./api";
import { SurveyCustomers } from "./SurveyCustomers";
import type { AppSettings } from "./types";
vi.mock("./api", () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const settings: AppSettings = {
  baseUrl: "https://example.test", companyId: "24", userId: 1, userRole: "User", apiToken: "", accessToken: "test",
  permissions: { surveys: "write", surveyCampaigns: "write" },
};
const customer = { contactKey: "ana@example.test", name: "Ana" };
const list = { items: [customer], more: false };
const root = "/api/companies/24/surveys/customers";
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it("allows read-only history with paging and no quarantine controls", async () => {
  api.mockResolvedValueOnce(list).mockResolvedValueOnce({ items: [{ id: "a", survey: "Support", surveyVersion: 3,
    campaign: "December", channel: "email", sentAt: "2026-01-01T01:00:00Z" }], more: true })
    .mockResolvedValueOnce({ items: [], more: false });
  render(<SurveyCustomers settings={{ ...settings, permissions: { surveys: "read", surveyCampaigns: "read" } }} />);
  fireEvent.click(await screen.findByText("Sent surveys"));
  expect(await screen.findByText("Support · v3")).toBeTruthy();
  expect(screen.queryByText("Quarantine")).toBeNull();
  fireEvent.click(screen.getByText("Next"));
  await screen.findByText(/No surveys have been sent/);
  expect(api.mock.calls.at(-1)?.[1]).toBe(root + "/history");
  expect(JSON.parse(String(api.mock.calls.at(-1)?.[2]?.body))).toEqual({ contactKey: customer.contactKey, page: 2 });
});

it("requires confirmation for both actions and releases only the displayed expiry", async () => {
  const expectedUntil = new Date(Date.now() + 900000).toISOString();
  api.mockResolvedValueOnce(list).mockResolvedValueOnce({ quarantineUntil: expectedUntil })
    .mockResolvedValueOnce({ items: [{ ...customer, quarantineUntil: expectedUntil }] })
    .mockResolvedValueOnce({ quarantineUntil: null }).mockResolvedValueOnce(list);
  render(<SurveyCustomers settings={settings} />);
  fireEvent.click(await screen.findByText("Quarantine"));
  expect(api).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "30" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Quarantine" }));
  fireEvent.click(await screen.findByText("Remove from quarantine"));
  expect(api).toHaveBeenCalledTimes(3);
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove from quarantine" }));
  await screen.findByText("Quarantine removed.");
  expect(api.mock.calls.filter(c => c[2]?.method === "PUT").map(c => [c[1], JSON.parse(String(c[2]?.body))])).toEqual([
    [root + "/quarantine", { contactKey: customer.contactKey, action: "set", minutes: 30 }],
    [root + "/quarantine", { contactKey: customer.contactKey, action: "release", expectedUntil }],
  ]);
});

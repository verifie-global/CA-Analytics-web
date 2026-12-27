// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { I18nProvider, LOCALE_STORAGE_KEY } from "./i18n";
import { NotificationMonitor } from "./NotificationMonitor";
import type { AppSettings } from "./types";

const settings: AppSettings = {
  companyId: "5", userId: 10, userRole: "User", baseUrl: "https://example.test",
  accessToken: "test", apiToken: "", permissions: { smsSettings: "read" },
};
const path = settings.baseUrl + "/api/companies/5/notification-apis/attempts";
const attempt = {
  id: "first", traceId: crypto.randomUUID(), createdAt: "2026-01-01T12:00:00Z",
  channel: "sms", provider: "Example · v1", kind: "invitation", attempt: 2,
  status: "accepted", httpStatus: 202, elapsedMs: 120,
};
const page = { page: 1, days: 7, total: 1, counts: { accepted: 1 }, items: [attempt] };
const empty = { ...page, total: 0, counts: {}, items: [] };
const mock = () => {
  const send = vi.fn();
  vi.stubGlobal("fetch", send);
  return send;
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const select = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.removeItem(LOCALE_STORAGE_KEY); });

it("shows provider outcomes, trace IDs and attempt counts separately from receipts without exposing payloads", async () => {
  const send = mock().mockResolvedValueOnce(Response.json({ ...page, total: 2, counts: { accepted: 1, unknown: 1 },
    items: [{ ...attempt, secret: "sensitive-token", responseBody: "private-body" }, {
      ...attempt, id: "second", traceId: crypto.randomUUID(), attempt: 1, channel: "push", kind: "reminder",
      provider: "App", status: "unknown", httpStatus: null,
    }] }));
  render(<NotificationMonitor settings={settings}/>);
  const table = within(await screen.findByRole("table"));
  expect(send.mock.calls[0][0]).toBe(path + "?days=7&page=1");
  expect(send.mock.calls[0][1].cache).toBe("no-store");
  expect(button("All attempts 2").getAttribute("aria-pressed")).toBe("true");
  expect(table.getByText("SMS · Invitation")).toBeTruthy();
  expect(table.getByText("Push · Reminder")).toBeTruthy();
  expect(table.getByText("Unknown")).toBeTruthy();
  expect(table.getByText("—")).toBeTruthy();
  expect(table.getByText("202")).toBeTruthy();
  expect(table.getByText(attempt.traceId)).toBeTruthy();
  expect(table.getAllByText("120 ms")).toHaveLength(2);
  expect(screen.getByText(/does not confirm delivery/)).toBeTruthy();
  expect(screen.getByText(/Check with the provider before resending/)).toBeTruthy();
  expect(document.body.innerHTML).not.toMatch(/sensitive-token|private-body/);
  expect(send).toHaveBeenCalledTimes(1);
});

it("filters on the server, pages through attempts, retains aggregate counts and refreshes manually", async () => {
  const counts = { ...page.counts, authFailed: 26 };
  const auth = { ...attempt, status: "authFailed", httpStatus: 401 };
  const first = { ...page, total: 26, counts, items: Array.from({ length: 25 }, (_, id) => ({ ...auth, id })) };
  const send = mock().mockResolvedValueOnce(Response.json(page))
    .mockResolvedValueOnce(Response.json(first))
    .mockResolvedValueOnce(Response.json({ ...first, page: 2, items: [auth] }))
    .mockResolvedValueOnce(Response.json(empty)).mockResolvedValueOnce(Response.json(empty))
    .mockResolvedValueOnce(Response.json(empty)).mockResolvedValueOnce(Response.json(page));
  render(<NotificationMonitor settings={settings}/>);
  await screen.findByRole("table");
  fireEvent.click(button(/^Auth failed/));
  await screen.findByText("1–25 / 26");
  expect(button("Auth failed 26").getAttribute("aria-pressed")).toBe("true");
  expect(button("All attempts 27")).toBeTruthy();
  fireEvent.click(button("Next"));
  await screen.findByText("26–26 / 26");
  expect((button("Next") as HTMLButtonElement).disabled).toBe(true);
  select("Channel", "push");
  await screen.findByText(/No attempts/);
  select("Period", "30");
  await screen.findByText(/No attempts/);
  fireEvent.click(button(/^All attempts/));
  await screen.findByText(/No attempts/);
  fireEvent.click(button("Refresh"));
  await screen.findByRole("table");
  expect(send.mock.calls.map(([url]) => url.slice(path.length))).toEqual([
    "?days=7&page=1", "?days=7&page=1&status=authFailed", "?days=7&page=2&status=authFailed",
    "?days=7&page=1&channel=push&status=authFailed", "?days=30&page=1&channel=push&status=authFailed",
    "?days=30&page=1&channel=push", "?days=30&page=1&channel=push",
  ]);
  expect(send.mock.calls.every(([, init]) => !init.body && (!init.method || init.method === "GET"))).toBe(true);
});

it("isolates companies, aborts superseded requests and excludes unauthorized users", async () => {
  const send = mock().mockImplementationOnce(() => new Promise(() => {})).mockResolvedValueOnce(Response.json(page));
  const view = render(<NotificationMonitor settings={{ ...settings, userRole: "Admin", apiToken: "partner" }}/>);
  expect(send).not.toHaveBeenCalled();
  view.rerender(<NotificationMonitor settings={settings}/>);
  view.rerender(<NotificationMonitor settings={{ ...settings, companyId: "6" }}/>);
  await screen.findByText(attempt.traceId);
  expect(send.mock.calls[0][1].signal.aborted).toBe(true);
  expect(send.mock.calls[1][0]).toContain("/companies/6/");
  view.rerender(<NotificationMonitor settings={{ ...settings, permissions: {} }}/>);
  expect(screen.queryByText(attempt.traceId)).toBeNull();
  expect(send).toHaveBeenCalledTimes(2);
});

it.each([401, 403])("discards prior results and handles HTTP %i without showing server errors", async status => {
  const unauthorized = vi.fn();
  mock().mockResolvedValueOnce(Response.json(page))
    .mockResolvedValueOnce(Response.json({ message: "private-service-message" }, { status }));
  render(<NotificationMonitor settings={settings} onUnauthorized={unauthorized}/>);
  await screen.findByText(attempt.traceId);
  fireEvent.click(button("Refresh"));
  await screen.findByRole("alert");
  expect(document.body.innerHTML).not.toContain("private-service-message");
  expect(screen.queryByText(attempt.traceId)).toBeNull();
  expect(unauthorized).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
});

it.each([["ru", "Попытки отправки"], ["hy", "Ուղարկման փորձեր"]])("localizes the monitor in %s", async (locale, title) => {
  localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  mock().mockResolvedValueOnce(Response.json(page));
  render(<I18nProvider><NotificationMonitor settings={settings}/></I18nProvider>);
  await waitFor(() => expect(screen.getByRole("table", { name: title })).toBeTruthy());
});

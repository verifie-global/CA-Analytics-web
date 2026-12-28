// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { request } from "./api";
import { publicSurveyApiOrigin } from "./publicSurveyApi";
import SurveyLinkManagement from "./SurveyLinkManagement";
import { linkQuery, linksCsv, type LinkPage, type LinkRow } from "./surveyLinkManagementApi";
import type { AppSettings } from "./types";

vi.mock("./api", () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const settings: AppSettings = {
  baseUrl: publicSurveyApiOrigin + "/", companyId: "24", userId: 1, userRole: "User",
  apiToken: "", accessToken: "test",
  permissions: { surveys: "write", surveyCampaigns: "read", surveyResponses: "read", exports: "read" },
};
const root = "/api/companies/24/surveys/survey/links";
const active: LinkRow = {
  id: "11111111-1234-1234-1234-123456789abc", status: "active", version: 3,
  createdAt: "2026-02-07", expiresAt: "2026-02-14", submittedAt: null,
  channel: "sms", customer: "***22", campaign: "Winter", service: "loan", branch: "North", employee: "4321", transaction: "tx-8",
};
const opened: LinkRow = {
  ...active, id: "22222222-1234-1234-1234-123456789abc", status: "opened", openedAt: "2026-02-08T10:05:00Z",
};
const expired: LinkRow = { ...active, id: "33333333-1234-1234-1234-123456789abc", status: "expired" };
const page: LinkPage = {
  total: 31, currentVersion: 4, versions: [4, 3], items: [active, opened, expired],
  summary: { total: 31, active: 28, opened: 1, expired: 2, submitted: 0, revoked: 0 },
};
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const change = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const body = (index: number) => JSON.parse(String(api.mock.calls[index][2]?.body));
const ready = () => screen.findByText("11111111");
async function open(session = settings) {
  const callbacks = { onBack: vi.fn(), onChanged: vi.fn(), onDenied: vi.fn() };
  api.mockResolvedValue(page);
  render(<SurveyLinkManagement settings={session} id="survey" name="Support" editable {...callbacks} />);
  await ready();
  return callbacks;
}
afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("Survey link management", () => {
  it("pages, resets page selection, and sends only applied sensitive filters in request bodies", async () => {
    await open();
    expect(api.mock.calls[0][1]).toBe(root + "/manage");
    expect(api.mock.calls[0][3]?.toString()).toBe("page=1&size=25");
    fireEvent.click(screen.getByLabelText("Select 11111111"));
    click("Next");
    await ready();
    expect(api.mock.calls[1][3]?.get("page")).toBe("2");
    expect(screen.queryByText(/Revoke selected/)).toBeNull();
    click(/^Active/);
    await ready();
    expect(api.mock.calls[2][3]?.toString()).toBe("page=1&size=25&status=active");
    change("Rows per page", "50");
    await ready();
    change("Link ID, phone, email or customer ID", " user@example.test ");
    change("Version", "3");
    change("Channel", "sms");
    click("More filters");
    change("Branch", "North");
    change("Created from", "2026-01-01");
    click("Apply");
    await ready();
    const expected = { page: 1, size: 50, q: "user@example.test", version: 3, channel: "sms", status: "active",
      branch: "North", createdFrom: "2026-01-01" };
    expect(api.mock.calls[4][2]?.method).toBe("POST");
    expect(api.mock.calls[4][3]).toBeUndefined();
    expect(body(4)).toEqual(expected);
    api.mockRejectedValueOnce({ status: 422 });
    click("Export CSV");
    await screen.findByText(/10,000 links/);
    expect(api.mock.calls[5][1]).toBe(root + "/manage/export");
    expect(body(5)).toEqual(expected);
  });

  it("filters opened links separately and allows individual revocation until submission", async () => {
    await open();
    expect(screen.getByRole("button", { name: "Active 28" })).toBeTruthy();
    api.mockResolvedValueOnce({ ...page, items: [opened], total: 1 });
    click("Opened 1");
    await screen.findByText("22222222");
    expect(api.mock.calls[1][3]?.toString()).toBe("page=1&size=25&status=opened");
    expect(screen.getByRole("button", { name: "Opened 1" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(screen.getByRole("table")).getByText("Opened").getAttribute("data-status")).toBe("opened");
    click("Revoke 22222222");
    api.mockResolvedValueOnce({ revoked: 1 });
    click("Revoke");
    await screen.findByText("Links revoked · 1");
    expect(body(2)).toEqual({ ids: [opened.id], confirmed: true });
  });

  it("revokes active and opened links together only after confirmation", async () => {
    const { onChanged } = await open();
    fireEvent.click(screen.getByLabelText("Select active and opened links on this page"));
    click("Revoke selected (2)");
    expect(api).toHaveBeenCalledTimes(1);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    click("Revoke selected (2)");
    api.mockResolvedValueOnce({ revoked: 2 });
    click("Revoke");
    await screen.findByText("Links revoked · 2");
    expect(api.mock.calls[1][1]).toBe(root + "/revoke");
    expect(body(1)).toEqual({ ids: [active.id, opened.id], confirmed: true });
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Revoke selected/)).toBeNull();
  });

  it("issues a private current-version link without sending or retaining its token in requests", async () => {
    await open();
    click("Reissue 33333333");
    change("Valid for (days)", "91");
    expect(screen.getByRole("button", { name: "Create link" }).hasAttribute("disabled")).toBe(true);
    change("Valid for (days)", "12");
    const token = "f".repeat(13);
    api.mockResolvedValueOnce({ token, link: { ...active, version: 4 } });
    click("Create link");
    await screen.findByDisplayValue(location.origin + "/s#" + token);
    expect(api.mock.calls.map(call => call[1])).toEqual([root + "/manage", root + "/" + expired.id + "/reissue?compact=true", root + "/manage"]);
    expect(body(1)).toEqual({ version: 4, expiresInDays: 12, confirmed: true });
    click("Hide link");
    expect(screen.queryByDisplayValue(/\/s#/)).toBeNull();
    expect(JSON.stringify(api.mock.calls)).not.toContain(token);
  });

  it("keeps the authorized email intact in the grid and link details", async () => {
    const email = "branch.visitor+feedback@a-long-subdomain.example.test";
    const row: LinkRow = { ...opened, channel: "email", customer: email };
    api.mockResolvedValueOnce({ ...page, items: [row], total: 1 });
    api.mockResolvedValueOnce({ ...row, delivery: null, answers: null });
    render(<SurveyLinkManagement settings={settings} id="survey" name="Support" editable
      onBack={vi.fn()} onDenied={vi.fn()} />);
    await screen.findByText(email);
    click("Link details 22222222");
    expect(await within(screen.getByRole("dialog")).findByText(email)).toBeTruthy();
  });

  it("shows only authorized data, with no write or export controls for readers", async () => {
    const { onBack } = await open({ ...settings, permissions: { surveys: "read" } });
    expect(screen.queryByText("***22")).toBeNull();
    expect(screen.queryByText("Export CSV")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByText("Reissue")).toBeNull();
    click("More filters");
    expect(screen.queryByLabelText("Branch")).toBeNull();
    api.mockResolvedValueOnce({ ...active, answers: [{ question: "Q", answer: "Hidden answer" }], delivery: { status: "sent" } });
    click("Link details 11111111");
    await screen.findByText(active.id);
    expect(screen.queryByText("North")).toBeNull();
    expect(screen.queryByText("***22")).toBeNull();
    expect(screen.queryByText("Hidden answer")).toBeNull();
    expect(screen.queryByText("First opened")).toBeNull();
    expect(screen.queryByText("Delivery history")).toBeNull();
    click("Close");
    click("Back to links");
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("loads delivery history and answers on demand, and forwards access denial", async () => {
    const { onDenied } = await open();
    api.mockResolvedValueOnce({ ...active, openedAt: opened.openedAt, submittedAt: "2026-02-09T09:00:00Z",
      answers: [{ question: "Q", answer: "Great" }],
      delivery: { channel: "sms", campaign: "Winter", status: "sent", provider: "Example" } });
    click("Link details 11111111");
    await screen.findByText("Great");
    const firstOpened = screen.getByText("First opened");
    expect(firstOpened.nextElementSibling?.querySelector("time")?.dateTime).toBe(opened.openedAt);
    expect(screen.getByText("Example")).toBeTruthy();
    expect(api.mock.calls[1][1]).toBe(root + "/" + active.id + "/details");
    click("Close");
    api.mockRejectedValueOnce({ status: 403 });
    click("Refresh");
    await waitFor(() => expect(onDenied).toHaveBeenCalledWith(403));
  });

  it("limits fields by grant and neutralizes spreadsheet formulas", () => {
    const row = { ...active, campaign: '\t=HYPERLINK("link")', token: "private" };
    const csv = linksCsv([row], true, false);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"\' =HYPERLINK(""link"")"');
    expect(csv).not.toMatch(/private|North|tx-8/);
    expect(linksCsv([row], false, true)).not.toContain("***22");
    const exportText = linksCsv([opened, active], false, false);
    expect(exportText.split("\r\n")[0]).toContain("openedAt");
    expect(exportText.split("\r\n")[1]).toContain('"2026-02-08T10:05:00Z"');
    expect(exportText.split("\r\n")[2].endsWith(',""')).toBe(true);
    expect(linkQuery({ branch: "North", service: "loan" }, 1, 25, true, false).toString()).toBe("page=1&size=25&service=loan");
  });
});

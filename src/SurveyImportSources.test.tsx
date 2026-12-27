// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SurveyImportSources } from "./SurveyImportSources";
import { SurveyCampaignPanel } from "./SurveyCampaignPanel";
import { newSource, type Feed, type Sources } from "./surveyImportApi";
import { I18nProvider, LOCALE_STORAGE_KEY } from "./i18n";
import type { AppSettings } from "./types";

const settings: AppSettings = { userId: 4, companyId: "5", baseUrl: "https://example.test", apiToken: "", accessToken: "test" };
const props = { settings, surveyId: "survey-1", surveyVersion: 7, write: true, onImported: vi.fn(), onUnauthorized: vi.fn() };
const base = settings.baseUrl + "/api/companies/5/surveys/survey-1/campaigns/sources";
const folder: Feed = { ...newSource(7), version: 2, name: "Contacts", enabled: true,
  hasKey: false, lastCheckedAt: null, lastResult: null };
const partner: Feed = { ...folder, name: "Partner", kind: "partner", intervalMinutes: 0,
  channel: "push", provider: "custom:2:demo", hasKey: true };
const data: Sources = { items: [folder], history: [], folderReady: true, s3Ready: true, mailReady: true,
  smsProviders: ["Twilio"], pushProviders: ["custom:2:demo"], providerLabels: { "custom:2:demo": "App · v2" } };
const json = (body: unknown, status = 200) => Response.json(body, { status });
const mock = (first: Partial<Sources> = {}) => {
  const send = vi.fn().mockResolvedValueOnce(json({ ...data, ...first }));
  vi.stubGlobal("fetch", send);
  return send;
};
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const change = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const confirm = (name: string) => fireEvent.click(within(screen.getByRole("dialog", { name })).getByRole("button", { name }));
const loaded = () => screen.findByLabelText("Source name", {}, { timeout: 5000 });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  localStorage.removeItem(LOCALE_STORAGE_KEY);
});

it("renders one import heading inside Campaigns and returns to the campaign list", async () => {
  const list = { ...data, items: [], total: 0 };
  const send = mock(list).mockResolvedValueOnce(json({ ...data, items: [] })).mockResolvedValueOnce(json(list));
  render(<SurveyCampaignPanel settings={settings} id="survey-1" version={7} languages={["en"]}
    ready editable dirty={false} onDenied={vi.fn()} onDirty={vi.fn()} setBusy={vi.fn()} ask={vi.fn()}
    discard={(_, proceed) => proceed()}/>);
  await screen.findByText("No campaigns yet");
  click("Import sources");
  await screen.findByText("No import sources yet.");
  expect(screen.getAllByRole("heading", { name: "Import sources · v7" })).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: /All campaigns/ }));
  await screen.findByText("No campaigns yet");
  expect(send).toHaveBeenCalledTimes(3);
});

it("creates a disabled S3 feed with a new ID, validates paths and expiry and refreshes the source list", async () => {
  const send = mock({ items: [] }).mockResolvedValueOnce(json(folder)).mockResolvedValueOnce(json(data));
  render(<SurveyImportSources {...props}/>);
  await screen.findByText("No import sources yet.");
  click("New source");
  expect(field("Enable source").checked).toBe(false);
  expect(field("Scan frequency").value).toBe("15");
  change("Source name", "  Recent visits  ");
  change("Source type", "s3");
  change("File format", "satisfai");
  change("Delivery channel", "sms");
  expect(field("Delivery provider").value).toBe("");
  expect(field("Enable source").disabled).toBe(true);
  change("Delivery provider", "Twilio");
  for (const invalid of ["/absolute", "../file", "a//b", "a/./b", "x/", "x?y", "a/ b", "north./x", "CON", "a/LPT3.csv"]) {
    change("Subfolder", invalid);
    expect(button("Save source").disabled).toBe(true);
  }
  change("Subfolder", "north region/branch_1");
  fireEvent.click(field("Send one reminder"));
  change("Days after invitation", "7");
  expect(button("Save source").disabled).toBe(true);
  change("Days after invitation", "2");
  click("Save source");
  await screen.findByDisplayValue("Contacts");
  expect(send.mock.calls.map(([url]) => url)).toEqual([base, expect.stringMatching(/sources\/[0-9a-f-]{36}$/), base]);
  expect(send.mock.calls[1][1].method).toBe("PUT");
  expect(JSON.parse(send.mock.calls[1][1].body)).toEqual({
    kind: "s3", version: 0, surveyVersion: 7, enabled: false, channel: "sms", provider: "Twilio",
    folder: "north region/branch_1", format: "satisfai", name: "Recent visits", intervalMinutes: 15,
    expiresInDays: 7, reminderAfterDays: 2,
  });
});

it("confirms automatic sending once on activation and confirms a manual scan before starting campaigns", async () => {
  const send = mock({ items: [{ ...folder, enabled: false }] })
    .mockResolvedValueOnce(json(folder)).mockResolvedValueOnce(json(data))
    .mockResolvedValueOnce(json({ created: 1, rejected: 2, skipped: 3 }))
    .mockResolvedValueOnce(json({ ...data, history: [{ sourceId: folder.id, at: "2026-01-07T00:04:00Z",
      status: "created", count: 2, campaignId: "example-campaign" }] }));
  render(<SurveyImportSources {...props}/>);
  await loaded();
  expect(field("Source type").disabled).toBe(true);
  expect(field("Delivery channel").disabled).toBe(true);
  expect(button("Scan now").disabled).toBe(true);
  change("Scan frequency", "0");
  fireEvent.click(field("Enable source"));
  click("Save source");
  expect(screen.getByText(/without further approval/)).toBeTruthy();
  expect(send).toHaveBeenCalledTimes(1);
  confirm("Save source");
  await loaded();
  expect(JSON.parse(send.mock.calls[1][1].body)).toMatchObject({ provider: "", version: 2, enabled: true, intervalMinutes: 0 });
  expect(JSON.parse(send.mock.calls[1][1].body)).not.toHaveProperty("hasKey");
  click("Scan now");
  expect(screen.getByText(/Scanning now starts sending/)).toBeTruthy();
  expect(send).toHaveBeenCalledTimes(3);
  confirm("Scan now");
  await screen.findByText("example-campaign");
  expect(send.mock.calls[3][0]).toBe(base + "/" + folder.id + "/scan");
  expect(JSON.parse(send.mock.calls[3][1].body)).toEqual({ version: 2 });
  expect(screen.getByText(/Campaigns started · 1/)).toBeTruthy();
  expect(props.onImported).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledTimes(5);
});

it("shows exact partner instructions, rotates and revokes after confirmation and keeps the key only until dismissal", async () => {
  const response = { ...data, items: [partner] };
  const send = mock(response).mockResolvedValueOnce(json({ key: "synthetic-once" }))
    .mockResolvedValueOnce(json(response)).mockResolvedValueOnce(json({}))
    .mockResolvedValueOnce(json({ ...data, items: [{ ...partner, hasKey: false }] }));
  render(<SurveyImportSources {...props}/>);
  await loaded();
  expect(screen.getByText("POST https://example.test/api/v1/survey-imports/5/" + partner.id)).toBeTruthy();
  expect(screen.getByText(/X-Survey-Import-Key/)).toBeTruthy();
  expect(screen.getByText(/"customerId"/)).toBeTruthy();
  expect(screen.queryByLabelText("Scan frequency")).toBeNull();
  expect(screen.queryByRole("button", { name: "Scan now" })).toBeNull();
  click("Rotate key");
  expect(send).toHaveBeenCalledTimes(1);
  confirm("Rotate key");
  await screen.findByDisplayValue("synthetic-once");
  await loaded();
  expect(field("Import key").readOnly).toBe(true);
  click("Close");
  expect(document.body.innerHTML).not.toContain("synthetic-once");
  click("Revoke key");
  expect(send).toHaveBeenCalledTimes(3);
  confirm("Revoke key");
  await screen.findByText("No key");
  expect(send.mock.calls.map(([url]) => url)).toEqual([base, base + "/" + partner.id + "/rotate",
    base, base + "/" + partner.id + "/revoke", base]);
  expect(send.mock.calls.every(([, init]) => init.cache === "no-store" && !init.body?.includes("synthetic-once"))).toBe(true);
});

it("blocks activation without a configured channel, blocks stale scans and keeps reader controls disabled", async () => {
  const send = mock({ items: [{ ...folder, surveyVersion: 5, enabled: false }], mailReady: false })
    .mockResolvedValueOnce(json({ ...data, items: [partner] }));
  const view = render(<SurveyImportSources {...props}/>);
  await loaded();
  expect(screen.getByText(/older survey version/)).toBeTruthy();
  expect(field("Enable source").disabled).toBe(true);
  expect(button("Scan now").disabled).toBe(true);
  view.rerender(<SurveyImportSources {...props} write={false}/>);
  await screen.findByDisplayValue("Partner");
  expect(field("Source name").matches(":disabled")).toBe(true);
  expect(screen.queryByRole("button", { name: "New source" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Rotate key" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Save source" })).toBeNull();
  expect(send).toHaveBeenCalledTimes(2);
});

it("hides untrusted diagnostics and resets the workspace on a company change", async () => {
  const send = mock().mockResolvedValueOnce(json({ code: "private-service-message" }, 401));
  const view = render(<SurveyImportSources {...props}/>);
  await loaded();
  view.rerender(<SurveyImportSources {...props} settings={{ ...settings, companyId: "8" }}/>);
  await screen.findByText("Access denied.");
  expect(props.onUnauthorized).toHaveBeenCalledOnce();
  expect(send.mock.calls[1][0]).toContain("/companies/8/");
  expect(screen.queryByDisplayValue("Contacts")).toBeNull();
  expect(document.body.innerHTML).not.toContain("private-service-message");
});

it.each([["ru", "Новый источник"], ["hy", "Նոր աղբյուր"]])("localizes source settings in %s", async (locale, title) => {
  localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  mock({ items: [] });
  render(<I18nProvider><SurveyImportSources {...props}/></I18nProvider>);
  expect(await screen.findByRole("button", { name: title })).toBeTruthy();
});

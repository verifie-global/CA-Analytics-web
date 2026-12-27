// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SurveyImportSources } from "./SurveyImportSources";
import { NpsIntegrations } from "./NpsIntegrations";
import { newIntegration, type NpsData, type NpsFeed } from "./npsIntegrationApi";
import { I18nProvider, LOCALE_STORAGE_KEY } from "./i18n";
import type { AppSettings } from "./types";

const settings: AppSettings = { userId: 4, companyId: "5", baseUrl: "https://example.test", apiToken: "", accessToken: "test" };
const props = { settings, write: true, onBack: vi.fn(), onImported: vi.fn(), onUnauthorized: vi.fn(), onDirty: vi.fn() };
const base = settings.baseUrl + "/api/companies/5/surveys/nps-integrations";
const partner: NpsFeed = {
  ...newIntegration(), version: 2, name: "Visits", lastCheckedAt: null, lastResult: null, hasKey: true,
  routes: [{ service: "A", method: 1, surveyId: "survey-1", surveyVersion: 7, provider: "Twilio" }],
};
const file: NpsFeed = { ...partner, hasKey: false, kind: "folder", enabled: true, intervalMinutes: 15 };
const data: NpsData = { items: [], history: [], folderReady: true, s3Ready: true, mailReady: true,
  surveys: [{ id: "survey-1", name: "Branch", version: 7, ready: true },
    { id: "survey-2", name: "Online", version: 2, ready: true }],
  smsProviders: ["Twilio"], pushProviders: ["custom:2:demo"], providerLabels: { "custom:2:demo": "App · v2" } };

const json = (body: unknown, status = 200) => Response.json(body, { status });
function mock(...responses: unknown[]) {
  const send = vi.fn();
  responses.forEach(body => send.mockResolvedValueOnce(body instanceof Response ? body : json(body)));
  vi.stubGlobal("fetch", send);
  return send;
}
const field = (name: string, i = 0) => screen.getAllByLabelText<HTMLInputElement>(name)[i];
const change = (name: string, value: string, i = 0) => fireEvent.change(field(name, i), { target: { value } });
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const confirm = (name: string) => fireEvent.click(within(screen.getByRole("dialog", { name })).getByRole("button", { name }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  localStorage.removeItem(LOCALE_STORAGE_KEY);
});

it("opens company NPS routing from survey imports and drops it on tenant change", async () => {
  const send = mock(data, data, data);
  const view = render(<SurveyImportSources {...props} surveyId="survey-1" surveyVersion={7}/>);
  fireEvent.click(await screen.findByRole("button", { name: "NPS integrations" }));
  await screen.findByText("No NPS sources yet.");
  expect(send.mock.calls[1][0]).toBe(base);
  expect(screen.getByText(/POST https:\/\/example.test\/Api\/Trigger\/Token/)).toBeTruthy();
  expect(screen.getByText(/"transactionID"/)).toBeTruthy();
  expect(screen.getByText(/transactionID;distributionMethod;languageCode;clientCode/)).toBeTruthy();
  click("New NPS source");
  change("Source name", "Local change");
  click(/Import sources/);
  expect(screen.getByRole("dialog")).toBeTruthy();
  view.rerender(<SurveyImportSources {...props} settings={{ ...settings, companyId: "6" }} surveyId="survey-1" surveyVersion={7}/>);
  await screen.findByText("No import sources yet.");
  expect(screen.queryByDisplayValue("Local change")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("saves a new shared folder without any survey, channel, provider or existing code", async () => {
  const send = mock({ ...data, surveys: [], serviceCodeCount: 0, smsProviders: [], pushProviders: [], mailReady: false }, file, data);
  render(<NpsIntegrations {...props}/>);
  fireEvent.click(await screen.findByRole("button", { name: "New NPS source" }));
  expect(field("Source type").value).toBe("folder");
  expect(screen.getByText(/No service codes are assigned/)).toBeTruthy();
  expect(screen.getByText(/CSV column 6/)).toBeTruthy();
  for (const label of ["Service code", "Delivery method", "Delivery provider", "Target survey"])
    expect(screen.queryByLabelText(label)).toBeNull();
  expect(screen.queryByText(/Add rule/)).toBeNull();
  change("Source name", "Inbox");
  click("Save source");
  await screen.findByText("Source saved.");
  expect(JSON.parse(send.mock.calls[1][1].body)).toMatchObject({
    name: "Inbox", kind: "folder", enabled: false, useServiceCodes: true, routes: [],
  });
});

it("discards unsaved partner rules when switching to shared S3 and confirms activation", async () => {
  const send = mock({ ...data, serviceCodeCount: 0 }, file, data);
  render(<NpsIntegrations {...props}/>);
  fireEvent.click(await screen.findByRole("button", { name: "New NPS source" }));
  change("Source name", "Storage");
  change("Source type", "partner");
  change("Service code", "local");
  expect(button("Save source").disabled).toBe(true);
  change("Source type", "s3");
  expect(screen.queryByLabelText("Service code")).toBeNull();
  change("Subfolder", "inbox");
  fireEvent.click(field("Enable source"));
  click("Save source");
  expect(send).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("dialog").textContent).toContain("skip all rows");
  confirm("Save source");
  await screen.findByText("Source saved.");
  expect(JSON.parse(send.mock.calls[1][1].body)).toMatchObject({
    kind: "s3", folder: "inbox", version: 0, enabled: true, useServiceCodes: true, routes: [],
  });
});

it("keeps shared imports disabled until storage is ready", async () => {
  const shared = { ...file, enabled: false, routes: [], useServiceCodes: true };
  mock({ ...data, items: [shared], serviceCodeCount: 1, folderReady: false });
  render(<NpsIntegrations {...props}/>);
  await screen.findByLabelText("Source name");
  expect(field("Enable source").disabled).toBe(true);
  expect(screen.queryByLabelText("Delivery provider")).toBeNull();
  expect(screen.queryByText(/No service codes are assigned/)).toBeNull();
});

it("preserves explicit S3 routing for two survey versions and blocks duplicate service and method pairs", async () => {
  const legacy = { ...file, kind: "s3", enabled: false, useServiceCodes: false };
  const send = mock({ ...data, items: [legacy] }, legacy, { ...data, items: [legacy] });
  render(<NpsIntegrations {...props}/>);
  await screen.findByLabelText("Source name");
  expect(field("Source type").disabled).toBe(true);
  expect(field("Enable source").checked).toBe(false);
  change("Source name", "Branches");
  change("Subfolder", "North branch/inbox");
  change("Quarantine in days", "5");
  change("Service code", "  A  ");
  change("Target survey", "survey-1");
  change("Delivery provider", "Twilio");
  click(/Add rule/);
  change("Service code", "A", 1);
  change("Target survey", "survey-2", 1);
  expect(screen.getAllByText(/already have a rule/)).toHaveLength(2);
  expect(button("Save source").disabled).toBe(true);
  change("Delivery method", "2", 1);
  expect(field("Enable source").disabled).toBe(true);
  change("Delivery provider", "custom:2:demo", 1);
  expect(field("Enable source").disabled).toBe(false);
  click("Save source");
  await screen.findByText("Source saved.");
  expect(send.mock.calls[1][0]).toMatch(new RegExp("^" + base + "/[0-9a-f-]{36}$"));
  expect(send.mock.calls[1][1].method).toBe("PUT");
  expect(JSON.parse(send.mock.calls[1][1].body)).toEqual({
    name: "Branches", version: 2, kind: "s3", folder: "North branch/inbox", expiresInDays: 7,
    quarantineDays: 5, intervalMinutes: 15, enabled: false, routes: [
      ...partner.routes, { service: "A", method: 2, surveyId: "survey-2", surveyVersion: 2, provider: "custom:2:demo" },
    ],
  });
});

it("requires activation confirmation and pins email delivery to the chosen survey", async () => {
  const send = mock({ ...data, items: [partner] }, partner, data);
  render(<NpsIntegrations {...props}/>);
  await screen.findByLabelText("Source name");
  change("Delivery method", "3");
  fireEvent.click(field("Enable source"));
  click("Save source");
  expect(send).toHaveBeenCalledTimes(1);
  confirm("Save source");
  await screen.findByText("Source saved.");
  expect(JSON.parse(send.mock.calls[1][1].body)).toMatchObject({
    enabled: true, version: 2, routes: [{ service: "A", method: 3, provider: "", surveyId: "survey-1", surveyVersion: 7 }],
  });
});

it("keeps replacement credentials private until dismissed and confirms revocation", async () => {
  const saved = { ...data, items: [partner] };
  const send = mock(saved, { key: "example-key", secret: "example-secret" }, saved, {}, data);
  render(<NpsIntegrations {...props}/>);
  fireEvent.click(await screen.findByRole("button", { name: "Rotate key" }));
  confirm("Rotate key");
  await screen.findByDisplayValue("example-secret");
  expect(field("Import key").value).toBe("example-key");
  expect(button(/Import sources/).disabled).toBe(true);
  expect(button("Refresh").disabled).toBe(true);
  expect(send.mock.calls[1][0]).toBe(base + "/" + partner.id + "/rotate");
  click("Close");
  expect(screen.queryByDisplayValue("example-secret")).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "Revoke key" }));
  confirm("Revoke key");
  await screen.findByText("Key revoked and source disabled.");
  expect(send.mock.calls[3][0]).toBe(base + "/" + partner.id + "/revoke");
  expect(JSON.stringify(send.mock.calls)).not.toContain("example-secret");
});

it("scans only a saved active source and shows permitted history without raw diagnostics", async () => {
  const saved = { ...data, items: [file] };
  const send = mock(saved, { created: 2, skipped: 3, rejected: 1 }, { ...saved, history: [
    { at: "2026-12-27T00:00:00Z", sourceId: file.id, service: "A", method: 1, branchIndex: "007",
      employeeEmail: "000452", status: "rejected", code: "sensitive-diagnostic", customerPhone: "private-phone" },
  ] });
  render(<NpsIntegrations {...props}/>);
  fireEvent.click(await screen.findByRole("button", { name: "Scan now" }));
  confirm("Scan now");
  await screen.findByText("007");
  expect(screen.getByText("000452")).toBeTruthy();
  expect(document.body.innerHTML).not.toMatch(/sensitive-diagnostic|private-phone/);
  expect(send.mock.calls[1][0]).toBe(base + "/" + file.id + "/scan");
  expect(JSON.parse(send.mock.calls[1][1].body)).toEqual({ version: 2 });
  expect(props.onImported).toHaveBeenCalledOnce();
});

it.each([
  ["en", "Skipped", "Unmapped service", "No delivery rule for this service", "Missing delivery method"],
  ["hy", "Բաց թողնված", "Ծառայությունը կարգավորված չէ", "Այս ծառայության համար առաքման կանոն չկա", "Առաքման եղանակը նշված չէ"],
  ["ru", "Пропущено", "Для услуги нет правил", "Для услуги нет правила с этим способом доставки", "Не указан способ доставки"],
])("explains skipped transaction rows in %s", async (locale, skipped, service, method, missing) => {
  localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  const entry = { sourceId: file.id, at: "2026-12-27T00:00:00Z", status: "skipped" } as const;
  const history: NpsData["history"] = [
    { ...entry, service: "B", method: 1, code: "unmappedService" },
    { ...entry, service: "A", method: 2, code: "unmappedMethod" },
    { ...entry, service: "A", method: null, code: "missingMethod" },
  ];
  const send = mock({ ...data, items: [file], history });
  render(<I18nProvider><NpsIntegrations {...props} write={false}/></I18nProvider>);
  expect(await screen.findByText(service)).toBeTruthy();
  expect(screen.getAllByText(skipped)).toHaveLength(3);
  expect(screen.getByText(method)).toBeTruthy();
  expect(screen.getByText(missing).closest("li")?.textContent).not.toContain("SMS");
  expect(document.body.textContent).not.toMatch(/unmappedService|unmappedMethod|missingMethod/);
  if (locale === "en") {
    expect(screen.getByText(/Set distributionMethod \(field 10\) to 1, 2 or 3/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/defaults to SMS/);
  }
  expect(send).toHaveBeenCalledTimes(1);
});

it("blocks stale rules and lets the owner pause without a replacement", async () => {
  const send = mock({ ...data, items: [file], surveys: [{ ...data.surveys[0], version: 8 }] }, file, data);
  render(<NpsIntegrations {...props}/>);
  await screen.findByText(/selected version is unavailable/);
  expect(button("Scan now").disabled).toBe(true);
  fireEvent.click(field("Enable source"));
  click("Save source");
  await screen.findByText("Source saved.");
  expect(JSON.parse(send.mock.calls[1][1].body).enabled).toBe(false);
});

it.each([["ru", "Интеграции NPS"], ["hy", "NPS ինտեգրումներ"]])("localizes read-only sources in %s", async (locale, name) => {
  localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  mock({ ...data, items: [partner] });
  render(<I18nProvider><NpsIntegrations {...props} write={false}/></I18nProvider>);
  expect(await screen.findByDisplayValue("Visits")).toBeTruthy();
  expect(screen.getByRole("heading", { name })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /ключ|բանալի/i })).toBeNull();
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { request } from "./api";
import { SurveyCollection } from "./SurveyCollection";
import { newQuestion } from "./surveyDesign";
import type { Campaign } from "./surveyCampaignApi";
import type { AppSettings } from "./types";

vi.mock("./api", () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const settings: AppSettings = {
  baseUrl: "https://example.test", companyId: "24", userId: 1, userRole: "User",
  apiToken: "", accessToken: "test", permissions: { surveys: "write", surveyCampaigns: "write" },
};
const survey = {
  id: crypto.randomUUID(), version: 3, defaultLanguage: "en", status: "draft", name: "Visit",
  description: "", createdAt: "2026-01-01", updatedAt: "2026-01-01",
};
const root = "/api/companies/24/surveys/" + survey.id + "/campaigns";
const draft: Campaign = {
  id: crypto.randomUUID(), version: 2, surveyVersion: 3, status: "draft", name: "Winter",
  total: 1, sent: 0, reminded: 0, failed: 0, pending: 1, submitted: 0,
  expiresInDays: 7, reminderAfterDays: 2, createdAt: survey.createdAt, updatedAt: survey.updatedAt, startsAt: null,
};
const recipient = { email: "contact@example.test", name: "Alex", language: "en" };
const good = { total: 1, errors: [], recipients: [recipient] };
const csv = "email,name,language\ncontact@example.test,Alex,en";
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const confirm = (name: string) => fireEvent.click(
  within(screen.getByRole("dialog", { name })).getByRole("button", { name }));
const writes = () => api.mock.calls.filter(([, , init]) => init?.method === "POST")
  .map(([, url, init]) => ({ url, ...JSON.parse(String(init?.body)) }));
const page = (items: Campaign[]) => ({ items, total: items.length, mailReady: true });
const detail = (campaign: Campaign, mailReady = true) => ({
  campaign, items: [{ ...recipient, id: crypto.randomUUID(), status: "pending", sentAt: null, remindedAt: null }],
  total: 1, mailReady,
});

async function open(session = settings, archived = false, stale = false) {
  api.mockResolvedValueOnce({ survey: { ...survey, status: archived ? "archived" : "draft" },
    questions: [newQuestion("nps")] }).mockResolvedValueOnce({ version: 3, translations: {}, stale })
    .mockResolvedValueOnce({ total: 0, items: [] });
  render(<SurveyCollection id={survey.id} settings={session} onClose={vi.fn()} onDenied={vi.fn()} />);
  await screen.findByText("No links yet");
}

async function campaign(c = draft, mailReady = true) {
  api.mockResolvedValueOnce(page([c])).mockResolvedValueOnce(detail(c, mailReady));
  click("Campaigns");
  fireEvent.click(await screen.findByRole("button", { name: c.name }));
  await screen.findByText(recipient.email);
}

async function editor(s3Ready = false) {
  await open();
  api.mockResolvedValueOnce({ ...page([]), s3Ready });
  click("Campaigns");
  fireEvent.click(await screen.findByRole("button", { name: "New campaign" }));
  change("Campaign name", "Winter");
}

afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("Survey campaigns", () => {
  it("never loads a campaign without its separate permission", async () => {
    await open({ ...settings, permissions: { surveys: "write" } });
    expect(screen.queryByRole("button", { name: "Campaigns" })).toBeNull();
    expect(api.mock.calls.some(([, url]) => url.includes("/campaigns"))).toBe(false);
  });

  it.each([
    { grants: { surveys: "read", surveyCampaigns: "write" } as const, archived: false },
    { grants: { surveys: "write", surveyCampaigns: "read" } as const, archived: false },
    { grants: { surveys: "write", surveyCampaigns: "write" } as const, archived: true },
  ])("keeps read-only or archived campaigns viewable without sending ($archived)", async ({ grants, archived }) => {
    await open({ ...settings, permissions: grants }, archived);
    await campaign();
    expect(screen.queryByText("Start campaign")).toBeNull();
    expect(screen.queryByText("Cancel campaign")).toBeNull();
    expect(writes()).toEqual([]);
  });

  it("blocks creation until stale translations are reviewed", async () => {
    await open(settings, false, true);
    api.mockResolvedValueOnce(page([]));
    click("Campaigns");
    await screen.findByText(/finish reviewing/);
    expect(screen.queryByRole("button", { name: "New campaign" })).toBeNull();
  });

  it("reviews CSV on the server, blocks duplicates and stale previews, then saves without sending", async () => {
    await editor();
    const save = () => button("Save campaign draft").hasAttribute("disabled");
    const bad = csv + "\ncontact@example.test,Alex,en";
    api.mockResolvedValueOnce({ ...good, errors: [{ row: 3, code: "duplicate" }] });
    change("Paste or edit CSV", bad);
    expect(save()).toBe(true);
    click("Review recipients");
    await screen.findByText(/Duplicate recipient/);
    expect(save()).toBe(true);
    api.mockResolvedValueOnce(good).mockResolvedValueOnce(good);
    change("Paste or edit CSV", csv + "\n");
    click("Review recipients");
    await screen.findByText(recipient.email);
    expect(save()).toBe(false);
    change("Paste or edit CSV", csv);
    expect(save()).toBe(true);
    click("Review recipients");
    await screen.findByText(recipient.email);
    fireEvent.click(screen.getByLabelText("Send one reminder"));
    change("Days after invitation", "7");
    expect(save()).toBe(true);
    change("Days after invitation", "2");
    api.mockResolvedValueOnce(draft).mockResolvedValueOnce(detail(draft));
    click("Save campaign draft");
    await screen.findByText("Start campaign");
    expect(writes()).toEqual([
      { url: root + "/preview", surveyVersion: 3, channel: "email", csv: bad },
      { url: root + "/preview", surveyVersion: 3, channel: "email", csv: csv + "\n" },
      { url: root + "/preview", surveyVersion: 3, channel: "email", csv },
      { url: root, surveyVersion: 3, channel: "email", csv, name: "Winter", expiresInDays: 7, reminderAfterDays: 2 },
    ]);
  });

  it("handles UTF-8 uploads, blocks oversized files, and preserves quoted names in manual mode", async () => {
    await editor();
    const upload = screen.getByLabelText("Choose CSV file");
    fireEvent.change(upload, { target: { files: [{ size: 300000 }] } });
    expect(screen.getByRole("alert").textContent).toMatch(/256 KB/);
    fireEvent.change(upload, { target: { files: [{ size: csv.length, arrayBuffer: async () => new TextEncoder().encode(csv).buffer }] } });
    await screen.findByDisplayValue(csv, { normalizer: text => text });
    click("Enter manually");
    change("Email address", recipient.email);
    change("Name (optional)", 'Alex, "A"');
    api.mockResolvedValueOnce(good);
    click("Review recipients");
    await screen.findByText(recipient.email);
    expect(writes()[0].csv).toEqual('email,name,language\n"contact@example.test","Alex, ""A""","en"');
  });

  it("requires explicit confirmation and sends UTC only for a valid future start", async () => {
    await open();
    await campaign();
    click("Start campaign");
    expect(screen.getByText(/agreed to receive/)).toBeTruthy();
    click("Cancel");
    expect(writes()).toEqual([]);
    fireEvent.click(screen.getByLabelText("Schedule for later"));
    change("Start time (local)", "2020-01-01T10:00");
    expect(button("Schedule campaign").hasAttribute("disabled")).toBe(true);
    const time = new Date(Date.now() + 86400000);
    const local = new Date(time.getTime() - time.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    change("Start time (local)", local);
    click("Schedule campaign");
    expect(writes()).toEqual([]);
    const scheduled = { ...draft, status: "scheduled" as const, version: 3 };
    api.mockResolvedValueOnce(scheduled).mockResolvedValueOnce(detail(scheduled));
    confirm("Schedule campaign");
    await screen.findByText("Pause");
    expect(writes()).toEqual([{ url: root + "/" + draft.id + "/start", version: 2, confirmed: true,
      startsAt: new Date(local).toISOString() }]);
  });

  it("requires SMTP and current survey version before launch", async () => {
    await open();
    await campaign(draft, false);
    expect(button("Start campaign").hasAttribute("disabled")).toBe(true);
    api.mockResolvedValueOnce(detail({ ...draft, surveyVersion: 2 }));
    click("Refresh");
    await screen.findByText(/survey has changed/);
    expect(screen.queryByText("Start campaign")).toBeNull();
    expect(writes()).toEqual([]);
  });

  it.each([
    ["sms", "phone", "Phone number (E.164)", "+12025550120"],
    ["push", "customerId", "Customer ID", "000350:customer"],
  ] as const)("saves an unconfigured %s draft without starting and preserves string destinations", async (channel, column, label, value) => {
    await editor();
    change("Delivery channel", channel);
    click("Enter manually");
    change(label, value);
    const target = { ...recipient, email: "", [column]: value };
    const campaign = { ...draft, channel };
    api.mockResolvedValueOnce({ ...good, recipients: [target] }).mockResolvedValueOnce(campaign)
      .mockResolvedValueOnce({ ...detail(campaign), items: [{ ...target, status: "pending", id: "1" }] });
    click("Review recipients");
    await screen.findByText(value);
    click("Save campaign draft");
    const start = await screen.findByRole("button", { name: "Start campaign" });
    expect(start.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(value)).toBeTruthy();
    const rows = column + ',name,language\n"' + value + '","","en"';
    expect(writes()).toEqual([
      { url: root + "/preview", surveyVersion: 3, channel, csv: rows },
      { url: root, surveyVersion: 3, channel, csv: rows, name: "Winter", expiresInDays: 7, reminderAfterDays: null },
    ]);
  });

  it("discards the validated preview on channel change and displays invalid phone rows", async () => {
    await editor();
    api.mockResolvedValueOnce(good).mockResolvedValueOnce({ total: 1, recipients: [], errors: [{ row: 2, code: "phone" }] });
    change("Paste or edit CSV", csv);
    click("Review recipients");
    await screen.findByText(recipient.email);
    change("Delivery channel", "sms");
    expect(screen.queryByText(recipient.email)).toBeNull();
    expect(button("Save campaign draft").hasAttribute("disabled")).toBe(true);
    change("Paste or edit CSV", "phone\n01234");
    click("Review recipients");
    await screen.findByText(/Use a number in E.164/);
    expect(writes()[1].channel).toBe("sms");
  });

  it("requires separate channel readiness and consent for SMS even when SMTP is unavailable", async () => {
    await open();
    const c = { ...draft, channel: "sms" as const };
    api.mockResolvedValueOnce(page([c])).mockResolvedValueOnce({ ...detail(c, false), smsReady: true,
      items: [{ ...recipient, email: "", phone: "+12025550120", status: "pending", id: "1" }] });
    click("Campaigns");
    fireEvent.click(await screen.findByRole("button", { name: c.name }));
    await screen.findByText("+12025550120");
    click("Start campaign");
    expect(screen.getByText(/agreed to receive/).textContent).toContain("SMS");
    click("Cancel");
    expect(writes()).toEqual([]);
  });

  it("requires an explicit SMS provider, confirms the name and submits only its identifier", async () => {
    await open();
    const c = { ...draft, channel: "sms" as const };
    const routes = { smsReady: true, smsProviders: ["Dexatel", "NikitaMobile"] };
    const running = { ...c, status: "running" as const, deliveryProvider: "NikitaMobile" };
    api.mockResolvedValueOnce({ ...page([c]), ...routes }).mockResolvedValueOnce({ ...detail(c), ...routes })
      .mockResolvedValueOnce(running).mockResolvedValueOnce({ ...detail(running), ...routes });
    click("Campaigns");
    fireEvent.click(await screen.findByRole("button", { name: c.name }));
    const start = await screen.findByRole("button", { name: "Start campaign" });
    expect(start.hasAttribute("disabled")).toBe(true);
    change("Delivery provider", "NikitaMobile");
    fireEvent.click(start);
    expect(screen.getByText(/agreed to receive/).textContent).toContain("Nikita Mobile");
    expect(writes()).toEqual([]);
    confirm("Start campaign");
    await screen.findByRole("button", { name: "Pause" });
    expect(screen.getByText("Nikita Mobile")).toBeTruthy();
    expect(writes()).toEqual([{ url: root + "/" + c.id + "/start", version: 2, confirmed: true,
      startsAt: null, provider: "NikitaMobile" }]);
  });

  it("preselects the company SMS default but lets staff confirm another route", async () => {
    await open();
    const c = { ...draft, channel: "sms" as const };
    const routes = { smsReady: true, smsProviders: ["Dexatel", "NikitaMobile"], defaultSmsProvider: "NikitaMobile" };
    api.mockResolvedValueOnce({ ...page([c]), ...routes }).mockResolvedValueOnce({ ...detail(c), ...routes });
    click("Campaigns");
    fireEvent.click(await screen.findByRole("button", { name: c.name }));
    const selector = await screen.findByRole("combobox", { name: "Delivery provider" }) as HTMLSelectElement;
    expect(selector.value).toBe("NikitaMobile");
    change("Delivery provider", "Dexatel");
    click("Start campaign");
    expect(screen.getByText(/agreed to receive/).textContent).toContain("Dexatel");
    click("Cancel");
    expect(writes()).toEqual([]);
  });

  it("confirms the company's custom push name but starts with the exact versioned route", async () => {
    await open();
    const provider = "custom:7:123456781234123412341234567890ab";
    const c = { ...draft, channel: "push" as const };
    const routes = { pushReady: true, pushProviders: ["Infobip", provider], defaultPushProvider: provider,
      defaultSmsProvider: "Dexatel", providerLabels: { [provider]: "Mobile banking", Infobip: "Fake" } };
    const running = { ...c, status: "running" as const, deliveryProvider: provider };
    api.mockResolvedValueOnce({ ...page([c]), ...routes }).mockResolvedValueOnce({ ...detail(c), ...routes })
      .mockResolvedValueOnce(running).mockResolvedValueOnce({ ...detail(running), ...routes });
    click("Campaigns");
    fireEvent.click(await screen.findByRole("button", { name: c.name }));
    const select = await screen.findByRole("combobox", { name: "Delivery provider" }) as HTMLSelectElement;
    expect(select.value).toBe(provider);
    expect(select.selectedOptions[0].textContent).toBe("Custom API · Mobile banking");
    expect(screen.getByRole("option", { name: "Infobip" })).toBeTruthy();
    click("Start campaign");
    expect(screen.getByText(/agreed to receive/).textContent).toContain("Custom API · Mobile banking");
    expect(screen.getByText(/agreed to receive/).textContent).not.toContain(provider);
    expect(writes()).toEqual([]);
    confirm("Start campaign");
    await screen.findByRole("button", { name: "Pause" });
    expect(screen.getByText("Custom API · Mobile banking")).toBeTruthy();
    expect(writes()).toEqual([{ url: root + "/" + c.id + "/start", version: 2, confirmed: true,
      startsAt: null, provider }]);
  });

  it("never substitutes a new revision or its name for a paused custom route", async () => {
    await open();
    const id = "123456781234123412341234567890ab";
    const next = "custom:8:" + id;
    const c = { ...draft, channel: "sms" as const, status: "paused" as const, deliveryProvider: "custom:7:" + id };
    const routes = { smsReady: true, smsProviders: [next], defaultSmsProvider: next,
      providerLabels: { [next]: "New settings" } };
    api.mockResolvedValueOnce({ ...page([c]), ...routes }).mockResolvedValueOnce({ ...detail(c), ...routes });
    click("Campaigns");
    await screen.findByText(/Custom API · Unavailable/);
    click(c.name);
    await screen.findByText(/This provider is unavailable/);
    expect(screen.getByText("Custom API · Unavailable")).toBeTruthy();
    expect(screen.queryByText(/New settings/)).toBeNull();
    expect(button("Resume").hasAttribute("disabled")).toBe(true);
    expect(writes()).toEqual([]);
  });

  it("names a single push provider before confirmation without offering an SMS route", async () => {
    await open();
    const c = { ...draft, channel: "push" as const };
    api.mockResolvedValueOnce(page([c])).mockResolvedValueOnce({ ...detail(c),
      smsReady: true, smsProviders: ["Twilio"], pushReady: true, pushProviders: ["Infobip"] });
    click("Campaigns");
    fireEvent.click(await screen.findByRole("button", { name: c.name }));
    await screen.findByText("Infobip");
    expect(screen.queryByText("Twilio")).toBeNull();
    click("Start campaign");
    expect(screen.getByText(/agreed to receive/).textContent).toContain("Infobip");
    click("Cancel");
    expect(writes()).toEqual([]);
  });

  it("blocks resume if another provider replaced the one used to launch", async () => {
    await open();
    const c = { ...draft, status: "paused" as const, channel: "sms" as const, deliveryProvider: "Dexatel" };
    api.mockResolvedValueOnce(page([c])).mockResolvedValueOnce({ ...detail(c), smsReady: true, smsProviders: ["Twilio"] });
    click("Campaigns");
    fireEvent.click(await screen.findByRole("button", { name: c.name }));
    await screen.findByText(/This provider is unavailable/);
    expect(button("Resume").hasAttribute("disabled")).toBe(true);
    expect(writes()).toEqual([]);
  });

  it("blocks unsafe S3 paths, references the reviewed object version and invalidates changed content", async () => {
    await editor(true);
    change("Paste or edit CSV", csv);
    click("Import from S3");
    for (const key of ["/x.csv", "../x.csv", "a/../x.csv", "a/./x.csv", "a//x.csv", "a/ x.csv",
      "x.txt", "http://example.test/x.csv", "s3://bucket/x.csv", "a\\b.csv", "x".repeat(509) + ".csv"]) {
      change("CSV path in S3", key);
      expect(button("Review recipients").hasAttribute("disabled")).toBe(true);
    }
    const key = "winter/contacts 2026.csv";
    change("CSV path in S3", key);
    api.mockResolvedValueOnce({ ...good, sourceVersion: "file-version" }).mockRejectedValueOnce({ status: 409 });
    click("Review recipients");
    await screen.findByText(recipient.email);
    click("Save campaign draft");
    await screen.findByText(/S3 file or survey may have changed/);
    expect(button("Save campaign draft").hasAttribute("disabled")).toBe(true);
    expect(screen.queryByText(recipient.email)).toBeNull();
    expect(writes()).toEqual([
      { url: root + "/preview", surveyVersion: 3, channel: "email", s3Key: key },
      { url: root, surveyVersion: 3, channel: "email", s3Key: key, sourceVersion: "file-version",
        name: "Winter", expiresInDays: 7, reminderAfterDays: null },
    ]);
  });

  it("refuses to create a campaign from an S3 preview missing a version", async () => {
    await editor(true);
    click("Import from S3");
    change("CSV path in S3", "contacts.csv");
    api.mockResolvedValueOnce(good);
    click("Review recipients");
    await screen.findByText(/S3 file or survey may have changed/);
    expect(button("Save campaign draft").hasAttribute("disabled")).toBe(true);
    expect(writes()).toHaveLength(1);
  });

  it("disables S3 preview when storage isn't configured", async () => {
    await editor();
    click("Import from S3");
    expect(screen.getByText(/S3 import is unavailable/)).toBeTruthy();
    expect(button("Review recipients").hasAttribute("disabled")).toBe(true);
    expect(writes()).toEqual([]);
  });

  it.each([
    ["running", "Pause", "pause"], ["paused", "Resume", "resume"], ["draft", "Cancel campaign", "cancel"],
  ] as const)("confirms %s → %s and blocks a stale retry", async (status, label, action) => {
    await open();
    await campaign({ ...draft, status });
    click(label);
    expect(writes()).toEqual([]);
    api.mockRejectedValueOnce({ status: 409 });
    confirm(label);
    await screen.findByText(/survey or campaign changed/);
    expect(screen.queryByText(label)).toBeNull();
    expect(writes()).toEqual([{ url: root + "/" + draft.id + "/" + action, version: 2 }]);
  });
});

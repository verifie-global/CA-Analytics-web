// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { request } from "./api";
import { SurveyCollection } from "./SurveyCollection";
import { newQuestion } from "./surveyDesign";
import { I18nProvider, LOCALE_STORAGE_KEY } from "./i18n";
import type { AppSettings } from "./types";

vi.mock("./api", () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const survey = { id: crypto.randomUUID(), version: 3, defaultLanguage: "en", status: "draft",
  name: "Visit", description: "", createdAt: "2026-01-01", updatedAt: "2026-01-01" };
const path = "/api/companies/24/surveys/" + survey.id + "/campaigns/service-codes";
const empty = { surveyVersion: 3, mappedVersion: null, revision: null, codes: [], ready: true };
const assigned = { ...empty, mappedVersion: 3, revision: "initial", codes: ["001", "Acct"] };
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const confirm = (name: string) => fireEvent.click(within(screen.getByRole("dialog", { name }))
  .getByRole("button", { name }));
const input = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Service codes" });
const change = (value: string) => fireEvent.change(input(), { target: { value } });
const writes = () => api.mock.calls.filter(([, , init]) => init?.method === "PUT" || init?.method === "POST");

async function open(data: object = empty, access: "write" | "read" = "write",
    locale = "en", campaigns = "Campaigns", codes = "Service codes", archived = false) {
  const settings: AppSettings = { baseUrl: "https://example.test", companyId: "24", userId: 1,
    userRole: "User", apiToken: "", accessToken: "test", permissions: { surveys: "write", surveyCampaigns: access } };
  api.mockResolvedValueOnce({ survey: archived ? { ...survey, status: "archived" } : survey, questions: [newQuestion("nps")] })
    .mockResolvedValueOnce({ version: 3, translations: {}, stale: false })
    .mockResolvedValueOnce({ total: 0, items: [] })
    .mockResolvedValueOnce({ total: 0, items: [], mailReady: false, smsReady: false })
    .mockResolvedValueOnce(data);
  localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  render(<I18nProvider><SurveyCollection settings={settings} id={survey.id}
    onClose={vi.fn()} onDenied={vi.fn()} /></I18nProvider>);
  await screen.findByText(/No links yet|Հղումներ դեռ չկան|Ссылок пока нет/);
  click(campaigns);
  await screen.findByText(/No campaigns yet|Արշավներ դեռ չկան|Кампаний пока нет/);
  click(codes);
  await screen.findByRole("textbox", { name: codes });
  expect(api.mock.calls.at(-1)?.[1]).toBe(path);
}

afterEach(() => { cleanup(); vi.resetAllMocks(); localStorage.removeItem(LOCALE_STORAGE_KEY); });

it("preserves exact identifiers and requires live import confirmation before saving", async () => {
  await open();
  expect(screen.getByText(/Column 10/)).toBeTruthy();
  expect(button("Save changes").disabled).toBe(true);
  for (const invalid of ["ABC\n ABC ", "a\tb", "a".repeat(101), Array.from({ length: 101 }, (_, i) => i).join("\n")]) {
    change(invalid);
    expect(button("Save changes").disabled).toBe(true);
  }
  const codes = ["001", "Acct", "acct"];
  change(" 001 \nAcct\n\nacct\n");
  click("Save changes");
  expect(screen.getByText(/automatically send/)).toBeTruthy();
  click("Cancel");
  expect(writes()).toHaveLength(0);
  api.mockResolvedValueOnce({ ...assigned, codes });
  click("Save changes");
  confirm("Save changes");
  await screen.findByText("Service codes saved.");
  expect(input().value).toBe(codes.join("\n"));
  expect(button("Save changes").disabled).toBe(true);
  expect(writes()).toHaveLength(1);
  const [, url, init] = writes()[0];
  expect(url).toBe(path);
  expect(init?.method).toBe("PUT");
  expect(JSON.parse(String(init?.body))).toEqual({ surveyVersion: 3, revision: null, codes, confirmed: true });
});

it("reconfirms unchanged codes on a new version and uses the returned revision when clearing", async () => {
  await open({ ...assigned, mappedVersion: 2 });
  api.mockResolvedValueOnce({ ...assigned, revision: "updated" });
  click("Confirm version v3");
  confirm("Confirm version v3");
  await screen.findByText("Service codes saved.");
  expect(JSON.parse(String(writes()[0][2]?.body))).toEqual({
    surveyVersion: 3, revision: "initial", codes: assigned.codes, confirmed: true,
  });
  change("");
  api.mockResolvedValueOnce(empty);
  click("Remove all codes");
  confirm("Remove all codes");
  await screen.findByText("No codes assigned");
  expect(JSON.parse(String(writes()[1][2]?.body))).toEqual({
    surveyVersion: 3, revision: "updated", codes: [], confirmed: true,
  });
});

it("keeps edits after duplicate and stale conflicts and guards refresh and back", async () => {
  await open();
  change("001");
  api.mockRejectedValueOnce({ status: 409, code: "duplicate" });
  click("Save changes");
  confirm("Save changes");
  await screen.findByText(/Another survey/);
  change("002");
  api.mockRejectedValueOnce({ status: 409, code: "stale" });
  click("Save changes");
  confirm("Save changes");
  await screen.findByText(/Copy any edits/);
  expect(button("Save changes").disabled).toBe(true);
  click("Refresh");
  click("Cancel");
  fireEvent.click(screen.getByRole("button", { name: /All campaigns/ }));
  click("Cancel");
  expect(input().value).toBe("002");
  expect(writes()).toHaveLength(2);
});

it.each([
  ["en", "Campaigns", "Service codes"], ["hy", "Արշավներ", "Ծառայությունների կոդեր"],
  ["ru", "Кампании", "Коды услуг"],
])("displays saved codes to campaign readers in %s", async (locale, campaigns, codes) => {
  await open(assigned, "read", locale, campaigns, codes);
  const field = screen.getByRole<HTMLTextAreaElement>("textbox", { name: codes });
  expect(field.readOnly).toBe(true);
  expect(field.value).toBe("001\nAcct");
  expect(writes()).toHaveLength(0);
});

it("blocks new assignments when the survey is not ready", async () => {
  await open({ ...empty, ready: false });
  change("001");
  expect(button("Save changes").disabled).toBe(true);
  expect(writes()).toHaveLength(0);
});

it("lets a writer release archived codes without assigning new ones", async () => {
  await open({ ...assigned, ready: false }, "write", "en", "Campaigns", "Service codes", true);
  expect(input().readOnly).toBe(true);
  api.mockResolvedValueOnce({ ...empty, ready: false });
  click("Remove all codes");
  confirm("Remove all codes");
  await screen.findByText("No codes assigned");
  expect(JSON.parse(String(writes()[0][2]?.body))).toEqual({
    surveyVersion: 3, revision: "initial", codes: [], confirmed: true,
  });
  expect(screen.queryByRole("button", { name: "Remove all codes" })).toBeNull();
});

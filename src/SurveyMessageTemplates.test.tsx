// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { request } from "./api";
import { SurveyCollection } from "./SurveyCollection";
import { newQuestion } from "./surveyDesign";
import type { AppSettings } from "./types";

vi.mock("./api", () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const survey = { id: crypto.randomUUID(), version: 3, defaultLanguage: "en", status: "draft",
  name: "Visit", description: "", createdAt: "2026-01-01", updatedAt: "2026-01-01" };
const path = "/api/companies/24/surveys/" + survey.id + "/campaigns/templates";
const fields = {
  sms: "Share feedback {{link}}", smsReminder: "Check your invitation", subject: "Visit at {{company}}",
  heading: "{{survey}}", body: "Hello {{name}}", button: "Take survey", footer: "Thank you",
  accent: "#5146cc", reminderSubject: "Reminder", reminderBody: "Open your first invitation",
};
const data = { version: 0, sourceLanguage: "en", templates: {}, defaults: { en: fields, hy: fields, ru: fields } };
const link = "https://ca.satisfai.cx/s/ExampleLink12";
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const preview = () => screen.getByRole("region", { name: "Preview" });
const writes = () => api.mock.calls.filter(([, , init]) => init?.method === "PUT" || init?.method === "POST");

async function open(access: "write" | "read" = "write", templates = {}) {
  const settings: AppSettings = { baseUrl: "https://example.test", companyId: "24", userId: 1,
    userRole: "User", apiToken: "", accessToken: "test", permissions: { surveys: "write", surveyCampaigns: access } };
  api.mockResolvedValueOnce({ survey, questions: [newQuestion("nps")] })
    .mockResolvedValueOnce({ version: 3, translations: {}, stale: false })
    .mockResolvedValueOnce({ total: 0, items: [] })
    .mockResolvedValueOnce({ total: 0, items: [], mailReady: false, smsReady: false })
    .mockResolvedValueOnce({ ...data, templates });
  render(<SurveyCollection settings={settings} id={survey.id} onClose={vi.fn()} onDenied={vi.fn()} />);
  await screen.findByText("No links yet");
  click("Campaigns");
  await screen.findByText("No campaigns yet");
  click("Message templates");
  await screen.findByRole("region", { name: "Preview" });
  expect(api.mock.calls.at(-1)?.[1]).toBe(path);
  click("SMS");
}
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it("previews defaults and one invitation link, rejects duplicate links and keeps reminders link-free", async () => {
  await open();
  expect(preview().textContent).toContain("Share feedback");
  expect(button("Save changes").hasAttribute("disabled")).toBe(true);
  change("SMS text", "Please reply");
  expect(link).toHaveLength(38);
  expect(preview().textContent).toContain(link);
  expect(preview().textContent).not.toContain("/s#");
  change("SMS text", "{{link}} {{link}}");
  expect(button("Save changes").hasAttribute("disabled")).toBe(true);
  click("Reset SMS text");
  expect(preview().textContent).toContain("Share feedback");
  click("Reminder");
  expect(preview().textContent).not.toContain(link);
  change("Reminder text", "Open {{link}}");
  expect(button("Save changes").hasAttribute("disabled")).toBe(true);
  expect(writes()).toHaveLength(0);
});

it("saves only localized overrides, renders email text safely and never starts a campaign", async () => {
  await open();
  change("Recipient language", "hy");
  const sms = "Կիսվեք Ձեր կարծիքով";
  change("SMS text", sms);
  expect(preview().textContent).toContain(sms);
  change("Recipient language", "ru");
  click("Email");
  const body = "<img src=x> Ваш отзыв";
  change("Email body", body);
  change("Button label", "Начать");
  change("Brand color", "#134f45");
  expect(preview().textContent).toContain(body);
  expect(preview().querySelector("img")).toBeNull();
  const templates = { hy: { sms }, ru: { body, button: "Начать", accent: "#134f45" } };
  api.mockResolvedValueOnce({ ...data, version: 1, templates });
  click("Save changes");
  await screen.findByText("Templates saved.");
  expect(writes()).toHaveLength(1);
  const [, url, init] = writes()[0];
  expect(url).toBe(path);
  expect(init?.method).toBe("PUT");
  expect(JSON.parse(String(init?.body))).toEqual({ version: 0, templates, sourceLanguage: "en" });
});

it("retains changes on a revision conflict", async () => {
  await open();
  change("SMS text", "Keep this edit");
  api.mockRejectedValueOnce({ status: 409 });
  click("Save changes");
  await screen.findByRole("alert");
  expect(screen.getByDisplayValue("Keep this edit")).toBeTruthy();
  expect(writes()).toHaveLength(1);
  expect(button("Save changes").hasAttribute("disabled")).toBe(true);
});

it("allows a campaign reader to preview saved templates without saving", async () => {
  await open("read", { en: { sms: "Review this invite" } });
  expect(preview().textContent).toContain("Review this invite");
  expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
  expect(writes()).toHaveLength(0);
});

it("inserts variables, protects unsaved edits and restores a default without changing another language", async () => {
  await open("write", { en: { sms: "Original", body: null }, hy: { footer: "Շնորհակալություն" } });
  change("SMS text", "Hello ");
  click("{{name}}");
  expect(preview().textContent).toContain("Hello Ani");
  fireEvent.click(screen.getByRole("button", { name: /All campaigns/ }));
  await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(2));
  click("Cancel");
  click("Reset SMS text");
  const templates = { hy: { footer: "Շնորհակալություն" } };
  api.mockResolvedValueOnce({ ...data, version: 1, templates });
  click("Save changes");
  await screen.findByText("Templates saved.");
  expect(JSON.parse(String(writes()[0][2]?.body))).toEqual({ version: 0, templates, sourceLanguage: "en" });
});

it("translates only SMS fields, protects placeholders and applies without sending or saving", async () => {
  await open();
  change("Recipient language", "hy");
  click("Translate with AI");
  fireEvent.change(screen.getByRole("combobox", { name: "Messages" }), { target: { value: "sms" } });
  api.mockResolvedValueOnce({ version: 0, target: "hy",
    texts: { sms: "Մասնակցեք {{link}}", smsReminder: "Ստուգեք հրավերը" } });
  click("Generate preview · 2");
  await screen.findByRole("dialog", { name: "Review translations" });
  expect(writes()[0][1]).toBe(path + "/preview-translation");
  expect(JSON.parse(String(writes()[0][2]?.body))).toEqual({ version: 0, source: "en", target: "hy",
    style: "professional", fields: ["sms", "smsReminder"] });
  change("Armenian · SMS text", "Հղում");
  expect(button("Apply to draft · 2").hasAttribute("disabled")).toBe(true);
  change("Armenian · SMS text", "Հղում {{link}}");
  click("Apply to draft · 2");
  expect(preview().textContent).toContain("Հղում " + link);
  expect(writes()).toHaveLength(1);
});

it("requires the source template to be saved before translation", async () => {
  await open();
  change("SMS text", "New original {{link}}");
  expect(button("Translate with AI").hasAttribute("disabled")).toBe(true);
  expect(writes()).toHaveLength(0);
});

it("leaves branding and existing email copy untouched when filling missing text", async () => {
  await open("write", { ru: { subject: "Опрос", accent: "#134f45", sms: "Отзыв {{link}}" } });
  change("Recipient language", "ru");
  click("Translate with AI");
  fireEvent.change(screen.getByRole("combobox", { name: "Messages" }), { target: { value: "email" } });
  const texts = { heading: "{{survey}}", body: "Здравствуйте, {{name}}", button: "Начать",
    footer: "Спасибо", reminderSubject: "Напоминание", reminderBody: "Откройте первое приглашение" };
  api.mockResolvedValueOnce({ version: 0, target: "ru", texts });
  click("Generate preview · 6");
  await screen.findByRole("dialog", { name: "Review translations" });
  expect(JSON.parse(String(writes()[0][2]?.body)).fields).toEqual(Object.keys(texts));
  click("Apply to draft · 6");
  expect(screen.getByDisplayValue("Опрос")).toBeTruthy();
  expect(screen.getByDisplayValue("Здравствуйте, {{name}}")).toBeTruthy();
  expect((screen.getByLabelText("Brand color") as HTMLInputElement).value).toBe("#134f45");
  expect(writes()).toHaveLength(1);
});

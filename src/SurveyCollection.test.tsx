// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { request } from "./api";
import { SurveyCollection } from "./SurveyCollection";
import { privateSurveyUrl } from "./SurveyLinksPanel";
import { newQuestion } from "./surveyDesign";
import { publicSurveyApiOrigin } from "./publicSurveyApi";
import type { Languages } from "./surveyCollectionApi";
import type { Survey } from "./surveysApi";
import type { AppSettings } from "./types";

vi.mock("./api", () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const survey: Survey = {
  id: crypto.randomUUID(), name: "Support", defaultLanguage: "en", version: 4, description: "",
  status: "draft", createdAt: "2026-01-01", updatedAt: "2026-01-01",
};
const root = "/api/companies/24/surveys/" + survey.id;
const choice = newQuestion("multiple");
choice.prompt = "Your channel?";
choice.options[0].label = "Branch";
choice.options[1].label = "Phone";
const settings: AppSettings = {
  baseUrl: publicSurveyApiOrigin + "/", companyId: "24", userId: 1, userRole: "User",
  apiToken: "", accessToken: "test", permissions: { surveys: "write" },
};
const languages = { version: 4, translations: {}, stale: false };
const link = {
  id: "12345678-1234-1234-1234-123456789abc", status: "active", version: 4, createdAt: "2026-01-01", expiresAt: "2026-01-08",
};
const results = {
  version: 4, versions: [4, 2], issued: 3, submitted: 1, csat: 100, nps: null, ces: null, friendliness: null,
  questions: [{ ...choice, count: 1, score: null }, { ...newQuestion("csat"), prompt: "Satisfied?", count: 1, score: 100 }],
};
const empty = { items: [], total: 0 };
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const writes = () => api.mock.calls.filter(([, , init]) => init?.method)
  .map(([, url, init]) => ({ url, method: init?.method, ...JSON.parse(String(init?.body)) }));

async function open(session = settings, translations: Languages = languages, archived = false) {
  const onDenied = vi.fn();
  const onClose = vi.fn();
  api.mockResolvedValueOnce({ survey: { ...survey, status: archived ? "archived" : "draft" }, questions: [choice] })
    .mockResolvedValueOnce(translations).mockResolvedValueOnce(empty);
  render(<SurveyCollection id={survey.id} settings={session} onClose={onClose} onDenied={onDenied} />);
  await screen.findByText("No links yet");
  expect(api.mock.calls.map(call => call[1])).toEqual([root + "/design", root + "/translations", root + "/links"]);
  return { onDenied, onClose };
}

afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("Survey collection", () => {
  it("issues a single private URL for the current version and removes it on revocation", async () => {
    await open();
    const token = "a".repeat(43);
    api.mockResolvedValueOnce({ token, link }).mockResolvedValueOnce({ items: [link], total: 1 });
    change("Valid for (days)", "91");
    expect(button("Create link").hasAttribute("disabled")).toBe(true);
    change("Valid for (days)", "14");
    click("Create link");
    await screen.findByDisplayValue(location.origin + "/#survey=" + token);
    expect(writes()).toEqual([{ method: "POST", url: root + "/links?compact=true", version: 4, expiresInDays: 14 }]);
    expect(screen.queryByText("Create link")).toBeNull();
    click("Copy link");
    await screen.findByText("Select and copy the link manually.");
    api.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ items: [{ ...link, status: "revoked" }], total: 1 });
    click("Revoke 12345678");
    expect(writes()).toHaveLength(1);
    click("Revoke");
    await screen.findByText("Revoked");
    expect(writes()[1]).toEqual({ method: "POST", url: root + "/links/" + link.id + "/revoke" });
    expect(screen.queryByDisplayValue(/#survey=/)).toBeNull();
    expect(JSON.stringify(api.mock.calls)).not.toContain(token);
  });

  it.each([
    { token: "Az03".repeat(3) + "q", length: 38 },
    { token: "Az03".repeat(5) + "qZ", length: 47 },
  ])("handles a $length-character manual link and keeps custom installations on their own host", async ({ token, length }) => {
    await open();
    api.mockResolvedValueOnce({ token, link }).mockResolvedValueOnce({ items: [link], total: 1 });
    click("Create link");
    const local = location.origin + "/s#" + token;
    await screen.findByDisplayValue(local);
    expect(writes()[0].url).toBe(root + "/links?compact=true");
    const web = "https://ca-analytics.satisfai.cx", apiHost = "https://ca.satisfai.cx";
    expect(privateSurveyUrl(token, web, apiHost)).toBe(apiHost + "/s/" + token);
    expect(new URL(privateSurveyUrl(token, web, apiHost)).hash).toBe("");
    expect(privateSurveyUrl(token, web, apiHost)).toHaveLength(length);
    expect(privateSurveyUrl(token, web, "https://api.example.org")).toBe(web + "/s#" + token);
    expect(privateSurveyUrl(token, "https://bank.example.org", apiHost)).toBe("https://bank.example.org/s#" + token);
    click("Hide link");
    expect(screen.queryByDisplayValue(local)).toBeNull();
    expect(JSON.stringify(api.mock.calls)).not.toContain(token);
  });

  it("shows the opened badge and allows revocation from recent links", async () => {
    await open();
    const opened = { ...link, status: "opened", openedAt: "2026-01-03T12:00:00Z" };
    api.mockResolvedValueOnce({ items: [opened], total: 1 });
    click("Refresh");
    expect((await screen.findByText("Opened")).getAttribute("data-status")).toBe("opened");
    click("Revoke 12345678");
    api.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ items: [{ ...opened, status: "revoked" }], total: 1 });
    click("Revoke");
    await screen.findByText("Revoked");
    expect(screen.queryByRole("button", { name: "Revoke 12345678" })).toBeNull();
    expect(writes()).toEqual([{ method: "POST", url: root + "/links/" + link.id + "/revoke" }]);
  });

  it("prevents link creation across different public and staff API origins", async () => {
    await open({ ...settings, baseUrl: "https://other.test" });
    expect(screen.getByRole("alert").textContent).toMatch(/different API/);
    expect(screen.queryByText("Create link")).toBeNull();
  });

  it("validates all choice labels and issues links against the new translation version", async () => {
    await open();
    click("Languages");
    click("Add translation");
    change("Survey name · Support", " Աջակցություն ");
    change("1. Your channel?", "Կապի ո՞ր միջոցը։");
    change("Option 1 · Branch", "Մասնաճյուղ");
    change("Option 2 · Phone", "մասնաճյուղ");
    expect(button("Save changes").hasAttribute("disabled")).toBe(true);
    change("Option 2 · Phone", "Հեռախոս");
    api.mockImplementationOnce(async (_, __, init) => ({ ...JSON.parse(String(init?.body)), version: 5, stale: false }));
    click("Save changes");
    await screen.findByText("Translations saved");
    expect(writes()[0]).toEqual({
      method: "PUT", url: root + "/translations", version: 4,
      translations: { hy: { name: "Աջակցություն", questions: [{
        id: choice.id, prompt: "Կապի ո՞ր միջոցը։", options: [
          { id: choice.options[0].id, label: "Մասնաճյուղ" }, { id: choice.options[1].id, label: "Հեռախոս" },
        ],
      }] } },
    });
    api.mockResolvedValueOnce(empty).mockResolvedValueOnce({ token: "b".repeat(43), link }).mockResolvedValueOnce(empty);
    click("Links");
    await screen.findByText("No links yet");
    click("Create link");
    await screen.findByText("Copy link");
    expect(writes()[1].version).toBe(5);
  });

  it("realigns stale translations by ID and keeps edits visible on a conflict", async () => {
    await open(settings, { ...languages, stale: true, translations: { ru: { name: "Поддержка", questions: [{
      id: choice.id, prompt: "Канал?", options: [
        { id: choice.options[1].id, label: "Телефон" }, { id: choice.options[0].id, label: "Филиал" },
      ],
    }] } } });
    expect(screen.queryByText("Create link")).toBeNull();
    click("Review languages");
    expect(screen.getByLabelText<HTMLInputElement>("Option 1 · Branch").value).toBe("Филиал");
    change("1. Your channel?", "Как вы обратились?");
    api.mockRejectedValueOnce({ status: 409 });
    click("Save changes");
    await screen.findByText(/This survey has changed/);
    expect(screen.getByDisplayValue("Как вы обратились?")).toBeTruthy();
  });

  it.each(["archive", "reader"])("does not allow mutations or response access for a %s", async mode => {
    await open(mode === "reader" ? { ...settings, permissions: { surveys: "read" } } : settings, languages, mode === "archive");
    expect(screen.queryByText("Create link")).toBeNull();
    click("Languages");
    expect(screen.queryByText("Add translation")).toBeNull();
    api.mockResolvedValueOnce(results);
    click("Results");
    await screen.findByText("Satisfied?");
    expect(screen.queryByText("View individual responses")).toBeNull();
    expect(api.mock.calls.some(call => call[1].endsWith("/responses"))).toBe(false);
    expect(writes()).toHaveLength(0);
  });

  it("only loads responses on request, pages by revision and clears details when switching versions", async () => {
    const { onDenied } = await open({ ...settings, permissions: { surveys: "read", surveyResponses: "read" } });
    api.mockResolvedValueOnce(results);
    click("Results");
    await screen.findByText("Satisfied?");
    expect(screen.getAllByText("100%")).toHaveLength(2);
    expect(api.mock.calls.at(-1)?.[1]).toBe(root + "/results");
    api.mockResolvedValueOnce({ items: [{
      id: link.id, language: "hy", submittedAt: "2026-01-03", answers: [{ questionId: choice.id, value: [choice.options[1].id] }],
    }], total: 26 });
    click("View individual responses");
    await screen.findByText("Phone");
    expect(api.mock.calls.at(-1)?.[3]?.toString()).toBe("version=4&page=1");
    api.mockResolvedValueOnce(empty);
    click("Next");
    expect(api.mock.calls.at(-1)?.[3]?.toString()).toBe("version=4&page=2");
    expect(screen.queryByText("Phone")).toBeNull();
    api.mockResolvedValueOnce({ ...results, version: 2 });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "2" } });
    await screen.findByText("View individual responses");
    expect(api.mock.calls.at(-1)?.[3]?.toString()).toBe("version=2");
    api.mockRejectedValueOnce({ status: 403 });
    click("View individual responses");
    await waitFor(() => expect(onDenied).toHaveBeenCalledWith(403));
  });
});

it("previews saved field IDs, edits suggestions and only persists on Save changes", async () => {
  await open();
  click("Languages");
  click("Translate with AI");
  const fields = ["name", "q:" + choice.id, ...choice.options.map(o => "o:" + choice.id + ":" + o.id)];
  const texts = Object.fromEntries(fields.map((f, i) => [f, ["Այց", "Կապի ո՞ր միջոցը։", "Մասնաճյուղ", "Հեռախոս"][i]]));
  fireEvent.change(screen.getByRole("combobox", { name: "Tone" }), { target: { value: "banking" } });
  api.mockResolvedValueOnce({ version: 4, target: "hy", texts });
  click("Generate preview · 4");
  await screen.findByRole("dialog", { name: "Review translations" });
  expect(writes()).toEqual([{ method: "POST", url: root + "/translations/preview",
    version: 4, source: "en", target: "hy", style: "banking", fields }]);
  change("Armenian · Survey name", "Աջակցություն");
  click("Apply to draft · 4");
  expect(screen.getByDisplayValue("Աջակցություն")).toBeTruthy();
  expect(writes()).toHaveLength(1);
  api.mockImplementationOnce(async (_, __, init) => ({ ...JSON.parse(String(init?.body)), version: 5, stale: false }));
  click("Save changes");
  await waitFor(() => expect(writes()).toHaveLength(2));
  expect(writes()[1]).toMatchObject({ url: root + "/translations", method: "PUT", version: 4, translations: {
    hy: { name: "Աջակցություն", questions: [{ id: choice.id, prompt: texts[fields[1]],
      options: choice.options.map((o, i) => ({ id: o.id, label: texts[fields[i + 2]] })) }] },
  } });
});

it("keeps manual edits, skips unchanged translations and handles version conflicts without applying", async () => {
  const key = "q:" + choice.id;
  await open(settings, { ...languages, stale: true, changed: { hy: ["name", key] },
    translations: { hy: { name: "Այց", questions: [{ id: choice.id, prompt: "Հարց", options:
      choice.options.map((o, i) => ({ id: o.id, label: "Տարբերակ " + i })) }] } } });
  click("Languages");
  change("Survey name · Support", "Իմ տարբերակը");
  click("Translate with AI");
  api.mockRejectedValueOnce({ status: 409 });
  click("Generate preview · 1");
  await screen.findByText("The original changed. Refresh before translating.");
  expect(writes()[0].fields).toEqual([key]);
  expect(button("Generate preview · 1").hasAttribute("disabled")).toBe(true);
  click("Cancel");
  expect(screen.getByDisplayValue("Իմ տարբերակը")).toBeTruthy();
  expect(writes()).toHaveLength(1);
});

it("discards cancelled previews and does not apply partial language batches", async () => {
  await open();
  click("Languages");
  click("Translate with AI");
  fireEvent.click(screen.getByRole("checkbox", { name: "Russian" }));
  api.mockImplementationOnce(async (_, __, init) => {
    const input = JSON.parse(String(init?.body));
    return { ...input, texts: Object.fromEntries(input.fields.map((key: string) => [key, "Հայ"])) };
  }).mockImplementationOnce(async () => new Promise(() => {}));
  click("Generate preview · 8");
  await waitFor(() => expect(writes()).toHaveLength(2));
  const signal = api.mock.calls.at(-1)?.[2]?.signal;
  click("Cancel");
  expect(signal?.aborted).toBe(true);
  expect(button("Add translation")).toBeTruthy();
  expect(writes().map(row => row.target)).toEqual(["hy", "ru"]);
});

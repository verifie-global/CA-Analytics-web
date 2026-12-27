// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { request } from "./api";
import { SurveysPage } from "./SurveysPage";
import type { AppSettings } from "./types";
import type { Feed } from "./surveyImportApi";

vi.mock("./api", () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const root = "/api/companies/24/surveys";
const sharedPath = root + "/nps-integrations";
const sources = (id: string) => root + "/" + id + "/campaigns/sources";
const writer: AppSettings = {
  baseUrl: "https://example.test", companyId: "24", userId: 1, userRole: "User", apiToken: "",
  accessToken: "test", permissions: { surveys: "write", surveyCampaigns: "write" },
};
const first = { id: "survey-1", name: "Branch visit", version: 7, defaultLanguage: "en", status: "draft",
  description: "", createdAt: "2026-01-01", updatedAt: "2026-01-01" };
const second = { ...first, id: "survey-2", name: "Online banking", version: 3 };
const surveys = { items: [first, second], total: 2 };
const empty = { items: [], history: [], folderReady: true, s3Ready: true, mailReady: true,
  smsProviders: [], pushProviders: [] };
const shared = { ...empty, surveys: [] };
const feed: Feed = {
  id: "feed-1", version: 2, surveyVersion: first.version, name: "Counter visits", enabled: true,
  kind: "folder", folder: "visits", format: "contacts", intervalMinutes: 60, channel: "email",
  provider: "", expiresInDays: 7, reminderAfterDays: null, hasKey: false, lastCheckedAt: null, lastResult: null,
};
const paths = () => api.mock.calls.map(([, path]) => path);
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const select = () => screen.getByRole<HTMLSelectElement>("combobox", { name: "Survey" });
const choose = (value: string) => fireEvent.change(select(), { target: { value } });
const sourceName = () => screen.getByLabelText<HTMLInputElement>("Source name");
const answer = async (name: string) => {
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name }));
};

function renderSources(settings = writer) {
  window.history.replaceState(null, "", "/surveys?tab=sources");
  const onUnauthorized = vi.fn();
  const onDirtyChange = vi.fn();
  render(<SurveysPage settings={settings} onUnauthorized={onUnauthorized} onDirtyChange={onDirtyChange} />);
  return { onUnauthorized, onDirtyChange };
}

async function openPicker(settings = writer) {
  api.mockResolvedValueOnce(shared).mockResolvedValueOnce(surveys);
  const events = renderSources(settings);
  await screen.findByText("No import sources yet.", {}, { timeout: 10000 });
  expect(button("Shared sources").getAttribute("aria-pressed")).toBe("true");
  expect(paths()).toEqual([sharedPath]);
  click("Survey-specific");
  await waitFor(() => expect(Array.from(select().options, o => o.value)).toContain(second.id));
  expect(button("Survey-specific").getAttribute("aria-pressed")).toBe("true");
  expect(select().value).toBe("");
  expect(screen.queryByRole("button", { name: "New source" })).toBeNull();
  expect(paths()).toEqual([sharedPath, root]);
  expect(Object.fromEntries(api.mock.calls[1][3]!)).toEqual({ status: "draft", page: "1", size: "25" });
  return events;
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  window.history.replaceState(null, "", "/surveys");
});

it("loads only the selected survey's sources and lets writers create a draft without saving or scanning", async () => {
  const { onDirtyChange } = await openPicker();
  api.mockResolvedValueOnce(empty);
  choose(first.id);
  fireEvent.click(await screen.findByRole("button", { name: "New source" }));
  expect(sourceName().value).toBe("");
  expect(onDirtyChange).toHaveBeenCalledWith(true);
  expect(paths()).toEqual([sharedPath, root, sources(first.id)]);
  expect(api.mock.calls.every(([, , init]) => (init?.method ?? "GET") === "GET")).toBe(true);
});

it("keeps a draft and the selected survey on cancel, then discards only after confirmation", async () => {
  await openPicker();
  api.mockResolvedValueOnce({ ...empty, items: [feed] });
  choose(first.id);
  await screen.findByDisplayValue(feed.name);
  fireEvent.change(sourceName(), { target: { value: "Unsaved edit" } });
  choose(second.id);
  await answer("Cancel");
  expect(select().value).toBe(first.id);
  expect(sourceName().value).toBe("Unsaved edit");
  click("Shared sources");
  await answer("Cancel");
  expect(button("Survey-specific").getAttribute("aria-pressed")).toBe("true");
  expect(select().value).toBe(first.id);
  expect(sourceName().value).toBe("Unsaved edit");
  expect(paths()).toEqual([sharedPath, root, sources(first.id)]);

  api.mockResolvedValueOnce({ ...empty, items: [{ ...feed, id: "feed-2", name: "Online visits",
    surveyVersion: second.version }] });
  choose(second.id);
  await answer("Discard changes");
  await screen.findByDisplayValue("Online visits");
  expect(select().value).toBe(second.id);
  expect(paths()).toEqual([sharedPath, root, sources(first.id), sources(second.id)]);
  expect(screen.queryByDisplayValue("Unsaved edit")).toBeNull();
});

it.each([
  { surveys: "read", surveyCampaigns: "read" },
  { surveys: "read", surveyCampaigns: "write" },
  { surveys: "write", surveyCampaigns: "read" },
] as const)("requires both write grants for survey sources ($surveys, $surveyCampaigns)", async permissions => {
  await openPicker({ ...writer, permissions });
  api.mockResolvedValueOnce({ ...empty, items: [feed] });
  choose(first.id);
  await screen.findByDisplayValue(feed.name);
  expect(sourceName().matches(":disabled")).toBe(true);
  for (const name of ["New source", "Save source", "Scan now"]) {
    expect(screen.queryByRole("button", { name })).toBeNull();
  }
  expect(paths()).toEqual([sharedPath, root, sources(first.id)]);
});

it("keeps the sources deep link inaccessible without campaign read access", async () => {
  api.mockResolvedValue({ items: [], total: 0 });
  renderSources({ ...writer, permissions: { surveys: "write" } });
  await screen.findByText("No active surveys yet");
  expect(screen.queryByRole("button", { name: "Import Sources" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Survey-specific" })).toBeNull();
  expect(paths()).toEqual([root]);
});

it("requests sign-in when the selected source list returns 401", async () => {
  const { onUnauthorized } = await openPicker();
  api.mockRejectedValueOnce({ status: 401, message: "untrusted diagnostic" });
  choose(first.id);
  await waitFor(() => expect(onUnauthorized).toHaveBeenCalledOnce());
  expect(screen.queryByText(/untrusted diagnostic/)).toBeNull();
  expect(screen.queryByLabelText("Source name")).toBeNull();
  expect(screen.queryByRole("button", { name: "New source" })).toBeNull();
  expect(paths()).toEqual([sharedPath, root, sources(first.id)]);
});

it("keeps archived surveys read-only and does not reuse the previous survey's data", async () => {
  await openPicker();
  api.mockResolvedValueOnce({ ...empty, items: [feed] });
  choose(first.id);
  await screen.findByDisplayValue(feed.name);
  api.mockResolvedValueOnce({ items: [{ ...second, status: "archived" }], total: 1 });
  fireEvent.change(screen.getByRole("combobox", { name: "Survey status" }), { target: { value: "archived" } });
  await screen.findByRole("option", { name: /Online banking/ });
  expect(select().value).toBe("");
  expect(screen.queryByDisplayValue(feed.name)).toBeNull();
  expect(api.mock.calls.at(-1)![3]?.get("status")).toBe("archived");
  api.mockResolvedValueOnce({ ...empty, items: [{ ...feed, name: "Previous inbox" }] });
  choose(second.id);
  await screen.findByDisplayValue("Previous inbox");
  expect(sourceName().matches(":disabled")).toBe(true);
  expect(screen.queryByRole("button", { name: "New source" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Scan now" })).toBeNull();
});

it("can find a survey beyond page one without loading any feeds", async () => {
  window.history.replaceState(null, "", "/surveys?tab=sources");
  api.mockResolvedValueOnce(shared).mockResolvedValueOnce({ items: [first], total: 26 });
  renderSources();
  fireEvent.click(await screen.findByRole("button", { name: "Survey-specific" }));
  api.mockResolvedValueOnce({ items: [second], total: 26 });
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  await screen.findByRole("option", { name: /Online banking/ });
  expect(api.mock.calls.at(-1)![3]?.get("page")).toBe("2");
  api.mockResolvedValueOnce({ items: [first], total: 1 });
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Branch" } });
  click("Search surveys");
  await screen.findByRole("option", { name: /Branch visit/ });
  expect(Object.fromEntries(api.mock.calls.at(-1)![3]!)).toMatchObject({ page: "1", q: "Branch" });
  expect(paths()).toEqual([sharedPath, root, root, root]);
});

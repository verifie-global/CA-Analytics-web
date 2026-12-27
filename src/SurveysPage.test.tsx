// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { request } from "./api";
import { SurveysPage } from "./SurveysPage";
import type { Survey } from "./surveysApi";
import type { AppSettings } from "./types";

vi.mock("./api", () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const settings: AppSettings = {
  baseUrl: "https://example.test", companyId: "24", userId: 1, userRole: "User",
  apiToken: "", accessToken: "test", permissions: { surveys: "write" },
};
const props = { settings, onUnauthorized: vi.fn() };
const root = "/api/companies/24/surveys";
const survey: Survey = {
  id: "3316c400-aaaa-4000-bbbb-111111111111", status: "draft", version: 3, name: "Counter service",
  description: "After a branch visit", defaultLanguage: "hy",
  createdAt: "2026-01-05T09:31:00Z", updatedAt: "2026-01-08T12:00:00Z",
};
const page = { items: [survey], total: 1 };
const empty = { items: [], total: 0 };
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const confirm = (name: string) => fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name }));
const mutations = () => api.mock.calls.filter(call => call[2]?.method).map(call =>
  [call[1], call[2]?.method, JSON.parse(String(call[2]?.body))]);
const query = () => api.mock.calls.at(-1)?.[3];
afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("Survey workspace", () => {
  const activeLink = {
    id: "01234567-aaaa-4000-bbbb-111111111111", version: 3, status: "active",
    createdAt: survey.createdAt, expiresAt: survey.updatedAt, submittedAt: null,
  };
  const links = {
    items: [activeLink], total: 1, currentVersion: 3, versions: [3],
    summary: { total: 1, active: 1, expired: 0, submitted: 0, revoked: 0 },
  };

  it("separates the Active tab from published, draft and edited versions", async () => {
    const items = [
      { ...survey, publicationStatus: "published", publishedVersion: 3 },
      { ...survey, id: "edited", name: "Follow-up", publicationStatus: "unpublishedChanges", publishedVersion: 2 },
      { ...survey, id: "new", name: "Feedback", publicationStatus: "draft", publishedVersion: null },
    ];
    api.mockResolvedValueOnce({ items, total: 3 }).mockResolvedValueOnce({
      items: [{ ...survey, status: "archived", publicationStatus: "archived" }], total: 1,
    });
    render(<SurveysPage {...props} />);
    await screen.findByRole("columnheader", { name: "Publication status" });
    expect(button("Active").getAttribute("aria-current")).toBe("page");
    expect(screen.queryByRole("button", { name: "Drafts" })).toBeNull();
    expect(within(screen.getByRole("row", { name: /Counter service/ })).getByText("Published")).toBeTruthy();
    expect(within(screen.getByRole("row", { name: /Follow-up/ })).getByText("Unpublished changes")).toBeTruthy();
    expect(within(screen.getByRole("row", { name: /Feedback/ })).getByText("Draft")).toBeTruthy();
    click("Follow-up");
    const details = within(screen.getByRole("dialog"));
    expect(details.getByText("v3")).toBeTruthy();
    expect(details.getByText("v2")).toBeTruthy();
    click("Close");
    click("Archived");
    await screen.findByRole("button", { name: "Restore" });
    expect(within(screen.getByRole("table")).getByText("Archived")).toBeTruthy();
    expect(mutations()).toEqual([]);
  });

  it("refreshes the publication status when returning from Links & results", async () => {
    const draft = { ...survey, publicationStatus: "draft" };
    const updated = { ...survey, publicationStatus: "published", publishedVersion: survey.version };
    api.mockImplementation(async (_settings, url) => {
      if (url === root) return { items: [api.mock.calls.filter(call => call[1] === root).length === 1 ? draft : updated], total: 1 };
      if (url.endsWith("/design")) return { survey: draft, questions: [] };
      if (url.endsWith("/translations")) return { version: draft.version, translations: {}, stale: false };
      return { items: [], total: 0 };
    });
    render(<SurveysPage {...props} />);
    await screen.findByText("Draft");
    click("Links & results");
    await screen.findByRole("dialog", {}, { timeout: 8000 });
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(await screen.findByText("Published")).toBeTruthy();
  });

  it("opens the selected row directly for readers and returns to its filtered list", async () => {
    const second = { ...survey, id: "bc8afcc0-aaaa-4000-bbbb-111111111111", name: "Counter follow-up" };
    const list = { items: [survey, second], total: 2 };
    api.mockResolvedValueOnce(page).mockResolvedValueOnce(list).mockResolvedValueOnce(links);
    render(<SurveysPage {...props} settings={{ ...settings, permissions: { surveys: "read" } }} />);
    await screen.findByText(survey.name);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Counter" } });
    click("Search surveys");
    const target = await screen.findByRole("row", { name: /Counter follow-up/ });
    fireEvent.click(within(target).getByRole("button", { name: "Manage survey links" }));
    await screen.findByRole("table", { name: "Link management" }, { timeout: 8000 });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Revoke / })).toBeNull();
    expect(screen.getByText(second.name)).toBeTruthy();
    expect(api.mock.calls.map(call => call[1])).toEqual([root, root, root + "/" + second.id + "/links/manage"]);
    click("Back to surveys");
    const restored = await screen.findByRole("row", { name: /Counter follow-up/ });
    expect(document.activeElement).toBe(within(restored).getByRole("button", { name: "Manage survey links" }));
    expect(screen.getByDisplayValue("Counter")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mutations()).toEqual([]);
  });

  it("keeps archived links read-only for writers and preserves the archive page", async () => {
    const archived = { items: [{ ...survey, status: "archived" }], total: 26 };
    api.mockResolvedValueOnce(page).mockResolvedValueOnce(archived).mockResolvedValueOnce(archived)
      .mockResolvedValueOnce(links);
    render(<SurveysPage {...props} />);
    await screen.findByText(survey.name);
    click("Archived");
    await screen.findByRole("button", { name: "Restore" });
    click("Next");
    await screen.findByText("26–26 / 26");
    click("Manage survey links");
    await screen.findByRole("table", { name: "Link management" }, { timeout: 8000 });
    expect(screen.queryByRole("button", { name: /^Revoke / })).toBeNull();
    click("Back to surveys");
    expect(await screen.findByText("26–26 / 26")).toBeTruthy();
    expect(button("Archived").getAttribute("aria-current")).toBe("page");
    expect(mutations()).toEqual([]);
  });

  it("shows direct controls to writers and clears the grid when access changes", async () => {
    api.mockResolvedValueOnce(page).mockResolvedValueOnce(links).mockResolvedValueOnce(empty);
    const { rerender } = render(<SurveysPage {...props} />);
    fireEvent.click(await screen.findByRole("button", { name: "Manage survey links" }));
    await screen.findByRole("button", { name: "Revoke 01234567" }, { timeout: 8000 });
    rerender(<SurveysPage {...props} settings={{ ...settings, companyId: "25" }} />);
    expect(screen.queryByRole("heading", { name: "Link management" })).toBeNull();
    await screen.findByText("No active surveys yet");
    expect(mutations()).toEqual([]);
  });

  it("limits the popup to ten links, opens the grid and refreshes the popup on return", async () => {
    const items = Array.from({ length: 15 }, (_, i) => ({
      id: String(i).padStart(8, "0") + "-aaaa-4000-bbbb-111111111111",
      version: 3, createdAt: survey.createdAt, expiresAt: survey.updatedAt, submittedAt: null, status: "expired",
    }));
    const result = { items, total: items.length };
    api.mockResolvedValueOnce(page).mockResolvedValueOnce({ survey, questions: [] })
      .mockResolvedValueOnce({ version: survey.version, translations: {}, stale: false })
      .mockResolvedValueOnce(result)
      .mockResolvedValueOnce({ ...result, currentVersion: 3, versions: [3],
        summary: { total: 15, active: 0, expired: 15, submitted: 0, revoked: 0 } })
      .mockResolvedValueOnce(empty);
    render(<SurveysPage {...props} />);
    fireEvent.click(await screen.findByRole("button", { name: "Links & results" }));
    const recent = await screen.findAllByRole("listitem", {}, { timeout: 8000 });
    expect(recent).toHaveLength(10);
    expect(recent[9].textContent).toContain("00000009");
    expect(query()?.toString()).toBe("limit=10");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Manage survey links" }));
    await screen.findByRole("heading", { name: "Link management" }, { timeout: 8000 });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: "Links & results" })).toBeNull();
    expect(api.mock.calls.at(-1)?.[1]).toBe(root + "/" + survey.id + "/links/manage");
    expect(query()?.get("size")).toBe("25");
    click("Back to links");
    await screen.findByText("No links yet");
    expect(screen.getByRole("dialog").textContent).toContain(survey.name);
    expect(query()?.toString()).toBe("limit=10");
    expect(mutations()).toEqual([]);
  });

  it("closes collection and drops its state if individual response access changes", async () => {
    api.mockResolvedValueOnce(page).mockResolvedValueOnce({ survey, questions: [] })
      .mockResolvedValueOnce({ version: survey.version, translations: {}, stale: false })
      .mockResolvedValueOnce(empty).mockResolvedValueOnce(page);
    const { rerender } = render(<SurveysPage {...props}
      settings={{ ...settings, permissions: { surveys: "write", surveyResponses: "read" } }} />);
    fireEvent.click(await screen.findByRole("button", { name: "Links & results" }));
    await waitFor(() => expect(api.mock.calls.map(call => call[1])).toContain(root + "/" + survey.id + "/links"),
      { timeout: 8000 });
    expect(screen.getByRole("dialog").textContent).toContain(survey.name);
    rerender(<SurveysPage {...props} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    await screen.findByText(survey.name);
    expect(mutations()).toEqual([]);
  });

  it("checks access before fetching, allows inspection without write controls and clears details on company change", async () => {
    api.mockResolvedValueOnce(page).mockResolvedValueOnce(empty);
    const { rerender } = render(<SurveysPage {...props} settings={{ ...settings, permissions: {} }} />);
    expect(api).not.toHaveBeenCalled();
    const reader: AppSettings = { ...settings, permissions: { surveys: "read" } };
    rerender(<SurveysPage {...props} settings={reader} />);
    fireEvent.click(await screen.findByText(survey.name));
    expect(screen.getByRole("dialog").textContent).toContain("Armenian");
    for (const name of ["New survey", "Edit", "Archive"])
      expect(screen.queryByRole("button", { name })).toBeNull();
    rerender(<SurveysPage {...props} settings={{ ...reader, companyId: "25" }} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(survey.name)).toBeNull();
    await screen.findByText("No active surveys yet");
    expect(api.mock.calls.map(call => call[1])).toEqual([root, "/api/companies/25/surveys"]);
  });

  it("uses server-side paging, search and archive filters, dropping stale results", async () => {
    api.mockResolvedValueOnce({ ...page, total: 26 }).mockResolvedValueOnce({ ...page, total: 26 })
      .mockResolvedValueOnce(empty).mockResolvedValueOnce(page).mockResolvedValueOnce(empty);
    render(<SurveysPage {...props} />);
    await screen.findByText(survey.name);
    expect(Object.fromEntries(query()!)).toEqual({ page: "1", size: "25", status: "draft" });
    click("Next");
    await screen.findByText(survey.name);
    expect(query()?.get("page")).toEqual("2");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "  branch  " } });
    click("Search surveys");
    await screen.findByText("No matching surveys");
    expect(query()?.get("page")).toBe("1");
    expect(query()?.get("q")).toBe("branch");
    click("Clear search");
    await screen.findByText(survey.name);
    expect(query()?.has("q")).toBe(false);
    click("Archived");
    await screen.findByText("No archived surveys");
    expect(query()?.get("status")).toBe("archived");
    expect(api.mock.calls[0][2]?.signal?.aborted).toBe(true);
  });

  it("validates the draft and only submits survey metadata", async () => {
    api.mockResolvedValueOnce(empty).mockResolvedValueOnce(survey).mockResolvedValueOnce(page);
    render(<SurveysPage {...props} />);
    await screen.findByText("No active surveys yet");
    click("New survey");
    const name = screen.getByLabelText("Survey name");
    expect(name.getAttribute("maxlength")).toBe("160");
    fireEvent.change(name, { target: { value: "   " } });
    expect(button("Save draft").hasAttribute("disabled")).toBe(true);
    fireEvent.change(name, { target: { value: "  Counter service  " } });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "hy" } });
    const description = screen.getByRole("textbox", { name: "Description" });
    expect(description.getAttribute("maxlength")).toBe("1000");
    fireEvent.change(description, { target: { value: survey.description } });
    click("Save draft");
    await screen.findByText(survey.name);
    expect(mutations()).toEqual([[root, "POST", {
      name: survey.name, description: survey.description, defaultLanguage: "hy",
    }]]);
  });

  it("preserves edits on version conflict, blocks a stale retry and reloads the current version", async () => {
    api.mockResolvedValueOnce(page).mockRejectedValueOnce({ status: 409 })
      .mockResolvedValueOnce({ items: [{ ...survey, name: "Other change", version: 4 }], total: 1 });
    render(<SurveysPage {...props} />);
    await screen.findByText(survey.name);
    click("Edit");
    fireEvent.change(screen.getByLabelText("Survey name"), { target: { value: "My change" } });
    click("Save changes");
    await screen.findByRole("alert");
    expect((screen.getByDisplayValue("My change") as HTMLInputElement).readOnly).toBe(true);
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    expect(mutations()).toEqual([[root + "/" + survey.id, "PUT", {
      name: "My change", description: survey.description, defaultLanguage: "hy", version: 3,
    }]]);
    click("Reload list");
    await screen.findByText("Other change");
  });

  it.each(["archive", "restore"] as const)("confirms %s and sends the original version", async action => {
    const restoring = action === "restore";
    const label = restoring ? "Restore" : "Archive";
    if (restoring) api.mockResolvedValueOnce(empty);
    api.mockResolvedValueOnce(restoring ? { items: [{ ...survey, status: "archived" }], total: 1 } : page)
      .mockResolvedValueOnce(survey).mockResolvedValueOnce(empty);
    render(<SurveysPage {...props} />);
    if (restoring) {
      await screen.findByText("No active surveys yet");
      click("Archived");
    }
    await screen.findByText(survey.name);
    if (restoring) expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    click(label);
    click("Cancel");
    expect(mutations()).toEqual([]);
    click(label);
    confirm(label);
    await screen.findByText(restoring ? "No archived surveys" : "No active surveys yet");
    expect(mutations()).toEqual([[root + "/" + survey.id + "/" + action, "POST", { version: 3 }]]);
  });

  it("clears company data when write access is revoked", async () => {
    api.mockResolvedValueOnce(page).mockRejectedValueOnce({ status: 403 });
    render(<SurveysPage {...props} />);
    await screen.findByText(survey.name);
    click("Edit");
    click("Save changes");
    await screen.findByRole("alert");
    expect(screen.queryByText(survey.name)).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: "New survey" })).toBeNull();
  });

  it("offers a retry on load failure and delegates an expired session to the shell", async () => {
    api.mockRejectedValueOnce({ status: 500 }).mockRejectedValueOnce({ status: 401 });
    render(<SurveysPage {...props} />);
    await screen.findByRole("alert");
    click("Try again");
    await waitFor(() => expect(props.onUnauthorized).toHaveBeenCalledOnce());
  });
});

it("searches the company customer directory with the quarantine filter", async () => {
  api.mockResolvedValueOnce(page).mockResolvedValue({ items: [{ contactKey: "ana@example.test", name: "Ana" }], more: false });
  render(<SurveysPage {...props} settings={{ ...settings, permissions: { surveys: "read", surveyCampaigns: "read" } }} />);
  fireEvent.click(screen.getByRole("button", { name: "Customers" }));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ana" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "Quarantined only" }));
  expect(await screen.findByText("ana@example.test")).toBeTruthy();
  expect(api.mock.calls.at(-1)?.[1]).toBe(root + "/customers");
  expect(query()?.get("q")).toBe("ana");
  expect(query()?.get("active")).toBe("true");
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { request } from "./api";
import { SurveysPage } from "./SurveysPage";
import { issues, newQuestion, type Question } from "./surveyDesign";
import type { Survey } from "./surveysApi";
import type { AppSettings } from "./types";

vi.mock("./api", () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const draft: Survey = {
  id: crypto.randomUUID(), name: "Branch", status: "draft", version: 4,
  defaultLanguage: "en", description: "", createdAt: "2026-01-01", updatedAt: "2026-01-02",
};
const path = "/api/companies/24/surveys/" + draft.id + "/design";
const first = { ...newQuestion("nps"), prompt: "Recommend?" };
const button = (name: string) => screen.getByRole("button", { name });
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const writes = () => api.mock.calls.filter(([, , init]) => init?.method === "PUT")
  .map(([, url, init]) => ({ url, ...JSON.parse(String(init?.body)) }));

async function open(questions: Question[], permission: "write" | "read" = "write", archived = false) {
  const settings: AppSettings = {
    baseUrl: "https://example.test", companyId: "24", userId: 1, userRole: "User",
    apiToken: "", accessToken: "test", permissions: { surveys: permission },
  };
  const survey: Survey = { ...draft, status: archived ? "archived" : "draft" };
  if (archived) api.mockResolvedValueOnce({ items: [], total: 0 });
  api.mockResolvedValueOnce({ items: [survey], total: 1 }).mockResolvedValueOnce({ survey, questions });
  render(<SurveysPage settings={settings} onUnauthorized={vi.fn()} />);
  if (archived) {
    await screen.findByText("No drafts yet");
    fireEvent.click(button("Archived"));
  }
  const name = archived || permission === "read" ? "Questions" : "Design";
  fireEvent.click(await screen.findByRole("button", { name }));
  await screen.findByRole("dialog", { name: survey.name }, { timeout: 10000 });
  expect(api.mock.calls.at(-1)?.[1]).toBe(path);
}

afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("Survey designer", () => {
  it("previews unsaved changes and closes the preview without closing or saving the draft", async () => {
    await open([first]);
    change("Question text", "Rate your visit");
    fireEvent.click(button("Preview"));
    const preview = screen.getByRole("dialog", { name: "Survey preview" });
    expect(within(preview).getByText("Rate your visit")).toBeTruthy();
    fireEvent.click(within(preview).getByRole("radio", { name: "8" }));
    fireEvent.click(within(preview).getByRole("button", { name: "Finish" }));
    fireEvent(preview, new Event("cancel", { cancelable: true }));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByDisplayValue("Rate your visit")).toBeTruthy();
    fireEvent.click(button("Close"));
    fireEvent.click(button("Cancel"));
    expect(screen.getByDisplayValue("Rate your visit")).toBeTruthy();
    expect(writes()).toEqual([]);
  });

  it("prevents duplicate labels and removal of an option used in a rule", async () => {
    await open([]);
    change("New question type", "single");
    fireEvent.click(button("Add question"));
    change("Question text", "Where did you contact us?");
    change("Option 1", "Branch");
    change("Option 2", "branch");
    expect(button("Save changes").hasAttribute("disabled")).toBe(true);
    change("Option 2", "Phone");
    fireEvent.click(button("Add option"));
    change("Option 3", "Website");
    fireEvent.click(button("Add rule"));
    fireEvent.click(button("Remove option 1"));
    expect(screen.getByRole("alert").textContent).toContain("Change that rule first");
    expect(screen.getByLabelText<HTMLInputElement>("Option 1").value).toBe("Branch");
    fireEvent.click(button("Duplicate question"));
    expect(button("Save changes").hasAttribute("disabled")).toBe(false);
    expect(within(screen.getByRole("list")).getAllByRole("listitem")).toHaveLength(2);
  });

  it("starts from a template, trims edits and uses the returned version on subsequent saves", async () => {
    await open([]);
    fireEvent.click(screen.getByText("Branch visit"));
    change("Question text", "  Recommend the branch?  ");
    expect(writes()).toEqual([]);
    api.mockImplementationOnce(async (_, __, init) => ({
      survey: { ...draft, version: 5 }, questions: JSON.parse(String(init?.body)).questions,
    }));
    fireEvent.click(button("Save changes"));
    await screen.findByText("Draft saved.");
    const [sent] = writes();
    expect(sent).toMatchObject({ url: path, version: 4 });
    expect(sent.questions).toHaveLength(4);
    expect(sent.questions[0]).toMatchObject({ type: "nps", prompt: "Recommend the branch?" });
    expect(sent.questions[0].rules[0].target).toBe(sent.questions[2].id);
    expect(issues(sent.questions)).toEqual([]);
    fireEvent.click(screen.getByLabelText("Required"));
    api.mockResolvedValueOnce({ survey: { ...draft, version: 6 }, questions: sent.questions });
    fireEvent.click(button("Save changes"));
    await screen.findByText("Draft saved.");
    expect(writes()[1].version).toBe(5);
    expect(writes()[1].questions[0].required).toBe(false);
  });

  it("reorders by drag, creates a score rule and blocks a move that would turn it backwards", async () => {
    const summary = { ...newQuestion("text"), prompt: "Comments?" };
    const reason = { ...newQuestion("text"), prompt: "Why?" };
    await open([first, summary, reason]);
    const rows = within(screen.getByRole("list", { name: "Questions" })).getAllByRole("listitem");
    const dataTransfer = { setData: vi.fn() };
    fireEvent.dragStart(rows[2], { dataTransfer });
    fireEvent.dragOver(rows[1], { dataTransfer });
    fireEvent.drop(rows[1], { dataTransfer });
    expect(screen.getByLabelText<HTMLTextAreaElement>("Question text").value).toBe(reason.prompt);
    fireEvent.click(button("Move up"));
    expect(button("Move up").hasAttribute("disabled")).toBe(true);
    fireEvent.click(button("Move down"));
    fireEvent.click(screen.getByText(first.prompt));
    fireEvent.click(button("Add rule"));
    change("Condition 1", "lte");
    change("Answer 1", "6");
    change("Go to 1", reason.id);
    fireEvent.click(button("Move down"));
    expect(screen.getByRole("alert").textContent).toContain("backwards");
    const questions = [{ ...first, rules: [{ op: "lte", value: "6", target: reason.id }] }, reason, summary];
    api.mockResolvedValueOnce({ survey: { ...draft, version: 5 }, questions });
    fireEvent.click(button("Save changes"));
    await screen.findByText("Draft saved.");
    expect(writes()).toEqual([{ url: path, version: 4, questions }]);
  });

  it("copies only the source questions, keeping the destination identity and version", async () => {
    await open([]);
    const source = { ...draft, id: crypto.randomUUID(), version: 19, name: "Another survey" };
    api.mockResolvedValueOnce({ items: [draft, source], total: 2 })
      .mockResolvedValueOnce({ survey: source, questions: [first] });
    fireEvent.click(button("Copy from another draft"));
    fireEvent.click(await screen.findByText(source.name));
    await screen.findByDisplayValue(first.prompt);
    expect(api.mock.calls.at(-1)?.[1]).toBe(path.replace(draft.id, source.id));
    api.mockResolvedValueOnce({ survey: { ...draft, version: 5 }, questions: [first] });
    fireEvent.click(button("Save changes"));
    await screen.findByText("Draft saved.");
    expect(writes()).toEqual([{ url: path, version: 4, questions: [first] }]);
  });

  it("preserves unsaved wording after a version conflict and blocks another stale save", async () => {
    await open([first]);
    change("Question text", "Keep this edit");
    api.mockRejectedValueOnce({ status: 409 });
    fireEvent.click(button("Save changes"));
    await screen.findByText("Reload design");
    expect(screen.getByDisplayValue("Keep this edit").matches(":disabled")).toBe(true);
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    expect(writes()).toHaveLength(1);
  });

  it.each([["read", false], ["write", true]] as const)("keeps %s access with archived=%s read-only", async (access, archived) => {
    await open([first], access, archived);
    expect(screen.getByText("View only")).toBeTruthy();
    expect(screen.getByLabelText("Question text").matches(":disabled")).toBe(true);
    expect(button("Preview").hasAttribute("disabled")).toBe(false);
    for (const name of ["Add question", "Save changes", "Add rule", "Templates", "Delete question"])
      expect(screen.queryByRole("button", { name })).toBeNull();
    expect(writes()).toEqual([]);
  });
});

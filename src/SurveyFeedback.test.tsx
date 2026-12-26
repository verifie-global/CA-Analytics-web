// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { request } from "./api";
import { SurveyCollection } from "./SurveyCollection";
import { newQuestion } from "./surveyDesign";
import type { FeedbackDetail, FeedbackPage, FeedbackRow } from "./surveyFeedbackApi";
import type { AppSettings } from "./types";

vi.mock("./api", () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const settings: AppSettings = {
  baseUrl: "https://example.test", companyId: "24", userId: 1, userRole: "User",
  apiToken: "", accessToken: "test", permissions: { surveys: "read", surveyResponses: "read", surveyFeedback: "write" },
};
const survey = {
  id: crypto.randomUUID(), version: 3, defaultLanguage: "en", name: "Visit",
  description: "", createdAt: "2026-01-01", updatedAt: "2026-01-01",
};
const root = "/api/companies/24/surveys/" + survey.id + "/feedback";
const row: FeedbackRow = {
  id: crypto.randomUUID(), surveyVersion: 2, language: "en", submittedAt: "2026-02-02T10:00:00Z",
  version: 0, status: "new", rootCause: null, openTasks: 0, completedTasks: 0, overdue: false, preview: "Queue time",
};
const detail: FeedbackDetail = {
  ...row, notes: "", resolution: "", tasks: [], history: [],
  answers: [{ prompt: "What could we improve?", value: "The queue took forty minutes." }],
};
const owner = { id: 7, name: "Team member" };
const task = { id: crypto.randomUUID(), title: "Review staffing", ownerId: owner.id, dueDate: "2028-01-15", completed: false };
const assigned: FeedbackDetail = {
  ...detail, version: 1, status: "inProgress", rootCause: "service", notes: "Check opening hours", openTasks: 1,
  tasks: [{ ...task, ownerName: owner.name }],
  history: [{ version: 1, actorName: "Reviewer", createdAt: "2026-02-02T11:00:00Z", status: "inProgress",
    rootCause: "service", resolution: "", openTasks: 1, completedTasks: 0 }],
};
const page = (item: FeedbackRow): FeedbackPage => ({
  items: [item], total: 1, counts: { new: 0, inProgress: 0, resolved: 0, overdue: 0, [item.status]: 1 },
});
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const blocked = () => button("Save changes").hasAttribute("disabled");
const writes = () => api.mock.calls.filter(([, , init]) => init?.method === "PUT")
  .map(([, url, init]) => ({ url, ...JSON.parse(String(init?.body)) }));
const review = () => screen.findByRole("button", { name: /Review response.*Queue time/ });

async function open(session = settings, archived = false) {
  api.mockResolvedValueOnce({ survey: { ...survey, status: archived ? "archived" : "draft" },
    questions: [newQuestion("text")] }).mockResolvedValueOnce({ version: 3, translations: {}, stale: false })
    .mockResolvedValueOnce({ total: 0, items: [] });
  render(<SurveyCollection id={survey.id} settings={session} onClose={vi.fn()} onDenied={vi.fn()} />);
  await screen.findByText("No links yet");
}

async function response(data = detail, editable = true) {
  api.mockResolvedValueOnce(page(data)).mockResolvedValueOnce(data);
  if (editable) api.mockResolvedValueOnce([owner]);
  click("Feedback");
  fireEvent.click(await review());
  await screen.findByText(data.answers[0].prompt);
  expect(screen.getByText(data.answers[0].value)).toBeTruthy();
}

afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("Survey feedback", () => {
  it.each(["surveyFeedback", "surveyResponses"])("hides feedback and never loads it without %s", async missing => {
    const permissions: Record<string, "read" | "write"> = { ...settings.permissions, surveys: "write" };
    delete permissions[missing];
    await open({ ...settings, permissions });
    expect(screen.queryByRole("button", { name: "Feedback" })).toBeNull();
    expect(api.mock.calls.some(([, url]) => url.includes("/feedback"))).toBe(false);
  });

  it.each([false, true])("shows read-only feedback without fetching owners (archived=%s)", async archived => {
    await open(archived ? settings : { ...settings,
      permissions: { surveys: "write", surveyResponses: "read", surveyFeedback: "read" } }, archived);
    await response(assigned, false);
    expect(screen.getByText("View only")).toBeTruthy();
    expect(screen.getByText(assigned.notes)).toBeTruthy();
    expect(screen.getByText(task.title)).toBeTruthy();
    expect(screen.getByText(owner.name + " · " + task.dueDate)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add task" })).toBeNull();
    expect(api.mock.calls.filter(([, url]) => url.startsWith(root)).map(([, url]) => url))
      .toEqual([root, root + "/" + row.id]);
    expect(writes()).toEqual([]);
  });

  it("combines inbox filters on the server and clears them after an empty result", async () => {
    await open();
    const inbox = page(assigned);
    const query = () => api.mock.calls.filter(([, url]) => url === root).at(-1)?.[3]?.toString();
    api.mockResolvedValueOnce(inbox).mockResolvedValueOnce(inbox).mockResolvedValueOnce(inbox)
      .mockResolvedValueOnce(inbox).mockResolvedValueOnce({ ...inbox, items: [], total: 0 }).mockResolvedValueOnce(inbox);
    click("Feedback");
    await review();
    expect(query()).toBe("page=1");
    change("Filter by status", "inProgress");
    await review();
    change("Filter by root cause", "service");
    await review();
    click("My tasks");
    await review();
    click("Overdue tasks");
    await screen.findByText("No matching responses");
    expect(query()).toBe("page=1&status=inProgress&rootCause=service&mine=true&overdue=true");
    click("Clear filters");
    await review();
    expect(query()).toBe("page=1");
    expect(button("My tasks").getAttribute("aria-pressed")).toBe("false");
    expect(button("Overdue tasks").getAttribute("aria-pressed")).toBe("false");
  });

  it("lets a feedback editor without survey write access assign a task and see the recorded change", async () => {
    await open();
    await response();
    expect(api.mock.calls.some(([, url]) => url === root + "/owners")).toBe(true);
    change("Root cause", "service");
    change("Internal notes", "  " + assigned.notes + " ");
    click("Add task");
    expect(blocked()).toBe(true);
    change("Task title", " " + task.title + " ");
    change("Assigned to", String(owner.id));
    expect(blocked()).toBe(true);
    change("Due date", task.dueDate);
    expect(blocked()).toBe(false);
    api.mockResolvedValueOnce(assigned);
    click("Save changes");
    await screen.findByText("Feedback saved.");
    expect(writes()).toEqual([{ url: root + "/" + row.id, version: 0, status: "inProgress",
      rootCause: "service", notes: assigned.notes, resolution: "", tasks: [{ ...task, id: null }] }]);
    expect(screen.queryByRole("button", { name: "Remove task" })).toBeNull();
    expect(blocked()).toBe(true);
    fireEvent.click(screen.getByText(/Activity history/));
    expect(screen.getByText("Reviewer")).toBeTruthy();
  });

  it("requires reassignment if the original task owner is inactive", async () => {
    await open();
    await response({ ...assigned, tasks: [{ ...task, ownerId: 12, ownerName: "Former assignee" }] });
    expect(screen.getByText("Former assignee · Inactive")).toBeTruthy();
    change("Internal notes", "Reassign to the current team");
    expect(blocked()).toBe(true);
    change("Assigned to", String(owner.id));
    expect(blocked()).toBe(false);
  });

  it("requires a cause, explanation and completed tasks to resolve, then clears the resolution on reopen", async () => {
    await open();
    await response(assigned);
    change("Status", "resolved");
    change("Resolution", "Updated the rota");
    expect(blocked()).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "Completed" }));
    expect(blocked()).toBe(false);
    change("Root cause", "");
    expect(blocked()).toBe(true);
    change("Root cause", "service");
    change("Resolution", "  ");
    expect(blocked()).toBe(true);
    expect(writes()).toEqual([]);
    change("Resolution", "Updated the rota");
    const completed = { ...task, completed: true };
    const resolved: FeedbackDetail = { ...assigned, version: 2, status: "resolved", resolution: "Updated the rota",
      openTasks: 0, completedTasks: 1, tasks: [{ ...completed, ownerName: owner.name }],
      history: [{ ...assigned.history[0], version: 2, status: "resolved", resolution: "Updated the rota",
        openTasks: 0, completedTasks: 1 }, ...assigned.history] };
    api.mockResolvedValueOnce(resolved);
    click("Save changes");
    await screen.findByText("Feedback saved.");
    const saved = { url: root + "/" + row.id, version: 1, status: "resolved", rootCause: "service",
      notes: assigned.notes, resolution: resolved.resolution, tasks: [completed] };
    expect(writes()).toEqual([saved]);
    change("Status", "inProgress");
    expect(screen.queryByLabelText("Resolution")).toBeNull();
    api.mockResolvedValueOnce({ ...resolved, version: 3, status: "inProgress", resolution: "" });
    click("Save changes");
    await screen.findByText("Feedback saved.");
    expect(writes()).toEqual([saved, { ...saved, version: 2, status: "inProgress", resolution: "" }]);
    fireEvent.click(screen.getByText(/Activity history/));
    expect(screen.getByText("Updated the rota")).toBeTruthy();
  });

  it("preserves edits on a stale save and requires explicit discard before reloading", async () => {
    await open();
    await response();
    change("Internal notes", "Local edit");
    api.mockRejectedValueOnce({ status: 409 });
    click("Save changes");
    await screen.findByText(/This feedback has changed/);
    expect(screen.getByDisplayValue("Local edit")).toBeTruthy();
    change("Internal notes", "Keep this edit");
    expect(blocked()).toBe(true);
    click("Refresh");
    click("Cancel");
    expect(screen.getByDisplayValue("Keep this edit")).toBeTruthy();
    api.mockResolvedValueOnce(assigned).mockResolvedValueOnce([owner]);
    click("Refresh");
    click("Discard changes");
    await screen.findByDisplayValue(assigned.notes);
    expect(screen.queryByText(/This feedback has changed/)).toBeNull();
    expect(writes()).toHaveLength(1);
  });
});

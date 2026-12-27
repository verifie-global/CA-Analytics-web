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
  id: crypto.randomUUID(), name: "Branch", status: "draft", version: 4, publicationStatus: "draft",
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
  const survey: Survey = { ...draft, status: archived ? "archived" : "draft",
    publicationStatus: archived ? "archived" : "draft" };
  if (archived) api.mockResolvedValueOnce({ items: [], total: 0 });
  api.mockResolvedValueOnce({ items: [survey], total: 1 }).mockResolvedValueOnce({ survey, questions });
  render(<SurveysPage settings={settings} onUnauthorized={vi.fn()} />);
  if (archived) {
    await screen.findByText("No active surveys yet");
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
    await screen.findByText("Survey saved.");
    const [sent] = writes();
    expect(sent).toMatchObject({ url: path, version: 4 });
    expect(sent.questions).toHaveLength(4);
    expect(sent.questions[0]).toMatchObject({ type: "nps", prompt: "Recommend the branch?" });
    expect(sent.questions[0].rules[0].target).toBe(sent.questions[2].id);
    expect(issues(sent.questions)).toEqual([]);
    fireEvent.click(screen.getByLabelText("Required"));
    api.mockResolvedValueOnce({ survey: { ...draft, version: 6 }, questions: sent.questions });
    fireEvent.click(button("Save changes"));
    await screen.findByText("Survey saved.");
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
    await screen.findByText("Survey saved.");
    expect(writes()).toEqual([{ url: path, version: 4, questions }]);
  });

  it("copies only the source questions, keeping the destination identity and version", async () => {
    await open([]);
    const source = { ...draft, id: crypto.randomUUID(), version: 19, name: "Another survey" };
    api.mockResolvedValueOnce({ items: [draft, source], total: 2 })
      .mockResolvedValueOnce({ survey: source, questions: [first] });
    fireEvent.click(button("Copy from another active survey"));
    fireEvent.click(await screen.findByText(source.name));
    await screen.findByDisplayValue(first.prompt);
    expect(api.mock.calls.at(-1)?.[1]).toBe(path.replace(draft.id, source.id));
    api.mockResolvedValueOnce({ survey: { ...draft, version: 5 }, questions: [first] });
    fireEvent.click(button("Save changes"));
    await screen.findByText("Survey saved.");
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
    for (const name of ["Add question", "Save changes", "Publish", "Add rule", "Templates", "Delete question"])
      expect(screen.queryByRole("button", { name })).toBeNull();
    fireEvent.click(button("Visual design"));
    expect(screen.getByLabelText("Show progress").matches(":disabled")).toBe(true);
    expect(button("Jade").matches(":disabled")).toBe(true);
    expect(screen.queryByLabelText("Brand logo")).toBeNull();
    fireEvent.click(button("Welcome"));
    for (const name of ["Undo", "Redo", "Add heading", "Save changes"])
      expect(screen.queryByRole("button", { name })).toBeNull();
    expect(writes()).toEqual([]);
  });
});

describe("Survey publication", () => {
  const designer = () => within(screen.getByRole("dialog", { name: draft.name }));
  const publish = () => designer().getByRole("button", { name: "Publish" });
  const posts = () => api.mock.calls.filter(([, , init]) => init?.method === "POST");
  function confirm() {
    fireEvent.click(publish());
    const prompt = screen.getByRole("dialog", { name: "Publish" });
    fireEvent.click(within(prompt).getByRole("button", { name: "Publish" }));
  }

  it("confirms the saved version and publishes without creating a link or a campaign", async () => {
    await open([first]);
    fireEvent.click(publish());
    const prompt = screen.getByRole("dialog", { name: "Publish" });
    expect(prompt.textContent).toContain("saved version 4");
    expect(prompt.textContent).toContain("sends no invitations");
    fireEvent.click(within(prompt).getByRole("button", { name: "Cancel" }));
    expect(posts()).toEqual([]);
    api.mockResolvedValueOnce({ ...draft, publicationStatus: "published", publishedVersion: 4 });
    confirm();
    expect(designer().getByRole("button", { name: "Publishing…" }).matches(":disabled")).toBe(true);
    await designer().findByText(/^Published\b/);
    expect(publish().matches(":disabled")).toBe(true);
    expect(writes()).toEqual([]);
    expect(posts()).toHaveLength(1);
    const [, url, init] = posts()[0];
    expect(url).toBe(path.replace("/design", "/publish"));
    expect(JSON.parse(String(init?.body))).toEqual({ version: 4 });
  });

  it("requires a saved question and uses the new version after edits", async () => {
    await open([]);
    expect(publish().matches(":disabled")).toBe(true);
    fireEvent.click(button("Add question"));
    change("Question text", "Would you recommend us?");
    expect(publish().matches(":disabled")).toBe(true);
    expect(posts()).toEqual([]);
    const edited: Survey = { ...draft, version: 5, publicationStatus: "unpublishedChanges", publishedVersion: 4 };
    api.mockResolvedValueOnce({ survey: edited, questions: [first] });
    fireEvent.click(button("Save changes"));
    await designer().findByText("Survey saved.");
    expect(publish().matches(":disabled")).toBe(false);
    api.mockResolvedValueOnce({ ...edited, publicationStatus: "published", publishedVersion: 5 });
    confirm();
    await designer().findByText(/^Published\b/);
    expect(JSON.parse(String(posts()[0][2]?.body))).toEqual({ version: 5 });
  });

  it("explains translation review and distinguishes a concurrent edit", async () => {
    await open([first]);
    api.mockRejectedValueOnce({ status: 409, code: "translations_stale" });
    confirm();
    expect((await designer().findByRole("alert")).textContent).toContain("Links & results → Languages");
    expect(designer().queryByText("Reload design")).toBeNull();
    api.mockRejectedValueOnce({ status: 409 });
    confirm();
    await designer().findByText("Reload design");
    expect(designer().queryByRole("button", { name: "Publish" })).toBeNull();
    expect(designer().getByDisplayValue(first.prompt)).toBeTruthy();
  });
});

describe("Visual survey editor", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function acceptDesign() {
    api.mockImplementationOnce(async (_, __, init) => {
      const { questions, appearance } = JSON.parse(String(init?.body));
      return { survey: { ...draft, version: 5 }, questions, appearance };
    });
  }

  it("shares a versioned draft and undo history across visual and question edits", async () => {
    await open([first]);
    change("Question text", "Rate the service");
    fireEvent.click(button("Visual design"));
    fireEvent.click(button("Jade"));
    const progress = screen.getByLabelText<HTMLInputElement>("Show progress");
    fireEvent.click(progress);
    expect(screen.getByRole("progressbar")).toBeTruthy();
    fireEvent.click(button("Undo"));
    expect(progress.checked).toBe(false);
    expect(screen.queryByRole("progressbar")).toBeNull();
    fireEvent.click(button("Redo"));
    expect(progress.checked).toBe(true);
    fireEvent.click(button("Edit questions"));
    expect(screen.getByDisplayValue("Rate the service")).toBeTruthy();
    expect(writes()).toHaveLength(0);
    acceptDesign();
    fireEvent.click(button("Save changes"));
    await screen.findByText("Survey saved.");
    expect(writes()[0]).toMatchObject({
      version: 4, questions: [{ id: first.id, prompt: "Rate the service" }],
      appearance: { accent: "#047857", progress: true },
    });
    expect(button("Undo").matches(":disabled")).toBe(true);
  });

  it("formats selected text and reorders welcome blocks without moving the completion message", async () => {
    await open([first]);
    fireEvent.click(button("Visual design"));
    fireEvent.click(button("Welcome"));
    fireEvent.click(button("Add heading"));
    change("Heading", "Our service");
    const heading = screen.getByLabelText<HTMLTextAreaElement>("Heading");
    heading.setSelectionRange(4, 11);
    fireEvent.click(button("Bold"));
    expect(heading.value).toBe("Our **service**");
    expect(screen.getByText("service", { selector: "strong" })).toBeTruthy();
    fireEvent.click(button("Align center"));
    fireEvent.click(button("Thank you"));
    fireEvent.click(button("Add paragraph"));
    change("Paragraph", "Thanks for visiting");
    fireEvent.click(button("Welcome"));
    fireEvent.click(button("Add paragraph"));
    change("Paragraph", "Please take a minute");
    const before = screen.getByRole("group", { name: "Heading 1" });
    const after = screen.getByRole("group", { name: "Paragraph 2" });
    const dataTransfer = { setData: vi.fn() };
    fireEvent.dragStart(within(after).getByTitle("Drag to reorder"), { dataTransfer });
    fireEvent.dragOver(before, { dataTransfer });
    fireEvent.drop(before, { dataTransfer });
    expect(screen.getByRole("group", { name: "Paragraph 1" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Heading 2" })).toBeTruthy();
    expect(writes()).toHaveLength(0);
    acceptDesign();
    fireEvent.click(button("Save changes"));
    await screen.findByText("Survey saved.");
    expect(writes()[0].appearance.blocks).toMatchObject([
      { anchor: "welcome", kind: "paragraph", text: "Please take a minute" },
      { anchor: "done", kind: "paragraph", text: "Thanks for visiting" },
      { anchor: "welcome", kind: "heading", align: "center", text: "Our **service**" },
    ]);
  });

  it("closes through the discard prompt without writing visual changes", async () => {
    await open([first]);
    fireEvent.click(button("Visual design"));
    fireEvent.click(button("Jade"));
    fireEvent.click(button("Close"));
    fireEvent.click(button("Discard changes"));
    expect(writes()).toHaveLength(0);
    expect(screen.queryByRole("dialog", { name: draft.name })).toBeNull();
  });

  it("confirms a full design reset, allows undo and saves only the original questions and empty appearance", async () => {
    await open([first]);
    fireEvent.click(button("Visual design"));
    fireEvent.click(button("Jade"));
    api.mockResolvedValueOnce({ survey: { ...draft, version: 5 }, questions: [first], appearance: {
      accent: "#047857", progress: true, logo: { id: crypto.randomUUID(), alt: "Test" },
      blocks: [{ id: crypto.randomUUID(), anchor: first.id, kind: "heading", text: "Test block" }],
      questions: { [first.id]: { scale: "stars" } },
    } });
    fireEvent.click(button("Save changes"));
    await screen.findByText("Survey saved.");
    fireEvent.click(button("Reset visual design"));
    const confirm = screen.getByRole("dialog", { name: "Reset visual design" });
    fireEvent.click(within(confirm).getByRole("button", { name: "Reset visual design" }));
    expect(screen.queryByText("Test block")).toBeNull();
    fireEvent.click(button("Undo"));
    expect(screen.getByText("Test block")).toBeTruthy();
    fireEvent.click(button("Redo"));
    expect(writes()).toHaveLength(1);
    api.mockResolvedValueOnce({ survey: { ...draft, version: 6 }, questions: [first], appearance: {} });
    fireEvent.click(button("Save changes"));
    await screen.findByText("Survey saved.");
    expect(writes()[1]).toEqual({ url: path, version: 5, questions: [first], appearance: {} });
  });

  it("opens the prompt editor when adding a question from the visual pane", async () => {
    await open([first]);
    fireEvent.click(button("Visual design"));
    fireEvent.click(button("Welcome"));
    fireEvent.click(button("Add question"));
    expect(screen.getByLabelText<HTMLTextAreaElement>("Question text").value).toBe("");
  });

  it("can edit a blank heading when the API returns null for optional text and alignment", async () => {
    await open([first]);
    fireEvent.click(button("Visual design"));
    fireEvent.click(button("Welcome"));
    fireEvent.click(button("Add heading"));
    api.mockResolvedValueOnce({ survey: { ...draft, version: 5 }, questions: [first],
      appearance: { blocks: [{ id: crypto.randomUUID(), anchor: "welcome", kind: "heading", text: null, align: null }] } });
    fireEvent.click(button("Save changes"));
    await screen.findByText("Survey saved.");
    change("Heading", "Welcome back");
    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeTruthy();
  });

  it("prevents an incomplete image block from being saved or previewed", async () => {
    await open([first]);
    fireEvent.click(button("Visual design"));
    fireEvent.click(button("Welcome"));
    fireEvent.click(button("Add image"));
    expect(screen.getByRole("alert").textContent).toContain("Upload an image");
    expect(screen.getByRole("alert").textContent).toContain("Welcome");
    expect(button("Preview").matches(":disabled")).toBe(true);
    expect(button("Save changes").matches(":disabled")).toBe(true);
    fireEvent.click(button("Remove block"));
    expect(button("Preview").matches(":disabled")).toBe(false);
    expect(writes()).toEqual([]);
  });

  it("shows the before and after sizes then submits a lossless compressed upload", async () => {
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASwAAABkCAYAAAE=";
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 3000, height: 1000, close: vi.fn() }));
    const rgba = Uint8ClampedArray.from({length:480 * 160 * 4}, (_,i) => (i%4) === 3 ? (i%32 === 3 ? 0 : 255) : i%19);
    const context = { drawImage: vi.fn(), getImageData: () => ({ data: rgba }) };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(png);
    await open([first]);
    fireEvent.click(button("Visual design"));
    const file = new File(["synthetic"], "large-logo.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("Brand logo"), { target: { files: [file] } });
    const note = await screen.findByText(/Upload size/);
    expect(note.textContent).toContain("480 × 160 px");
    expect(note.textContent).toContain("→");
    change("Alternative text", "Example");
    api.mockImplementationOnce(async (_, __, init) => {
      const { appearance, questions } = JSON.parse(String(init?.body));
      return { survey: { ...draft, version: 5 }, appearance, questions, images: { [appearance.logo.id]: png } };
    });
    fireEvent.click(button("Save changes"));
    await screen.findByText("Survey saved.");
    const sent = writes()[0];
    const upload = sent.uploads[sent.appearance.logo.id];
    expect(upload.encoding).toEqual("zlib");
    expect(JSON.stringify(sent)).not.toContain("large-logo.png");
    console.log("Synthetic logo upload before and after",409600,upload.rgba.length);
  });
  it("uploads only image pixels on save, with no filename or re-upload on later edits", async () => {
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+Z4GLJwAAAABJRU5ErkJggg==";
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 1, height: 1, close: vi.fn() }));
    const context = { drawImage: vi.fn(), getImageData: () => ({ data: Uint8ClampedArray.of(255, 0, 0, 255) }) };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(png);
    await open([first]);
    fireEvent.click(button("Visual design"));
    const file = new File(["synthetic"], "private-name.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("Brand logo"), { target: { files: [file] } });
    await screen.findByLabelText("Alternative text");
    change("Alternative text", "Our logo");
    expect(writes()).toHaveLength(0);
    api.mockImplementationOnce(async (_, __, init) => {
      const { appearance, questions } = JSON.parse(String(init?.body));
      return { survey: { ...draft, version: 5 }, appearance, questions, images: { [appearance.logo.id]: png } };
    });
    fireEvent.click(button("Save changes"));
    await screen.findByText("Survey saved.");
    const sent = writes()[0];
    expect(sent.appearance.logo.alt).toBe("Our logo");
    expect(sent.uploads).toEqual({ [sent.appearance.logo.id]: { width: 1, height: 1, rgba: "/wAA/w==" } });
    expect(JSON.stringify(sent)).not.toContain("private-name");
    expect(JSON.stringify(sent)).not.toContain("data:image");
    fireEvent.click(button("Edit questions"));
    change("Question text", "New question");
    api.mockResolvedValueOnce({ survey: { ...draft, version: 6 }, questions: [first], appearance: sent.appearance });
    fireEvent.click(button("Save changes"));
    await screen.findByText("Survey saved.");
    expect(writes()[1].version).toBe(5);
    expect(writes()[1].uploads).toBeUndefined();
  });
});

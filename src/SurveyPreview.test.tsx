// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SurveyPreview } from "./SurveyPreview";
import type { Survey } from "./surveysApi";
import type { Question } from "./surveyDesign";

const survey: Survey = {
  id: "survey", name: "Service survey", status: "draft", description: "", defaultLanguage: "en",
  version: 1, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
};
const question = (id: string, type: Question["type"], overrides: Partial<Question> = {}): Question => ({
  id, type, prompt: id, required: true, rules: [], options: [], next: "next", ...overrides,
});
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const select = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("follows the actual branch path, rechecks required answers and clears stale steps when a choice changes", () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  const questions = [
    question("Recommend?", "nps", { rules: [{ op: "gte", value: "9", target: "Comment" }] }),
    question("Was it easy?", "yesNo"),
    question("Comment", "text"),
  ];
  render(<SurveyPreview survey={survey} questions={questions} onClose={vi.fn()} />);
  click("Next");
  expect(screen.getByRole("alert")).toBeTruthy();
  select("10");
  click("Next");
  expect(screen.queryByText("Was it easy?")).toBeNull();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Old answer" } });
  click("Back");
  expect((screen.getByRole("radio", { name: "10" }) as HTMLInputElement).checked).toBe(true);
  select("0");
  click("Next");
  select("Yes");
  click("Next");
  expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("");
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "   " } });
  click("Finish");
  expect(screen.getByRole("alert")).toBeTruthy();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "New answer" } });
  click("Finish");
  expect(screen.getByText("Thank you for your feedback!")).toBeTruthy();
  click("Back");
  expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("New answer");
  click("Start over");
  expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  expect(screen.queryByRole("radio", { checked: true })).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

it("uses option IDs and follows the fallback when skipping an answered optional question", () => {
  const options = [{ id: "a", label: "Mobile" }, { id: "b", label: "Branch" }];
  const questions = [
    question("Channels", "multiple", { options, required: false,
      rules: [{ op: "contains", value: "b", target: "end" }] }),
    question("Main channel", "single", { options }),
  ];
  render(<SurveyPreview survey={survey} questions={questions} onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Branch" }));
  click("Finish");
  click("Back");
  click("Skip");
  select("Mobile");
  click("Finish");
  expect(screen.getByText("Thank you for your feedback!")).toBeTruthy();
});

it("shows respondent controls in the draft language and provides both close actions", () => {
  const onClose = vi.fn();
  render(<SurveyPreview survey={{ ...survey, defaultLanguage: "hy" }}
    questions={[question("Գո՞հ եք", "yesNo")]} onClose={onClose} />);
  select("Այո");
  click("Ավարտել");
  expect(screen.getByText("Շնորհակալություն ձեր կարծիքի համար։")).toBeTruthy();
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
  expect(onClose).toHaveBeenCalledTimes(1);
  click("Close preview");
  expect(onClose).toHaveBeenCalledTimes(2);
});

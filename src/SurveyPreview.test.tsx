// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SurveyPreview } from "./SurveyPreview";
import { SurveyCanvas } from "./SurveyVisuals";
import type { SurveyAppearance } from "./surveyAppearance";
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

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

it("renders the theme, welcome, static question and completion on the canvas without interactive inputs", () => {
  const appearance: SurveyAppearance = {
    accent: "#2563eb", background: "#f4f7fc", corners: "round", font: "serif",
    logo: { id: "png", alt: "Bank logo" },
    blocks: [
      { id: "one", kind: "heading", anchor: "welcome", align: "center", text: "Welcome **back**" },
      { id: "two", kind: "section", anchor: "choice", text: "Visit" },
      { id: "three", kind: "paragraph", anchor: "done", text: "See you again" },
    ],
  };
  const canvas = (index: number) => <SurveyCanvas surveyName="Bank" language="en"
    questions={[question("choice", "yesNo")]} appearance={appearance} images={{ png }} index={index} />;
  const { container, rerender } = render(canvas(-1));
  expect(screen.getByRole("img", { name: "Bank logo" }).getAttribute("src")).toBe(png);
  expect(screen.getByText("back").tagName).toBe("STRONG");
  expect(screen.getByRole("heading", { name: "Welcome back" }).getAttribute("data-align")).toBe("center");
  const theme = container.querySelector<HTMLElement>(".sp-themed")!.style;
  expect(theme.getPropertyValue("--sp-accent")).toBe("#2563eb");
  expect(theme.getPropertyValue("--sp-background")).toBe("#f4f7fc");
  expect(theme.getPropertyValue("--font-sans")).toContain("Georgia");
  expect(screen.queryByText("Visit")).toBeNull();
  rerender(canvas(0));
  expect(screen.getByText("Visit")).toBeTruthy();
  expect(container.querySelector("fieldset[disabled][inert] input")).toBeTruthy();
  expect(screen.queryByRole("radio")).toBeNull();
  expect(screen.queryByText("See you again")).toBeNull();
  rerender(canvas(1));
  expect(screen.getByText("See you again")).toBeTruthy();
  expect(screen.queryByText("Visit")).toBeNull();
  expect(screen.queryByText("back")).toBeNull();
});

it("keeps numeric values and branching for both score skins, including zero", () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const { container } = render(<SurveyPreview survey={survey} questions={[
    question("rating", "nps", { rules: [{ op: "eq", value: "0", target: "ease" }] }),
    question("omitted", "text"), question("ease", "ces"),
  ]} onClose={vi.fn()} images={{ png }} appearance={{
    progress: true,
    questions: { rating: { scale: "stars" }, ease: { scale: "faces", image: { id: "png", alt: "Channel" } } },
    blocks: [
      { id: "intro", anchor: "welcome", kind: "list", text: "* Easy\n* __Fast__" },
      { id: "skip", anchor: "omitted", kind: "heading", text: "Unvisited" },
      { id: "done", anchor: "done", kind: "paragraph", text: "Much *appreciated*" },
    ],
  }} />);
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByText("Fast").tagName).toBe("U");
  expect(container.querySelectorAll('[data-skin="stars"] svg')).toHaveLength(11);
  expect(screen.getByRole("progressbar").getAttribute("value")).toBe("1");
  select("0");
  click("Next");
  expect(screen.queryByText("Fast")).toBeNull();
  expect(screen.queryByText("Unvisited")).toBeNull();
  expect(screen.getByAltText("Channel")).toBeTruthy();
  expect(container.querySelectorAll('[data-skin="faces"] svg')).toHaveLength(7);
  expect(screen.getByRole("progressbar").getAttribute("value")).toBe("2");
  expect(screen.queryByText("appreciated")).toBeNull();
  select("7");
  click("Finish");
  expect(screen.getByText("appreciated").tagName).toBe("EM");
  click("Start over");
  expect(screen.queryByText("appreciated")).toBeNull();
  expect(screen.getByText("Fast")).toBeTruthy();
  expect(fetch).not.toHaveBeenCalled();
});

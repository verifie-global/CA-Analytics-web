// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QaEvaluationPanel } from "./QaEvaluationPanel";
import type { QaQuestionResult } from "./types";
import { createSectionQaResult } from "./qaSectionScoring.testFixtures";

afterEach(cleanup);

const result = (
  id: string,
  title: string,
  score: number,
): QaQuestionResult => ({
  id,
  title,
  description: "",
  weight: 15,
  score,
  reason: "",
});

const renderSectionPanel = (qa = createSectionQaResult()) => {
  const onSaveManualCorrection = vi.fn(async () => undefined);
  const rendered = render(
    <QaEvaluationPanel
      qa={qa}
      isCompleted
      isRecalculating={false}
      onRecalculate={vi.fn()}
      initiallyExpanded
      canManageQaScore
      qaScoreMaximum={120}
      qaScoringMode="weighted_ratio"
      onSaveManualCorrection={onSaveManualCorrection}
      onApplicabilityChange={vi.fn(async () => undefined)}
    />,
  );
  return { ...rendered, onSaveManualCorrection };
};

const allExcluded = (status: string) => {
  const qa = createSectionQaResult();
  qa.status = status;
  qa.score = null;
  qa.earnedPoints = 0;
  qa.evaluation!.questionResults = qa.evaluation!.questionResults.map((question) => ({
    ...question, score: 0, isApplicable: false, reason: "The condition did not occur.",
  }));
  return qa;
};

const allExcludedMessage = "No QA questions applied to this call.";
const scoreCard = (label: string) => within(screen.getByText(label).closest("article")!);

describe("QaEvaluationPanel with no applicable questions", () => {
  it.each(["all_not_applicable", "incomplete"])("keeps automatic exclusions reviewable for status %s", (status) => {
    renderSectionPanel(allExcluded(status));
    expect(scoreCard("QA score").getByText("N/A")).toBeTruthy();
    expect(screen.queryByText("0 / 100")).toBeNull();
    expect(screen.getByText(allExcludedMessage)).toBeTruthy();
    expect(screen.queryByText("Sections with no applicable questions")).toBeNull();
    const question = within(screen.getByText("Question a1").closest("article")!);
    expect(question.getByText("The condition did not occur.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit QA" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mark as not applicable for QA" })).toBeTruthy();
  });

  it("switches between all N/A and an incomplete zero-point preview as answers change", () => {
    const view = renderSectionPanel(allExcluded("all_not_applicable"));
    fireEvent.click(screen.getByRole("button", { name: "Edit QA" }));
    expect(scoreCard("Preview QA score").getByText("N/A")).toBeTruthy();
    expect(screen.getByText(allExcludedMessage)).toBeTruthy();
    const answer = within(screen.getByText("Question a1").closest("article")!).getByLabelText("Result");

    fireEvent.change(answer, { target: { value: "0" } });
    expect(scoreCard("Preview QA score").getByText("0 / 100")).toBeTruthy();
    expect(screen.queryByText(allExcludedMessage)).toBeNull();
    expect(screen.getByText("A QA score requires at least one applicable question in every section.")).toBeTruthy();
    expect(screen.getByText("1 changed question")).toBeTruthy();

    fireEvent.change(answer, { target: { value: "not_applicable" } });
    expect(scoreCard("Preview QA score").getByText("N/A")).toBeTruthy();
    expect(screen.getByText(allExcludedMessage)).toBeTruthy();
    expect(screen.queryByText("0 / 100")).toBeNull();
    expect(screen.getByText("0 changed questions")).toBeTruthy();
    expect(view.onSaveManualCorrection).not.toHaveBeenCalled();
  });

  it.each(["empty", "unspecified"])("does not infer all N/A from %s applicability data", (kind) => {
    const qa = allExcluded("incomplete");
    if (kind === "empty") qa.evaluation!.questionResults = [];
    else delete qa.evaluation!.questionResults[0].isApplicable;
    renderSectionPanel(qa);
    expect(screen.queryByText(allExcludedMessage)).toBeNull();
    expect(scoreCard("QA score").getByText("0 / 100")).toBeTruthy();
  });

  it("preserves manual call exclusion and the restore action even when every answer is excluded", () => {
    const qa = allExcluded("not_applicable");
    qa.isApplicable = false;
    qa.notApplicableReason = "Internal call";
    renderSectionPanel(qa);
    expect(scoreCard("QA score").getByText("QA not applicable")).toBeTruthy();
    expect(screen.queryByText(allExcludedMessage)).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit QA" })).toBeNull();
    expect(screen.getByRole("button", { name: "Mark as applicable for QA" })).toBeTruthy();
  });
});

describe("QaEvaluationPanel section scoring edits", () => {
  it("shows partial points with the full denominator and names only sections without applicable questions", () => {
    const qa = createSectionQaResult();
    qa.status = "incomplete";
    qa.score = null;
    qa.earnedPoints = 29.1666666667;
    qa.evaluation!.questionResults = qa.evaluation!.questionResults.map((question) =>
      question.sectionId === "c" || question.sectionId === "d"
        ? { ...question, score: 0, isApplicable: false, reason: "The condition did not occur." }
        : question,
    );

    renderSectionPanel(qa);
    expect(screen.getByText("29.17 / 100")).toBeTruthy();
    expect(screen.queryByText("58.33 / 100")).toBeNull();
    expect(screen.getByText("Section c")).toBeTruthy();
    expect(screen.getByText("Section d")).toBeTruthy();
    expect(screen.queryByText("Section a")).toBeNull();
    expect(screen.queryByText("Section b")).toBeNull();
    expect(screen.queryByText("Not scored")).toBeNull();
    expect(screen.queryByText("Preview QA score")).toBeNull();
  });

  it("preserves the saved score and N/A answers when entering edit mode", () => {
    const view = renderSectionPanel();
    expect(view.getByText("79.17 / 100")).toBeTruthy();

    fireEvent.click(view.getByRole("button", { name: "Edit QA" }));

    expect(view.getByText("Preview QA score")).toBeTruthy();
    expect(view.getByText("79.17 / 100")).toBeTruthy();
    expect(view.getByText("0 changed questions")).toBeTruthy();
    expect(view.container.querySelectorAll(".qa-question-changed")).toHaveLength(0);
    const excludedQuestion = within(view.getByText("Question a4").closest("article")!);
    expect((excludedQuestion.getByLabelText("Result") as HTMLSelectElement).value).toBe("not_applicable");
    expect(view.onSaveManualCorrection).not.toHaveBeenCalled();
  });

  it("previews the changed section and submits only the edited applicable answer", async () => {
    const view = renderSectionPanel();
    fireEvent.click(view.getByRole("button", { name: "Edit QA" }));
    const questionCard = within(view.getByText("Question a3").closest("article")!);

    fireEvent.change(questionCard.getByLabelText("Result"), { target: { value: "1" } });

    expect(view.getByText("87.5 / 100")).toBeTruthy();
    expect(view.getByText("1 changed question")).toBeTruthy();
    fireEvent.change(view.getByLabelText("Overall correction reason"), {
      target: { value: "Confirmed the evidence." },
    });
    fireEvent.click(view.getByRole("button", { name: "Save QA corrections" }));

    await waitFor(() => expect(view.onSaveManualCorrection).toHaveBeenCalledWith(
      "Confirmed the evidence.",
      [{ id: "a3", score: 1, isApplicable: true, reason: "Reviewed against the transcript." }],
    ));
  });

  it("preserves N/A when only the explanation of an excluded question changes", async () => {
    const view = renderSectionPanel();
    fireEvent.click(view.getByRole("button", { name: "Edit QA" }));
    const questionCard = within(view.getByText("Question a4").closest("article")!);

    fireEvent.change(questionCard.getByLabelText("Explanation"), {
      target: { value: "No transfer was requested during this call." },
    });

    expect(view.getByText("79.17 / 100")).toBeTruthy();
    expect(view.getByText("1 changed question")).toBeTruthy();
    fireEvent.change(view.getByLabelText("Overall correction reason"), {
      target: { value: "Clarified why the criterion is excluded." },
    });
    fireEvent.click(view.getByRole("button", { name: "Save QA corrections" }));

    await waitFor(() => expect(view.onSaveManualCorrection).toHaveBeenCalledWith(
      "Clarified why the criterion is excluded.",
      [{ id: "a4", score: 0, isApplicable: false, reason: "No transfer was requested during this call." }],
    ));
  });

  it("tracks N/A to failed as a change even though both scores are zero", () => {
    const view = renderSectionPanel();
    fireEvent.click(view.getByRole("button", { name: "Edit QA" }));
    const questionCard = within(view.getByText("Question a4").closest("article")!);
    const resultSelect = questionCard.getByLabelText("Result");

    fireEvent.change(resultSelect, { target: { value: "0" } });

    expect(view.getByText("75 / 100")).toBeTruthy();
    expect(view.getByText("1 changed question")).toBeTruthy();
    expect(view.container.querySelectorAll(".qa-question-changed")).toHaveLength(1);

    fireEvent.change(resultSelect, { target: { value: "not_applicable" } });

    expect(view.getByText("79.17 / 100")).toBeTruthy();
    expect(view.getByText("0 changed questions")).toBeTruthy();
    expect(view.container.querySelectorAll(".qa-question-changed")).toHaveLength(0);
    expect(view.onSaveManualCorrection).not.toHaveBeenCalled();
  });

  it("shows an incomplete preview when a section becomes entirely N/A", () => {
    const view = renderSectionPanel();
    fireEvent.click(view.getByRole("button", { name: "Edit QA" }));
    const questionCard = within(view.getByText("Question c1").closest("article")!);

    fireEvent.change(questionCard.getByLabelText("Result"), { target: { value: "not_applicable" } });

    expect(view.getByText("54.17 / 100")).toBeTruthy();
    expect(view.getByText("A QA score requires at least one applicable question in every section.")).toBeTruthy();
    expect(view.queryByText("79.17 / 100")).toBeNull();
    expect(view.getByText("1 changed question")).toBeTruthy();
  });
});

describe("QaEvaluationPanel question ordering", () => {
  it("uses historical scoring defaults when a stored evaluation has no scoring metadata", () => {
    const view = render(
      <QaEvaluationPanel
        qa={{
          score: 50,
          earnedPoints: 15,
          possiblePoints: 30,
          evaluation: {
            strengths: [],
            improvements: [],
            questionResults: [result("passed", "Passed question", 1), result("failed", "Failed question", 0)],
          },
        }}
        isCompleted
        isRecalculating={false}
        onRecalculate={vi.fn()}
        initiallyExpanded
        canManageQaScore
        qaScoreMaximum={120}
        qaScoringMode="subtract_failed_weights"
        onSaveManualCorrection={vi.fn(async () => undefined)}
        onApplicabilityChange={vi.fn(async () => undefined)}
      />,
    );
    expect(view.getByText("50 / 100")).toBeTruthy();

    fireEvent.click(view.getByRole("button", { name: "Edit QA" }));

    expect(view.getByText("Preview QA score")).toBeTruthy();
    expect(view.getByText("50 / 100")).toBeTruthy();
    expect(view.getByText("0 changed questions")).toBeTruthy();
  });

  it("shows every failed question before passed questions and preserves order within each group", () => {
    const { container } = render(
      <QaEvaluationPanel
        qa={{
          score: 90,
          evaluation: {
            strengths: [],
            improvements: [],
            questionResults: [
              result("pass-one", "Pass one", 1),
              result("fail-one", "Fail one", 0),
              result("pass-two", "Pass two", 1),
              result("fail-two", "Fail two", 0),
            ],
          },
        }}
        isCompleted
        isRecalculating={false}
        onRecalculate={vi.fn()}
        initiallyExpanded
        canManageQaScore={false}
        qaScoreMaximum={120}
        qaScoringMode="subtract_failed_weights"
        onSaveManualCorrection={vi.fn(async () => undefined)}
        onApplicabilityChange={vi.fn(async () => undefined)}
      />,
    );

    const titles = Array.from(
      container.querySelectorAll(
        ".qa-question-result-head > div:first-child > strong",
      ),
      (element) => element.textContent,
    );

    expect(titles).toEqual([
      "Fail one",
      "Fail two",
      "Pass one",
      "Pass two",
    ]);
  });
});

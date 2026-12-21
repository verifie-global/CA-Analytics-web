// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { QaScoreBadge } from "./QaScoreBadge";

afterEach(cleanup);

describe("QaScoreBadge", () => {
  it.each([true, false])("shows N/A for all excluded questions, preserving manual exclusions (compact=%s)", (compact) => {
    const view = render(
      <QaScoreBadge compact={compact} status="all_not_applicable" isApplicable
        score={null} earnedPoints={0} possiblePoints={100} />,
    );
    expect(screen.getByText("N/A")).toBeTruthy();
    expect(screen.queryByText("0 / 100")).toBeNull();

    view.rerender(
      <QaScoreBadge compact={compact} status="not_applicable" isApplicable={false}
        notApplicableReason="Internal call" />,
    );
    expect(screen.getByText(compact ? "Not applicable" : "QA not applicable")).toBeTruthy();
    expect(screen.queryByText("N/A")).toBeNull();
  });

  it.each([true, false])("shows partial earned points over the full possible weight (compact=%s)", (compact) => {
    const props = { compact, score: null, status: "incomplete", maximumScore: 120, possiblePoints: 100 };
    const view = render(<QaScoreBadge {...props} earnedPoints={45} />);
    const partial = screen.getByText("45 / 100");
    expect(partial.closest("[title]")?.getAttribute("title")).toMatch(/partial/i);
    expect(screen.queryByText(/\/ 120/)).toBeNull();

    view.rerender(<QaScoreBadge {...props} earnedPoints={0} />);
    expect(screen.getByText("0 / 100")).toBeTruthy();

    view.rerender(<QaScoreBadge {...props} earnedPoints={null} possiblePoints={null} />);
    expect(screen.getByText("Incomplete")).toBeTruthy();
  });

  it.each([true, false])("distinguishes incomplete, unscored and zero results (compact=%s)", (compact) => {
    const view = render(<QaScoreBadge compact={compact} score={null} status="incomplete" />);
    expect(screen.getByText("Incomplete")).toBeTruthy();
    expect(screen.queryByText("Not scored")).toBeNull();

    view.rerender(<QaScoreBadge compact={compact} score={null} earnedPoints={45} possiblePoints={100} />);
    expect(screen.getByText("Not scored")).toBeTruthy();
    expect(screen.queryByText("45 / 100")).toBeNull();

    view.rerender(<QaScoreBadge compact={compact} score={0} status="scored" />);
    expect(screen.getByText("0 / 100")).toBeTruthy();
  });

  it("shows the configured maximum instead of QA possible points", () => {
    render(<QaScoreBadge score={105} maximumScore={120} />);

    expect(screen.getByText("105 / 120")).toBeTruthy();
    expect(screen.queryByText(/1350/)).toBeNull();
  });

  it("renders negative scores without clamping", () => {
    render(<QaScoreBadge score={-30} maximumScore={120} />);

    expect(screen.getByText("-30 / 120")).toBeTruthy();
  });
});

import { describe, expect, it } from "vitest";
import {
  importProfile, newId, payload, preview, sum, template, toDraft, validate, validateGuidance, validWeight,
} from "./qaWizardProfile";

const current = { companyId: 2, minScorableCallDurationSeconds: 7, isEnabled: true };

describe("QA wizard draft", () => {
  it("starts with a valid scorecard and preserves the selected company's threshold", () => {
    const draft = toDraft(template("Support"), current);
    expect(draft.definition.businessContext).toContain("Support");
    expect(draft.minScorableCallDurationSeconds).toBe(7);
    expect(draft.definition.sections).toHaveLength(4);
    expect(draft.definition.questions).toHaveLength(8);
    expect(sum(draft.definition.sections)).toBe(100);
    expect(sum(draft.definition.questions)).toBe(100);
    expect(newId([{ id: "check_2" }], "check")).toBe("check_3");
  });

  it("imports a profile and scoring settings in either order without transferring account or activation fields", () => {
    const profile = {
      ...template("Demo"), profileName: " Սպասարկում ", companyId: 42, isEnabled: true,
      minScorableCallDurationSeconds: 30, updatedAt: "old", expectedUpdatedAt: "older", accessToken: "ignored",
    };
    const settings = { qaScoreMaximum: 80, qaScoringMode: "section_weighted_ratio", repeatContactAutoPassEnabled: true };
    for (const files of [[profile, settings], [settings, profile]]) {
      const draft = importProfile(files, current);
      const output = payload(draft, false);
      expect(output).toMatchObject({
        profileName: "Սպասարկում", qaScoreMaximum: 80, isEnabled: false, minScorableCallDurationSeconds: 7,
        repeatContactAutoPassEnabled: true, definition: { repeatContactAutoPassEnabled: true },
      });
      for (const key of ["companyId", "updatedAt", "expectedUpdatedAt", "accessToken"]) {
        expect(output).not.toHaveProperty(key);
      }
      expect(payload(draft, true).isEnabled).toBe(true);
    }
  });

  it("does not mutate the selected company's snapshot when drafting edits", () => {
    const snapshot = template("Support");
    const draft = toDraft(snapshot, snapshot);
    draft.definition.sections[0].title = "New section";
    draft.definition.questions[0].title = "New question";
    draft.definition.businessPriorities[0] = "New priority";
    expect(snapshot).toEqual(template("Support"));
  });

  it("infers section scoring, checks IDs and validates questions separately from guidance", () => {
    const draft = importProfile([{ ...template("Demo"), qaScoringMode: undefined }], current);
    expect(draft.qaScoringMode).toBe("section_weighted_ratio");
    expect(draft.definition.questions[0].id).toBe("introduction");
    draft.definition.questions[0].weight = 0;
    expect(() => validateGuidance(draft)).not.toThrow();
    expect(() => validate(draft)).toThrow(/weight/);
    draft.definition.questions[0].weight = 1;
    draft.definition.questions[1].id = "introduction";
    expect(() => validate(draft)).toThrow(/repeated/);
    expect(validWeight(9999.99)).toBe(true);
    expect(validWeight(0.001)).toBe(false);
  });

  it("rejects ambiguous files and malformed JSON content", () => {
    const draft = template("Demo");
    expect(() => importProfile([draft, draft], current)).toThrow(/one profile/);
    expect(() => importProfile([draft, null], current)).toThrow(/one profile/);
    expect(() => importProfile([{}], current)).toThrow(/one profile/);
    expect(() => importProfile([{ ...draft, definition: { questions: [null] } }], current)).toThrow(/JSON object/);
    expect(() => importProfile([{ ...draft, qaScoringMode: ["weighted_ratio"] }], current)).toThrow(/scoring method/);
    expect(() => importProfile([{ ...draft, profileName: "bad\0value" }], current)).toThrow(/profile name/);
    expect(() => importProfile([{ ...draft, definition: { ...draft.definition, businessPriorities: [42] } }], current))
      .toThrow(/priorities/);
  });

  it("blocks unassigned checks and sections without enabled questions", () => {
    const draft = template("Support");
    const [first, second] = draft.definition.questions;
    first.sectionId = "unknown";
    expect(() => payload(draft, true)).toThrow(/section/);
    first.sectionId = "opening";
    first.isEnabled = second.isEnabled = false;
    expect(() => validate(draft)).toThrow(/Enable at least one check/);
  });
});

describe("QA score preview", () => {
  it("redistributes exclusions within a section and flags sections with no applicable questions", () => {
    const draft = template("Support");
    const outcomes = new Map<string, string>();
    expect(preview(draft, outcomes)).toBe(100);
    outcomes.set("introduction", "fail");
    expect(preview(draft, outcomes)).toBe(92.5);
    outcomes.set("respect", "na");
    expect(preview(draft, outcomes)).toBe(85);
    outcomes.set("introduction", "na");
    expect(preview(draft, outcomes)).toBeNull();
  });

  it("supports legacy flat scoring modes and ignores disabled checks", () => {
    const draft = toDraft({
      profileName: "Support", qaScoreMaximum: 60,
      definition: {
        questions: [
          { id: "a", title: "A", weight: 40 },
          { id: "b", title: "B", weight: 60 },
          { id: "c", title: "C", weight: 20, isEnabled: false },
        ],
      },
    }, current);
    const outcomes = new Map([["a", "fail"], ["c", "fail"]]);
    expect(draft.qaScoringMode).toBe("weighted_ratio");
    expect(preview(draft, outcomes)).toBe(36);
    draft.qaScoringMode = "subtract_failed_weights";
    expect(preview(draft, outcomes)).toBe(20);
  });
});

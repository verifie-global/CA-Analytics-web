// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QaProfilePage } from "./QaProfilePage";
import type { QaProfile, QaScoringSettings } from "./types";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const profile: QaProfile = {
  companyId: 1,
  isConfigured: true,
  isEnabled: true,
  profileName: "Calls for AI",
  qaScoreMaximum: 120,
  qaScoringMode: "subtract_failed_weights",
  definition: {
    businessContext: "",
    mainGoalOfCallEvaluation: "",
    businessPriorities: [],
    targetBusinessOutcome: "",
    sentimentRules: "",
    satisfactionRules: "",
    friendlinessRules: "",
    resolutionRules: "",
    urgencyRules: "",
    departmentRules: "",
    complianceRules: "",
    additionalInstructions: "",
    questions: [
      {
        id: "greeting",
        title: "Greeting",
        description: "",
        weight: 15,
        isEnabled: true,
      },
    ],
  },
};

const scoringSettings: QaScoringSettings = {
  companyId: 1,
  isConfigured: true,
  isEnabled: true,
  qaScoreMaximum: 120,
  qaScoringMode: "subtract_failed_weights",
  minScorableCallDurationSeconds: null,
  repeatContactAutoPassEnabled: false,
};

const renderPage = (
  onSaveQaScoringSettings = vi.fn(async () => undefined),
  props: Partial<ComponentProps<typeof QaProfilePage>> = {},
) => {
  render(
    <QaProfilePage
      profile={profile}
      qaScoringSettings={scoringSettings}
      loading={false}
      saving={false}
      qaScoringSettingsLoading={false}
      qaScoringSettingsSaving={false}
      errorMessage=""
      successMessage=""
      qaScoringSettingsErrorMessage=""
      qaScoringSettingsSuccessMessage=""
      onSave={vi.fn(async () => undefined)}
      onSaveQaScoringSettings={onSaveQaScoringSettings}
      {...props}
    />,
  );

  return onSaveQaScoringSettings;
};

describe("QaProfilePage scoring settings", () => {
  it("opens the configured wizard without passing a token and refreshes once on return", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const onReload = vi.fn();
    renderPage(undefined, { wizardBaseUrl: "https://api.example.test/tenant/?q=private#secret", onReload });
    await userEvent.click(screen.getByRole("button", { name: "Setup wizard" }));
    expect(open).toHaveBeenCalledWith(
      "https://api.example.test/tenant/qa-profile-wizard/index.html", "_blank", "noopener,noreferrer",
    );
    fireEvent.focus(window);
    fireEvent.focus(window);
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it("hides the wizard when the admin URL is absent or unsafe", () => {
    for (const wizardBaseUrl of [undefined, "javascript:alert(1)", "https://user:pass@example.test"]) {
      renderPage(undefined, { wizardBaseUrl });
      expect(screen.queryByRole("button", { name: "Setup wizard" })).toBeNull();
      cleanup();
    }
  });

  it("keeps unsaved legacy edits in the editor", async () => {
    renderPage(undefined, { wizardBaseUrl: "https://api.example.test" });
    expect(screen.queryByLabelText("QA section")).toBeNull();
    await userEvent.type(screen.getByLabelText("Profile name"), " draft");
    expect((screen.getByRole("button", { name: "Setup wizard" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("preserves section links and prevents an empty section on save", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(async (_profile: QaProfile) => undefined);
    const sections = [
      { id: "intro", title: "Opening", weight: 30 },
      { id: "action", title: "Follow-up", weight: 70 },
    ];
    const questions = sections.map(({ id }) => ({
      ...profile.definition.questions[0], id, sectionId: id,
    }));
    renderPage(undefined, {
      onSave,
      profile: { ...profile, qaScoringMode: "section_weighted_ratio", definition: { ...profile.definition, sections, questions } },
      qaScoringSettings: { ...scoringSettings, qaScoringMode: "section_weighted_ratio" },
    });
    await user.selectOptions(screen.getAllByLabelText("QA section")[0], "action");
    const save = screen.getByRole("button", { name: "Save QA profile" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "Add question" }));
    await user.type(screen.getAllByLabelText(/^Title/)[2], "Greeting");
    expect(save.disabled).toBe(false);
    await user.click(save);
    const saved = onSave.mock.calls[0][0].definition;
    expect(saved.sections).toEqual(sections);
    expect(saved.questions.map((q) => q.sectionId)).toEqual(["action", "action", "intro"]);
  });

  it("shows subtraction mode and preserves returned question weights", () => {
    renderPage();

    expect(
      (screen.getByLabelText("Scoring method") as HTMLSelectElement).value,
    ).toBe("subtract_failed_weights");
    expect(
      screen.getByText(
        "Question weights are failure penalties and are subtracted from the maximum score.",
      ),
    ).toBeTruthy();
    expect((screen.getByLabelText("Weight") as HTMLInputElement).value).toBe(
      "15",
    );
  });

  it("saves the selected method together with all other current settings", async () => {
    const user = userEvent.setup();
    const onSave = renderPage();

    await user.selectOptions(
      screen.getByLabelText("Scoring method"),
      "weighted_ratio",
    );
    await user.click(
      screen.getByRole("button", { name: "Save QA scoring settings" }),
    );

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        qaScoreMaximum: 120,
        qaScoringMode: "weighted_ratio",
        minScorableCallDurationSeconds: null,
        repeatContactAutoPassEnabled: false,
      }),
    );
  });

  it("rejects a maximum above 9999.99", async () => {
    const user = userEvent.setup();
    renderPage();

    const maximumInput = screen.getByLabelText("Maximum QA score");
    await user.clear(maximumInput);
    await user.type(maximumInput, "10000");

    expect(
      screen.getByText("Maximum QA score cannot exceed 9999.99."),
    ).toBeTruthy();
    expect(
      (
        screen.getByRole("button", {
          name: "Save QA scoring settings",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });
});

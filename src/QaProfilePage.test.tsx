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
  vi.unstubAllGlobals();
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
  const wizardSettings = {
    baseUrl: "https://api.example.test", companyId: "1", userId: 5, userRole: "admin",
    apiToken: "", accessToken: "current-session",
  };

  function mockWizard(configured = false, conflict = false) {
    const send = vi.fn(async (url: string, init: RequestInit) => {
      const id = Number(url.match(/companies\/(\d+)/)?.[1]);
      const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
      if (url.endsWith("/companies")) return json([{ id: 1, name: "Home" }, { id: 9, name: "Target" }]);
      if (url.endsWith("/generator")) return json({ available: true, provider: "Test", model: "QA" });
      if (url.endsWith("/generate")) return json({ ...profile, profileName: "Generated" });
      if (init.method === "PUT" && conflict) return json({ message: "Newer version" }, 409);
      return json({ ...profile, companyId: id, profileName: "Company " + id, isConfigured: configured,
        repeatContactAutoPassEnabled: false, minScorableCallDurationSeconds: id * 10,
        updatedAt: configured ? "2026-10-10T09:10:11.123456Z" : null });
    });
    vi.stubGlobal("fetch", send);
    return send;
  }

  async function openTarget(id = 9) {
    await userEvent.click(screen.getByRole("button", { name: "Setup wizard" }));
    await userEvent.selectOptions(await screen.findByRole("combobox", { name: "Company" }), String(id));
    return screen.findByRole("combobox", { name: "Starting point" });
  }

  async function advanceToReview() {
    for (let i = 0; i < 3; i++) await userEvent.click(screen.getByRole("button", { name: "Next" }));
  }

  it("explains the same repeat-call rules in settings and in the wizard", async () => {
    mockWizard();
    renderPage(undefined, { wizardSettings });
    const help = screen.getByText(/same customer phone number at this company in the previous 30 days/).textContent!;
    expect(help).toContain("transcript");
    expect(help).toContain("General checks are still evaluated.");
    await userEvent.selectOptions(await openTarget(), "template");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText(help)).toBeTruthy();
  });

  it("creates a target profile inline with the current session and leaves the home profile untouched", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const send = mockWizard();
    const onReload = vi.fn();
    renderPage(undefined, { wizardSettings, onReload });
    await userEvent.selectOptions(await openTarget(), "template");
    await advanceToReview();
    expect(send.mock.calls.some(([, init]) => init.method === "PUT")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Save profile" }));
    await screen.findByText(/QA profile saved.*Target/);
    expect(onReload).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(send.mock.calls[0][0]).toMatch(/\/1\/qa-profile\/wizard\/companies$/);
    for (const [url, init] of send.mock.calls) {
      expect(url).not.toMatch(/login|current-session/);
      expect(new Headers(init.headers).get("Authorization")).toBe("Bearer current-session");
    }
    const writes = send.mock.calls.filter(([, init]) => init.method === "PUT");
    expect(writes).toHaveLength(1);
    expect(writes[0][0]).toMatch(/\/9\/qa-profile\/wizard$/);
    const body = JSON.parse(String(writes[0][1].body));
    expect(body).toMatchObject({ profileName: "Target QA", minScorableCallDurationSeconds: 90,
      isEnabled: false, expectedUpdatedAt: null });
    expect(body).not.toHaveProperty("companyId");
    expect(wizardSettings.companyId).toBe("1");
  });

  it("requires confirmation to replace a profile and prevents overwriting concurrent work", async () => {
    const send = mockWizard(true, true);
    renderPage(undefined, { wizardSettings });
    await userEvent.selectOptions(await openTarget(), "edit");
    await advanceToReview();
    const save = screen.getByRole("button", { name: "Save profile" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await userEvent.click(screen.getByRole("checkbox", { name: /Replace.*Target/ }));
    await userEvent.click(save);
    await screen.findByText("Newer version");
    expect(save.disabled).toBe(true);
    const write = send.mock.calls.find(([, init]) => init.method === "PUT");
    expect(JSON.parse(String(write?.[1].body)).expectedUpdatedAt).toBe("2026-10-10T09:10:11.123456Z");
  });

  it("clears scripts on switching companies only after confirmation", async () => {
    mockWizard();
    renderPage(undefined, { wizardSettings });
    await openTarget();
    const script = await screen.findByLabelText("Script 1");
    fireEvent.change(script, { target: { value: "Private example" } });
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    const company = screen.getByRole("combobox", { name: "Company" });
    await userEvent.selectOptions(company, "1");
    expect(screen.getByDisplayValue("Private example")).toBeTruthy();
    await userEvent.selectOptions(company, "1");
    await screen.findByLabelText("Script 1");
    expect(screen.queryByDisplayValue("Private example")).toBeNull();
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it("generates from scripts only on request and reloads after saving the home profile", async () => {
    const send = mockWizard();
    const onReload = vi.fn();
    renderPage(undefined, { wizardSettings, onReload });
    await openTarget(1);
    fireEvent.change(await screen.findByLabelText("Script 1"), { target: { value: "Hello" } });
    await userEvent.click(screen.getByRole("button", { name: "Generate draft" }));
    await screen.findByDisplayValue("Generated");
    const generate = send.mock.calls.find(([url]) => url.endsWith("/generate"));
    expect(JSON.parse(String(generate?.[1].body))).toMatchObject({ scripts: ["Hello"],
      language: "hy", expectedProvider: "Test", expectedModel: "QA" });
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    await advanceToReview();
    expect(send.mock.calls.filter(([url]) => url.endsWith("/generate"))).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Save profile" }));
    await waitFor(() => expect(onReload).toHaveBeenCalledTimes(1));
  });

  it("hides the wizard without an active user session", () => {
    for (const session of [undefined, { ...wizardSettings, accessToken: "" }, { ...wizardSettings, apiToken: "api" }]) {
      renderPage(undefined, { wizardSettings: session });
      expect(screen.queryByRole("button", { name: "Setup wizard" })).toBeNull();
      cleanup();
    }
  });

  it("keeps unsaved legacy edits in the editor", async () => {
    renderPage(undefined, { wizardSettings });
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

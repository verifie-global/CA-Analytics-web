import { useEffect, useMemo, useState } from "react";
import { REPEAT_CALL_HELP, useI18n } from "./i18n";
import { QaQuestionEditor } from "./QaQuestionEditor";
import { QaProfileWizard } from "./QaProfileWizard";
import { QaKnowledgePanel, QaProfileHeader } from "./QaKnowledgePanel";
import { QaConcernsPanel } from "./QaConcernsPanel";
import { permits } from "./permissions";
import {
  DEFAULT_QA_SCORE_MAXIMUM,
  DEFAULT_QA_SCORING_MODE,
} from "./qaDisplay";
import type {
  AppSettings,
  QaProfile,
  QaQuestionDefinition,
  QaScoringMode,
  QaScoringSettings,
  QaScoringSettingsUpdate,
} from "./types";

type QaProfilePageProps = {
  canEdit?: boolean;
  canEditScoring?: boolean;
  showEditor?: boolean;
  showScoring?: boolean;
  knowledgeOnly?: boolean;
  knowledgeSettings?: AppSettings;
  concernSettings?: AppSettings;
  wizardSettings?: AppSettings;
  onReload?: () => void;
  profile: QaProfile | null;
  qaScoringSettings: QaScoringSettings | null;
  loading: boolean;
  saving: boolean;
  qaScoringSettingsLoading: boolean;
  qaScoringSettingsSaving: boolean;
  errorMessage: string;
  successMessage: string;
  qaScoringSettingsErrorMessage: string;
  qaScoringSettingsSuccessMessage: string;
  onSave: (profile: QaProfile) => Promise<void>;
  onSaveQaScoringSettings: (update: QaScoringSettingsUpdate) => Promise<void>;
};

const createQuestionId = () =>
  `question_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

const createEmptyQuestion = (sectionId?: string): QaQuestionDefinition => ({
  id: createQuestionId(),
  sectionId,
  title: "",
  description: "",
  weight: 10,
  isEnabled: true,
});

const splitPriorities = (value: string) =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

type QaTextareaFieldKey =
  | "businessContext"
  | "mainGoalOfCallEvaluation"
  | "targetBusinessOutcome"
  | "sentimentRules"
  | "satisfactionRules"
  | "friendlinessRules"
  | "resolutionRules"
  | "urgencyRules"
  | "departmentRules"
  | "complianceRules"
  | "additionalInstructions";

const qaDefinitionFields: Array<{ key: QaTextareaFieldKey; label: string }> = [
  { key: "businessContext", label: "Business context" },
  { key: "mainGoalOfCallEvaluation", label: "Main goal of call evaluation" },
  { key: "targetBusinessOutcome", label: "Target business outcome" },
  { key: "sentimentRules", label: "Sentiment rules" },
  { key: "satisfactionRules", label: "Satisfaction rules" },
  { key: "friendlinessRules", label: "Friendliness rules" },
  { key: "resolutionRules", label: "Resolution rules" },
  { key: "urgencyRules", label: "Urgency rules" },
  { key: "departmentRules", label: "Department rules" },
  { key: "complianceRules", label: "Compliance rules" },
  { key: "additionalInstructions", label: "Additional instructions" },
];

export function QaProfilePage({
  canEdit = true,
  canEditScoring = canEdit,
  showEditor = true,
  showScoring = true,
  knowledgeOnly = false,
  knowledgeSettings,
  concernSettings,
  wizardSettings,
  onReload,
  profile,
  qaScoringSettings,
  loading,
  saving,
  qaScoringSettingsLoading,
  qaScoringSettingsSaving,
  errorMessage,
  successMessage,
  qaScoringSettingsErrorMessage,
  qaScoringSettingsSuccessMessage,
  onSave,
  onSaveQaScoringSettings,
}: QaProfilePageProps) {
  const { t } = useI18n();
  const [wizardSession, setWizardSession] = useState<AppSettings | null>(null);
  const [tab, setTab] = useState<"scoring" | "knowledge" | "concerns">(
    () => window.location.hash === "#knowledge-checks" ? "knowledge" : "scoring",
  );
  useEffect(() => {
    const openFromHash = () => {
      if (!wizardSession && tab !== "concerns" && window.location.hash === "#knowledge-checks") setTab("knowledge");
    };
    window.addEventListener("hashchange", openFromHash);
    return () => window.removeEventListener("hashchange", openFromHash);
  }, [wizardSession, tab]);
  const hasKnowledgeAccess = knowledgeSettings?.accessToken && !knowledgeSettings.apiToken &&
    knowledgeSettings.userId != null && Number.isSafeInteger(Number(knowledgeSettings.companyId)) &&
    Number(knowledgeSettings.companyId) > 0;
  const canOpenWizard = wizardSettings?.accessToken && !wizardSettings.apiToken && wizardSettings.userId != null;
  const canOpenConcerns = !knowledgeOnly && showEditor && concernSettings && !concernSettings.apiToken &&
    concernSettings.userId != null && Number.isSafeInteger(Number(concernSettings.companyId)) &&
    Number(concernSettings.companyId) > 0 && permits(concernSettings, "qaProfile.editor");
  const [draftProfile, setDraftProfile] = useState<QaProfile | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [qaScoreMaximumDraft, setQaScoreMaximumDraft] = useState(
    String(DEFAULT_QA_SCORE_MAXIMUM),
  );
  const [qaScoringModeDraft, setQaScoringModeDraft] =
    useState<QaScoringMode>(DEFAULT_QA_SCORING_MODE);
  const [durationDraft, setDurationDraft] = useState("");
  const [scoringSettingsDirty, setScoringSettingsDirty] = useState(false);
  const hasEdits = isDirty || scoringSettingsDirty;
  const busy = loading || saving || qaScoringSettingsLoading || qaScoringSettingsSaving;

  const [repeatContactAutoPassEnabledDraft, setRepeatContactAutoPassEnabledDraft] =
    useState(false);

  useEffect(() => {
    setDraftProfile(profile);
    setIsDirty(false);
  }, [profile]);

  useEffect(() => {
    setQaScoreMaximumDraft(
      String(
        qaScoringSettings?.qaScoreMaximum ??
          profile?.qaScoreMaximum ??
          DEFAULT_QA_SCORE_MAXIMUM,
      ),
    );
    setQaScoringModeDraft(
      qaScoringSettings?.qaScoringMode ??
        profile?.qaScoringMode ??
        DEFAULT_QA_SCORING_MODE,
    );
    const duration = qaScoringSettings?.minScorableCallDurationSeconds;
    setDurationDraft(duration == null ? "" : String(duration));
    setRepeatContactAutoPassEnabledDraft(
      qaScoringSettings?.repeatContactAutoPassEnabled ?? false,
    );
    setScoringSettingsDirty(false);
  }, [profile?.qaScoreMaximum, profile?.qaScoringMode, qaScoringSettings]);

  const questionErrors = useMemo(() => {
    return (draftProfile?.definition.questions ?? []).map((question) => ({
      title: question.title.trim() ? "" : "Title is required.",
      weight: question.weight > 0 ? "" : "Weight must be greater than 0.",
    }));
  }, [draftProfile]);

  const sections = draftProfile?.definition.sections ?? [];
  const enabled = draftProfile?.definition.questions.filter((q) => q.isEnabled) ?? [];
  const invalidSections = sections.some((s) => !enabled.some((q) => q.sectionId === s.id)) ||
    (sections.length > 0 && enabled.some((q) => !sections.some((s) => s.id === q.sectionId)));
  const hasValidationErrors = invalidSections || questionErrors.some((item) => item.title || item.weight);
  const parsedQaScoreMaximum = Number(qaScoreMaximumDraft);
  const qaScoreMaximumValidationError =
    qaScoreMaximumDraft.trim() === "" ||
    !Number.isFinite(parsedQaScoreMaximum) ||
    parsedQaScoreMaximum <= 0
      ? "Maximum QA score must be greater than 0."
      : parsedQaScoreMaximum > 9999.99
        ? "Maximum QA score cannot exceed 9999.99."
        : "";
  const trimmedDurationDraft = durationDraft.trim();
  const parsedDuration =
    trimmedDurationDraft === "" ? null : Number(trimmedDurationDraft);
  const durationValidationError =
    parsedDuration != null && (!Number.isFinite(parsedDuration) || parsedDuration < 0)
      ? "Enter a non-negative number of seconds."
      : "";

  const handleSave = async () => {
    if (!draftProfile || hasValidationErrors) {
      return;
    }

    await onSave(draftProfile);
    setIsDirty(false);
  };

  const handleSaveQaScoringSettings = async () => {
    if (qaScoreMaximumValidationError || durationValidationError) {
      return;
    }

    await onSaveQaScoringSettings({
      qaScoreMaximum: parsedQaScoreMaximum,
      qaScoringMode: qaScoringModeDraft,
      minScorableCallDurationSeconds: parsedDuration,
      repeatContactAutoPassEnabled: repeatContactAutoPassEnabledDraft,
    });
    setScoringSettingsDirty(false);
  };

  if (canOpenWizard && wizardSession && wizardSession.accessToken === wizardSettings.accessToken &&
    wizardSession.companyId === wizardSettings.companyId && wizardSession.baseUrl === wizardSettings.baseUrl &&
    wizardSession.userId === wizardSettings.userId) {
    return (
      <QaProfileWizard
        settings={wizardSession}
        onClose={() => setWizardSession(null)}
        onHomeSaved={onReload}
      />
    );
  }

  const switchTo = (next: "scoring" | "concerns") => {
    if (window.location.hash === "#knowledge-checks")
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    setTab(next);
  };
  const openKnowledge = hasKnowledgeAccess ? () => setTab("knowledge") : undefined;
  const openConcerns = canOpenConcerns ? () => switchTo("concerns") : undefined;

  if (tab === "concerns" && canOpenConcerns && concernSettings) {
    return (
      <QaConcernsPanel
        key={JSON.stringify([concernSettings.companyId, concernSettings.userId, concernSettings.baseUrl, concernSettings.accessToken])}
        settings={concernSettings}
        canEdit={canEdit && permits(concernSettings, "qaProfile.editor", "write")}
        canReport={permits(concernSettings, "calls")}
        onScoring={() => switchTo("scoring")}
        onKnowledge={openKnowledge}
      />
    );
  }

  if ((knowledgeOnly || tab === "knowledge") && hasKnowledgeAccess && knowledgeSettings) {
    return (
      <QaKnowledgePanel
        key={JSON.stringify([knowledgeSettings.companyId, knowledgeSettings.userId, knowledgeSettings.baseUrl, knowledgeSettings.accessToken])}
        settings={knowledgeSettings}
        onClose={knowledgeOnly ? undefined : () => switchTo("scoring")}
        onConcerns={openConcerns}
      />
    );
  }

  const profileHeader = (
    <QaProfileHeader onKnowledge={openKnowledge} onConcerns={openConcerns}>
      {canOpenWizard && (
        <button type="button" disabled={hasEdits || busy} onClick={() => setWizardSession(wizardSettings)}>
          {t("Setup wizard")}
        </button>
      )}
    </QaProfileHeader>
  );

  if (showEditor && loading && !draftProfile) {
    return (
      <section className="panel qa-settings-panel">
        {profileHeader}
        <div className="empty-state">
          <h3>Loading QA profile</h3>
          <p>Fetching your company QA tuning profile.</p>
        </div>
      </section>
    );
  }

  if (showEditor && !draftProfile) {
    return (
      <section className="panel qa-settings-panel">
        {profileHeader}
        <div className="empty-state">
          <h3>QA profile not available</h3>
          <p>We could not load the current QA profile.</p>
        </div>
      </section>
    );
  }

  return (
    <section className="panel qa-settings-panel">
      {profileHeader}
      {canOpenWizard && hasEdits && (
        <p className="qa-settings-status">{t("Save or reset changes before opening the wizard.")}</p>
      )}

      {showScoring && <fieldset disabled={!canEditScoring} style={{border: 0, margin: 0, padding: 0, minWidth: 0}}>
      <div className="qa-scoring-settings-block">
        <div className="editor-group-head">
          <div>
            <h3>QA scoring</h3>
          </div>
        </div>

        <div className="qa-settings-grid qa-scoring-settings-grid">
          <label className="full-width">
            <span className="qa-field-label">Maximum QA score</span>
            <input
              type="number"
              min="0.01"
              max="9999.99"
              step="0.01"
              value={qaScoreMaximumDraft}
              aria-label="Maximum QA score"
              onChange={(event) => {
                setQaScoreMaximumDraft(event.target.value);
                setScoringSettingsDirty(true);
              }}
              aria-invalid={Boolean(qaScoreMaximumValidationError)}
              disabled={qaScoringSettingsLoading || qaScoringSettingsSaving}
            />
            <small className="qa-field-helper">
              Sets the maximum score used for company QA evaluations.
            </small>
          </label>

          <label className="full-width">
            <span className="qa-field-label">Scoring method</span>
            <select
              value={qaScoringModeDraft}
              aria-label="Scoring method"
              onChange={(event) => {
                setQaScoringModeDraft(event.target.value as QaScoringMode);
                setScoringSettingsDirty(true);
              }}
              disabled={qaScoringSettingsLoading || qaScoringSettingsSaving}
            >
              <option value="weighted_ratio">Weighted percentage</option>
              <option value="subtract_failed_weights">
                Subtract failed-question weights
              </option>
              {qaScoringModeDraft === "section_weighted_ratio" || draftProfile?.definition.sections?.length ? (
                <option value="section_weighted_ratio">Weighted sections</option>
              ) : null}
            </select>
            <small className="qa-field-helper">
              {qaScoringModeDraft === "subtract_failed_weights"
                ? "Score = maximum QA score − failed-question weights."
                : qaScoringModeDraft === "section_weighted_ratio"
                  ? "Each section keeps its configured share of the score. Not applicable questions are excluded within their section."
                : "Score = passed weight ÷ total enabled weight × maximum QA score."}
            </small>
          </label>

          <label className="full-width">
            <span className="qa-field-label">Minimum call duration for QA scoring</span>
            <input
              type="number"
              min="0"
              step="1"
              value={durationDraft}
              onChange={(event) => {
                setDurationDraft(event.target.value);
                setScoringSettingsDirty(true);
              }}
              placeholder="No minimum"
              disabled={qaScoringSettingsLoading || qaScoringSettingsSaving}
            />
            <small className="qa-field-helper">
              Calls shorter than this duration will be marked as QA not applicable.
            </small>
          </label>

          <label className="qa-scoring-toggle full-width">
            <span>
              <span className="qa-field-label">{t("Enable second-call detection")}</span>
              <small className="qa-field-helper">{t(REPEAT_CALL_HELP)}</small>
            </span>
            <input
              type="checkbox"
              aria-label={t("Enable second-call detection")}
              checked={repeatContactAutoPassEnabledDraft}
              onChange={(event) => {
                setRepeatContactAutoPassEnabledDraft(event.target.checked);
                setScoringSettingsDirty(true);
              }}
              disabled={qaScoringSettingsLoading || qaScoringSettingsSaving}
            />
          </label>
        </div>

        {qaScoringSettingsLoading ? (
          <p className="qa-settings-status">Loading QA scoring settings...</p>
        ) : null}
        {qaScoreMaximumValidationError ? (
          <p className="field-error">{qaScoreMaximumValidationError}</p>
        ) : null}
        {durationValidationError ? <p className="field-error">{durationValidationError}</p> : null}
        {qaScoringSettingsErrorMessage ? (
          <p className="error-text">{qaScoringSettingsErrorMessage}</p>
        ) : null}
        {qaScoringSettingsSuccessMessage ? (
          <p className="qa-success-text">{qaScoringSettingsSuccessMessage}</p>
        ) : null}
        {qaScoringSettingsSuccessMessage ? (
          <p className="qa-settings-notice" role="status">
            Existing calls keep their current QA score until recalculated.
          </p>
        ) : null}

        <div className="modal-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              setQaScoreMaximumDraft(
                String(
                  qaScoringSettings?.qaScoreMaximum ??
                    profile?.qaScoreMaximum ??
                    DEFAULT_QA_SCORE_MAXIMUM,
                ),
              );
              setQaScoringModeDraft(
                qaScoringSettings?.qaScoringMode ??
                  profile?.qaScoringMode ??
                  DEFAULT_QA_SCORING_MODE,
              );
              const duration = qaScoringSettings?.minScorableCallDurationSeconds;
              setDurationDraft(duration == null ? "" : String(duration));
              setRepeatContactAutoPassEnabledDraft(
                qaScoringSettings?.repeatContactAutoPassEnabled ?? false,
              );
              setScoringSettingsDirty(false);
            }}
            disabled={!scoringSettingsDirty || qaScoringSettingsSaving}
          >
            Reset
          </button>
          <button
            type="button"
            onClick={() => void handleSaveQaScoringSettings()}
            disabled={
              qaScoringSettingsSaving ||
              qaScoringSettingsLoading ||
              Boolean(qaScoreMaximumValidationError) ||
              Boolean(durationValidationError)
            }
          >
            {qaScoringSettingsSaving ? "Saving..." : "Save QA scoring settings"}
          </button>
        </div>
      </div>

      </fieldset>}

      {showEditor && draftProfile && <fieldset disabled={!canEdit} style={{border: 0, margin: 0, padding: 0, minWidth: 0}}>
      <div className="qa-settings-form">
        <div className="qa-settings-grid">
          <label className="keyword-toggle">
            <span className="qa-field-label">Profile enabled</span>
            <input
              type="checkbox"
              checked={draftProfile.isEnabled}
              onChange={(event) => {
                setDraftProfile({ ...draftProfile, isEnabled: event.target.checked });
                setIsDirty(true);
              }}
            />
          </label>

          <label>
            <span className="qa-field-label">Profile name</span>
            <input
              value={draftProfile.profileName}
              onChange={(event) => {
                setDraftProfile({ ...draftProfile, profileName: event.target.value });
                setIsDirty(true);
              }}
            />
          </label>

          <label className="full-width">
            <span className="qa-field-label">Business priorities</span>
            <input
              value={draftProfile.definition.businessPriorities.join(", ")}
              onChange={(event) => {
                setDraftProfile({
                  ...draftProfile,
                  definition: {
                    ...draftProfile.definition,
                    businessPriorities: splitPriorities(event.target.value),
                  },
                });
                setIsDirty(true);
              }}
              placeholder="Customer satisfaction, Compliance"
            />
          </label>

          {qaDefinitionFields.map(({ key, label }) => (
            <label key={key} className="full-width">
              <span className="qa-field-label">{label}</span>
              <textarea
                rows={4}
                value={draftProfile.definition[key]}
                onChange={(event) => {
                  setDraftProfile({
                    ...draftProfile,
                    definition: {
                      ...draftProfile.definition,
                      [key]: event.target.value,
                    },
                  });
                  setIsDirty(true);
                }}
              />
            </label>
          ))}
        </div>

        <div className="qa-question-editor-list">
          <div className="editor-group-head">
            <h3>Weighted questions</h3>
            <button
              type="button"
              className="secondary-button small-button"
              onClick={() => {
                setDraftProfile({
                  ...draftProfile,
                  definition: {
                    ...draftProfile.definition,
                    questions: [...draftProfile.definition.questions, createEmptyQuestion(sections[0]?.id)],
                  },
                });
                setIsDirty(true);
              }}
            >
              Add question
            </button>
          </div>

          {qaScoringModeDraft === "subtract_failed_weights" ? (
            <p className="qa-settings-notice" role="note">
              Question weights are failure penalties and are subtracted from the maximum score.
            </p>
          ) : null}

          {invalidSections && (
            <p className="field-error" role="alert">
              {t("Assign each enabled question to a section and keep at least one enabled question per section.")}
            </p>
          )}
          {draftProfile.definition.questions.map((question, index) => (
            <QaQuestionEditor
              sections={sections}
              key={question.id || `question-${index}`}
              question={question}
              index={index}
              titleError={questionErrors[index]?.title}
              weightError={questionErrors[index]?.weight}
              onChange={(nextQuestion) => {
                const nextQuestions = [...draftProfile.definition.questions];
                nextQuestions[index] = nextQuestion;
                setDraftProfile({
                  ...draftProfile,
                  definition: {
                    ...draftProfile.definition,
                    questions: nextQuestions,
                  },
                });
                setIsDirty(true);
              }}
              onDelete={() => {
                setDraftProfile({
                  ...draftProfile,
                  definition: {
                    ...draftProfile.definition,
                    questions: draftProfile.definition.questions.filter((_, currentIndex) => currentIndex !== index),
                  },
                });
                setIsDirty(true);
              }}
            />
          ))}
        </div>

        {errorMessage ? <p className="error-text">{errorMessage}</p> : null}
        {successMessage ? <p className="qa-success-text">{successMessage}</p> : null}
        {successMessage ? (
          <p className="qa-settings-notice" role="status">
            Existing calls keep their current QA score until recalculated.
          </p>
        ) : null}

        <div className="modal-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              setDraftProfile(profile);
              setIsDirty(false);
            }}
            disabled={!isDirty || saving}
          >
            Reset
          </button>
          <button type="button" onClick={() => void handleSave()} disabled={saving || hasValidationErrors}>
            {saving ? "Saving..." : "Save QA profile"}
          </button>
        </div>
      </div>
      </fieldset>}
    </section>
  );
}

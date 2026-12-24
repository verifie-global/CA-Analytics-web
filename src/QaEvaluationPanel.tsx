import { useEffect, useMemo, useState } from "react";
import {
  calculateQaScore,
  DEFAULT_QA_SCORE_MAXIMUM,
  DEFAULT_QA_SCORING_MODE,
  formatQaNotApplicableReason,
  formatQaScoreNumber,
  isQaNotApplicable,
} from "./qaDisplay";
import { QaScoreBadge } from "./QaScoreBadge";
import { QaApplicabilityControl } from "./QaApplicabilityControl";
import type { QaQuestionCorrection, QaResult, QaScoringMode } from "./types";
import { useI18n } from "./i18n";

type QaEvaluationPanelProps = {
  qa?: QaResult | null;
  isCompleted: boolean;
  isRecalculating: boolean;
  onRecalculate: () => void;
  recalculateError?: string;
  generatedAtLabel?: string;
  initiallyExpanded?: boolean;
  canManageQaScore: boolean;
  canRunRecalculation?: boolean;
  qaScoreMaximum?: number;
  qaScoringMode?: QaScoringMode;
  onSaveManualCorrection: (
    reason: string,
    questionResults: QaQuestionCorrection[],
  ) => Promise<void>;
  onApplicabilityChange: (isApplicable: boolean, reason?: string) => Promise<void>;
};

export function QaEvaluationPanel({
  qa,
  isCompleted,
  isRecalculating,
  onRecalculate,
  recalculateError,
  generatedAtLabel,
  initiallyExpanded = false,
  canManageQaScore,
  canRunRecalculation = canManageQaScore,
  qaScoreMaximum = DEFAULT_QA_SCORE_MAXIMUM,
  qaScoringMode = DEFAULT_QA_SCORING_MODE,
  onSaveManualCorrection,
  onApplicabilityChange,
}: QaEvaluationPanelProps) {
  const { enumLabel, t } = useI18n();
  const evaluation = qa?.evaluation;
  // Corrections use the scoring snapshot saved with this evaluation on the server.
  const scoreMaximum = evaluation ? evaluation.scoreMaximum ?? DEFAULT_QA_SCORE_MAXIMUM : qaScoreMaximum;
  const scoringMode = evaluation ? evaluation.scoringMode ?? DEFAULT_QA_SCORING_MODE : qaScoringMode;
  const usesSectionScoring = scoringMode === "section_weighted_ratio";
  const [isCollapsed, setIsCollapsed] = useState(!initiallyExpanded);
  const qaNotApplicable = isQaNotApplicable(qa);
  const isUnscored = !qa || qa.score == null;
  const canRecalculate = canRunRecalculation && (isCompleted || isUnscored);
  const notApplicableReason = formatQaNotApplicableReason(qa?.notApplicableReason);
  const [isEditing, setIsEditing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, { score: 0 | 1; isApplicable: boolean; reason: string }>>({});
  const [correctionReason, setCorrectionReason] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saveSuccess, setSaveSuccess] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isEditing) {
      setDrafts({});
    }
  }, [qa, isEditing]);

  useEffect(() => {
    if (!canManageQaScore && isEditing) {
      setIsEditing(false);
      setDrafts({});
      setSaveError("");
    }
  }, [canManageQaScore, isEditing]);

  const changedQuestions = useMemo(
    () =>
      (evaluation?.questionResults ?? []).flatMap<QaQuestionCorrection>((question) => {
        const draft = drafts[question.id];
        if (!draft || (draft.score === question.score && draft.reason === question.reason &&
          (!usesSectionScoring || draft.isApplicable === (question.isApplicable ?? true)))) {
          return [];
        }
        return [{
          id: question.id,
          score: draft.score,
          reason: draft.reason,
          ...(usesSectionScoring ? { isApplicable: draft.isApplicable } : {}),
        }];
      }),
    [drafts, evaluation?.questionResults, usesSectionScoring],
  );

  const orderedQuestionResults = useMemo(
    () =>
      (evaluation?.questionResults ?? [])
        .map((question, originalIndex) => ({
          question,
          originalIndex,
          resultOrder: usesSectionScoring && !(isEditing
            ? drafts[question.id]?.isApplicable ?? question.isApplicable ?? true
            : question.isApplicable ?? true)
            ? 2
            : Number((isEditing
                ? drafts[question.id]?.score ?? question.score
                : question.score) > 0),
        }))
        .sort(
          (left, right) =>
            left.resultOrder - right.resultOrder ||
            left.originalIndex - right.originalIndex,
        )
        .map(({ question }) => question),
    [drafts, evaluation?.questionResults, isEditing, usesSectionScoring],
  );

  const preview = useMemo(() => {
    const questions = evaluation?.questionResults ?? [];
    return calculateQaScore(questions, drafts, scoreMaximum, scoringMode, evaluation?.sections);
  }, [
    drafts,
    evaluation?.questionResults,
    evaluation?.sections,
    scoreMaximum,
    scoringMode,
  ]);

  // Older evaluations used "incomplete" both for partial scores and for entirely excluded checks.
  // Keep question-level exclusions distinct from marking the whole call ineligible for QA.
  const savedStatus = qa?.status?.trim().toLowerCase();
  const noApplicableQuestions = !qaNotApplicable && savedStatus !== "pending" && (evaluation?.questionResults.length
    ? evaluation.questionResults.every((question) =>
        (isEditing ? drafts[question.id]?.isApplicable ?? question.isApplicable : question.isApplicable) === false)
    : savedStatus === "all_not_applicable");
  const showIncompleteSections = usesSectionScoring && !qaNotApplicable && !noApplicableQuestions && (isEditing
    ? preview.score == null
    : qa?.score == null && savedStatus === "incomplete");
  const badgeStatus = noApplicableQuestions ? "all_not_applicable"
    : showIncompleteSections ? "incomplete"
    : savedStatus === "all_not_applicable" ? undefined : savedStatus;

  const startEditing = () => {
    if (!canManageQaScore) {
      setSaveError("You are not authorized to edit this QA questionnaire.");
      return;
    }

    setDrafts(
      Object.fromEntries(
        (evaluation?.questionResults ?? []).map((question) => [
          question.id,
          {
            score: question.score > 0 ? 1 : 0,
            isApplicable: question.isApplicable ?? true,
            reason: question.reason,
          },
        ]),
      ),
    );
    setCorrectionReason("");
    setSaveError("");
    setSaveSuccess("");
    setIsEditing(true);
  };

  const closeEditing = () => {
    if (changedQuestions.length && !window.confirm("Discard your unsaved QA changes?")) {
      return;
    }
    setIsEditing(false);
    setSaveError("");
  };

  const saveCorrection = async () => {
    if (!canManageQaScore) {
      setSaveError("You are not authorized to edit this QA questionnaire.");
      return;
    }

    if (!correctionReason.trim()) {
      setSaveError("Enter an overall correction reason before saving.");
      return;
    }
    if (!changedQuestions.length) {
      setSaveError("Change at least one question before saving.");
      return;
    }
    setIsSaving(true);
    setSaveError("");
    setSaveSuccess("");
    try {
      await onSaveManualCorrection(correctionReason.trim(), changedQuestions);
      setIsEditing(false);
      setSaveSuccess("QA corrections saved successfully.");
    } catch (error) {
      const status = (error as Error & { status?: number }).status;
      if (status === 401 || status === 403) {
        setSaveError("You are not authorized to edit this QA questionnaire.");
      } else if (status === 404) {
        setSaveError("Conversation not found.");
      } else {
        setSaveError(error instanceof Error ? error.message : "Unable to save QA corrections.");
      }
    } finally {
      setIsSaving(false);
    }
  };

  if (!qa && !isCompleted && !canRecalculate && !recalculateError) {
    return null;
  }

  const recalculationNotice = isRecalculating ? (
    <p className="qa-panel-copy" role="status">{t("Recalculating QA. The result will appear here when it is ready.")}</p>
  ) : recalculateError ? <p className="error-text" role="alert">{recalculateError}</p> : null;

  if (!qa) {
    return (
      <section className="qa-panel qa-panel-compact">
        <div className="detail-header">
          <div>
            <h4>QA evaluation</h4>
          </div>
          <div className="qa-panel-actions">
            {canManageQaScore && <QaApplicabilityControl
              qa={qa}
              isCompleted={isCompleted}
              onChange={onApplicabilityChange}
            />}
            {canRecalculate ? (
              <button type="button" className="secondary-button small-button" onClick={onRecalculate} disabled={isRecalculating}>
                {isRecalculating ? "Recalculating..." : "Recalculate QA Score"}
              </button>
            ) : null}
            <button
              type="button"
              className="secondary-button small-button qa-collapse-button"
              aria-expanded={!isCollapsed}
              onClick={() => setIsCollapsed((current) => !current)}
            >
              {isCollapsed ? "Show QA" : "Hide QA"}
            </button>
          </div>
        </div>
        {recalculationNotice}
        {!isCollapsed && !recalculationNotice ? (
          <p className="qa-panel-copy">
            {isCompleted
              ? "QA is not available for this completed call yet. You can trigger recalculation any time."
              : "QA scoring is not available for this call."}
          </p>
        ) : null}
      </section>
    );
  }

  return (
    <section className="qa-panel">
      <div className="detail-header">
        <div>
          <h4>QA evaluation</h4>
        </div>
        <div className="qa-panel-actions">
          {canManageQaScore && <QaApplicabilityControl
            qa={qa}
            isCompleted={isCompleted}
            onChange={onApplicabilityChange}
          />}
          {canRecalculate ? (
            <button type="button" className="secondary-button small-button" onClick={onRecalculate} disabled={isRecalculating || isEditing}>
              {isRecalculating ? "Recalculating..." : "Recalculate QA Score"}
            </button>
          ) : null}
          {canManageQaScore && !qaNotApplicable && evaluation?.questionResults?.length ? (
            <button
              type="button"
              className="secondary-button small-button"
              onClick={isEditing ? closeEditing : startEditing}
              disabled={isSaving || isRecalculating}
            >
              {isEditing ? "Close edit mode" : "Edit QA"}
            </button>
          ) : null}
          <button
            type="button"
            className="secondary-button small-button qa-collapse-button"
            aria-expanded={!isCollapsed}
            onClick={() => setIsCollapsed((current) => !current)}
          >
            {isCollapsed ? "Show QA" : "Hide QA"}
          </button>
        </div>
      </div>

      {recalculationNotice}
      {!isCollapsed ? (
        <>
          <p className="qa-panel-copy">
            {qaNotApplicable
              ? "This call is not eligible for QA scoring."
              : "Review automatic QA scoring, resolution status, and question-by-question evaluation."}
          </p>
          <div className="qa-panel-body">
            <div className="qa-overview-grid">
              <article className="routing-card">
                <label>{isEditing ? "Preview QA score" : "QA score"}</label>
                <QaScoreBadge
                  score={isEditing ? preview.score : qa.score}
                  earnedPoints={isEditing ? preview.earnedPoints : qa.earnedPoints}
                  possiblePoints={isEditing ? preview.possiblePoints : qa.possiblePoints}
                  isApplicable={qa.isApplicable}
                  status={badgeStatus}
                  notApplicableReason={qa.notApplicableReason}
                  maximumScore={scoreMaximum}
                />
              </article>
              <article className="routing-card">
                <label>
                  {scoringMode === "subtract_failed_weights"
                    ? "Passed-question weight"
                    : "Earned points"}
                </label>
                <strong>{qaNotApplicable || noApplicableQuestions ? "N/A" : formatQaScoreNumber(isEditing ? preview.earnedPoints : qa.earnedPoints)}</strong>
              </article>
              <article className="routing-card">
                <label>
                  {scoringMode === "subtract_failed_weights"
                    ? "Total penalty weight"
                    : "Possible points"}
                </label>
                <strong>{qaNotApplicable || noApplicableQuestions ? "N/A" : formatQaScoreNumber(isEditing ? preview.possiblePoints : qa.possiblePoints)}</strong>
              </article>
              <article className="routing-card">
                <label>{qaNotApplicable ? "Reason" : "Resolution status"}</label>
                <strong>{qaNotApplicable
                  ? notApplicableReason || "N/A"
                  : evaluation?.resolutionStatus
                    ? enumLabel("status", evaluation.resolutionStatus)
                    : "N/A"}</strong>
              </article>
            </div>

            {noApplicableQuestions ? (
              <p className="qa-panel-copy">{t("No QA questions applied to this call.")}</p>
            ) : showIncompleteSections ? (
              <div className="qa-panel-copy">
                <p>{t("A QA score requires at least one applicable question in every section.")}</p>
                {preview.incompleteSections?.length ? (
                  <>
                    <strong>{t("Sections with no applicable questions")}</strong>
                    <ul>
                      {preview.incompleteSections.map(section => (
                        <li key={section.id}><span data-i18n-skip>{section.title || section.id}</span></li>
                      ))}
                    </ul>
                  </>
                ) : null}
              </div>
            ) : null}

            {!qaNotApplicable && evaluation?.profileName ? (
              <p className="qa-profile-label">
                <strong>Profile:</strong> {evaluation.profileName}
              </p>
            ) : null}

            {qaNotApplicable && notApplicableReason ? (
              <p className="qa-profile-label">
                <strong>QA not applicable:</strong> <span data-i18n-skip>{notApplicableReason}</span>
              </p>
            ) : null}

            {!qaNotApplicable && evaluation?.overallComment ? (
              <div className="scroll-panel prose-block" data-i18n-skip>
                {evaluation.overallComment}
              </div>
            ) : null}

            {!qaNotApplicable ? (
              <>
                <div className="qa-insights-grid">
                  <div className="qa-insight-card">
                    <h5>Strengths</h5>
                    {evaluation?.strengths?.length ? (
                      <div className="token-panel">
                        {evaluation.strengths.map((item, index) => (
                          <span key={`strength-${index}`} className="token-chip" data-i18n-skip>
                            {item}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p>No strengths listed.</p>
                    )}
                  </div>

                  <div className="qa-insight-card">
                    <h5>Improvements</h5>
                    {evaluation?.improvements?.length ? (
                      <div className="token-panel">
                        {evaluation.improvements.map((item, index) => (
                          <span key={`improvement-${index}`} className="token-chip" data-i18n-skip>
                            {item}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p>No improvement items listed.</p>
                    )}
                  </div>
                </div>

                <div className="qa-question-results">
                  <h5>Question results</h5>
                  {evaluation?.questionResults?.length ? (
                    orderedQuestionResults.map((question) => {
                      const draft = drafts[question.id];
                      const shownScore = isEditing ? draft?.score ?? question.score : question.score;
                      const applicable = !noApplicableQuestions && (!usesSectionScoring || (isEditing
                        ? draft?.isApplicable ?? question.isApplicable ?? true
                        : question.isApplicable ?? true));
                      const passed = shownScore > 0;
                      return (
                        <article key={question.id || question.title} className={`qa-question-result ${draft && (draft.score !== question.score || draft.reason !== question.reason || (usesSectionScoring && draft.isApplicable !== (question.isApplicable ?? true))) ? "qa-question-changed" : ""}`}>
                          <div className="qa-question-result-head">
                            <div>
                              <strong data-i18n-skip>{question.title}</strong>
                              <p data-i18n-skip>{question.description}</p>
                            </div>
                            <div className="qa-question-score">
                              <span className={`bool-badge ${!applicable ? "qa-badge-muted" : passed ? "bool-true" : "bool-false"}`}>
                                {!applicable ? "N/A" : passed ? "Pass" : "Fail"}
                              </span>
                              <small>Weight {question.weight}</small>
                            </div>
                          </div>
                          {question.isManuallyCorrected || question.originalScore != null ? (
                            <p className="qa-manual-indicator">
                              Manually corrected
                              {question.originalIsApplicable === false || question.originalScore != null
                                ? ` · Original automatic score: ${question.originalIsApplicable === false ? "N/A" : (question.originalScore ?? 0) > 0 ? "Passed" : "Failed"}`
                                : ""}
                            </p>
                          ) : null}
                          {isEditing && draft ? (
                            <div className="qa-question-edit-fields">
                              <label>
                                Result
                                <select
                                  value={usesSectionScoring && !draft.isApplicable ? "not_applicable" : draft.score}
                                  onChange={(event) =>
                                    setDrafts((current) => ({
                                      ...current,
                                      [question.id]: {
                                        ...current[question.id],
                                        score: event.target.value === "1" ? 1 : 0,
                                        isApplicable: event.target.value !== "not_applicable",
                                      },
                                    }))
                                  }
                                >
                                  <option value={0}>0 — Failed</option>
                                  <option value={1}>1 — Passed</option>
                                  {usesSectionScoring ? <option value="not_applicable">N/A — Not applicable</option> : null}
                                </select>
                              </label>
                              <label>
                                Explanation
                                <textarea
                                  rows={3}
                                  value={draft.reason}
                                  onChange={(event) =>
                                    setDrafts((current) => ({
                                      ...current,
                                      [question.id]: { ...current[question.id], reason: event.target.value },
                                    }))
                                  }
                                />
                              </label>
                            </div>
                          ) : (
                            <p><strong>Explanation:</strong>{" "}{question.reason
                              ? <span data-i18n-skip>{question.reason}</span>
                              : "No explanation provided."}</p>
                          )}
                        </article>
                      );
                    })
                  ) : recalculationNotice ? null : (
                    <div className="empty-state compact-empty-state">
                      <h3>No QA question results yet</h3>
                      <p>Run QA scoring or wait for the backend to finish evaluating this call.</p>
                    </div>
                  )}
                </div>
                {isEditing ? (
                  <div className="qa-correction-footer">
                    <label>
                      Overall correction reason
                      <textarea
                        rows={3}
                        value={correctionReason}
                        onChange={(event) => setCorrectionReason(event.target.value)}
                        placeholder="Why is this questionnaire being corrected?"
                      />
                    </label>
                    <div className="qa-correction-actions">
                      <span>{changedQuestions.length} changed question{changedQuestions.length === 1 ? "" : "s"}</span>
                      <button type="button" className="primary-button" onClick={() => void saveCorrection()} disabled={isSaving}>
                        {isSaving ? "Saving..." : "Save QA corrections"}
                      </button>
                    </div>
                  </div>
                ) : null}
              </>
            ) : null}

            {!qaNotApplicable && evaluation?.generatedAtUtc && generatedAtLabel ? (
              <p className="qa-generated-label">Generated {generatedAtLabel}</p>
            ) : null}
          </div>
        </>
      ) : null}

      {saveError ? <p className="error-text" role="alert">{saveError}</p> : null}
      {saveSuccess ? <p className="qa-success-text" role="status">{saveSuccess}</p> : null}
    </section>
  );
}

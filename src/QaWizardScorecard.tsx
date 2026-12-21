import { useEffect, useRef, useState } from "react";
import { REPEAT_CALL_HELP, useI18n } from "./i18n";
import { QaQuestionEditor } from "./QaQuestionEditor";
import { newId, validWeight, type WizardDraft } from "./qaWizardProfile";
import type { QaQuestionDefinition, QaScoringMode, QaSectionDefinition } from "./types";

type QaWizardScorecardProps = {
  draft: WizardDraft;
  onChange: (draft: WizardDraft) => void;
};

export function QaWizardScorecard({ draft, onChange }: QaWizardScorecardProps) {
  const { t } = useI18n();
  const { sections, questions } = draft.definition;
  const [selected, setSelected] = useState(sections[0]?.id);
  const section = sections.find((item) => item.id === selected) ?? sections[0];
  const grouped = draft.qaScoringMode === "section_weighted_ratio";
  const sectionIds = new Set(sections.map((item) => item.id));
  const assigned = (question: QaQuestionDefinition) => sectionIds.has(question.sectionId ?? "");
  const invalidSections = sections.length > 0 && (
    questions.some((q) => q.isEnabled && !assigned(q)) ||
    sections.some((s) => !questions.some((q) => q.isEnabled && q.sectionId === s.id))
  );

  const list = useRef<HTMLDivElement>(null);
  const adding = useRef(false);
  useEffect(() => {
    if (!adding.current) return;
    adding.current = false;
    list.current?.lastElementChild?.scrollIntoView?.({ block: "nearest" });
  }, [questions.length]);

  function updateDefinition(changes: Partial<WizardDraft["definition"]>) {
    onChange({ ...draft, definition: { ...draft.definition, ...changes } });
  }

  function addSection(mode = draft.qaScoringMode) {
    const first = sections.length === 0;
    const id = newId(sections, "section");
    const title = first ? t("General") : t("New section") + " " + (sections.length + 1);
    setSelected(id);
    onChange({
      ...draft,
      qaScoringMode: mode,
      definition: {
        ...draft.definition,
        sections: [...sections, { id, title, weight: first ? 100 : 10 }],
        questions: first ? questions.map((q) => ({ ...q, sectionId: id })) : questions,
      },
    });
  }

  function updateSection(changes: Partial<QaSectionDefinition>) {
    updateDefinition({ sections: sections.map((s) => s === section ? { ...s, ...changes } : s) });
  }

  function removeSection() {
    const remaining = sections.filter((s) => s !== section);
    setSelected(remaining[0]?.id);
    updateDefinition({
      sections: remaining,
      // Keep the questions visible until the user reassigns or removes them.
      questions: questions.map((q) => q.sectionId === section.id ? { ...q, sectionId: undefined } : q),
    });
  }

  function addQuestion() {
    adding.current = true;
    updateDefinition({
      questions: [...questions, {
        id: newId(questions, "question"), sectionId: section?.id,
        title: "", description: "", weight: 10, isEnabled: true,
      }],
    });
  }

  return (
    <div className="qa-settings-form">
      <div className="qa-scoring-settings-block">
        <div className="editor-group-head"><h3>{t("QA scoring")}</h3></div>
        <div className="qa-settings-grid">
          <label>
            <span className="qa-field-label">{t("Scoring method")}</span>
            <select
              aria-label={t("Scoring method")}
              value={draft.qaScoringMode}
              onChange={(event) => {
                const mode = event.target.value as QaScoringMode;
                if (mode === "section_weighted_ratio" && !sections.length) addSection(mode);
                else onChange({ ...draft, qaScoringMode: mode });
              }}
            >
              <option value="weighted_ratio">{t("Weighted percentage")}</option>
              <option value="subtract_failed_weights">{t("Subtract failed-question weights")}</option>
              <option value="section_weighted_ratio">{t("Weighted sections")}</option>
            </select>
            <small className="qa-field-helper">
              {grouped
                ? t("Each section keeps its configured share of the score. Not applicable questions are excluded within their section.")
                : draft.qaScoringMode === "subtract_failed_weights"
                  ? t("Question weights are failure penalties and are subtracted from the maximum score.")
                  : t("Score = passed weight ÷ total enabled weight × maximum QA score.")}
            </small>
          </label>

          <label>
            <span className="qa-field-label">{t("Maximum QA score")}</span>
            <input
              type="number" min="0.01" max="9999.99" step="0.01"
              value={draft.qaScoreMaximum || ""}
              aria-invalid={!validWeight(draft.qaScoreMaximum)}
              onChange={(event) => onChange({ ...draft, qaScoreMaximum: Number(event.target.value) })}
            />
          </label>

          <label>
            <span className="qa-field-label">{t("Minimum call duration for QA scoring")}</span>
            <input
              type="number" min="0" step="0.001" placeholder={t("No minimum")}
              value={draft.minScorableCallDurationSeconds ?? ""}
              onChange={(event) => onChange({
                ...draft, minScorableCallDurationSeconds: event.target.value === "" ? null : Number(event.target.value),
              })}
            />
            <small className="qa-field-helper">{t("Duration in seconds")}</small>
          </label>

          <label className="qa-scoring-toggle">
            <span>
              <span className="qa-field-label">{t("Enable second-call detection")}</span>
              <small className="qa-field-helper">{t(REPEAT_CALL_HELP)}</small>
            </span>
            <input
              type="checkbox"
              aria-label={t("Enable second-call detection")}
              checked={draft.repeatContactAutoPassEnabled}
              onChange={(event) => onChange({ ...draft, repeatContactAutoPassEnabled: event.target.checked })}
            />
          </label>
        </div>
      </div>

      <div className="qa-scoring-settings-block">
        <div className="editor-group-head">
          <h3>{t("Sections")}</h3>
          <button type="button" className="secondary-button small-button"
            onClick={() => addSection()} disabled={sections.length >= 50}>
            {t("Add section")}
          </button>
        </div>
        {section && (
          <div className="qa-settings-grid">
            <label className="full-width">
              <span className="qa-field-label">{t("QA section")}</span>
              <select value={section.id} onChange={(event) => setSelected(event.target.value)}>
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title || s.id} ({questions.filter((q) => q.sectionId === s.id).length})
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="qa-field-label">{t("Section name")}</span>
              <input maxLength={300} value={section.title}
                onChange={(event) => updateSection({ title: event.target.value })} />
            </label>
            <label>
              <span className="qa-field-label">{t("Section weight")}</span>
              <input
                type="number" min="0.01" max="9999.99" step="0.01"
                value={section.weight || ""}
                aria-invalid={!validWeight(section.weight)}
                onChange={(event) => updateSection({ weight: Number(event.target.value) })}
              />
            </label>
            <div className="modal-actions full-width">
              <button type="button" className="secondary-button small-button"
                disabled={grouped && sections.length === 1} onClick={removeSection}>
                {t("Remove section")}
              </button>
            </div>
          </div>
        )}
        {invalidSections && (
          <p className="field-error" role="alert">
            {t("Assign each enabled question to a section and keep at least one enabled question per section.")}
          </p>
        )}
      </div>

      <div ref={list} className="qa-question-editor-list">
        <div className="editor-group-head">
          <h3>{t("Weighted questions")}</h3>
          <button type="button" className="secondary-button small-button"
            disabled={questions.length >= 200} onClick={addQuestion}>
            {t("Add question")}
          </button>
        </div>
        {questions.map((question, index) => {
          if (assigned(question) && question.sectionId !== section?.id) return null;
          return (
            <QaQuestionEditor
              key={index}
              sections={sections}
              question={question}
              index={index}
              titleError={question.title.trim() ? undefined : t("Title is required.")}
              weightError={validWeight(question.weight) ? undefined : t("Use a weight from 0.01 to 9999.99 with up to two decimals.")}
              onChange={(next) => updateDefinition({ questions: questions.map((q, i) => i === index ? next : q) })}
              onDelete={() => updateDefinition({ questions: questions.filter((_, i) => i !== index) })}
            />
          );
        })}
      </div>
    </div>
  );
}

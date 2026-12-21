import { useI18n } from "./i18n";
import type { QaQuestionDefinition, QaSectionDefinition } from "./types";

type QaQuestionEditorProps = {
  sections?: QaSectionDefinition[];
  question: QaQuestionDefinition;
  index: number;
  onChange: (nextQuestion: QaQuestionDefinition) => void;
  onDelete: () => void;
  titleError?: string;
  weightError?: string;
};

export function QaQuestionEditor({
  sections,
  question,
  index,
  onChange,
  onDelete,
  titleError,
  weightError,
}: QaQuestionEditorProps) {
  const { t } = useI18n();
  return (
    <article className="qa-question-editor">
      <div className="editor-group-head">
        <h3>Question {index + 1}</h3>
        <button type="button" className="secondary-button small-button" onClick={onDelete}>
          Delete
        </button>
      </div>

      <div className="grid-form qa-question-grid">
        <label>
          <span className="qa-field-label">Question ID</span>
          <input
            value={question.id}
            onChange={(event) => onChange({ ...question, id: event.target.value })}
            placeholder="custom_question_id"
          />
        </label>

        <label>
          <span className="qa-field-label">Weight</span>
          <input
            type="number"
            min="0.01"
            step="0.01"
            aria-label="Weight"
            value={question.weight}
            onChange={(event) =>
              onChange({ ...question, weight: Number(event.target.value) || 0 })
            }
          />
          {weightError ? <span className="field-error">{weightError}</span> : null}
        </label>

        {sections?.length ? (
          <label className="full-width">
            <span className="qa-field-label">{t("QA section")}</span>
            <select
              value={question.sectionId ?? ""}
              aria-label={t("QA section")}
              onChange={(event) => onChange({ ...question, sectionId: event.target.value })}
            >
              <option value="" disabled>{t("Choose a section")}</option>
              {sections.map((section) => (
                <option key={section.id} value={section.id}>{section.title}</option>
              ))}
            </select>
          </label>
        ) : null}

        <label className="full-width">
          <span className="qa-field-label">Title</span>
          <input
            value={question.title}
            onChange={(event) => onChange({ ...question, title: event.target.value })}
            placeholder="Greeting and introduction"
          />
          {titleError ? <span className="field-error">{titleError}</span> : null}
        </label>

        <label className="full-width">
          <span className="qa-field-label">Description</span>
          <textarea
            rows={3}
            value={question.description}
            onChange={(event) => onChange({ ...question, description: event.target.value })}
            placeholder="The agent opened the call professionally."
          />
        </label>

        <label className="keyword-toggle">
          <span className="qa-field-label">Enabled</span>
          <input
            type="checkbox"
            checked={question.isEnabled}
            onChange={(event) => onChange({ ...question, isEnabled: event.target.checked })}
          />
        </label>
      </div>
    </article>
  );
}

import { useState } from "react";
import { useI18n } from "./i18n";
import { fields, modes, payload, preview, type WizardDraft, type WizardSnapshot } from "./qaWizardProfile";

type GuidanceProps = { draft: WizardDraft; onChange: (draft: WizardDraft) => void };

export function QaWizardGuidance({ draft, onChange }: GuidanceProps) {
  const { t } = useI18n();
  const { definition } = draft;
  return (
    <div className="qa-settings-grid">
      <label className="full-width">
        <span className="qa-field-label">{t("Profile name")}</span>
        <input value={draft.profileName} maxLength={200}
          onChange={(event) => onChange({ ...draft, profileName: event.target.value })} />
      </label>
      {(Object.keys(fields) as Array<keyof typeof fields>).map((key) => (
        <label key={key}>
          <span className="qa-field-label">{t(fields[key])}</span>
          <textarea rows={4} maxLength={key === "businessPriorities" ? undefined : 12000}
            value={key === "businessPriorities" ? definition.businessPriorities.join("\n") : definition[key]}
            onChange={(event) => {
              const value = event.target.value;
              onChange({ ...draft, definition: { ...definition,
                [key]: key === "businessPriorities" ? value.split("\n") : value,
              } });
            }} />
        </label>
      ))}
    </div>
  );
}

type ReviewProps = {
  draft: WizardDraft;
  snapshot: WizardSnapshot;
  company: string;
  enabled: boolean;
  onEnabled: (value: boolean) => void;
  approved: boolean;
  onApproved: (value: boolean) => void;
  saving: boolean;
};

function download(value: unknown, filename: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.download = filename;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function QaWizardReview({ draft, snapshot, company, enabled, onEnabled, approved, onApproved, saving }: ReviewProps) {
  const { t, formatNumber } = useI18n();
  const [outcomes, setOutcomes] = useState(new Map<string, string>());
  const score = preview(draft, outcomes);
  const questions = draft.definition.questions.filter((q) => q.isEnabled);
  const sectionMode = draft.qaScoringMode === "section_weighted_ratio";
  return (
    <div className="qa-settings-form">
      <div className="qa-scoring-settings-block">
        <div className="editor-group-head">
          <h3>{draft.profileName} · {company}</h3>
          <button type="button" className="secondary-button small-button"
            onClick={() => download(payload(draft, enabled), `qa-${snapshot.companyId}-draft.json`)}>
            {t("Download draft")}
          </button>
        </div>
        <p className="qa-settings-status">{t(modes[draft.qaScoringMode])} · {questions.length} {t("Questions")}</p>
        <details>
          <summary>{t("Try sample results")}</summary>
          <div className="qa-settings-form">
            {questions.map((question) => (
              <label key={question.id} className="editor-group-head">
                <span>{question.title} · {question.weight}</span>
                <select value={outcomes.get(question.id) ?? "pass"}
                  onChange={(event) => setOutcomes(new Map(outcomes).set(question.id, event.target.value))}>
                  <option value="pass">{t("Pass")}</option>
                  <option value="fail">{t("Fail")}</option>
                  {sectionMode && <option value="na">{t("Not applicable")}</option>}
                </select>
              </label>
            ))}
          </div>
        </details>
        <p aria-live="polite" className="qa-settings-notice">
          {t("Sample score")} · {score == null
            ? t("Incomplete. At least one section has no applicable questions.")
            : `${formatNumber(Number(score.toFixed(2)))} / ${formatNumber(draft.qaScoreMaximum)}`}
        </p>
      </div>
      <div className="qa-settings-grid">
        <label className="qa-scoring-toggle full-width">
          <span>
            <span className="qa-field-label">{t("Profile enabled")}</span>
            <small className="qa-field-helper">
              {enabled ? t("Use this profile for new evaluations.") : t("Saving with scoring off disables QA for this company.")}
            </small>
          </span>
          <input type="checkbox" checked={enabled} disabled={saving} onChange={(event) => onEnabled(event.target.checked)} />
        </label>
        {snapshot.isConfigured && (
          <>
            <div className="editor-group-head full-width">
              <span>{t("Current profile")} · {snapshot.profileName}</span>
              <button type="button" className="secondary-button small-button"
                onClick={() => download(snapshot, `qa-${snapshot.companyId}-backup.json`)}>
                {t("Download current version")}
              </button>
            </div>
            <label className="qa-scoring-toggle full-width">
              <span>{t("Replace the existing profile and scoring settings for {{company}}.", { company })}</span>
              <input type="checkbox" checked={approved} disabled={saving}
                onChange={(event) => onApproved(event.target.checked)} />
            </label>
          </>
        )}
      </div>
    </div>
  );
}

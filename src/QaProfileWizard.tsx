import { useEffect, useRef, useState } from "react";
import type { AppSettings } from "./types";
import type { RequestError } from "./api";
import { useI18n } from "./i18n";
import { getWizardCompanies, getWizardProfile, saveWizardProfile, type WizardCompany } from "./qaWizardApi";
import { permits } from "./permissions";
import { toDraft, validate, validateGuidance, type WizardDraft, type WizardSnapshot } from "./qaWizardProfile";
import { QaWizardSource } from "./QaWizardSource";
import { QaWizardGuidance, QaWizardReview } from "./QaWizardReview";
import { QaWizardScorecard } from "./QaWizardScorecard";

type Props = { settings: AppSettings; onClose: () => void; onHomeSaved?: () => void };
const companyLabel = (company: WizardCompany) => `${company.name} (#${company.id})`;
const steps = ["Profile setup", "Evaluation rules", "Scorecard", "Review and save"] as const;

export function QaProfileWizard({ settings, onClose, onHomeSaved }: Props) {
  const { t } = useI18n();
  const [companies, setCompanies] = useState<WizardCompany[]>([]);
  const [company, setCompany] = useState<WizardCompany>();
  const [loadingError, setLoadingError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoadingError("");
    getWizardCompanies(settings, controller.signal).then((list) => {
      if (controller.signal.aborted) return;
      if (!Array.isArray(list) || !list.length) throw new Error(t("No companies available."));
      setCompanies(list);
      if (list.length === 1) setCompany(list[0]);
    }).catch((error) => {
      if (!controller.signal.aborted) setLoadingError(error.message);
    });
    return () => controller.abort();
  }, [settings, attempt, t]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const canLeave = () => !saving && (!dirty || window.confirm(t("Discard your unsaved QA profile changes?")));
  return (
    <section className="panel qa-settings-panel">
      <div className="qa-wizard-heading">
        <div className="section-heading">
          <h2>{t("Company QA Profile")}</h2>
          <p>{t("Setup wizard")}</p>
        </div>
        <button type="button" className="secondary-button" disabled={saving}
          onClick={() => { if (canLeave()) onClose(); }}>{t("Back to QA profile")}</button>
      </div>
      {loadingError ? (
        <div className="editor-group-head">
          <p role="alert" className="error-text">{loadingError}</p>
          <button type="button" onClick={() => setAttempt(attempt + 1)}>{t("Retry")}</button>
        </div>
      ) : companies.length === 0 ? <p role="status">{t("Loading companies…")}</p> : (
        <div className="qa-settings-grid qa-scoring-settings-grid">
          <label className="full-width">
            <span className="qa-field-label">{t("Company")}</span>
            <select value={company?.id ?? ""} disabled={saving || companies.length === 1}
              onChange={(event) => {
                const next = companies.find((item) => item.id === Number(event.target.value));
                if (next && next.id !== company?.id && canLeave()) {
                  setDirty(false);
                  setCompany(next);
                }
              }}>
              <option value="" disabled>{t("Choose a company")}</option>
              {companies.map((item) => <option key={item.id} value={item.id}>{companyLabel(item)}</option>)}
            </select>
          </label>
        </div>
      )}
      {company && (
        <CompanySetup key={company.id} settings={settings} company={company} onHomeSaved={onHomeSaved}
          saving={saving} setSaving={setSaving} setDirty={setDirty} />
      )}
    </section>
  );
}

type SetupProps = Omit<Props, "onClose"> & {
  company: WizardCompany;
  saving: boolean;
  setSaving: (value: boolean) => void;
  setDirty: (value: boolean) => void;
};

function CompanySetup({ settings, company, onHomeSaved, saving, setSaving, setDirty }: SetupProps) {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<WizardSnapshot>();
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState<WizardDraft>();
  const [step, setStep] = useState(0);
  const [enabled, setEnabled] = useState(false);
  const [approved, setApproved] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const savingRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    getWizardProfile(settings, company.id, controller.signal).then((profile) => {
      if (!controller.signal.aborted) setSnapshot(profile);
    }).catch((reason) => {
      if (!controller.signal.aborted) setError(reason.message);
    });
    return () => controller.abort();
  }, [settings, company.id, attempt]);

  useEffect(() => {
    if (heading.current) heading.current.focus();
  }, [step, saved]);

  function go(next: number) {
    setError("");
    setApproved(false);
    setStep(next);
  }

  function restart() {
    setDirty(false);
    setSnapshot(undefined);
    setDraft(undefined);
    setConflict(false);
    setSaved(false);
    setEnabled(false);
    go(0);
    setAttempt(attempt + 1);
  }

  function advance() {
    if (!draft) return;
    try {
      if (step === 1) {
        const priorities = draft.definition.businessPriorities.map((value) => value.trim()).filter(Boolean);
        const updated = { ...draft, definition: { ...draft.definition, businessPriorities: priorities } };
        validateGuidance(updated);
        setDraft(updated);
      } else validate(draft);
      go(step + 1);
    } catch (reason) {
      setError((reason as Error).message);
    }
  }

  async function save() {
    if (savingRef.current || conflict || !snapshot || !draft || (snapshot.isConfigured && !approved)) return;
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await saveWizardProfile(settings, snapshot, draft, enabled);
      setSnapshot(result);
      setDirty(false);
      setSaved(true);
      if (company.id === Number(settings.companyId)) onHomeSaved?.();
    } catch (reason) {
      if ((reason as RequestError).status === 409) setConflict(true);
      setError((reason as Error).message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  if (!snapshot) return error ? (
    <div className="editor-group-head">
      <p role="alert" className="error-text">{error}</p>
      <button type="button" onClick={restart}>{t("Retry")}</button>
    </div>
  ) : <p role="status">{t("Loading QA profile")}</p>;

  const editable = ["qaProfile.wizard", "qaProfile.editor", "qaProfile.scoring"]
    .every((key) => permits(settings, key, "write"));
  if (!editable) return (
    <fieldset disabled style={{ border: 0, padding: 0, minWidth: 0 }}>
      <QaWizardReview draft={toDraft(snapshot, snapshot)} snapshot={snapshot} company={companyLabel(company)}
        enabled={snapshot.isEnabled} onEnabled={() => {}} approved={false} onApproved={() => {}} saving={false} />
    </fieldset>
  );

  if (saved) return (
    <div className="qa-settings-form">
      <h3 ref={heading} tabIndex={-1} className="qa-success-text" role="status">
        {t("QA profile saved")} · {companyLabel(company)}
      </h3>
      <p>{snapshot.profileName} · {snapshot.isEnabled ? t("Enabled") : t("Disabled")}</p>
      <p className="qa-settings-status">{t("Existing calls keep their current QA score until recalculated.")}</p>
      <div className="modal-actions">
        <button type="button" className="secondary-button" onClick={restart}>{t("Start again")}</button>
      </div>
    </div>
  );

  return (
    <>
      <h3 className="qa-setup-step" tabIndex={-1} ref={heading}>
        <span className="qa-settings-status">{step + 1} / {steps.length}</span> {t(steps[step])}
      </h3>
      <div hidden={step !== 0}>
        <QaWizardSource settings={settings} company={company} snapshot={snapshot}
          onDirty={() => setDirty(true)} onResume={draft ? () => go(1) : undefined}
          onDraft={(value, editCurrent) => {
            setDraft(value);
            setDirty(true);
            setEnabled(editCurrent && snapshot.isEnabled);
            go(1);
          }} />
      </div>
      {draft && step === 1 && <QaWizardGuidance draft={draft} onChange={setDraft} />}
      {draft && step === 2 && <QaWizardScorecard draft={draft} onChange={setDraft} />}
      {draft && step === 3 && (
        <QaWizardReview draft={draft} snapshot={snapshot} company={companyLabel(company)}
          enabled={enabled} onEnabled={(value) => { setEnabled(value); setApproved(false); }}
          approved={approved} onApproved={setApproved} saving={saving} />
      )}
      {error && <p role="alert" className="error-text">{error}</p>}
      {conflict && (
        <div className="editor-group-head">
          <p className="qa-settings-status">{t("The profile has changed. Download your draft before reloading.")}</p>
          <button type="button" className="secondary-button" onClick={() => {
            if (window.confirm(t("Discard your unsaved QA profile changes?"))) restart();
          }}>{t("Reload profile")}</button>
        </div>
      )}
      {step > 0 && (
        <div className="modal-actions">
          <button type="button" className="secondary-button" disabled={saving} onClick={() => go(step - 1)}>{t("Back")}</button>
          {step < 3 ? <button type="button" onClick={advance}>{t("Next")}</button> : (
            <button type="button" onClick={() => void save()} disabled={saving || conflict || (snapshot.isConfigured && !approved)}>
              {saving ? t("Saving...") : t("Save profile")}
            </button>
          )}
        </div>
      )}
    </>
  );
}

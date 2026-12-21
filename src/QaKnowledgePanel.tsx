import { useEffect, useState, type ReactNode } from "react";
import { request, type RequestError } from "./api";
import { useI18n, type TranslationKey } from "./i18n";
import { KnowledgeCallReview } from "./KnowledgeCallReview";
import {
  knowledgeCharacters, knowledgeLimitLabels, knowledgeLimits, type KnowledgeEntry,
} from "./knowledgeLimits";
import { QaKnowledgeImport } from "./QaKnowledgeImport";
import { getWizardCompanies, type WizardCompany } from "./qaWizardApi";
import type { AppSettings } from "./types";
import "./QaKnowledgePanel.css";

type KnowledgeBase = {
  companyId: number;
  version: number;
  automaticEnabled: boolean;
  canEdit: boolean;
  entries: KnowledgeEntry[] | null;
  entryCount: number;
  available: boolean;
  provider: string;
  model: string;
  providerChanged: boolean;
  redactionEnabled: boolean;
};
type Draft = { entries: KnowledgeEntry[]; automaticEnabled: boolean };
type Props = { settings: AppSettings; onClose: () => void };

const options = { cache: "no-store", redirect: "error", credentials: "omit" } as const;
const label = ({ name, id }: WizardCompany) => `${name} (#${id})`;

async function loadBase(settings: AppSettings, id: number, init: RequestInit) {
  const base = await request<KnowledgeBase>(settings, `/api/companies/${id}/knowledge-base`, { ...options, ...init });
  if (base.companyId !== id || !Number.isSafeInteger(base.version) || typeof base.canEdit !== "boolean" ||
      (base.canEdit && !Array.isArray(base.entries))) throw new Error("Invalid knowledge base response");
  return base;
}

function validationError(draft: Draft, available: boolean): TranslationKey | null {
  if (draft.automaticEnabled && !draft.entries.length) return "Add approved text before enabling automatic checks.";
  if (draft.automaticEnabled && !available) return "Configure the QA model before enabling automatic checks.";
  const titles = new Set<string>();
  for (const entry of draft.entries) {
    const title = entry.title.trim().toLowerCase();
    if (!title || titles.has(title) || entry.title.length > knowledgeLimits.title || !entry.text.trim())
      return "Each entry needs a unique title and approved text.";
    titles.add(title);
  }
  return draft.entries.length > knowledgeLimits.entries || knowledgeCharacters(draft.entries) > knowledgeLimits.characters
    ? "Use up to {{maxEntries}} entries and {{maxCharacters}} characters including titles." : null;
}

export function QaProfileHeader({ knowledge = false, onSwitch, busy, children }: {
  knowledge?: boolean; onSwitch?: () => void; busy?: boolean; children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <>
      <div className="qa-wizard-heading">
        <div className="section-heading">
          <h2>{t("Company QA Profile")}</h2>
          <p>{knowledge
            ? t("Check agent statements against approved policies. Customer speech provides context. QA scores stay unchanged.")
            : t("Configure the business rules and weighted questions used to score company conversations.")}</p>
        </div>
        {children}
      </div>
      {onSwitch && (
        <div className="qa-knowledge-actions qa-knowledge-tabs" role="group" aria-label={t("Company QA Profile")}>
          <button type="button" aria-pressed={!knowledge} disabled={busy} onClick={knowledge ? onSwitch : undefined}>
            {t("QA scoring")}
          </button>
          <button type="button" aria-pressed={knowledge} disabled={busy} onClick={!knowledge ? onSwitch : undefined}>
            {t("Knowledge checks")}
          </button>
        </div>
      )}
    </>
  );
}

export function QaKnowledgePanel({ settings, onClose }: Props) {
  const { t, formatNumber } = useI18n();
  const limitLabels = knowledgeLimitLabels(formatNumber);
  // The parent keys this panel by user, session, API and home company. Changing the
  // selected policy owner must never change the identity used for requests.
  const [session] = useState(settings);
  const home = Number(session.companyId);
  const [selected, setSelected] = useState(home);
  const [companies, setCompanies] = useState<WizardCompany[]>([]);
  const [canSelect, setCanSelect] = useState(false);
  const [listError, setListError] = useState(false);
  const [listAttempt, setListAttempt] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [base, setBase] = useState<KnowledgeBase>();
  const [draft, setDraft] = useState<Draft>();
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState<"save" | "import" | null>(null);
  const [error, setError] = useState<TranslationKey>();
  const [conflict, setConflict] = useState(false);
  const [saved, setSaved] = useState(false);
  const ownCompany = selected === home;
  const company = companies.find(item => item.id === selected);
  const companyLabel = company ? label(company) : session.companyName
    ? label({ name: session.companyName, id: home }) : t("Company {{companyId}}", { companyId: home });
  const dirty = !!draft && (base?.automaticEnabled !== draft.automaticEnabled ||
    base?.entries?.length !== draft.entries.length || draft.entries.some((entry, i) => {
      const original = base?.entries?.[i];
      return entry.title !== original?.title || entry.text !== original?.text;
    }));

  useEffect(() => {
    const controller = new AbortController();
    loadBase(session, selected, { signal: controller.signal }).then(value => {
      if (controller.signal.aborted) return;
      if (selected === home) setCanSelect(home === 1 && value.canEdit);
      setBase(value);
      if (value.canEdit) setDraft({ entries: value.entries!, automaticEnabled: value.automaticEnabled });
    }).catch(() => {
      if (!controller.signal.aborted) setError("Unable to load this company's knowledge base.");
    });
    return () => controller.abort();
  }, [session, home, selected, attempt]);

  useEffect(() => {
    if (!canSelect) return;
    const controller = new AbortController();
    getWizardCompanies(session, controller.signal).then(list => {
      if (controller.signal.aborted) return;
      if (!Array.isArray(list) || !list.some(c => c.id === home)) throw new Error("Missing home company");
      setCompanies(list.filter(c => Number.isSafeInteger(c.id) && c.id > 0));
    }).catch(() => { if (!controller.signal.aborted) setListError(true); });
    return () => controller.abort();
  }, [canSelect, session, home, listAttempt]);

  useEffect(() => {
    if (!dirty && busy !== "import") return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy]);

  const mayLeave = () => !busy && (!dirty || window.confirm(t("Discard unsaved knowledge changes?")));
  function reload(next: number) {
    if (next !== home && (!canSelect || !companies.some(c => c.id === next))) return;
    if (!mayLeave()) return;
    setSelected(next);
    setAttempt(n => n + 1);
    setBase(undefined);
    setDraft(undefined);
    setConflict(false);
    setReview(false);
    setError(undefined);
    setSaved(false);
  }

  function edit(next: Draft) {
    setDraft(next);
    setSaved(false);
    if (!conflict) setError(undefined);
  }

  async function save() {
    if (!base?.canEdit || base.companyId !== selected || !draft || busy || conflict) return;
    const invalid = validationError(draft, base.available);
    if (invalid) return setError(invalid);
    if (base.entryCount && !draft.entries.length && !window.confirm(t("Save an empty knowledge base for {{company}}?", { company: companyLabel }))) return;
    setBusy("save");
    setError(undefined);
    setSaved(false);
    try {
      const updated = await loadBase(session, selected, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          version: base.version, automaticEnabled: draft.automaticEnabled,
          entries: draft.entries.map(e => ({ title: e.title.trim(), text: e.text.trim() })),
          expectedProvider: base.provider, expectedModel: base.model, redactionEnabled: base.redactionEnabled,
        }),
      });
      if (!updated.canEdit) throw new Error("Lost access");
      setBase(updated);
      setDraft({ entries: updated.entries!, automaticEnabled: updated.automaticEnabled });
      setSaved(true);
    } catch (failure) {
      const outdated = (failure as RequestError)?.status === 409;
      setConflict(outdated);
      setError(outdated ? "The knowledge base or model changed. Copy your edits before reloading."
        : "Could not save the knowledge base. Your edits are still here.");
    } finally {
      setBusy(null);
    }
  }

  const canRun = !!base?.available && !base.providerChanged && base.entryCount > 0 && !dirty && !conflict;
  const reviewing = ownCompany && base && (!base.canEdit || review);
  const characterCount = draft ? knowledgeCharacters(draft.entries) : 0;

  return (
    <section className="panel qa-settings-panel qa-knowledge" aria-label={t("Knowledge checks")}>
      <QaProfileHeader knowledge busy={!!busy} onSwitch={() => { if (mayLeave()) onClose(); }} />
      <div className="qa-knowledge-owner">
        {canSelect && companies.length > 1 ? (
          <label>
            <span>{t("Company")}</span>
            <select value={selected} disabled={!!busy} onChange={e => reload(Number(e.target.value))}>
              {companies.map(c => <option key={c.id} value={c.id}>{label(c)}</option>)}
            </select>
          </label>
        ) : <strong>{companyLabel}</strong>}
        {listError && <div role="alert">{t("Could not load the company list.")}{" "}
          <button type="button" onClick={() => { setListError(false); setListAttempt(a => a + 1); }}>{t("Retry")}</button>
        </div>}
        {base && <small>{t("Knowledge base v{{version}}", { version: base.version })}</small>}
      </div>
      {!base && !error && <p role="status">{t("Loading…")}</p>}
      {base && (
        <>
          {base.canEdit && ownCompany && (
            <div className="qa-knowledge-actions">
              <button type="button" aria-pressed={!review} disabled={!!busy} onClick={() => setReview(false)}>{t("Policies and FAQs")}</button>
              <button type="button" aria-pressed={review} disabled={!!busy} onClick={() => setReview(true)}>{t("Review calls")}</button>
            </div>
          )}
          <div className="qa-knowledge-notice">
            <strong>{base.available ? `${base.provider} / ${base.model}` : t("QA model unavailable")}</strong>
            <p>{t("Each check sends all saved policies to this QA model in batches of up to {{batchCharacters}} characters. Each batch includes the same speaker turns and may incur a separate charge. Larger knowledge bases take longer to check.", limitLabels)}</p>
            <p>{base.redactionEnabled ? t("External redaction applies to speaker turns only.")
              : t("Redaction is off. Speaker turns may contain personal data.")}</p>
            {base.providerChanged && <p role="alert">{t("Checks are paused. An administrator must review the processing settings and save the knowledge base again.")}</p>}
          </div>
          {reviewing && (
            <>
              {dirty && <p>{t("Save your changes before checking calls.")}</p>}
              {!base.entryCount && <p>{t("Add approved text to start checking calls.")}</p>}
              <KnowledgeCallReview settings={session} version={base.version} canRun={canRun} />
            </>
          )}
          {base.canEdit && !reviewing && draft && (
            <form onSubmit={event => { event.preventDefault(); void save(); }}>
              <fieldset disabled={!!busy}>
                <div className="qa-knowledge-owner">
                  <label className="qa-knowledge-toggle">
                    <input type="checkbox" checked={draft.automaticEnabled}
                      onChange={e => edit({ ...draft, automaticEnabled: e.target.checked })} />
                    {t("Check new calls automatically")}
                  </label>
                  <small>{t("Only calls created after activation are checked on completion.")}</small>
                </div>
              </fieldset>
              <QaKnowledgeImport
                key={selected}
                settings={session}
                companyId={selected}
                entries={draft.entries}
                disabled={!!busy || conflict || base.companyId !== selected}
                onBusy={importing => {
                  setBusy(importing ? "import" : null);
                  if (importing) { setError(undefined); setSaved(false); }
                }}
                onAppend={entries => edit({ ...draft, entries })}
              />
              <fieldset disabled={!!busy}>
                <div className="qa-knowledge-actions">
                  <button type="button" className="secondary-button" disabled={draft.entries.length >= knowledgeLimits.entries}
                    onClick={() => edit({ ...draft, entries: [...draft.entries, { title: "", text: "" }] })}>{t("Add entry")}</button>
                  <small>{t("{{entries}} / {{maxEntries}} entries · {{characters}} / {{maxCharacters}} characters including titles", {
                    ...limitLabels, entries: formatNumber(draft.entries.length), characters: formatNumber(characterCount),
                  })}</small>
                </div>
                {draft.entries.map((entry, i) => {
                  const change = (patch: Partial<KnowledgeEntry>) => edit({
                    ...draft, entries: draft.entries.map((item, index) => index === i ? { ...item, ...patch } : item),
                  });
                  return (
                    <article className="qa-knowledge-entry" key={i}>
                      <label>{t("Title")} {i + 1}
                        <input value={entry.title} maxLength={knowledgeLimits.title} onChange={e => change({ title: e.target.value })} />
                      </label>
                      <label>{t("Approved text")} {i + 1}
                        <textarea value={entry.text} rows={5} onChange={e => change({ text: e.target.value })} />
                      </label>
                      <button type="button" className="secondary-button" onClick={() => {
                        if ((!entry.title && !entry.text) || window.confirm(t("Remove this entry from the draft?")))
                          edit({ ...draft, entries: draft.entries.filter((_, index) => index !== i) });
                      }}>{t("Remove")}</button>
                    </article>
                  );
                })}
                <div className="qa-knowledge-actions">
                  <button type="submit" disabled={conflict || (!dirty && !base.providerChanged)}>
                    {busy === "save" ? t("Saving…") : t("Save knowledge base")}
                  </button>
                  <button type="button" className="secondary-button" onClick={() => reload(selected)}>{t("Reload settings")}</button>
                  <small>{companyLabel}</small>
                  {dirty && <small>{t("Unsaved changes")}</small>}
                </div>
              </fieldset>
            </form>
          )}
          {saved && <p role="status">{t("Knowledge base saved for {{company}}.", { company: companyLabel })}</p>}
        </>
      )}
      {error && <div role="alert" className="error-text">{t(error, limitLabels)}{" "}
        {!base && <button type="button" onClick={() => reload(selected)}>{t("Retry")}</button>}
      </div>}
    </section>
  );
}

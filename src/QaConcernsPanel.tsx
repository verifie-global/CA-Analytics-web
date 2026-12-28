import { useEffect, useState } from "react";
import { request, type RequestError } from "./api";
import { useI18n } from "./i18n";
import { QaProfileHeader } from "./QaKnowledgePanel";
import { concernCopy, realEstateTemplate } from "./qaConcernCopy";
import type { AppSettings } from "./types";
import "./QaConcernsPanel.css";

type Props = {
  settings: AppSettings;
  canEdit: boolean;
  canReport: boolean;
  onScoring: () => void;
  onKnowledge?: () => void;
};
type Rules = {
  enabled: boolean;
  industry: string;
  instructions: string;
  examples: string;
  countFollowUpAsHandled: boolean;
  version: number;
};
const outcomes = ["resolved", "followUpAgreed", "partiallyResolved", "unresolved"] as const;
const details = ["pending", "completed", "overdue", "notApplicable", "unknown", "legacy"] as const;
type Summary = Record<typeof outcomes[number] | typeof details[number] | "handled" | "eligible", number> & {
  handledRate: number | null;
  countFollowUpAsHandled: boolean;
};
const options = { cache: "no-store", redirect: "error", credentials: "omit" } as const;
const path = (s: AppSettings) => `/api/companies/${Number(s.companyId)}/customer-concerns`;

async function loadRules(session: AppSettings, init: RequestInit) {
  const value = await request<Rules>(session, path(session) + "/settings", { ...options, ...init });
  if (!Number.isSafeInteger(value.version) || value.version < 0 ||
      typeof value.enabled !== "boolean" || typeof value.countFollowUpAsHandled !== "boolean" ||
      typeof value.industry !== "string" || typeof value.instructions !== "string" || typeof value.examples !== "string")
    throw new Error("Invalid customer concern rules");
  return value;
}

function ConcernSummary({ session }: { session: AppSettings }) {
  const { t, locale, formatNumber, formatPercent } = useI18n();
  const c = concernCopy(locale);
  const [summary, setSummary] = useState<Summary>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    request<Summary>(session, path(session) + "/summary", { ...options, signal }).then(value => {
      if (signal.aborted) return;
      if (![...outcomes, ...details, "eligible", "handled"].every(key =>
        Number.isSafeInteger(value[key as keyof Summary])) ||
        (value.handledRate !== null && !Number.isFinite(value.handledRate))) throw new Error("Invalid report");
      setSummary(value);
    }).catch(() => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [session, attempt]);
  return (
    <section className="qc-summary" aria-label={c("summary")}>
      <div className="qc-row">
        <h3>{c("summary")}</h3>
        <button className="secondary-button small-button" type="button" disabled={!summary && !failed}
          onClick={() => { setSummary(undefined); setFailed(false); setAttempt(n => n + 1); }}>
          {t("Refresh")}
        </button>
      </div>
      {failed ? <p role="alert" className="error-text">{c("summaryError")}</p> :
        !summary ? <p role="status">{t("Loading…")}</p> : <>
          <dl className="qc-metrics">
            <div className="qc-rate">
              <dt>{c("handledRate")}</dt>
              <dd>{summary.handledRate === null ? "—" : formatPercent(summary.handledRate / 100, { maximumFractionDigits: 1 })}</dd>
            </div>
            {outcomes.map(key => <div key={key}><dt>{c(key)}</dt><dd>{formatNumber(summary[key])}</dd></div>)}
          </dl>
          <p className="qc-hint">{c("handled")} {formatNumber(summary.handled)} · {c("eligible")} {formatNumber(summary.eligible)} · {c(summary.countFollowUpAsHandled ? "includeFollow" : "onlyResolved")}</p>
          <details>
            <summary>{c("more")}</summary>
            <dl className="qc-breakdown">{details.map(key =>
              <div key={key}><dt>{c(key)}</dt><dd>{formatNumber(summary[key])}</dd></div>)}</dl>
          </details>
        </>}
    </section>
  );
}

export function QaConcernsPanel({ settings, canEdit, canReport, onScoring, onKnowledge }: Props) {
  const { t, locale, formatNumber } = useI18n();
  const c = concernCopy(locale);
  // The parent keys this component by authenticated company, user and token.
  const [session] = useState(settings);
  const [base, setBase] = useState<Rules>();
  const [draft, setDraft] = useState<Rules>();
  const [error, setError] = useState<"loadError" | "saveError" | "conflict">();
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const dirty = !!draft && !!base && (Object.keys(base) as (keyof Rules)[]).some(key => draft[key] !== base[key]);
  const conflict = error === "conflict";

  useEffect(() => {
    const controller = new AbortController();
    loadRules(session, { signal: controller.signal }).then(value => {
      if (controller.signal.aborted) return;
      setBase(value);
      setDraft(value);
    }).catch(() => { if (!controller.signal.aborted) setError("loadError"); });
    return () => controller.abort();
  }, [session, attempt]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function leave(action: () => void) {
    if (!saving && (!dirty || window.confirm(c("discard")))) action();
  }
  function edit(updates: Partial<Rules>) {
    if (!draft || !canEdit || saving) return;
    setDraft({ ...draft, ...updates });
    setSaved(false);
    if (!conflict) setError(undefined);
  }
  function applyTemplate() {
    if (!draft || ((draft.industry || draft.instructions || draft.examples) && !window.confirm(c("replace")))) return;
    edit(realEstateTemplate(locale));
  }
  async function save() {
    if (!canEdit || saving || conflict || !draft || !dirty) return;
    setSaving(true);
    setError(undefined);
    try {
      const updated = await loadRules(session, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      setBase(updated);
      setDraft(updated);
      setSaved(true);
    } catch (failure) {
      setError((failure as RequestError)?.status === 409 ? "conflict" : "saveError");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel qa-settings-panel qc-panel" data-i18n-skip="true" aria-label={t("Customer Concerns")}>
      <QaProfileHeader active="concerns" description={c("intro")} busy={saving}
        onScoring={() => leave(onScoring)} onKnowledge={onKnowledge && (() => leave(onKnowledge))} />
      <div className="qc-row">
        <strong>{session.companyName ? session.companyName + " (#" + session.companyId + ")" :
          t("Company {{companyId}}", { companyId: Number(session.companyId) })}</strong>
        {!canEdit && <span className="qc-hint">{c("view")}</span>}
      </div>
      {canReport && base && <ConcernSummary key={base.version} session={session} />}
      {!draft && !error && <p role="status">{t("Loading…")}</p>}
      {error && <div className="qc-row">
        <span className="error-text" role="alert">{c(error)}</span>
        {(conflict || !draft) && <button type="button" className="secondary-button small-button" onClick={() =>
          leave(() => { setBase(undefined); setDraft(undefined); setError(undefined); setAttempt(n => n + 1); })}>
          {c("reload")}
        </button>}
      </div>}
      {draft && <form onSubmit={event => { event.preventDefault(); void save(); }}>
        <fieldset disabled={!canEdit || saving}>
          <div className="qc-options">
            {(["enabled", "countFollowUpAsHandled"] as const).map((field, i) => {
              const label = c(i ? "follow" : "enabled");
              return <label className="qa-scoring-toggle" key={field}>
                <span><strong>{label}</strong><small className="qc-hint">{c(i ? "followHint" : "enabledHint")}</small></span>
                <input type="checkbox" aria-label={label} checked={draft[field]} onChange={e => edit({ [field]: e.target.checked })} />
              </label>;
            })}
          </div>
          <div className="qc-industry">
            <label>{c("industry")}
              <input type="text" value={draft.industry} maxLength={120} onChange={e => edit({ industry: e.target.value })} />
            </label>
            {canEdit && <button type="button" className="secondary-button" onClick={applyTemplate}>{c("preset")}</button>}
          </div>
          <div className="qc-inputs">
            {(["instructions", "examples"] as const).map(field => {
              const limit = field === "instructions" ? 4000 : 6000;
              return <label key={field}>
                <span className="qc-row">{c(field)}
                  <small aria-hidden="true">{formatNumber(draft[field].length)} / {formatNumber(limit)}</small>
                </span>
                <textarea rows={9} maxLength={limit} value={draft[field]} aria-label={c(field)}
                  onChange={e => edit({ [field]: e.target.value })} />
              </label>;
            })}
          </div>
          <p className="qc-hint">{c("hint")}</p>
          {canEdit && <div className="qc-row">
            <span role="status" className={saved ? "qa-success-text" : "qc-hint"}>
              {saved ? c("saved") : dirty ? c("dirty") : ""}
            </span>
            <div className="qa-knowledge-actions">
              <button type="button" className="secondary-button" disabled={!dirty} onClick={() => {
                setDraft(base); if (!conflict) setError(undefined);
              }}>{c("reset")}</button>
              <button type="submit" disabled={!dirty || conflict || saving}>{saving ? t("Saving...") : c("save")}</button>
            </div>
          </div>}
        </fieldset>
      </form>}
    </section>
  );
}

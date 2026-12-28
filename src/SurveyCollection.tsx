import { lazy, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";
import { permits } from "./permissions";
import { useStudioConfirm } from "./useStudioConfirm";
import { surveyMessages } from "./surveyMessages";
import { designerMessages } from "./designerMessages";
import { collectionMessages } from "./surveyCollectionMessages";
import { getDesign, type SurveyDesign } from "./surveysApi";
import { surveyCollectionApi, type IssuedLink, type Languages } from "./surveyCollectionApi";
import { SurveyLanguagePanel, alignTranslations } from "./SurveyLanguagePanel";
import { SurveyLinksPanel } from "./SurveyLinksPanel";
import { SurveyResultsPanel } from "./SurveyResultsPanel";
import { SurveyCampaignPanel } from "./SurveyCampaignPanel";
import { SurveyFeedbackPanel } from "./SurveyFeedbackPanel";
import { feedbackMessages } from "./surveyFeedbackMessages";
import { campaignMessages } from "./surveyCampaignMessages";
import type { AppSettings } from "./types";
import "./surveyCollection.css";

const SurveyLinkManagement = lazy(() => import("./SurveyLinkManagement"));

type Props = {
  managing?: boolean; onManage?: (active: boolean) => void;
  settings: AppSettings; id: string; onClose: () => void;
  onDenied: (status: number) => void; onDirtyChange?: (dirty: boolean) => void;
};

const tabs = ["links", "languages", "campaigns", "results", "feedback"] as const;
type Tab = typeof tabs[number];
type Snapshot = { design: SurveyDesign; languages: Languages };

export function SurveyCollection({ settings, id, onClose, onDenied, onDirtyChange, managing, onManage }: Props) {
  const { locale } = useI18n();
  const common = surveyMessages(locale);
  const designer = designerMessages(locale);
  const t = collectionMessages(locale);
  const campaigns = permits(settings, "surveyCampaigns", "read");
  const feedback = permits(settings, "surveys") && permits(settings, "surveyResponses") && permits(settings, "surveyFeedback");
  const [panelDirty, setPanelDirty] = useState(false);
  const { dialog, ask, discard } = useStudioConfirm();
  const modal = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<Tab>("links");
  const [reload, setReload] = useState(0);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [draft, setDraft] = useState<Languages["translations"]>({});
  const [issued, setIssued] = useState<IssuedLink>();
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<"conflict" | "missing" | "error" | "saveError">();
  const survey = snapshot?.design.survey;
  const api = surveyCollectionApi(settings, id);
  const editable = survey?.status === "draft" && permits(settings, "surveys", "write");
  const translationDirty = !!snapshot && JSON.stringify(draft) !== JSON.stringify(snapshot.languages.translations);
  const feedbackEditable = survey?.status === "draft" && feedback && permits(settings, "surveyFeedback", "write");
  const dirty = translationDirty || panelDirty;
  const changed = useRef(onDirtyChange);
  changed.current = onDirtyChange;

  useLayoutEffect(() => {
    if (managing) return;
    const el = modal.current!;
    if (el.showModal) el.showModal();
    else el.open = true;
    return () => el.close?.();
  }, [managing]);

  useEffect(() => {
    changed.current?.(dirty);
    const guard = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    if (dirty) window.addEventListener("beforeunload", guard);
    return () => {
      changed.current?.(false);
      window.removeEventListener("beforeunload", guard);
    };
  }, [dirty]);

  function fail(error: unknown, saving: boolean) {
    const status = (error as { status?: number })?.status;
    if (status === 401 || status === 403) onDenied(status);
    else if (status === 409) setProblem("conflict");
    else if (status === 404) setProblem("missing");
    else setProblem(saving ? "saveError" : "error");
  }

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([getDesign(settings, id, signal), api.languages(signal)]).then(([design, languages]) => {
      if (signal.aborted) return;
      if (design.survey.version !== languages.version) return setProblem("conflict");
      const translations = alignTranslations(design, languages.translations);
      setSnapshot({ design, languages: { ...languages, translations } });
      setDraft(translations);
    }).catch(error => { if (!signal.aborted) fail(error, false); });
    return () => controller.abort();
  }, [settings, id, reload]);

  function close() {
    if (!busy) discard(dirty, onClose);
  }
  function refresh() {
    discard(dirty, () => {
      setPanelDirty(false);
      setProblem(undefined);
      setSnapshot(undefined);
      setSaved(false);
      setReload(reload + 1);
    });
  }
  async function mutate<T>(send: () => Promise<T>, apply: (result: T) => void) {
    if (!editable || busy || problem === "missing" || problem === "conflict") return;
    setBusy(true);
    setSaved(false);
    setProblem(undefined);
    try {
      const result = await send();
      if (modal.current) apply(result);
    } catch (error) {
      if (modal.current) fail(error, true);
    } finally { setBusy(false); }
  }
  function save() {
    if (!snapshot) return;
    const { design, languages } = snapshot;
    void mutate(() => api.save(languages.version, alignTranslations(design, draft)), result => {
      const translations = alignTranslations(design, result.translations);
      setSnapshot({ design: { ...design, survey: { ...design.survey, version: result.version } },
        languages: { ...result, translations } });
      setDraft(translations);
      setSaved(true);
    });
  }
  function revoke(linkId: string) {
    ask(t("confirmRevoke") + " · " + linkId.slice(0, 8), t("revoke"), () => {
      void mutate(() => api.revoke(linkId), () => {
        if (issued?.link.id === linkId) setIssued(undefined);
        setRevision(revision + 1);
      });
    });
  }
  if (managing && survey) {
    return <SurveyLinkManagement settings={settings} id={id} name={survey.name} editable={editable}
      onDenied={onDenied} onBack={() => onManage?.(false)} onChanged={() => {
        setIssued(undefined);
        setRevision(value => value + 1);
      }} />;
  }
  return <dialog ref={modal} className="modal-card sc-dialog" aria-labelledby="sc-title" data-i18n-skip
    onCancel={event => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      close();
    }}>
    <header className="sc-row sc-header">
      <div>
        {survey && <small>{common(survey.defaultLanguage)} · {t("version")} {snapshot?.languages.version}</small>}
        <h2 id="sc-title">{survey?.name ?? common("survey")}</h2>
      </div>
      {survey && <span role="status">{!(tab === "feedback" ? feedbackEditable : editable)
        ? designer("readOnly") : dirty ? designer("unsaved") : saved ? t("saved") : null}</span>}
      <button className="call-dialog-close" aria-label={common("close")} disabled={busy} onClick={close}>×</button>
    </header>
    <nav className="ac-tabs" aria-label={common("survey")}>
      {tabs.filter(name => (name !== "campaigns" || campaigns) && (name !== "feedback" || feedback))
        .map(name => <button key={name} disabled={busy}
        aria-current={name === tab ? "page" : undefined} onClick={() => {
          if (name !== tab) discard(panelDirty, () => {
            setPanelDirty(false); setTab(name); setSaved(false);
          });
        }}>{name === "campaigns" ? campaignMessages(locale)("campaigns") :
            name === "feedback" ? feedbackMessages(locale)("feedback") : t(name)}</button>)}
    </nav>
    {problem && <div className="sv-actions" role="alert">
      {problem === "missing" || problem === "conflict" ? designer(problem) : common(problem)}
      {problem !== "missing" && <button className="secondary-button small-button" onClick={refresh}>{common("refresh")}</button>}
    </div>}
    {!snapshot && !problem && <p role="status">{common("loading")}</p>}
    {snapshot && <fieldset key={tab} className="sc-stack sc-view" disabled={busy || problem === "missing" || problem === "conflict"}>
      {tab === "links" && <>
        {snapshot.languages.stale && <div role="alert">{t("stale")}</div>}
        <SurveyLinksPanel viewAll={() => onManage?.(true)} api={api} baseUrl={settings.baseUrl} editable={editable} review={dirty || snapshot.languages.stale}
          empty={!snapshot.design.questions.length} issued={issued} revision={revision} onDenied={onDenied}
          issue={days => void mutate(() => api.issue(snapshot.languages.version, days), result => {
            setIssued(result);
            setRevision(revision + 1);
          })}
          hide={() => setIssued(undefined)} revoke={revoke} languages={() => setTab("languages")} />
      </>}
      {tab === "languages" && <SurveyLanguagePanel design={snapshot.design} translations={draft}
        preview={settings.userId && !settings.apiToken ? api.previewTranslation : undefined}
        changed={snapshot.languages.changed} original={snapshot.languages.translations} onDenied={onDenied}
        stale={snapshot.languages.stale} editable={editable} dirty={dirty} ask={ask} onSave={save}
        onChange={next => { setDraft(next); setSaved(false); }} />}
      {tab === "campaigns" && campaigns && <SurveyCampaignPanel settings={settings} id={id}
        version={snapshot.languages.version} languages={[snapshot.design.survey.defaultLanguage,
          ...(["en", "hy", "ru"] as const).filter(code => snapshot.languages.translations[code])]}
        ready={!translationDirty && !snapshot.languages.stale && snapshot.design.questions.length > 0}
        editable={editable && permits(settings, "surveyCampaigns", "write")}
        releaseCodes={survey?.status === "archived" && permits(settings, "surveys", "write") &&
          permits(settings, "surveyCampaigns", "write")}
        dirty={panelDirty} onDirty={setPanelDirty} onDenied={onDenied} setBusy={setBusy}
        ask={ask} discard={discard} />}
      {tab === "feedback" && feedback && <SurveyFeedbackPanel settings={settings} id={id}
        editable={feedbackEditable} dirty={panelDirty} onDirty={setPanelDirty}
        setBusy={setBusy} onDenied={onDenied} discard={discard} />}
      {tab === "results" && <SurveyResultsPanel api={api} onDenied={onDenied}
        individual={permits(settings, "surveyResponses", "read")} />}
    </fieldset>}
    {dialog}
  </dialog>;
}

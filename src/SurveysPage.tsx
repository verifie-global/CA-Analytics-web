import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { useI18n } from "./i18n";
import { useStudioConfirm } from "./useStudioConfirm";
import { SurveyCustomers, customerText } from "./SurveyCustomers";
import { permits } from "./permissions";
import { PublicationBadge } from "./PublicationBadge";
import { surveyMessages, type SurveyText } from "./surveyMessages";
import { collectionMessages } from "./surveyCollectionMessages";
import {
  changeSurveyStatus, getSurveys, saveSurvey, surveyPageSize,
  type Survey, type SurveyDraft, type SurveyFilter, type SurveyList,
} from "./surveysApi";
import type { AppSettings, LocaleCode } from "./types";
import "./surveys.css";

const SurveyLinkManagement = lazy(() => import("./SurveyLinkManagement"));
const SurveyDesigner = lazy(() => import("./SurveyDesigner"));
const SharedSources = lazy(() => import("./NpsIntegrations").then(m => ({ default: m.NpsIntegrations })));
const SurveyImportMonitor = lazy(() => import("./SurveyImportMonitor"));
const SurveyAnalyticsPanel = lazy(() => import("./SurveyAnalyticsPanel"));
const SurveyCollection = lazy(() => import("./SurveyCollection").then(m => ({ default: m.SurveyCollection })));

type Props = { settings: AppSettings; onUnauthorized: () => void; onDirtyChange?: (dirty: boolean) => void };
type Selection =
  | { mode: "create"; item?: undefined }
  | { mode: "edit" | "details" | "status"; item: Survey };

const paths = {
  link: "M10 14l4-4m-1-4 2-2a4.3 4.3 0 0 1 6 6l-4 4a4.3 4.3 0 0 1-6 0m2-4a4.3 4.3 0 0 0-6 0l-4 4a4.3 4.3 0 1 0 6 6l2-2",
  results: "M4 4v16h16M9 15v-4m5 4V5m5 10V8",
  design: "M4 4h16v16H4zM9 4v16M12 9h5M12 13h4",
  survey: "M9 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3M9 3h6v4H9zM8 13l2 2 5-5M8 18h8",
  plus: "M12 5v14M5 12h14",
  refresh: "M20 11a8 8 0 1 0-2 6M20 4v7h-7",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6",
  close: "M6 6l12 12M6 18 18 6",
  archive: "M3 4h18v5H3zM5 9v11h14V9M10 13h4",
  restore: "M4 10a8 8 0 1 1 2 8M4 4v6h6M12 8v5l3 2",
  edit: "M15 5l4 4M4 20l5-1 12-12-4-4L5 15z",
};

function Icon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24"><path d={paths[name]} /></svg>;
}

function When({ value }: { value: string }) {
  const { intlLocale } = useI18n();
  return <time dateTime={value}>{new Date(value).toLocaleString(intlLocale, {
    dateStyle: "medium", timeStyle: "short",
  })}</time>;
}

function SurveyDialog({ selection, settings, onSuccess, onClose, onDenied }: {
  selection: Selection;
  settings: AppSettings;
  onSuccess: (message: SurveyText) => void;
  onClose: (refresh?: boolean) => void;
  onDenied: (status: number) => void;
}) {
  const { locale } = useI18n();
  const t = surveyMessages(locale);
  const { mode, item } = selection;
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<SurveyDraft>(item ?? { name: "", description: "", defaultLanguage: locale });
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<"saveError" | "conflict">();
  const editing = mode === "create" || mode === "edit";
  const archive = item?.status === "draft";
  const title = mode === "details" ? "details" : mode === "create" ? "new" :
    mode === "edit" ? "editSurvey" : archive ? "archiveTitle" : "restoreTitle";
  const action = mode === "create" ? "save" : mode === "edit" ? "saveChanges" : archive ? "archive" : "restore";

  useEffect(() => {
    const element = ref.current!;
    if (element.showModal) element.showModal();
    else element.open = true;
    element.querySelector("input")?.focus();
    return () => element.close?.();
  }, []);

  const valid = !!draft.name.trim() && draft.name.trim().length <= 160 && draft.description.length <= 1000;
  const close = () => { if (!busy) onClose(!!issue); };
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (mode === "details" || !permits(settings, "surveys", "write") || busy || issue === "conflict") return;
    if (editing && !valid) return;
    setBusy(true);
    setIssue(undefined);
    try {
      if (mode === "status") await changeSurveyStatus(settings, item);
      else await saveSurvey(settings, draft, item);
      if (ref.current) onSuccess(editing ? "saved" : archive ? "moved" : "restored");
    } catch (error) {
      if (!ref.current) return;
      const status = (error as { status?: number })?.status;
      if (status === 401 || status === 403) onDenied(status);
      else setIssue(status === 409 || status === 404 ? "conflict" : "saveError");
    } finally {
      setBusy(false);
    }
  }

  return <dialog className="modal-card sv-dialog" aria-labelledby="sv-heading" ref={ref}
    onCancel={event => { event.preventDefault(); close(); }}>
    <header className="modal-heading">
      <h2 id="sv-heading">{t(title)}</h2>
      <button className="secondary-button sv-icon" aria-label={t("close")} disabled={busy} onClick={close}>
        <Icon name="close" />
      </button>
    </header>
    {mode === "details" ? <div className="sv-details">
      <strong>{item.name}</strong>
      {item.description && <p>{item.description}</p>}
      <dl>
        <dt>{t("publication")}</dt><dd><PublicationBadge survey={item} /></dd>
        <dt>{t("savedVersion")}</dt><dd>v{item.version}</dd>
        {item.publishedVersion != null && <>
          <dt>{t("publishedVersion")}</dt><dd>v{item.publishedVersion}</dd>
        </>}
        <dt>{t("language")}</dt><dd>{t(item.defaultLanguage)}</dd>
        <dt>{t("created")}</dt><dd><When value={item.createdAt} /></dd>
        <dt>{t("updated")}</dt><dd><When value={item.updatedAt} /></dd>
      </dl>
    </div> : <form onSubmit={submit}>
      {editing ? <fieldset disabled={busy}>
        <label>{t("name")}
          <input type="text" required readOnly={issue === "conflict"} maxLength={160} value={draft.name}
            onChange={e => setDraft({ ...draft, name: e.target.value })} />
        </label>
        <label>{t("language")}
          <select disabled={issue === "conflict"} value={draft.defaultLanguage}
            onChange={e => setDraft({ ...draft, defaultLanguage: e.target.value as LocaleCode })}>
            {(["en", "hy", "ru"] as const).map(code => <option key={code} value={code}>{t(code)}</option>)}
          </select>
        </label>
        <label>{t("description")}
          <textarea readOnly={issue === "conflict"} rows={4} value={draft.description} maxLength={1000} placeholder={t("optional")}
            onChange={e => setDraft({ ...draft, description: e.target.value })} />
          <small aria-hidden="true">{draft.description.length} / 1000</small>
        </label>
      </fieldset> : <div className="sv-details">
        <strong>{item.name}</strong>
        <p>{t(archive ? "archiveHint" : "restoreHint")}</p>
      </div>}
      {issue && <p role="alert">{t(issue)}</p>}
      <footer className="sv-actions">
        {issue === "conflict" ? <button type="button" onClick={close}>{t("reload")}</button> : <>
          <button type="button" className="secondary-button" onClick={close} disabled={busy}>{t("cancel")}</button>
          <button type="submit" disabled={busy || (editing && !valid)}>{t(busy ? "saving" : action)}</button>
        </>}
      </footer>
    </form>}
  </dialog>;
}

export function SurveysPage(props: Props) {
  const { settings } = props;
  if (!permits(settings, "surveys")) return null;
  const write = permits(settings, "surveys", "write");
  const identity = [settings.baseUrl, settings.companyId, settings.userId, settings.accessToken, write,
    permits(settings, "surveyResponses"), permits(settings, "surveyCampaigns"), permits(settings, "surveyCampaigns", "write"),
    permits(settings, "surveyFeedback"), permits(settings, "surveyFeedback", "write"), permits(settings, "exports")];
  return <Workspace key={JSON.stringify(identity)} {...props} write={write} />;
}

function Workspace({ settings, onUnauthorized, write, onDirtyChange }: Props & { write: boolean }) {
  const { locale } = useI18n();
  const t = surveyMessages(locale);
  const manageLinks = collectionMessages(locale)("viewAllLinks");
  const [session] = useState(settings);
  const monitor = permits(session, "surveyCampaigns");
  const { discard, dialog } = useStudioConfirm();
  const sourceDirty = useRef(false);
  const [savingSource, setSavingSource] = useState(false);
  function markSource(value: boolean) {
    sourceDirty.current = value;
    onDirtyChange?.(value);
  }
  useEffect(() => {
    const leave = (event: BeforeUnloadEvent) => {
      if (sourceDirty.current) { event.preventDefault(); event.returnValue = ""; }
    };
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, []);
  const [panel, setPanel] = useState<"list" | "analytics" | "imports" | "sources" | "customers">(() => {
    const tab = new URLSearchParams(window.location.search).get("tab");
    return tab === "analytics" || (monitor && (tab === "imports" || tab === "sources" || tab === "customers")) ? tab : "list";
  });
  const unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;
  const [filter, setFilter] = useState<SurveyFilter>({ status: "draft", page: 1, q: "" });
  const [search, setSearch] = useState("");
  const [data, setData] = useState<SurveyList>();
  const [error, setError] = useState<"error" | "denied">();
  const [notice, setNotice] = useState<SurveyText>();
  const [selection, setSelection] = useState<Selection>();
  const [designId, setDesignId] = useState<string>();
  const [collectionId, setCollectionId] = useState<string>();
  const [managing, setManaging] = useState(false);
  const [linkSurvey, setLinkSurvey] = useState<Survey>();
  const returningTo = useRef<string | null>(null);
  const active = filter.status === "draft";

  function denied(status: number) {
    setLinkSurvey(undefined);
    setManaging(false);
    setCollectionId(undefined);
    setDesignId(undefined);
    setSelection(undefined);
    setData(undefined);
    setError("denied");
    if (status === 401) unauthorized.current();
  }

  useEffect(() => {
    if (panel !== "list") return;
    const controller = new AbortController();
    const { signal } = controller;
    setData(undefined);
    setError(undefined);
    void getSurveys(session, filter, signal).then(result => {
      if (signal.aborted) return;
      const last = Math.max(1, Math.ceil(result.total / surveyPageSize));
      if (last < filter.page) setFilter({ ...filter, page: last });
      else setData(result);
    }).catch(reason => {
      if (signal.aborted) return;
      if (reason?.status === 401 || reason?.status === 403) denied(reason.status);
      else setError("error");
    });
    return () => controller.abort();
  }, [session, filter, panel]);

  function change(next: Partial<SurveyFilter>) {
    setNotice(undefined);
    setFilter({ ...filter, ...next });
  }
  function showPanel(next: typeof panel, after?: () => void) {
    if (savingSource || (next === "sources" && panel === next)) return;
    discard(sourceDirty.current, () => {
      selectPanel(next);
      after?.();
    });
  }
  function selectPanel(next: typeof panel) {
    const url = new URL(window.location.href);
    if (url.searchParams.get("tab") === "analytics" && next !== "analytics") {
      for (const key of ["from", "to"]) url.searchParams.delete(key);
    }
    if (next === "imports" || next === "sources" || next === "customers") url.searchParams.set("tab", next);
    else if (url.searchParams.get("tab") !== next) url.searchParams.delete("tab");
    window.history.replaceState(window.history.state, "", url);
    setData(undefined);
    setNotice(undefined);
    setPanel(next);
  }
  function showList(status: SurveyFilter["status"]) {
    showPanel("list", () => change({ status, page: panel !== "list" && filter.status === status ? filter.page : 1 }));
  }
  function clearSearch() {
    setSearch("");
    change({ q: "", page: 1 });
  }
  function saved(message: SurveyText) {
    setSelection(undefined);
    setNotice(message);
    if (selection?.mode === "create") {
      setSearch("");
      setFilter({ page: 1, status: "draft", q: "" });
    } else setFilter({ ...filter });
  }
  // Direct entry uses the list row. Only the popup needs the design and translations.
  if (linkSurvey) return <Suspense fallback={<p role="status">{t("loading")}</p>}>
    <SurveyLinkManagement settings={session} id={linkSurvey.id} name={linkSurvey.name}
      editable={write && linkSurvey.status === "draft"} onDenied={denied} backTo="surveys"
      onChanged={() => change({})}
      onBack={() => { returningTo.current = linkSurvey.id; setLinkSurvey(undefined); }} />
  </Suspense>;

  const start = (filter.page - 1) * surveyPageSize;
  const loading = !data && !error;
  const create = <button className="small-button button-with-icon" style={{ color: "#fff", backgroundColor: "var(--ink)" }}
    onClick={() => setSelection({ mode: "create" })}>
    <Icon name="plus" />{t("new")}
  </button>;
  const emptyActive = active && !filter.q && data?.total === 0;
  return <section className={managing ? undefined : "layout sv-page"}
    style={managing ? { display: "contents" } : undefined} data-i18n-skip>
    {!managing && <>
    <header className="dashboard-head">
      <div className="dashboard-head-title">
        <span className="dashboard-head-icon"><Icon name="survey" /></span>
        <h1>{t("title")}</h1>
      </div>
      {panel === "list" && <div className="sv-actions">
        <button className="secondary-button small-button button-with-icon" disabled={loading}
          onClick={() => change({})}><Icon name="refresh" />{t("refresh")}</button>
        {write && data && !emptyActive && create}
      </div>}
    </header>
    {dialog}
    <nav className="ac-tabs" aria-label={t("title")}>
      {(["draft", "archived"] as const).map(status =>
        <button key={status} disabled={savingSource} aria-current={panel === "list" && status === filter.status ? "page" : undefined}
          onClick={() => showList(status)}>{t(status === "draft" ? "active" : "archived")}</button>)}
      <button disabled={savingSource} aria-current={panel === "analytics" ? "page" : undefined}
        onClick={() => showPanel("analytics")}>{t("analytics")}</button>
      {monitor && <button disabled={savingSource} aria-current={panel === "sources" ? "page" : undefined}
        onClick={() => showPanel("sources")}>{t("importSources")}</button>}
      {monitor && <button disabled={savingSource} aria-current={panel === "imports" ? "page" : undefined}
        onClick={() => showPanel("imports")}>{t("imports")}</button>}
      {monitor && <button disabled={savingSource} aria-current={panel === "customers" ? "page" : undefined}
        onClick={() => showPanel("customers")}>{customerText(locale)[0]}</button>}
    </nav>
    {panel === "customers" && monitor ? <SurveyCustomers settings={session} /> :
      panel === "sources" && monitor ? <Suspense fallback={<p role="status">{t("loading")}</p>}>
      <div className="sc-dialog sc-campaign sv-shared-sources">
        <SharedSources settings={session} onUnauthorized={onUnauthorized} onDirty={markSource} onSaving={setSavingSource}
          write={write && permits(session, "surveyCampaigns", "write") && !!session.userId && !session.apiToken} />
      </div>
    </Suspense> : panel === "imports" && monitor ? <Suspense fallback={<p role="status">{t("loading")}</p>}>
      <SurveyImportMonitor settings={session} onUnauthorized={onUnauthorized} />
    </Suspense> : panel === "analytics" ? <Suspense fallback={<p role="status">{t("loading")}</p>}>
      <SurveyAnalyticsPanel settings={session} onUnauthorized={onUnauthorized} />
    </Suspense> : <>
    {error !== "denied" && <form className="sv-search" role="search"
      onSubmit={e => { e.preventDefault(); change({ page: 1, q: search.trim() }); }}>
      <input type="search" aria-label={t("search")} placeholder={t("search")} maxLength={160}
        value={search} onChange={e => {
          setSearch(e.target.value);
          if (!e.target.value && filter.q) clearSearch();
        }} />
      <button type="submit" className="secondary-button sv-icon" aria-label={t("search")} title={t("search")}>
        <Icon name="search" />
      </button>
      {filter.q && !!data?.total && <button className="secondary-button small-button" type="button"
        onClick={clearSearch}>{t("clear")}</button>}
    </form>}
    {notice && <p role="status" className="sv-saved">{t(notice)}</p>}
    {error ? <div role="alert" className="sv-actions">{t(error)}
      {error === "error" && <button className="secondary-button small-button" onClick={() => change({})}>
        {t("retry")}
      </button>}
    </div> : loading ? <p role="status">{t("loading")}</p> : null}
    {data && (data.items.length === 0 ? <div className="sv-empty">
      <span><Icon name={filter.q ? "search" : active ? "survey" : "archive"} /></span>
      <h2>{t(filter.q ? "noMatches" : active ? "none" : "emptyArchive")}</h2>
      {filter.q ? <button type="button" className="secondary-button small-button" onClick={clearSearch}>
        {t("clear")}
      </button> : <>
        <p>{t(active ? write ? "noneHelp" : "readOnlyHelp" : "archiveHelp")}</p>
        {write && active && create}
      </>}
    </div> : <>
      <table className="sv-table">
        <thead><tr>
          <th scope="col">{t("survey")}</th>
          <th scope="col">{t("publication")}</th>
          <th scope="col">{t("language")}</th>
          <th scope="col">{t("updated")}</th>
          <th scope="col">{t("actions")}</th>
        </tr></thead>
        <tbody>{data.items.map(item => <tr key={item.id}>
          <td><button className="sv-name" onClick={() => setSelection({ mode: "details", item })}>{item.name}</button>
            {item.description && <p>{item.description}</p>}</td>
          <td><PublicationBadge survey={item} /></td>
          <td><span className="sv-language">{t(item.defaultLanguage)}</span></td>
          <td><When value={item.updatedAt} /></td>
          <td><div className="sv-row-actions">
            <div className="sv-actions">
              <button className="secondary-button small-button button-with-icon sv-design-button"
                onClick={() => setDesignId(item.id)}>
                <Icon name="design" />{t(write && active ? "design" : "questions")}
              </button>
              <button className="secondary-button small-button button-with-icon" onClick={() => setCollectionId(item.id)}>
                <Icon name="results" />{t("collection")}
              </button>
            </div>
            <div className="sv-actions">
              <button className="secondary-button small-button button-with-icon" onClick={() => setLinkSurvey(item)}
                ref={node => {
                  if (node && returningTo.current === item.id) {
                    returningTo.current = null;
                    node.focus();
                  }
                }}>
                <Icon name="link" />{manageLinks}
              </button>
              {write && active && <button className="secondary-button small-button sv-compact" aria-label={t("edit")}
                title={t("edit")} onClick={() => setSelection({ mode: "edit", item })}><Icon name="edit" /></button>}
              {write && <button className="secondary-button small-button sv-compact"
                title={t(active ? "archive" : "restore")} aria-label={t(active ? "archive" : "restore")}
                onClick={() => setSelection({ mode: "status", item })}>
                <Icon name={active ? "archive" : "restore"} />
              </button>}
            </div>
          </div></td>
        </tr>)}</tbody>
      </table>
      <footer className="sv-actions sv-pagination">
        <span>{start + 1}–{start + data.items.length} / {data.total}</span>
        {data.total > surveyPageSize && <>
          <button className="secondary-button small-button" disabled={filter.page <= 1}
            onClick={() => change({ page: filter.page - 1 })}>{t("previous")}</button>
          <button className="secondary-button small-button" disabled={start + surveyPageSize >= data.total}
            onClick={() => change({ page: filter.page + 1 })}>{t("next")}</button>
        </>}
      </footer>
    </>)}
    {selection && <SurveyDialog selection={selection} settings={session} onDenied={denied}
      onSuccess={saved} onClose={refresh => { setSelection(undefined); if (refresh) change({}); }} />}
    {designId && <Suspense fallback={<p role="status">{t("loading")}</p>}>
      <SurveyDesigner settings={session} id={designId} onDenied={denied} onDirtyChange={onDirtyChange}
        onClose={() => { setDesignId(undefined); change({}); }} />
    </Suspense>}
    </>}
    </>}
    {collectionId && <Suspense fallback={<p role="status">{t("loading")}</p>}>
      <SurveyCollection settings={session} id={collectionId} onDenied={denied} onDirtyChange={onDirtyChange}
        managing={managing} onManage={setManaging}
        onClose={() => { setCollectionId(undefined); change({}); }} />
    </Suspense>}
  </section>;
}

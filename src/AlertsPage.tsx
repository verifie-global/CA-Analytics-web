import { useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "./i18n";
import { permits } from "./permissions";
import { alertMessages, type AlertText } from "./alertMessages";
import { intelligenceMessages } from "./AlertIntelligence";
import { AlertRuleEditor, blankRule, browserRules, UserField } from "./AlertRuleEditor";
import {
  fetchAlerts, fetchAlertHistory, fetchAlertRules, saveAlertRule, updateAlert, severities,
  type AlertAction, type AlertRule, type AlertItem, type AlertFilters, type AlertEvent,
  type AlertPage, type AlertDirectory, type AlertUser, type Severity,
} from "./alertsApi";
import type { AppSettings } from "./types";
import "./alerts.css";
import { ChurnPanel } from "./ChurnPanel";
import { churnMessages } from "./churnMessages";

type Props = {
  settings: AppSettings; onUnauthorized: () => void;
  onOpenCall: (id: string, seconds: number | null) => void;
  initialId?: number; initialConversationId?: string; onChange?: () => void;
};
type Tab = "overview" | "inbox" | "churn" | "rules" | "notifications" | "history";
type Editor = { mode: "routes" | "rule" | "import"; rule: AlertRule };
type Translate = ReturnType<typeof alertMessages>;

const pageSize = 25;
const events: Record<string, AlertText> = {
  evaluationFailed: "evaluationFailed", evaluationSkipped: "evaluationSkipped",
  open: "open", acknowledged: "acknowledged", resolved: "resolved", falsePositive: "false_positive",
  assigned: "assigned", created: "created", escalated: "escalated", delivered: "delivered", retry: "retry",
  failed: "failed", ruleCreated: "ruleCreated", ruleUpdated: "ruleUpdated", read: "read",
  active: "active", overdue: "overdue",
};
const statusLabel = (t: Translate, key: string) => Object.hasOwn(events, key) ? t(events[key]) : key;
const userName = (t: Translate, users: AlertUser[], id: number | null) =>
  id == null ? t("unassigned") : users.find(u => u.id === id)?.name ?? t("user") + " #" + id;
const due = (item: AlertItem) => item.status === "open" && Date.parse(item.dueAt) <= Date.now();
const position = (seconds: number) => Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");

function When({value}: {value: string}) {
  const {intlLocale} = useI18n();
  return <time dateTime={value}>{new Date(value).toLocaleString(intlLocale, { dateStyle: "medium", timeStyle: "short" })}</time>;
}

function SeverityBadge({level}: {level: Severity}) {
  const t = alertMessages(useI18n().locale);
  return <span className="ac-badge" data-level={level}>{t(level)}</span>;
}

function Dialog({title, children, close, busy}: {title: string; children: ReactNode; close: () => void; busy: boolean}) {
  const ref = useRef<HTMLDialogElement>(null);
  const t = alertMessages(useI18n().locale);
  useEffect(() => {
    const element = ref.current!;
    if (element.showModal) element.showModal();
    else element.open = true;
    return () => element.close?.();
  }, []);
  return <dialog ref={ref} className="modal-card ac-dialog" aria-labelledby="ac-dialog-title"
    onCancel={e => {e.preventDefault(); if (!busy) close();}}>
    <header className="modal-heading">
      <h2 id="ac-dialog-title">{title}</h2>
      <button type="button" aria-label={t("close")} disabled={busy} className="secondary-button" onClick={close}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M5 15L15 5"/></svg>
      </button>
    </header>
    {children}
  </dialog>;
}

function Activity({items, inspect}: {items: AlertEvent[]; inspect?: (id: number) => void}) {
  const t = alertMessages(useI18n().locale);
  if (!items.length) return <p className="empty-state ac-empty">{t("noHistory")}</p>;
  return <ol className="ac-timeline">
    {items.map(event => <li key={event.id}>
      <div>
        <strong>{statusLabel(t, event.action)}</strong>
        {inspect && (event.alertId ?
          <button className="ac-link" onClick={() => inspect(event.alertId!)}>{event.name} #{event.alertId}</button> :
          <span>{event.name}</span>)}
        {!!event.note && <p>{event.note}</p>}
      </div>
      <div>{!event.actor || event.actor === "System" ? t("system") : event.actor}
        <small><When value={event.createdAt} /></small></div>
    </li>)}
  </ol>;
}

function Review({item, users, settings, save, onOpenCall, busy, error, history}: {
  item: AlertItem; users: AlertUser[]; settings: AppSettings;
  save: (payload: AlertAction) => void; onOpenCall: Props["onOpenCall"];
  busy: boolean; error?: string; history: ReactNode;
}) {
  const t = alertMessages(useI18n().locale);
  const [owner, setOwner] = useState(item.assignedToId);
  const [note, setNote] = useState("");
  const change = (action: AlertAction["action"]) => save({
    version: item.version, action, note: note.trim() || undefined, ...(action === "assign" && {assignedToId: owner}),
  });
  const ai = intelligenceMessages(useI18n().locale);
  const speaker = item.speaker === "agent" || item.speaker === "customer" ? t(item.speaker) : t("unknown");
  return <div className="ac-review">
    <div className="ac-row">
      <SeverityBadge level={item.severity} />
      <strong>{statusLabel(t, item.status)}</strong>
      {item.escalatedAt && <span className="ac-urgent">{t("escalated")}</span>}
      <span>#{item.id}</span>
    </div>
    <dl>
      <div><dt>{t("detected")}</dt><dd><When value={item.createdAt} /></dd></div>
      <div><dt>{t("assignee")}</dt><dd>{userName(t, users, item.assignedToId)}</dd></div>
      <div><dt>{t("agent")}</dt><dd>{item.agent || "—"}</dd></div>
      <div><dt>{t("call")}</dt><dd>{item.conversationId}</dd></div>
      {item.status === "open" && <div><dt>{t("due")}</dt>
        <dd className={due(item) ? "ac-urgent" : ""}><When value={item.dueAt} /></dd></div>}
      {item.acknowledgedAt && <div><dt>{t("acknowledged")}</dt><dd><When value={item.acknowledgedAt} /></dd></div>}
      {item.resolvedAt && <div><dt>{statusLabel(t, item.status)}</dt><dd><When value={item.resolvedAt} /></dd></div>}
    </dl>
    {permits(settings, "calls.details") && <section className="ac-evidence">
      <h3>{item.detection === "semantic" || item.detection === "verify" ? ai(item.detection) :
        item.count ? t("matched") : t("noPhrase")}</h3>
      {!!item.term && <strong>{item.term}</strong>}
      <small>{speaker}{item.detection !== "semantic" && <> · {t("occurrences")} {item.count}</>}
        {item.confidence != null && <> · {ai("confidence")} {item.confidence}%</>}</small>
      {item.excerpt && <blockquote>{item.excerpt}</blockquote>}
      <button type="button" className="ac-link"
        onClick={() => onOpenCall(item.conversationId, item.startSeconds)}>
        {t("openCall")}{item.startSeconds != null && " · " + position(item.startSeconds)}
      </button>
    </section>}
    {item.actionText && <div><h3>{t("actionText")}</h3><p>{item.actionText}</p></div>}
    {history}
    {permits(settings, "alerts", "write") && (item.status === "open" || item.status === "acknowledged") &&
      <fieldset disabled={busy}>
        <div className="ac-assign">
          <UserField label="assignee" value={owner} users={users} onSelect={setOwner} />
          <button type="button" className="secondary-button" disabled={owner === item.assignedToId}
            onClick={() => change("assign")}>{t("assign")}</button>
        </div>
        <label>{t("addNote")}<textarea rows={2} value={note} maxLength={500} placeholder={t("noSensitive")}
          onChange={e => setNote(e.target.value)} /></label>
        <div className="ac-row">
          {item.status === "open" && <button type="button" onClick={() => change("acknowledge")}>{t("acknowledge")}</button>}
          <button type="button" className={item.status === "open" ? "secondary-button" : ""}
            onClick={() => change("resolve")}>{t("resolve")}</button>
          <button type="button" className="secondary-button" onClick={() => change("falsePositive")}>{t("markFalse")}</button>
        </div>
      </fieldset>}
    {error && <div role="alert">{error}</div>}
  </div>;
}

function Dashboard({data, filter}: {data: AlertPage; filter: (values: AlertFilters) => void}) {
  const {locale, formatNumber} = useI18n();
  const t = alertMessages(locale);
  const {stats} = data;
  const metrics: [AlertText, number, AlertFilters][] = [
    ["active", stats.open, {status: "active"}], ["criticalActive", stats.critical, {status: "active", severity: "critical"}],
    ["overdue", stats.overdue, {status: "overdue"}], ["resolved", stats.resolved, {status: "resolved"}],
    ["falseCount", stats.falsePositive, {status: "falsePositive"}],
  ];
  return <div className="score-summary-grid ac-metrics">
    {metrics.map(([label, count, filters]) => <button type="button" key={label} data-metric={label}
      onClick={() => filter(filters)}><span>{t(label)}</span><strong>{formatNumber(count)}</strong></button>)}
    <div><span>{t("avgAck")}</span><strong>{stats.averageAckMinutes == null ? "—" :
      formatNumber(stats.averageAckMinutes, {maximumFractionDigits: 1}) + " " + t("minutes")}</strong></div>
  </div>;
}

function Filters({filters, change, directory}: {
  filters: AlertFilters; change: (filters: AlertFilters) => void; directory?: AlertDirectory;
}) {
  const t = alertMessages(useI18n().locale);
  const [search, setSearch] = useState(filters.q ?? "");
  const update = (patch: AlertFilters) => change({...filters, ...patch, page: 1});
  return <form className="filters ac-filters" role="search" onSubmit={e => {e.preventDefault(); update({q: search.trim()});}}>
    <label>{t("search")}
      <span className="ac-search">
        <input type="search" maxLength={100} value={search} onChange={e => {
          setSearch(e.target.value); if (!e.target.value && filters.q) update({q: ""});
        }} />
        <button className="ac-link" aria-label={t("search")} type="submit">
          <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8" cy="8" r="5.8"/><path d="M12 12l5.6 5.6"/></svg>
        </button>
      </span>
    </label>
    <label>{t("status")}
      <select value={filters.status ?? ""} onChange={e => update({status: e.target.value})}>
        <option value="">{t("all")}</option>
        {["active", "open", "acknowledged", "overdue", "resolved", "falsePositive"].map(key =>
          <option key={key} value={key}>{statusLabel(t, key)}</option>)}
      </select>
    </label>
    <label>{t("severity")}
      <select value={filters.severity ?? ""} onChange={e => update({severity: e.target.value})}>
        <option value="">{t("all")}</option>
        {severities.map(level => <option key={level} value={level}>{t(level)}</option>)}
      </select>
    </label>
    {!!directory?.rules.length && <label>{t("rule")}
      <select value={filters.ruleId ?? ""} onChange={e => update({ruleId: Number(e.target.value) || undefined})}>
        <option value="">{t("all")}</option>
        {directory.rules.map(rule => <option key={rule.id} value={rule.id}>{rule.name}</option>)}
      </select>
    </label>}
    <label className="ac-check"><input type="checkbox" checked={!!filters.mine}
      onChange={e => update({mine: e.target.checked})} />{t("mine")}</label>
    {filters.conversationId && <span>{t("call")} · {filters.conversationId}</span>}
    <button type="button" className="secondary-button small-button" onClick={() => {setSearch(""); change({});}}>{t("clear")}</button>
  </form>;
}

function Inbox({data, inspect}: {data: AlertPage; inspect: (item: AlertItem) => void}) {
  const ai = intelligenceMessages(useI18n().locale);
  const t = alertMessages(useI18n().locale);
  return <table className="ac-table">
    <thead><tr>
      <th>{t("alert")}</th><th>{t("severity")}</th><th>{t("status")}</th><th>{t("assignee")}</th><th>{t("detected")}</th>
    </tr></thead>
    <tbody>
      {data.items.map(item => <tr key={item.id} data-severity={item.severity}>
        <td><button className="ac-link" onClick={() => inspect(item)}>
          {item.unread && <span className="ac-dot" aria-label={t("unread")} role="img"/>}
          {item.name}
        </button><small>{item.agent ? item.agent + " · " : ""}{item.conversationId}</small>
          {item.confidence != null && item.detection && <small>{ai(item.detection)} · {ai("confidence")} {item.confidence}%</small>}
        </td>
        <td data-label={t("severity")}><SeverityBadge level={item.severity} /></td>
        <td data-label={t("status")}><div>{statusLabel(t, item.status)}
          {item.escalatedAt ? <small className="ac-urgent">{t("escalated")}</small> :
            due(item) ? <small className="ac-urgent">{t("overdue")}</small> :
            item.status === "open" ? <small>{t("due")} <When value={item.dueAt} /></small> : null}</div>
        </td>
        <td data-label={t("assignee")}>{userName(t, data.users, item.assignedToId)}</td>
        <td data-label={t("detected")}><When value={item.createdAt} /></td>
      </tr>)}
    </tbody>
  </table>;
}

function RuleList({directory, routes, users, canEdit, open}: {
  directory: AlertDirectory; routes: boolean; users: AlertUser[]; canEdit: boolean;
  open: (editor: Editor) => void;
}) {
  const t = alertMessages(useI18n().locale);
  const ai = intelligenceMessages(useI18n().locale);
  if (!directory.rules.length) return <div className="empty-state ac-empty">
    <h3>{t("noRules")}</h3><p>{t(routes ? "routingMissing" : "rulesHint")}</p>
  </div>;
  return <>
    <p>{t(routes ? "routingHint" : "rulesHint")}</p>
    <table className="ac-table">
      <thead><tr>
        <th>{t("rule")}</th><th>{t("status")}</th>
        <th>{t(routes ? "recipients" : "conditions")}</th>
        <th>{t(routes ? "escalate" : "speaker")}</th>
        <th aria-label={t("view")} />
      </tr></thead>
      <tbody>
        {directory.rules.map(rule => {
          const selected = [...new Set([rule.assigneeId, ...(rule.recipientIds ?? [])].filter(x => x != null))]
            .map(id => userName(t, users, id));
          const targets = (rule.destinationIds ?? []).map(id =>
            directory.destinations.find(x => x.id === id)?.name || t("inactive") + " #" + id);
          return <tr key={rule.id}>
            <td><strong>{rule.name}</strong><small>{t("version")} {rule.version}</small></td>
            <td data-label={t("status")}>
              <span className="ac-badge" data-enabled={rule.enabled}>{t(rule.enabled ? "enabled" : "disabled")}</span>
            </td>
            {routes ? <>
              <td data-label={t("recipients")}><div>
                {selected.length > 0 && <span>{selected.join(", ")}</span>}
                {selected.length > 0 && <small>{t("inApp")}{rule.email && " · " + t("email")}</small>}
                {targets.length > 0 && <small>{targets.join(", ")}</small>}
                {!targets.length && !selected.length && t("noRouting")}
              </div></td>
              <td data-label={t("escalate")}><div>{rule.escalateToId ? userName(t, users, rule.escalateToId) : t("none")}
                <small>{rule.slaMinutes} {t("minutes")}</small>
              </div></td>
            </> : <>
              <td data-label={t("conditions")}><div>
                <SeverityBadge level={rule.severity}/>
                {rule.detection && rule.detection !== "keywords" ?
                  <small>{ai(rule.detection)} · ≥ {rule.minConfidence ?? 80}%</small> :
                  <small>{t(rule.logic === "any" ? "matchAny" : rule.logic === "absent" ? "missing" : "matchAll")}</small>}
                <span className="ac-truncate">{rule.detection === "semantic" ? rule.intent : rule.terms.join(", ")}</span>
              </div></td>
              <td data-label={t("speaker")}>{t(rule.speaker)}</td>
            </>}
            <td><button className="secondary-button small-button" onClick={() => open({mode: routes ? "routes" : "rule", rule})}>
              {t(canEdit ? routes ? "configure" : "edit" : "view")}
            </button></td>
          </tr>;
        })}
      </tbody>
    </table>
  </>;
}

export function AlertsPage(props: Props) {
  const {settings, initialId, initialConversationId} = props;
  if (!permits(settings, "calls") || !permits(settings, "alerts")) return null;
  const identity = [settings.baseUrl, settings.companyId, settings.userId, settings.accessToken,
    settings.userRole, settings.permissions, initialId, initialConversationId];
  return <Workspace key={JSON.stringify(identity)} {...props} />;
}

function Workspace({settings, onUnauthorized, onOpenCall, onChange, initialId, initialConversationId}: Props) {
  const {locale} = useI18n();
  const t = alertMessages(locale);
  const seeRules = permits(settings, "alerts.rules");
  const canEdit = permits(settings, "alerts.rules", "write");
  const seeRouting = seeRules && permits(settings, "alerts.notifications");
  const canRoute = canEdit && permits(settings, "alerts.notifications", "write");
  const seeHistory = permits(settings, "alerts.history");
  const tabs: Tab[] = ["overview", "inbox"];
  if (permits(settings, "alerts.churn") && permits(settings, "calls.details")) tabs.push("churn");
  if (seeRules) tabs.push("rules");
  if (seeRouting) tabs.push("notifications");
  if (seeHistory) tabs.push("history");

  const [tab, setTab] = useState<Tab>(initialId || initialConversationId ? "inbox" : "overview");
  const [filters, setFilters] = useState<AlertFilters>({conversationId: initialConversationId});
  const [directory, setDirectory] = useState<AlertDirectory>();
  const [data, setData] = useState<AlertPage>();
  const [history, setHistory] = useState<AlertEvent[]>();
  const [editor, setEditor] = useState<Editor>();
  const [legacy, setLegacy] = useState<AlertRule[]>();
  const [selection, setSelection] = useState<AlertItem>();
  const [deepId, setDeepId] = useState(initialId);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<AlertText>();
  const [saved, setSaved] = useState(false);
  const [modalIssue, setModalIssue] = useState<AlertText>();
  const [historyIssue, setHistoryIssue] = useState(false);
  const callbacks = useRef({onUnauthorized, onChange});
  callbacks.current = {onUnauthorized, onChange};
  const lastRead = useRef<number | undefined>(undefined);
  const [session] = useState(settings);
  const [revoked, setRevoked] = useState(false);

  function failure(reason: unknown, modal = false) {
    const status = (reason as {status?: number})?.status;
    if (status === 401) return callbacks.current.onUnauthorized();
    if (status === 403) return setRevoked(true);
    if (modal) {
      const message = reason instanceof Error ? reason.message : "";
      const known: Record<string, AlertText> = {
        "Choose an active user with access to this call and alerts.": "invalidUser",
        "Choose active recipients with calls, alerts and any required QA permissions.": "invalidUser",
        "Configure SMTP in Settings before enabling email.": "noMail",
        "Enable external redaction before activating AI alerts.": "needsRedaction",
        "Select an email recipient.": "chooseRecipient",
        "Select active alert workflow destinations.": "invalidDestination",
        "The company rule limit has been reached.": "ruleLimit",
      };
      setModalIssue(status === 409 || status === 404 ? "conflict" :
        Object.hasOwn(known, message) ? known[message] : "saveError");
    }
    else setProblem("loadError");
  }

  useEffect(() => {
    if (tab === "churn") return;
    const controller = new AbortController();
    const {signal} = controller;
    setLoading(true);
    setProblem(undefined);
    const query: AlertFilters = tab === "inbox" ? {page: 1, ...filters, size: pageSize}
      : {size: tab === "overview" ? 8 : 1};
    const needRules = (seeRules && (tab === "rules" || tab === "inbox" || tab === "overview")) ||
      (seeRouting && tab === "notifications");
    void Promise.all([
      fetchAlerts(session, query, signal),
      needRules ? fetchAlertRules(session, signal) : undefined,
      deepId ? fetchAlerts(session, {id: deepId, size: 1}, signal) : undefined,
    ]).then(([page, rules, direct]) => {
      if (signal.aborted) return;
      setData(page);
      setDirectory(rules);
      if (deepId) {
        const match = direct?.items.find(a => a.id === deepId);
        if (match) setSelection(match);
        else setProblem("noAccess");
      }
    }).catch(reason => {
      if (signal.aborted) return;
      setData(undefined);
      setDirectory(undefined);
      failure(reason);
    }).finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [tab, filters, revision, deepId, seeRules, seeRouting, session]);

  useEffect(() => {
    if (!seeHistory || (tab !== "history" && !selection)) return;
    const controller = new AbortController();
    const {signal} = controller;
    setHistory(undefined);
    setHistoryIssue(false);
    void fetchAlertHistory(session, signal, selection?.id).then(result => {
      if (!signal.aborted) setHistory(result.items);
    }).catch(reason => {
      if (signal.aborted) return;
      setHistoryIssue(true);
      if (reason?.status === 401 || reason?.status === 403) failure(reason);
    });
    return () => controller.abort();
  }, [session, seeHistory, tab, selection?.id, revision]);

  useEffect(() => {
    if (!selection?.unread || lastRead.current === selection.id) return;
    lastRead.current = selection.id;
    void updateAlert(session, selection.id, {version: selection.version, action: "read"}).then(() => {
      setData(previous => previous && {...previous, items: previous.items.map(item =>
        item.id === selection.id ? {...item, unread: false} : item)});
      callbacks.current.onChange?.();
    }).catch(reason => {
      lastRead.current = undefined;
      if (reason?.status === 401 || reason?.status === 403) failure(reason);
    });
  }, [selection, session]);

  function close() {
    setSelection(undefined);
    setDeepId(undefined);
    setEditor(undefined);
    setLegacy(undefined);
    setModalIssue(undefined);
  }
  function navigate(next: Tab) {
    close();
    setProblem(undefined);
    setSaved(false);
    setTab(next);
  }
  async function mutate(save: () => Promise<unknown>) {
    if (busy) return;
    setModalIssue(undefined);
    setBusy(true);
    try {
      await save();
      close();
      setRevision(v => v + 1);
      setSaved(true);
      callbacks.current.onChange?.();
    } catch (reason) { failure(reason, true); }
    finally { setBusy(false); }
  }

  const page = filters.page || 1;
  const routes = tab === "notifications";
  const activity = historyIssue ? <p role="alert">{t("loadError")}</p> : history ?
    <Activity items={history} inspect={selection ? undefined : id => setDeepId(id)} /> :
    <p role="status">{t("loading")}</p>;
  if (revoked) return <div data-i18n-skip role="alert">{t("forbidden")}</div>;

  return <section className="layout ac-page" data-i18n-skip>
    <header className="dashboard-head">
      <div className="dashboard-head-title">
        <span className="dashboard-head-icon" aria-hidden="true">
          <svg className="nav-icon" viewBox="0 0 24 24">
            <path d="M18 9a6 6 0 0 0-12 0C6 16 3.5 16 3.5 17.5h17C20.5 16 18 16 18 9ZM10 21h4M12 2v1" />
          </svg>
        </span>
        <h1>{t("title")}</h1>
      </div>
      <div className="ac-row">
        <button className="secondary-button small-button" disabled={loading}
          onClick={() => { setSaved(false); setRevision(v => v + 1); }}>{t("refresh")}</button>
        {tab === "rules" && canEdit &&
          <button className="secondary-button small-button" disabled={!directory || loading}
            onClick={() => setLegacy(browserRules())}>{t("import")}</button>}
        {canEdit && (tab === "overview" || tab === "rules") &&
          <button className="small-button" disabled={!directory || loading}
            onClick={() => setEditor({mode: "rule", rule: blankRule()})}>{t("create")}</button>}
      </div>
    </header>
    <nav aria-label={t("title")} className="ac-tabs">
      {tabs.map(key => <button type="button" key={key} aria-current={tab === key ? "page" : undefined}
        onClick={() => navigate(key)}>{key === "churn" ? churnMessages(locale)("title") : t(key)}</button>)}
    </nav>
    {problem && <p role="alert">{t(problem)}</p>}
    {saved && <p role="status" className="ac-saved">{t("saved")}</p>}
    {tab === "inbox" && <Filters filters={filters} change={values => {setFilters(values); setSaved(false);}}
      directory={directory} />}
    {tab === "churn" ? <ChurnPanel settings={session} revision={revision} onOpenCall={onOpenCall}
      onDenied={failure} onLoading={setLoading} Dialog={Dialog} /> :
      loading ? <p role="status">{t("loading")}</p> : data && <>
      {tab === "overview" && <Dashboard data={data} filter={values => {setFilters(values); navigate("inbox");}} />}
      <section className="ac-panel">
        {tab === "overview" && <div className="ac-heading">
          <h2>{t("latest")}</h2>
          <button className="secondary-button small-button" onClick={() => {setFilters({}); navigate("inbox");}}>{t("viewAll")}</button>
        </div>}
        {(tab === "overview" || tab === "inbox") && <>
          {data.items.length ? <Inbox data={data} inspect={setSelection}/> :
            <div className="empty-state ac-empty">
              {tab === "inbox" && Object.values(filters).some(Boolean) ? <p>{t("noResults")}</p> :
                <><h3>{t("noAlerts")}</h3><p>{t("asMatched")}</p></>}
              {canEdit && <button className="secondary-button small-button" onClick={() => navigate("rules")}>{t("rules")}</button>}
            </div>}
          {tab === "inbox" && (page > 1 || data.total > pageSize) &&
            <div className="ac-pagination">
              <span>{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, data.total)} {t("of")} {data.total}</span>
              <button className="secondary-button small-button" disabled={page <= 1}
                onClick={() => setFilters({...filters, page: page - 1})}>{t("previous")}</button>
              <button className="secondary-button small-button" disabled={page * pageSize >= data.total}
                onClick={() => setFilters({...filters, page: page + 1})}>{t("next")}</button>
            </div>}
        </>}
        {(tab === "rules" || routes) && directory && <RuleList directory={directory} users={data.users}
          routes={routes} canEdit={routes ? canRoute : canEdit} open={setEditor}/>}
        {tab === "history" && !selection && <><p>{t("historyHint")}</p>{activity}</>}
      </section>
    </>}

    {selection && data && <Dialog title={selection.name} busy={busy} close={close}>
      <Review item={selection} users={data.users} settings={settings} busy={busy}
        history={seeHistory && <details><summary>{t("history")}</summary>{activity}</details>}
        error={modalIssue && t(modalIssue)}
        onOpenCall={(id, seconds) => {close(); onOpenCall(id, seconds);}}
        save={payload => void mutate(() => updateAlert(session, selection.id, payload))}/>
    </Dialog>}
    {legacy && <Dialog title={t("import")} busy={false} close={close}>
      {legacy.length ? <>
        <p>{t("importHint")} <strong>{session.companyName || session.companyId}</strong></p>
        <div className="ac-import">
          {legacy.map((rule, index) => <button className="secondary-button" key={index}
            onClick={() => {setLegacy(undefined); setEditor({mode: "import", rule});}}>
            <strong>{rule.name}</strong><small>{rule.terms[0]}</small>
          </button>)}
        </div>
      </> : <p>{t("noImport")}</p>}
    </Dialog>}
    {editor && directory && data &&
      <Dialog title={editor.mode === "routes" ? editor.rule.name : editor.mode === "import" ? t("import") :
        editor.rule.id ? canEdit ? t("editRule") : editor.rule.name : t("create")} close={close} busy={busy}>
        <AlertRuleEditor onSimulationDenied={failure} settings={settings} initial={editor.rule} users={data.users} directory={directory}
          mode={editor.mode} busy={busy} error={modalIssue && t(modalIssue)} onClose={close}
          onSave={rule => void mutate(() => saveAlertRule(session, rule))}/>
      </Dialog>}
  </section>;
}

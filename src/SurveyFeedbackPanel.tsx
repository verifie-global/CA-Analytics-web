import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";
import { CollectionData, PageControls, SurveyTime } from "./SurveyCollectionData";
import { surveyMessages } from "./surveyMessages";
import { collectionMessages } from "./surveyCollectionMessages";
import { feedbackMessages } from "./surveyFeedbackMessages";
import {
  causes, feedbackApi, statuses, type FeedbackDetail, type FeedbackFilter, type FeedbackInput, type FeedbackPage,
  type FeedbackOwner, type FeedbackRow, type FeedbackStatus, type FeedbackTask, type RootCause,
} from "./surveyFeedbackApi";
import type { AppSettings } from "./types";
import "./surveyFeedback.css";

type Props = {
  settings: AppSettings; id: string; editable: boolean; dirty: boolean;
  onDirty: (value: boolean) => void; setBusy: (value: boolean) => void; onDenied: (status: number) => void;
  discard: (dirty: boolean, proceed: () => void) => void;
};
type Api = ReturnType<typeof feedbackApi>;
type Notice = "conflict" | "invalid" | "failed" | "saved";

function TaskCounts({ item }: { item: Pick<FeedbackRow, "openTasks" | "completedTasks"> }) {
  const t = feedbackMessages(useI18n().locale);
  return <small>{t("open")} · {item.openTasks} · {t("completed")} · {item.completedTasks}</small>;
}

function Status({ value }: { value: FeedbackStatus }) {
  return <span className="sc-badge" data-status={value}>{feedbackMessages(useI18n().locale)(value)}</span>;
}

function Inbox({ data, open, reset }: {
  data: FeedbackPage; open: (id: string) => void; reset: () => void;
}) {
  const { locale } = useI18n();
  const t = feedbackMessages(locale);
  const common = surveyMessages(locale);
  const { counts, items } = data;
  if (counts.new + counts.inProgress + counts.resolved === 0) return <div className="sv-empty">
    <strong>{t("noFeedback")}</strong><p>{t("emptyHelp")}</p>
  </div>;
  return <>
    <dl className="sc-metrics">
      {([...statuses, "overdue"] as const).map(key => <div key={key}>
        <dt>{t(key)}</dt><dd>{counts[key]}</dd>
      </div>)}
    </dl>
    {items.length === 0 ? <div className="sv-empty">
      <p>{t("noMatches")}</p>
      <button type="button" className="small-button secondary-button" onClick={reset}>{t("clear")}</button>
    </div> : <ul className="sf-rows">
      {items.map(item => <li key={item.id}>
        <div>
          <button type="button" className="sf-review" onClick={() => open(item.id)}>
            <span className="sf-visually-hidden">{t("review")} </span>
            {item.preview || t("response") + " · " + item.id.slice(0, 8)}
          </button>
          <small><SurveyTime value={item.submittedAt} /> · {common(item.language)} · v{item.surveyVersion}</small>
        </div>
        <div>
          <span>{t(item.rootCause ?? "unclassified")}</span>
          {item.openTasks + item.completedTasks > 0 ? <TaskCounts item={item} /> : <small>{t("noTasks")}</small>}
        </div>
        <div className="sf-flags">
          <Status value={item.status} />
          {item.overdue && <span className="sc-badge" data-status="overdue">{t("overdue")}</span>}
        </div>
      </li>)}
    </ul>}
  </>;
}

function Filters({ value, change }: { value: FeedbackFilter; change: (next: FeedbackFilter) => void }) {
  const t = feedbackMessages(useI18n().locale);
  return <div className="sv-actions sf-filters">
    <select aria-label={t("byStatus")} value={value.status ?? ""}
      onChange={e => change({ ...value, status: (e.target.value || undefined) as FeedbackFilter["status"] })}>
      <option value="">{t("allStatuses")}</option>
      {statuses.map(status => <option key={status} value={status}>{t(status)}</option>)}
    </select>
    <select aria-label={t("byCause")} value={value.rootCause ?? ""}
      onChange={e => change({ ...value, rootCause: (e.target.value || undefined) as FeedbackFilter["rootCause"] })}>
      <option value="">{t("allCauses")}</option>
      {causes.map(cause => <option key={cause} value={cause}>{t(cause)}</option>)}
    </select>
    {(["mine", "overdue"] as const).map(key =>
      <button type="button" key={key} aria-pressed={!!value[key]}
        className={value[key] ? "small-button" : "small-button secondary-button"}
        onClick={() => change({ ...value, [key]: !value[key] })}>{t(key === "mine" ? "mine" : "late")}</button>)}
  </div>;
}

// Only send writable task fields. Employee display names and the response itself stay server-owned.
function initial(data: FeedbackDetail): FeedbackInput {
  return {
    version: data.version, status: data.status === "resolved" ? "resolved" : "inProgress",
    rootCause: data.rootCause, notes: data.notes, resolution: data.resolution,
    tasks: data.tasks.map(({ id, title, ownerId, dueDate, completed }) => ({ id, title, ownerId, dueDate, completed })),
  };
}

function TaskFields({ task, owners, previousOwner, change, remove }: {
  previousOwner?: string;
  task: FeedbackTask; owners: FeedbackOwner[]; change: (next: FeedbackTask) => void; remove: () => void;
}) {
  const t = feedbackMessages(useI18n().locale);
  return <li className="sc-question sf-task">
    <label>{t("title")}
      <input required maxLength={200} value={task.title} onChange={e => change({ ...task, title: e.target.value })} />
    </label>
    <label>{t("owner")}
      <select required value={task.ownerId || ""} onChange={e => change({ ...task, ownerId: Number(e.target.value) })}>
        <option value="" disabled>{t("choose")}</option>
        {task.ownerId > 0 && !owners.some(o => o.id === task.ownerId) &&
          <option value={task.ownerId} disabled>{previousOwner} · {t("inactive")}</option>}
        {owners.map(owner => <option key={owner.id} value={owner.id}>{owner.name}</option>)}
      </select>
    </label>
    <label>{t("due")}
      <input required type="date" min="1900-01-01" max="9999-12-31"
        value={task.dueDate} onChange={e => change({ ...task, dueDate: e.target.value })} />
    </label>
    <div className="sc-row">
      <label className="sv-actions">
        <input type="checkbox" checked={task.completed} onChange={e => change({ ...task, completed: e.target.checked })} />
        {t("completed")}
      </label>
      {!task.completed && task.dueDate && task.dueDate < new Date().toISOString().slice(0, 10) &&
        <span className="sc-badge" data-status="overdue">{t("overdue")}</span>}
      {task.id == null &&
        <button type="button" className="small-button secondary-button" onClick={remove}>{t("remove")}</button>}
    </div>
  </li>;
}

function ReadOnly({ data }: { data: FeedbackDetail }) {
  const t = feedbackMessages(useI18n().locale);
  return <>
    <dl className="sf-summary">
      <div><dt>{t("cause")}</dt><dd>{t(data.rootCause ?? "unclassified")}</dd></div>
      {data.notes && <div><dt>{t("notes")}</dt><dd>{data.notes}</dd></div>}
      {data.resolution && <div><dt>{t("resolution")}</dt><dd>{data.resolution}</dd></div>}
    </dl>
    <h3>{t("tasks")}</h3>
    {data.tasks.length === 0 ? <p>{t("noTasks")}</p> : <ul className="sf-tasks">
      {data.tasks.map(task => <li key={task.id} className="sc-question sc-row">
        <div><strong>{task.title}</strong><small>{task.ownerName} · {task.dueDate}</small></div>
        <span className="sc-badge" data-status={task.completed ? "resolved" : "inProgress"}>
          {t(task.completed ? "completed" : "open")}
        </span>
      </li>)}
    </ul>}
  </>;
}

type EditorProps = Pick<Props, "onDirty" | "setBusy" | "editable" | "onDenied"> & {
  api: Api; detail: FeedbackDetail; owners: FeedbackOwner[];
};

function Editor({ api, detail, owners, editable, onDirty, setBusy, onDenied }: EditorProps) {
  const { locale } = useI18n();
  const t = feedbackMessages(locale);
  const common = surveyMessages(locale);
  const collection = collectionMessages(locale);
  const [data, update] = useState(detail);
  const [input, setInput] = useState(() => initial(detail));
  const [notice, notify] = useState<Notice>();
  const [saving, setSaving] = useState(false);
  const mounted = useRef(false);
  const locked = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const resolved = input.status === "resolved";
  const invalidTask = input.tasks.some(task => !task.title.trim() || task.dueDate.length !== 10 || task.dueDate < "1900-01-01" ||
    !owners.some(owner => owner.id === task.ownerId));
  const invalidResolution = resolved && (!input.rootCause || !input.resolution.trim() ||
    input.tasks.some(task => !task.completed));
  const dirty = JSON.stringify(initial(data)) !== JSON.stringify(input);
  const canSave = editable && !saving && notice !== "conflict" && !invalidTask && !invalidResolution &&
    (dirty || data.status === "new");

  function change(partial: Partial<FeedbackInput>) {
    if (!editable || locked.current) return;
    const next = { ...input, ...partial };
    setInput(next);
    onDirty(JSON.stringify(initial(data)) !== JSON.stringify(next));
    if (notice !== "conflict") notify(undefined);
  }

  async function save() {
    if (locked.current || !canSave) return;
    locked.current = true;
    setSaving(true);
    setBusy(true);
    notify(undefined);
    try {
      const result = await api.save(data.id, { ...input, resolution: resolved ? input.resolution.trim() : "",
        notes: input.notes.trim(), tasks: input.tasks.map(task => ({ ...task, title: task.title.trim() })) });
      if (!mounted.current) return;
      update(result);
      setInput(initial(result));
      onDirty(false);
      notify("saved");
    } catch (e) {
      if (!mounted.current) return;
      const status = (e as { status?: number })?.status;
      if (status === 401 || status === 403) onDenied(status);
      else if (status === 409 || status === 404) notify("conflict");
      else notify(status === 400 || status === 422 ? "invalid" : "failed");
    } finally {
      locked.current = false;
      if (mounted.current) {
        setSaving(false);
        setBusy(false);
      }
    }
  }

  return <>
    <div className="sc-row">
      <h3>{t("response")} · {data.id.slice(0, 8)}</h3>
      <div className="sv-actions">
        <small><SurveyTime value={data.submittedAt} /> · {common(data.language)} · v{data.surveyVersion}</small>
        <Status value={data.status} />
      </div>
    </div>
    <details className="sc-response" open>
      <summary>{collection("count")} · {data.answers.length}</summary>
      {data.answers.length === 0 && <p>{collection("skipped")}</p>}
      <dl>{data.answers.map(({ prompt, value }, index) => <div key={index}>
        <dt>{prompt}</dt><dd>{value}</dd>
      </div>)}</dl>
    </details>
    {!editable ? <ReadOnly data={data} /> : <>
      <div className="sf-fields">
        <label>{t("status")}
          <select value={input.status} onChange={e => change({ status: e.target.value as FeedbackInput["status"] })}>
            <option value="inProgress">{t("inProgress")}</option>
            <option value="resolved">{t("resolved")}</option>
          </select>
        </label>
        <label>{t("cause")}
          <select required={resolved} value={input.rootCause ?? ""}
            onChange={e => change({ rootCause: (e.target.value || null) as RootCause | null })}>
            <option value="">{t("unclassified")}</option>
            {causes.map(cause => <option key={cause} value={cause}>{t(cause)}</option>)}
          </select>
        </label>
      </div>
      {data.status === "new" && !resolved && <small>{t("reviewHelp")}</small>}
      {data.status === "resolved" && !resolved && <small>{t("reopenHelp")}</small>}
      <label>{t("notes")}
        <textarea rows={2} maxLength={2000} value={input.notes} onChange={e => change({ notes: e.target.value })} />
      </label>
      <div className="sc-row">
        <h3>{t("tasks")} · {input.tasks.length}</h3>
        <button type="button" className="small-button secondary-button"
          disabled={!owners.length || input.tasks.length >= 25}
          onClick={() => change({ tasks: [...input.tasks, {
            id: null, title: "", ownerId: 0, dueDate: "", completed: false,
          }] })}>{t("add")}</button>
      </div>
      {!owners.length && <small>{t("noOwners")}</small>}
      {input.tasks.length > 0 && <ul className="sf-tasks">
        {input.tasks.map((task, index) => <TaskFields key={task.id ?? index} task={task} owners={owners}
          previousOwner={data.tasks.find(item => item.id === task.id)?.ownerName}
          change={next => change({ tasks: input.tasks.map((row, i) => index === i ? next : row) })}
          remove={() => change({ tasks: input.tasks.filter((_, i) => i !== index) })} />)}
      </ul>}
      {invalidTask && <small>{t("taskHelp")}</small>}
      {resolved && <label>{t("resolution")}
        <textarea required rows={2} maxLength={1000} value={input.resolution}
          onChange={e => change({ resolution: e.target.value })} />
      </label>}
      {invalidResolution && <small>{t("resolveHelp")}</small>}
    </>}
    {data.history.length > 0 && <details className="sc-response">
      <summary>{t("history")} · {data.history.length}</summary>
      <ul className="sf-history">
        {data.history.map(entry => <li key={entry.version}>
          <div>
            <strong>{entry.actorName}</strong>
            <small><SurveyTime value={entry.createdAt} /></small>
          </div>
          <div><span>{t(entry.rootCause ?? "unclassified")}</span><TaskCounts item={entry} />
            {entry.resolution && <span className="sf-resolution">{entry.resolution}</span>}
          </div>
          <Status value={entry.status} />
        </li>)}
      </ul>
    </details>}
    {editable && <div className="sv-actions sf-submit">
      {notice && (notice === "saved" ? <span className="sv-saved" role="status">{t(notice)}</span>
        : <span role="alert">{t(notice)}</span>)}
      <button type="button" className="small-button" onClick={() => void save()} disabled={!canSave}>
        {common(saving ? "saving" : "saveChanges")}
      </button>
    </div>}
  </>;
}

export function SurveyFeedbackPanel({ settings, id, editable, dirty, onDirty, setBusy, onDenied, discard }: Props) {
  const { locale } = useI18n();
  const common = surveyMessages(locale);
  const t = feedbackMessages(locale);
  const api = feedbackApi(settings, id);
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<FeedbackFilter>({});
  const [selected, open] = useState<string>();
  const [revision, reload] = useState(0);

  function filters(next: FeedbackFilter) {
    setPage(1);
    setFilter(next);
  }

  function navigate(target?: string) {
    discard(dirty, () => {
      onDirty(false);
      open(target);
      reload(n => n + 1);
    });
  }

  const key = JSON.stringify([settings.companyId, settings.userId, id, editable, selected, revision, page, filter]);
  return <section className="sc-stack sc-feedback">
    <div className="sc-row">
      {selected ? <button type="button" className="small-button secondary-button" onClick={() => navigate()}>
        ← {t("back")}
      </button> : <h3>{t("inbox")}</h3>}
      <button type="button" className="small-button secondary-button" onClick={() => navigate(selected)}>
        {common("refresh")}
      </button>
    </div>
    {selected ? <CollectionData key={key} onDenied={onDenied} load={signal => Promise.all([
      api.detail(selected, signal), editable ? api.owners(signal) : Promise.resolve([]),
    ])}>
      {([detail, owners]) => <Editor api={api} editable={editable} detail={detail} owners={owners}
        onDirty={onDirty} setBusy={setBusy} onDenied={onDenied} />}
    </CollectionData> : <>
      <Filters value={filter} change={filters} />
      <CollectionData key={key} onDenied={onDenied} load={signal => api.list(page, filter, signal)}>
        {data => <>
          <Inbox data={data} open={open} reset={() => filters({})} />
          <PageControls page={page} total={data.total} change={setPage} />
        </>}
      </CollectionData>
    </>}
  </section>;
}

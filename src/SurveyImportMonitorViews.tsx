import { useState } from "react";
import type { Filters, ImportRecord, ImportRun, RunList, Search } from "./surveyImportMonitorApi";
import { useMonitorText } from "./surveyImportMonitorMessages";

const secondary = "secondary-button small-button";
type ListProps = { data: RunList; view: (run: ImportRun) => void; busy: boolean };
type Controls = { search: Search; change: (patch: Partial<Search>) => void };

export function Stamp({ value, clock }: { value?: string | null; clock?: boolean }) {
  const { intlLocale } = useMonitorText();
  if (!value || !Number.isFinite(Date.parse(value))) return <>—</>;
  const date = new Date(value);
  return <time dateTime={value}>
    {!clock && <><span>{date.toLocaleDateString(intlLocale, { timeZone: "UTC", dateStyle: "medium" })}</span>{" "}</>}
    <span>{date.toLocaleTimeString(intlLocale, { timeZone: "UTC", timeStyle: "medium" })}</span>
  </time>;
}

function Duration({ run }: { run: ImportRun }) {
  const stop = run.finishedAt ? Date.parse(run.finishedAt) : Date.now();
  const delta = stop - Date.parse(run.startedAt);
  if (run.historical || !Number.isFinite(delta) || delta < 0 || (!run.finishedAt && run.status !== "processing")) return <>—</>;
  if (delta < 1000) return <>{delta} ms</>;
  const seconds = Math.floor(delta / 1000);
  return <>{[Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, "0")).join(":")}</>;
}

function FileButton({ run, view, busy }: Pick<ListProps, "view" | "busy"> & { run: ImportRun }) {
  const { t } = useMonitorText();
  return <button type="button" className="sim-file" onClick={() => view(run)} disabled={busy}>
    <bdi>{run.fileName || t("historical")}</bdi>
  </button>;
}

export function SourcePanel({ data, view, busy }: ListProps) {
  const { t, source, describe, link, common, formatNumber } = useMonitorText();
  const failed = data.sources.filter(s => s.enabled && s.lastResult && s.lastResult !== "ok");
  const alertCount = failed.length + data.alerts.length;
  const surveys = new Map(data.surveys.map(s => [s.id, s.name]));
  if (!data.sources.length && !alertCount) return null;
  return <div className="sim-sources">
    {alertCount > 0 && <details className="sim-alerts">
      <summary><span role="status">{t("alerts")} · {formatNumber(alertCount)}</span></summary>
      <div className="sim-alert-body">
        {!!failed.length && <section>
          <strong>{t("sources")}</strong>
          {failed.map(s => <p key={s.id}><bdi>{s.name}</bdi> · {describe(s.lastResult)}</p>)}
        </section>}
        {!!data.alerts.length && <section>
          <strong>{t("recent")}</strong>
          {data.alerts.map(run => <p key={run.id}>
            <FileButton {...{ run, view, busy }} /> · <bdi>{run.sourceName}</bdi> · {run.code && run.code !== "ok"
              ? describe(run.code) : t(run.status)} · <Stamp value={run.startedAt} /> UTC
          </p>)}
        </section>}
      </div>
    </details>}
    {!!data.sources.length && <details>
      <summary>{t("schedules")} · {formatNumber(data.sources.length)}</summary>
      <div className="slm-scroll">
        <table aria-label={t("schedules")}>
          <thead><tr>
            {[source("source"), common("survey"), source("interval"), source("last"), link("status"), t("next")]
              .map(label => <th scope="col" key={label}>{label}</th>)}
          </tr></thead>
          <tbody>{data.sources.map(s => <tr key={s.id}>
            <td><strong><bdi>{s.name}</bdi></strong><small>{source(s.kind)}</small></td>
            <td data-label={common("survey")}>{s.routed ? t("routed") : surveys.get(s.surveyId ?? "") ?? "—"}</td>
            <td data-label={source("interval")}>{!s.enabled ? source("disabled")
              : source(s.intervalMinutes === 15 ? "quarter" : s.intervalMinutes === 60 ? "hourly"
                : s.intervalMinutes === 1440 ? "daily" : "manual")}</td>
            <td data-label={source("last")}>{s.lastCheckedAt ? <Stamp value={s.lastCheckedAt} /> : source("never")}</td>
            <td data-label={link("status")}>
              <span className={s.lastResult && s.lastResult !== "ok" ? "sim-danger" : undefined}>{describe(s.lastResult)}</span>
            </td>
            <td data-label={t("next")}>{s.enabled && s.intervalMinutes > 0 && s.nextRun ?
              <span><Stamp value={s.nextRun}/>{Date.parse(s.nextRun) <= Date.now() && <small>{t("due")}</small>}</span> : "—"}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <small>{link("utc")}</small>
    </details>}
  </div>;
}

export function FileFilters({ search, data, change, busy }: Controls & { data?: RunList; busy: boolean }) {
  const { t, link, source, common } = useMonitorText();
  const [draft, setDraft] = useState(search.filters);
  const [more, setMore] = useState(!!(draft.surveyId || draft.from || draft.to));
  const invalid = !!(draft.from && draft.to && draft.from > draft.to);
  const set = (key: keyof Filters, value: string) => setDraft({ ...draft, [key]: value });
  return <form className="slm-filters" role="search" onSubmit={event => {
    event.preventDefault();
    if (!invalid && !busy) change({ filters: draft });
  }}>
    <div className="sv-actions">
      <input aria-label={t("query")} placeholder={t("query")} type="search" maxLength={160} disabled={busy}
        value={draft.q ?? ""} onChange={e => set("q", e.target.value)}/>
      <label>{source("type")}
        <select value={draft.kind ?? ""} onChange={e => set("kind", e.target.value)} disabled={busy}>
          <option value="">{link("all")}</option>
          <option value="folder">{source("folder")}</option>
          <option value="s3">{source("s3")}</option>
        </select>
      </label>
      <label>{source("source")}
        <select value={draft.sourceId ?? ""} onChange={e => set("sourceId", e.target.value)} disabled={busy || !data}>
          <option value="">{link("all")}</option>
          {data?.sources.map(s => <option key={s.id} value={s.id}>{s.name} · {source(s.kind)}</option>)}
        </select>
      </label>
      <button type="button" className={secondary} aria-expanded={more} onClick={() => setMore(!more)}>
        {link("filters")}{[draft.from, draft.to, draft.surveyId].some(Boolean) && " · " +
          [draft.from, draft.to, draft.surveyId].filter(Boolean).length}
      </button>
      <button type="submit" className="small-button sim-primary" disabled={invalid || busy}>{link("apply")}</button>
      <button type="button" className={secondary} disabled={busy}
        onClick={() => { setDraft({}); change({ filters: {}, status: "" }); }}>{link("reset")}</button>
    </div>
    {more && <div className="slm-advanced">
      <label>{common("survey")}
        <select value={draft.surveyId ?? ""} onChange={e => set("surveyId", e.target.value)} disabled={busy || !data}>
          <option value="">{link("all")}</option>
          {data?.surveys.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      {(["from", "to"] as const).map(field => <label key={field}>{t(field)}
        <input type="date" value={draft[field] ?? ""} disabled={busy}
          onChange={e => set(field, e.target.value)}/>
      </label>)}
    </div>}
    {invalid && <p role="alert">{link("invalid")}</p>}
  </form>;
}

export function Pager({ page, size, total, busy, change }: {
  page: number; size: number; total: number; busy: boolean; change: (page: number) => void;
}) {
  const { formatNumber, common } = useMonitorText();
  const first = (page - 1) * size;
  if (!total) return null;
  return <footer className="grid-pager">
    <button className={secondary} disabled={busy || page === 1} onClick={() => change(page - 1)}>{common("previous")}</button>
    <span>{formatNumber(first + 1)}–{formatNumber(Math.min(first + size, total))} / {formatNumber(total)}</span>
    <button className={secondary} disabled={busy || first + size >= total} onClick={() => change(page + 1)}>{common("next")}</button>
  </footer>;
}

function Progress({ run }: { run: ImportRun }) {
  const { t, describe, formatNumber } = useMonitorText();
  const known = run.total > 0;
  return <div className="sim-progress">
    <span className="sc-badge" data-status={run.status}>{t(run.status)}</span>
    {known && <small>{formatNumber(run.processed)} / {formatNumber(run.total)}</small>}
    {run.status === "processing" && <progress max={known ? run.total : 1}
      value={known ? run.processed : undefined} aria-label={t("progress")} />}
    {run.code && run.code !== "ok" && run.code !== "created" && <small>{describe(run.code)}</small>}
  </div>;
}

export function FileGrid({ search, data, view, busy, change }: ListProps & Controls) {
  const { t, common, link, source, c, formatNumber } = useMonitorText();
  const filtered = !!search.status || Object.values(search.filters).some(Boolean);
  if (!data.total) return <div className="sv-empty">
    <h2>{filtered ? common("noMatches") : t("empty")}</h2>
    {!data.sources.length && <p>{t("setup")}</p>}
  </div>;
  const labels = [t("file") + " · " + source("source"), link("status") + " · " + t("progress"),
    t("started") + " · " + t("duration"), t("accepted"), source("rejected"), t("skipped"),
    t("sent"), t("deliveryFailed"), c("pending")];
  return <>
    <div className="slm-meta">
      <small>{link("utc")}</small>
      <label>{link("perPage")}
        <select value={search.size} disabled={busy} onChange={e => change({ size: Number(e.target.value) })}>
          {[25, 50, 100].map(n => <option key={n}>{n}</option>)}
        </select>
      </label>
    </div>
    <div className="slm-scroll" key={JSON.stringify(search)}>
      <table className="sim-grid" aria-label={t("files")}>
        <thead><tr>{labels.map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{data.items.map(run => <tr key={run.id}>
          <td>
            <FileButton {...{ run, view, busy }} />
            <small>{source(run.kind)} · <bdi>{run.sourceName}</bdi></small>
            <small>{run.surveyName || (run.routed ? t("routed") : "")}</small>
          </td>
          <td data-label={labels[1]}><Progress run={run}/></td>
          <td data-label={t("started")}><span><Stamp value={run.startedAt}/>
            {!run.historical && <small><Duration run={run}/></small>}</span></td>
          {[run.accepted, run.rejected, run.skipped, run.sent, run.failed, run.pending].map((count, i) =>
            <td data-label={labels[i + 3]} key={i} className={count && (i === 1 || i === 4) ? "sim-danger" : undefined}>
              {count == null ? "—" : formatNumber(count)}
            </td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <Pager page={search.page} size={search.size} total={data.total} busy={busy} change={page => change({ page })}/>
  </>;
}


export function RunHeader({ run, retry, busy }: { run: ImportRun; retry?: () => void; busy: boolean }) {
  const { t, source, link, nps, c, formatNumber } = useMonitorText();
  const counts = [
    [t("accepted"), run.accepted], [source("rejected"), run.rejected], [t("skipped"), run.skipped],
    [t("sent"), run.sent], [t("deliveryFailed"), run.failed], [c("pending"), run.pending],
  ] as const;
  return <section className="sim-card">
    <div className="sc-row">
      <div className="sim-heading">
        <h2><bdi>{run.fileName || t("historical")}</bdi></h2>
        <small>{source(run.kind)} · <bdi>{run.sourceName}</bdi> · {run.format === "nps" ? nps("csv") : source(run.format)}
          {run.surveyName ? <> · <bdi>{run.surveyName}</bdi></> : run.routed && <> · {t("routed")}</>}</small>
      </div>
      <Progress run={run}/>
      {retry && <button type="button" className={secondary} disabled={busy} onClick={retry}>{t("retryFile")}</button>}
    </div>
    <dl className="sim-stats">
      {counts.map(([label, value]) => <div key={label}>
        <dt>{label}</dt><dd>{value == null ? "—" : formatNumber(value)}</dd>
      </div>)}
    </dl>
    <dl className="sim-times">
      <div><dt>{t("started")}</dt><dd><Stamp value={run.startedAt}/></dd></div>
      {!run.historical && <>
        <div><dt>{t("finished")}</dt><dd><Stamp value={run.finishedAt}/></dd></div>
        <div><dt>{t("duration")}</dt><dd><Duration run={run}/></dd></div>
      </>}
      {!!run.retryCount && <>
        <div><dt>{t("retries")}</dt><dd>{formatNumber(run.retryCount)}</dd></div>
        <div><dt>{t("lastRetry")}</dt><dd><Stamp value={run.retriedAt}/></dd></div>
      </>}
    </dl>
    <small>{link("utc")}{run.historical && " " + t("historicalHelp")}</small>
  </section>;
}

export function Records({ items, issues, retry, responses, busy }: {
  items: ImportRecord[]; issues: boolean; retry?: (row: number) => void; responses: boolean; busy: boolean;
}) {
  const { t, link, c, common, describe } = useMonitorText();
  if (!items.length) return <p>{t(issues ? "noRows" : "noRecords")}</p>;
  const transaction = responses && items.some(item => item.transactionId);
  const actions = retry && items.some(item => item.row != null && item.retryable);
  const labels = [c("row"), link("status"), ...(transaction ? [link("transaction")] : []),
    link("service"), common("survey") + " · " + link("campaign"), link("channel"), t("delivery"),
    ...(actions ? [common("actions")] : [])];
  return <div className="slm-scroll">
    <table aria-label={t("rows")} className="sim-records">
      <thead><tr>{labels.map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{items.map((item, i) => <tr key={i}>
        <td data-label={c("row")}>{item.row ?? "—"}</td>
        <td data-label={link("status")}><span>
          <span className="sc-badge" data-status={item.status}>{describe(item.status)}</span>
          {item.code && item.code !== "ok" && item.code !== item.status && <small>{describe(item.code)}</small>}
        </span></td>
        {transaction && <td data-label={link("transaction")}><bdi>{item.transactionId || "—"}</bdi></td>}
        <td data-label={link("service")}><bdi>{item.service || "—"}</bdi></td>
        <td data-label={common("survey") + " · " + link("campaign")}>
          <span><bdi>{item.surveyName || "—"}</bdi>{item.campaignId && <small>{item.campaignId}</small>}</span>
        </td>
        <td data-label={link("channel")}>{item.channel === "email" || item.channel === "sms" || item.channel === "push"
          ? link(item.channel) : item.channel || "—"}</td>
        <td data-label={t("delivery")}><span>{describe(item.delivery)}
          {item.failureCode && <small className="sim-danger">{describe(item.failureCode)}</small>}
        </span></td>
        {actions && <td className="slm-action">{retry && item.retryable && item.row != null &&
          <button type="button" className={secondary} disabled={busy}
            onClick={() => retry(item.row!)}>{t("retryRow")} {item.row}</button>}</td>}
      </tr>)}</tbody>
    </table>
  </div>;
}

import { useCallback, useEffect, useRef, useState } from "react";
import type { AppSettings } from "./types";
import { permits } from "./permissions";
import { useStudioConfirm } from "./useStudioConfirm";
import {
  monitorApi, downloadImports, statuses, type RunList, type ImportRun, type Search, type RunDetails,
} from "./surveyImportMonitorApi";
import { useMonitorText } from "./surveyImportMonitorMessages";
import { SourcePanel, FileGrid, Records, RunHeader, FileFilters, Pager, Stamp } from "./SurveyImportMonitorViews";
import "./surveyCollection.css";
import "./surveyLinkManagement.css";
import "./surveyImportMonitor.css";

type Props = { settings: AppSettings; onUnauthorized: () => void };
type Details = { id: string; page: number; issues: boolean };
const button = "secondary-button small-button";
const pageSize = 25;
const all = { page: 1, size: pageSize, status: "", filters: {} } as const;
const totals = ["total", ...statuses] as const;
const refreshMs = 15000;

function Icon({ name }: { name: "refresh" | "export" | "back" }) {
  const paths = {
    refresh: "M20 11a8 8 0 1 0-2 6M20 4v7h-7",
    export: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
    back: "M20 12H4m7-7-7 7 7 7",
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name]} /></svg>;
}

// A visible view only polls its own page. An explicit refresh or a filter change
// supersedes the previous request. Background refresh keeps the current rows in place.
function useMonitorData(settings: AppSettings, search: Search, detail: Details | null,
  auto: boolean, blocked: boolean, deny: (error: unknown) => boolean) {
  type Result = { search: Search; detail: Details | null; data: RunList | RunDetails; at: string };
  const [last, setLast] = useState<Result>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(n => n + 1), []);

  const poll = useRef<() => void>(() => {});
  useEffect(() => {
    if (!auto || blocked) return;
    const visible = () => { if (document.visibilityState === "visible") poll.current(); };
    const timer = window.setInterval(visible, refreshMs);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [auto, blocked]);

  useEffect(() => {
    if (blocked) return;
    const controller = new AbortController();
    const { signal } = controller;
    const api = monitorApi(settings);
    let running = false;
    async function load() {
      if (running || signal.aborted) return;
      running = true;
      setLoading(true);
      try {
        const data = detail ? await api.details(detail.id, detail.page, detail.issues, signal)
          : await api.list(search, signal);
        if (signal.aborted) return;
        if (!Array.isArray(data?.items) || !Number.isInteger(data.total) || data.total < 0 ||
          (detail ? !("run" in data) || data.run?.id !== detail.id :
            !("summary" in data) || !data.summary || !Array.isArray(data.sources) ||
            !Array.isArray(data.alerts) || !Array.isArray(data.surveys))) throw new Error();
        setLast({ search, detail, data, at: new Date().toISOString() });
        setFailed(false);
      } catch (error) {
        if (!signal.aborted && !deny(error)) setFailed(true);
      } finally {
        running = false;
        if (!signal.aborted) setLoading(false);
      }
    }
    function firstLoad() {
      if (document.visibilityState === "visible") {
        document.removeEventListener("visibilitychange", firstLoad);
        void load();
      }
    }
    poll.current = () => void load();
    setFailed(false);
    if (document.visibilityState === "visible") void load();
    else document.addEventListener("visibilitychange", firstLoad);
    return () => {
      controller.abort();
      poll.current = () => {};
      document.removeEventListener("visibilitychange", firstLoad);
    };
  }, [settings, search, detail, blocked, deny, revision]);

  const current = last?.search === search && last.detail === detail ? last : null;
  return { loading, failed, data: current?.data, at: current?.at, refresh };
}

export default function SurveyImportMonitor({ settings, onUnauthorized }: Props) {
  if (!permits(settings, "surveys") || !permits(settings, "surveyCampaigns")) return null;
  const writer = !!settings.userId && !settings.apiToken && permits(settings, "surveys", "write") &&
    permits(settings, "surveyCampaigns", "write");
  const exporter = !!settings.userId && !settings.apiToken && permits(settings, "exports");
  const responses = !!settings.userId && permits(settings, "surveyResponses");
  return <Monitor key={JSON.stringify([settings.baseUrl, settings.companyId, settings.userId, settings.accessToken,
    writer, exporter, responses])} {...{ settings, onUnauthorized, writer, exporter, responses }} />;
}

function Monitor({ settings, onUnauthorized, writer, exporter, responses }: Props & {
  writer: boolean; exporter: boolean; responses: boolean;
}) {
  const { t, common, link, describe, formatNumber, c } = useMonitorText();
  const { ask, dialog } = useStudioConfirm();
  const [search, setSearch] = useState<Search>(all);
  const [detail, setDetail] = useState<Details | null>(null);
  const [denied, setDenied] = useState(false);
  const [auto, setAuto] = useState(true);
  const [action, setAction] = useState<"export" | "retry">();
  const [feedback, setFeedback] = useState<{ text: string; error: boolean }>();
  const pending = useRef<AbortController | null>(null);
  const reject = useCallback((error: unknown) => {
    const status = (error as { status?: number })?.status;
    if (status !== 401 && status !== 403) return false;
    pending.current?.abort();
    setDenied(true);
    if (status === 401) onUnauthorized();
    return true;
  }, [onUnauthorized]);
  const { data, at, loading, failed, refresh } =
    useMonitorData(settings, search, detail, auto, denied || action === "retry", reject);
  const list = data && "summary" in data ? data : undefined;
  const details = data && "run" in data ? data : undefined;
  const busy = !!action;
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (!data) return;
    const lastPage = Math.max(1, Math.ceil(data.total / (detail ? pageSize : search.size)));
    if (detail && detail.page > lastPage) setDetail({ ...detail, page: lastPage });
    if (!detail && search.page > lastPage) setSearch({ ...search, page: lastPage });
  }, [data, detail, search]);

  const change = (patch: Partial<Search>) => {
    setFeedback(undefined);
    setSearch({ ...search, page: 1, ...patch });
  };
  function view(run?: ImportRun) {
    setFeedback(undefined);
    setDetail(run ? { id: run.id, page: 1, issues: false } : null);
  }

  async function exportCsv() {
    if (pending.current || !exporter || !list?.total) return;
    const controller = pending.current = new AbortController();
    setFeedback(undefined);
    setAction("export");
    try {
      const result = await monitorApi(settings).export(search, controller.signal);
      if (!controller.signal.aborted) downloadImports(result.items);
    } catch (error) {
      if (!controller.signal.aborted && !reject(error))
        setFeedback({ text: t((error as { status?: number })?.status === 422 ? "limit" : "exportError"), error: true });
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setAction(undefined);
    }
  }

  async function retry(run: ImportRun, row: number | null) {
    if (pending.current || !writer || detail?.id !== run.id || run.historical) return;
    const controller = pending.current = new AbortController();
    setFeedback(undefined);
    setAction("retry");
    try {
      const { code } = await monitorApi(settings).retry(run, row, controller.signal);
      if (controller.signal.aborted) return;
      const ok = code === "ok" || code === "created";
      setFeedback({ error: !ok, text: ok ? t("retried") : describe(code) });
    } catch (error) {
      if (!controller.signal.aborted && !reject(error)) {
        const status = (error as { status?: number })?.status;
        setFeedback({ error: true, text: t(status === 409 || status === 404 ? "stale" : "unconfirmed") });
      }
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setAction(undefined);
    }
  }

  function confirm(row: number | null) {
    if (!details || !writer || busy || failed || details.run.historical) return;
    if (row == null ? !details.run.retryable : !details.items.some(item => item.row === row && item.retryable)) return;
    const { run } = details;
    const label = row == null ? t("retryFile") : t("retryRow");
    const target = [run.sourceName, run.fileName, row == null ? null : c("row") + " " + row].filter(Boolean).join(" · ");
    ask(target + "\n" + t("confirm"), label, () => void retry(run, row));
  }

  if (denied) return <p role="alert">{common("denied")}</p>;
  return <div className="sim slm" data-i18n-skip>
    <header className="sc-row">
      <div className="sim-heading">
        {detail ? <button className={button + " button-with-icon"} disabled={busy} onClick={() => view()}>
          <Icon name="back" />{t("back")}
        </button> : <h2>{t("files")}</h2>}
        {at && <small>{t("updated")} · <Stamp value={at} clock /> UTC</small>}
      </div>
      <div className="sv-actions">
        <label className="sim-toggle"><input type="checkbox" checked={auto}
          onChange={event => setAuto(event.target.checked)} />{t("live")}</label>
        <button className={button + " button-with-icon"} disabled={loading || busy}
          onClick={() => { setFeedback(undefined); refresh(); }}>
          <Icon name="refresh" />{common("refresh")}
        </button>
        {!detail && exporter && <button className="small-button button-with-icon sim-export"
          disabled={busy || loading || !list?.total} onClick={exportCsv}>
          <Icon name="export" />{link(action === "export" ? "exporting" : "export")}
        </button>}
      </div>
    </header>
    {feedback && <p role={feedback.error ? "alert" : "status"} className={feedback.error ? undefined : "sv-saved"}>
      {feedback.text}
    </p>}
    {failed && <p role="alert">{t("loadError")}</p>}
    {!detail && <>
      <div className="slm-totals" role="group" aria-label={link("status")}>
        {totals.map(key => {
          const label = t(key);
          const count = list?.summary[key];
          const number = count == null ? "—" : formatNumber(count);
          return <button key={key} aria-label={label + " " + number} data-status={key}
            aria-pressed={(search.status || "total") === key} disabled={busy}
            onClick={() => change({ status: key === "total" ? "" : key })}>
            <span>{label}</span><strong>{number}</strong>
          </button>;
        })}
      </div>
      {list && <SourcePanel data={list} view={view} busy={busy} />}
      <FileFilters search={search} data={list} busy={busy} change={change} />
      {list && <FileGrid search={search} data={list} view={view} busy={busy} change={change} />}
    </>}
    {detail && details && <>
      <RunHeader run={details.run} retry={writer && !details.run.historical && details.run.retryable ? () => confirm(null) : undefined}
        busy={busy || failed || loading} />
      <div className="sc-row">
        <h3>{t("rows")} · {formatNumber(details.total)}</h3>
        <label className="sim-toggle"><input type="checkbox" checked={detail.issues} disabled={busy}
          onChange={event => { setFeedback(undefined); setDetail({ ...detail, page: 1, issues: event.target.checked }); }} />
          {t("issues")}</label>
      </div>
      <Records items={details.items} issues={detail.issues} retry={writer && !details.run.historical ? confirm : undefined}
        responses={responses} busy={busy || failed || loading} />
      <Pager page={detail.page} size={pageSize} total={details.total} busy={busy}
        change={page => setDetail({ ...detail, page })} />
    </>}
    {!data && !failed && <p role="status">{t("loading")}</p>}
    {dialog}
  </div>;
}

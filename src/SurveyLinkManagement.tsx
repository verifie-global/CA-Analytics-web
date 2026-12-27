import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";
import { permits } from "./permissions";
import { surveyMessages } from "./surveyMessages";
import { canRevokeLink } from "./surveyCollectionApi";
import { collectionMessages } from "./surveyCollectionMessages";
import { linkMessages } from "./surveyLinkManagementMessages";
import { publicSurveyApiOrigin } from "./publicSurveyApi";
import { LinkTime, SurveyLinkDialog, type LinkDialog } from "./SurveyLinkDialogs";
import {
  channels, dateFields, downloadLinks, linkQuery, managementApi, statuses, visibleFields,
  type LinkFilters, type LinkPage, type LinkRow,
} from "./surveyLinkManagementApi";
import type { AppSettings } from "./types";
import "./surveyCollection.css";
import "./surveyLinkManagement.css";

type Props = {
  settings: AppSettings; id: string; name: string; editable: boolean; onBack: () => void;
  onDenied: (status: number) => void; onChanged?: () => void; backTo?: "links" | "surveys";
};
type Scope = { campaigns: boolean; responses: boolean };
type Search = { filters: LinkFilters; page: number; size: number };
const initial: Search = { filters: {}, page: 1, size: 25 };
const secondary = "secondary-button small-button";
const summaryKeys = ["total", ...statuses] as const;
const paths = {
  link: "M10 14l4-4m-1-4 2-2a4.3 4.3 0 0 1 6 6l-4 4a4.3 4.3 0 0 1-6 0m2-4a4.3 4.3 0 0 0-6 0l-4 4a4.3 4.3 0 1 0 6 6l2-2",
  back: "M20 12H4m7-7-7 7 7 7",
  refresh: "M20 11a8 8 0 1 0-2 6M20 4v7h-7",
  filters: "M3 5h18M6 12h12M9 19h6",
  export: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
};
function Icon({ name }: { name: keyof typeof paths }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name]} /></svg>;
}

function SearchBar({ filters, versions, campaigns, responses, apply }: Scope & {
  filters: LinkFilters; versions: number[]; apply: (filters: LinkFilters) => void;
}) {
  const { locale } = useI18n();
  const t = linkMessages(locale);
  const c = collectionMessages(locale);
  const [draft, setDraft] = useState(filters);
  const [open, setOpen] = useState(false);
  const fields = campaigns ? visibleFields(responses) : [];
  const count = [...dateFields, ...fields].filter(key => draft[key]?.trim()).length;
  const badRange = (["created", "submitted"] as const).some(key => {
    const from = key === "created" ? draft.createdFrom : draft.submittedFrom;
    const to = key === "created" ? draft.createdTo : draft.submittedTo;
    return from && to && from > to;
  });
  const bind = (key: keyof LinkFilters) => ({
    value: draft[key] ?? "",
    onChange: (e: { target: { value: string } }) => setDraft({ ...draft, [key]: e.target.value }),
  });
  const placeholder = t(campaigns ? "query" : "link");
  return <form role="search" className="slm-filters" onSubmit={e => {
    e.preventDefault();
    if (!badRange) apply({ ...draft, status: filters.status });
  }}>
    <div className="sv-actions">
      <input type="search" aria-label={placeholder} placeholder={placeholder} autoComplete="off" maxLength={254} {...bind("q")} />
      <label>{c("version")}
        <select {...bind("version")}>
          <option value="">{t("all")}</option>
          {versions.map(v => <option value={v} key={v}>v{v}</option>)}
        </select>
      </label>
      {campaigns && <label>{t("channel")}
        <select {...bind("channel")}>
          <option value="">{t("all")}</option>
          {channels.map(channel => <option key={channel} value={channel}>{t(channel)}</option>)}
        </select>
      </label>}
      <button type="button" className={secondary + " button-with-icon"} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="filters" />{t("filters")}{count > 0 && " · " + count}
      </button>
      <button className="small-button" disabled={!!badRange}>{t("apply")}</button>
      <button type="button" className={secondary} onClick={() => { setDraft({}); apply({}); }}>{t("reset")}</button>
    </div>
    {open && <div className="slm-advanced">
      {dateFields.map(key => <label key={key}>{t(key)}<input type="date" {...bind(key)} /></label>)}
      {fields.map(key => <label key={key}>{t(key)}
        <input type="text" autoComplete="off" maxLength={key === "campaign" ? 120 : 254} {...bind(key)} />
      </label>)}
    </div>}
    {badRange && <p role="alert">{t("invalid")}</p>}
  </form>;
}

function LinkTable({ items, campaigns, editable, selected, select, open, currentVersion, matching }: {
  items: LinkRow[]; campaigns: boolean; editable: boolean; selected: string[]; select: (ids: string[]) => void;
  open: (dialog: LinkDialog) => void; currentVersion: number; matching: boolean;
}) {
  const { locale } = useI18n();
  const t = linkMessages(locale);
  const c = collectionMessages(locale);
  const common = surveyMessages(locale);
  const revocable = items.filter(canRevokeLink).map(row => row.id);
  const all = selected.length > 0 && selected.length === revocable.length;
  return <>
    {selected.length > 0 && <div className="sv-actions">
      <button className="small-button" onClick={() => open({ mode: "revoke", ids: selected })}>
        {t("selected")} ({selected.length})
      </button>
      <button className={secondary} onClick={() => select([])}>{t("clearSelection")}</button>
    </div>}
    <div className="slm-scroll" tabIndex={0} role="region" aria-label={t("total")}>
      <table aria-label={t("title")}>
        <thead><tr>
          {editable && <th scope="col" data-title={t("selectPage")}><input type="checkbox" aria-label={t("selectPage")} checked={all}
            ref={el => { if (el) el.indeterminate = !!selected.length && !all; }}
            disabled={!revocable.length} onChange={() => select(all ? [] : revocable)} /></th>}
          <th scope="col">{t("link")} · {c("version")}</th>
          <th scope="col">{t("status")}</th>
          {campaigns && <th scope="col">{t("customer")} · {t("channel")}</th>}
          {campaigns && <th scope="col">{t("campaign")} · {t("service")}</th>}
          <th scope="col">{common("created")}</th>
          <th scope="col">{c("expires")}</th>
          <th scope="col">{c("submitted")}</th>
          {editable && <th scope="col">{common("actions")}</th>}
        </tr></thead>
        <tbody>{items.map(row => {
          const key = row.id.slice(0, 8);
          const checked = selected.includes(row.id);
          return <tr key={row.id} className={checked ? "slm-selected" : undefined}>
            {editable && <td className="slm-pick">{canRevokeLink(row) &&
              <input type="checkbox" aria-label={t("select") + " " + key} checked={checked} onChange={() =>
                select(checked ? selected.filter(value => value !== row.id) : [...selected, row.id])} />}
            </td>}
            <td className="slm-link"><button title={row.id} aria-label={t("details") + " " + key}
              onClick={() => open({ mode: "details", row })}>{key}</button> <small>v{row.version}</small></td>
            <td className="slm-status"><span className="sc-badge" data-status={row.status}>{c(row.status)}</span></td>
            {campaigns && <td data-label={t("customer") + " · " + t("channel")} data-channel={row.channel}>
              <span>{row.customer && <bdi>{row.customer}</bdi>}<small>{row.channel ? t(row.channel) : "—"}</small></span>
            </td>}
            {campaigns && <td data-label={t("campaign") + " · " + t("service")}>
              <span>{row.campaign || "—"}<small>{row.service}</small></span>
            </td>}
            <td data-label={common("created")}><LinkTime value={row.createdAt} /></td>
            <td data-label={c("expires")}><LinkTime value={row.expiresAt} /></td>
            <td data-label={c("submitted")}><LinkTime value={row.submittedAt} /></td>
            {editable && <td className="slm-action">
              {canRevokeLink(row) && <button className={secondary} aria-label={c("revoke") + " " + key}
                onClick={() => open({ mode: "revoke", ids: [row.id] })}>{c("revoke")}</button>}
              {row.status === "expired" && <button className={secondary} aria-label={t("reissue") + " " + key}
                disabled={!matching} title={matching ? undefined : c("mismatch")}
                onClick={() => open({ mode: "reissue", id: row.id, version: currentVersion })}>{t("reissue")}</button>}
            </td>}
          </tr>;
        })}</tbody>
      </table>
    </div>
  </>;
}

export default function SurveyLinkManagement(props: Props) {
  const { settings, id } = props;
  const campaigns = permits(settings, "surveyCampaigns");
  const responses = permits(settings, "surveyResponses");
  const editable = props.editable && permits(settings, "surveys", "write");
  // Do not retain search input or open individual responses across changes of access scope.
  const key = [settings.baseUrl, settings.companyId, settings.userId, id, campaigns, responses, editable].join("/");
  if (!permits(settings, "surveys")) return null;
  return <Grid key={key} {...props} campaigns={campaigns} responses={responses} editable={editable} />;
}

function Grid({ settings, id, name, editable, campaigns, responses, onDenied, onChanged, onBack, backTo }: Props & Scope) {
  const { locale, formatNumber } = useI18n();
  const t = linkMessages(locale);
  const c = collectionMessages(locale);
  const common = surveyMessages(locale);
  const api = managementApi(settings, id);
  const matching = !!publicSurveyApiOrigin && settings.baseUrl.trim().replace(/\/+$/, "") === publicSurveyApiOrigin;
  const canExport = permits(settings, "exports");
  const [search, setSearch] = useState(initial);
  const [selected, select] = useState<string[]>([]);
  const [dialog, open] = useState<LinkDialog>();
  const [working, setWorking] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [data, setData] = useState<LinkPage>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const { page, size, filters } = search;
  const first = (page - 1) * size;
  const callbacks = useRef({ onDenied, onChanged });
  callbacks.current = { onDenied, onChanged };
  const mounted = useRef(false);
  const exportRequest = useRef<AbortController | null>(null);

  function denied(error: unknown) {
    const status = (error as { status?: number })?.status;
    if (status !== 401 && status !== 403) return false;
    callbacks.current.onDenied(status);
    return true;
  }
  function change(next: Partial<Search>) {
    exportRequest.current?.abort();
    setExporting(false);
    setError("");
    setNotice("");
    select([]);
    setLoading(true);
    setSearch({ ...search, ...next });
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      exportRequest.current?.abort();
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    select([]);
    api.list(linkQuery(filters, page, size, campaigns, responses), signal).then(result => {
      if (signal.aborted) return;
      if (page > 1 && first >= result.total) {
        setSearch({ ...search, page: Math.max(1, Math.ceil(result.total / size)) });
        return;
      }
      setData(result);
      setLoading(false);
    }).catch(error => {
      if (signal.aborted) return;
      setData(undefined);
      setLoading(false);
      if (!denied(error)) setError(t(error?.status === 422 ? "narrow" : "failed"));
    });
    return () => controller.abort();
  }, [settings, id, search, campaigns, responses]);

  async function exportCsv() {
    if (!canExport || exporting || !data?.total || loading) return;
    const controller = new AbortController();
    exportRequest.current = controller;
    setExporting(true);
    setError("");
    try {
      const result = await api.export(linkQuery(filters, 1, size, campaigns, responses), controller.signal);
      if (controller.signal.aborted) return;
      if (result.items.length !== result.total) setError(t("limit"));
      else downloadLinks(result.items, campaigns, responses, id);
    } catch (error) {
      if (controller.signal.aborted || denied(error)) return;
      setError(t((error as { status?: number })?.status === 422 ? "limit" : "exportFailed"));
    } finally {
      if (!controller.signal.aborted) setExporting(false);
    }
  }

  async function confirm(days: number) {
    if (!editable || working || !dialog || loading || !data) return;
    setWorking(true);
    try {
      if (dialog.mode === "revoke") {
        const result = await api.revoke(dialog.ids);
        if (!mounted.current) return;
        open(undefined);
        change({});
        setNotice(t("revokedCount") + " · " + formatNumber(result.revoked));
      } else if (dialog.mode === "reissue" && matching) {
        const issued = await api.reissue(dialog.id, dialog.version, days);
        if (!mounted.current) return;
        open({ mode: "issued", issued });
        change({});
      } else return;
      callbacks.current.onChanged?.();
    } catch (error) {
      if (!mounted.current) return;
      open(undefined);
      if (!denied(error)) {
        change({});
        setError((error as { status?: number })?.status === 409 ? t("conflict") : common("saveError"));
      }
    } finally {
      if (mounted.current) setWorking(false);
    }
  }

  return <section className="layout sv-page slm" data-i18n-skip>
    <header className="dashboard-head">
      <div className="dashboard-head-title">
        <span className="dashboard-head-icon"><Icon name="link" /></span>
        <div><h1>{t("title")}</h1><p>{name}</p></div>
      </div>
      <div className="sv-actions">
        <button className={secondary + " button-with-icon"} onClick={onBack} autoFocus={backTo === "surveys"}>
          <Icon name="back" />{t(backTo === "surveys" ? "backToSurveys" : "back")}
        </button>
        <button className={secondary + " button-with-icon"} disabled={loading}
          onClick={() => change({})}><Icon name="refresh" />{common("refresh")}</button>
        {canExport && <button className="small-button button-with-icon" disabled={loading || exporting || !data?.total}
          onClick={exportCsv}><Icon name="export" />{t(exporting ? "exporting" : "export")}</button>}
      </div>
    </header>
    <div className="slm-totals" role="group" aria-label={t("status")}>
      {summaryKeys.map(key => {
        const count = data?.summary[key];
        const label = key === "total" ? t("total") : c(key);
        const value = count != null && !loading ? formatNumber(count) : "—";
        return <button key={key} aria-label={label + " " + value} aria-pressed={(filters.status || "total") === key}
          disabled={key === "opened" && count == null} data-status={key}
          onClick={() => change({ filters: { ...filters, status: key === "total" ? "" : key }, page: 1 })}>
          <span>{label}</span>
          <strong>{value}</strong>
        </button>;
      })}
    </div>
    <SearchBar filters={filters} campaigns={campaigns} responses={responses} versions={data?.versions ?? []}
      apply={values => change({ page: 1, filters: values })} />
    {notice && <p role="status" className="sv-saved">{notice}</p>}
    {error && <div role="alert" className="sv-actions">{error}
      {!data && <button className={secondary} onClick={() => change({})}>{common("retry")}</button>}
    </div>}
    {loading ? <p role="status">{t("loading")}</p> : data && <>
      {!data.total ? <div className="sv-empty">
        <span><Icon name="link" /></span>
        <h2>{Object.values(filters).some(Boolean) ? t("noMatches") : c("none")}</h2>
      </div> : <>
        <div className="slm-meta">
          <small>{t("utc")}</small>
          <label>{t("perPage")}
            <select value={size} onChange={e => change({ page: 1, size: Number(e.target.value) })}>
              {[25, 50, 100].map(n => <option key={n}>{n}</option>)}
            </select>
          </label>
        </div>
        <LinkTable items={data.items} campaigns={campaigns} editable={editable} selected={selected}
          select={select} open={open} currentVersion={data.currentVersion} matching={matching} />
        <footer className="grid-pager">
          <button className={secondary} disabled={page === 1} onClick={() => change({ page: page - 1 })}>{common("previous")}</button>
          <span>{formatNumber(first + 1)}–{formatNumber(first + data.items.length)} / {formatNumber(data.total)}</span>
          <button className={secondary} disabled={first + size >= data.total}
            onClick={() => change({ page: page + 1 })}>{common("next")}</button>
        </footer>
      </>}
    </>}
    {dialog && <SurveyLinkDialog key={dialog.mode} dialog={dialog} api={api} campaigns={campaigns}
      responses={responses} busy={working} close={() => open(undefined)} onDenied={onDenied} confirm={confirm} />}
  </section>;
}

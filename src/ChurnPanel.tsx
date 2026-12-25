import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { request } from "./api";
import { useI18n } from "./i18n";
import { alertMessages } from "./alertMessages";
import { churnMessages } from "./churnMessages";
import type { AppSettings } from "./types";
import "./churn.css";

type Band = "high" | "medium" | "low";
type Query = {days: number; band: Band | "all"; page: number};
type Signal = "exit" | "considering" | "competitor" | "unresolved" | "repeatIssue" | "negative" |
  "negativeTrend" | "lowSatisfaction" | "satisfactionDrop";
type Customer = {
  customer: string; score: number; band: Band; calls: number; customerTextCalls: number; lastAt: string;
  factors: {code: Signal; points: number; conversationId: string}[];
  history: {conversationId: string; at: string; satisfaction: number | null; sentiment: string | null;
    unresolved: boolean; customerText: boolean}[];
};
export type ChurnPage = {
  days: number; asOf: string; scannedCalls: number; unlinkedCalls: number; unscoredCalls: number; limited: boolean;
  high: number; medium: number; low: number; total: number; page: number; size: number; items: Customer[];
};
type Props = {
  settings: AppSettings; revision: number; onOpenCall: (id: string, seconds: null) => void;
  onDenied: (reason: unknown) => void; onLoading: (loading: boolean) => void;
  Dialog: ComponentType<{title: string; children: ReactNode; close: () => void; busy: boolean}>;
};

const bands = {all: "", high: "65–100", medium: "35–64", low: "0–34"} as const;
const ordered = (customer: Customer) => [...customer.factors].sort((a, b) => b.points - a.points);

function DateLabel({at}: {at: string}) {
  const {intlLocale} = useI18n();
  return <time dateTime={at}>{new Date(at).toLocaleString(intlLocale, {dateStyle: "medium", timeStyle: "short"})}</time>;
}

function Score({row}: {row: Customer}) {
  const c = churnMessages(useI18n().locale);
  return <span className="cr-score">
    <span><strong>{row.score}</strong> / 100</span>
    <span className="ac-badge" data-level={row.band === "high" ? "critical" : row.band}>{c(row.band)}</span>
  </span>;
}

function Signals({row, open}: {row: Customer; open: (id: string) => void}) {
  const {locale, formatNumber} = useI18n();
  const t = alertMessages(locale);
  const c = churnMessages(locale);
  return <div className="ac-review cr-detail">
    <div className="ac-heading">
      <Score row={row} />
      <span>{c("speech")} · {formatNumber(row.customerTextCalls)} / {formatNumber(row.calls)}</span>
    </div>
    <section className="ac-evidence">
      <h3>{c("reasons")}</h3>
      {row.factors.length ? <ul className="cr-reasons">
        {ordered(row).map(f => <li key={f.code}>
          <strong>+{f.points}</strong>
          <span>{c(f.code) ?? c("signal")}</span>
          <button type="button" className="ac-link" onClick={() => open(f.conversationId)}
            aria-label={t("openCall") + " · " + (c(f.code) ?? c("signal"))}>{t("openCall")}</button>
        </li>)}
      </ul> : <p>{c("noSignals")}</p>}
      <small>{c("explanation")}</small>
    </section>
    <section>
      <h3>{c("recent")}</h3>
      <ol className="ac-timeline">
        {row.history.slice(0, 5).map(call => <li key={call.conversationId}>
          <div>
            <DateLabel at={call.at} />
            <small>{[
              call.satisfaction != null && c("satisfaction") + " " + call.satisfaction + "/10",
              (call.sentiment === "positive" || call.sentiment === "neutral" || call.sentiment === "negative") && t(call.sentiment),
              call.unresolved && c("unresolved"),
              !call.customerText && c("noSpeech"),
            ].filter(Boolean).join(" · ")}</small>
          </div>
          <button type="button" className="ac-link" onClick={() => open(call.conversationId)}
            aria-label={t("openCall") + " · " + call.conversationId}>{t("openCall")}</button>
        </li>)}
      </ol>
    </section>
  </div>;
}

export function ChurnPanel({settings, revision, onLoading, onDenied, onOpenCall, Dialog}: Props) {
  const {locale, formatNumber} = useI18n();
  const t = alertMessages(locale);
  const c = churnMessages(locale);
  const [query, setQuery] = useState<Query>({days: 30, band: "all", page: 1});
  const [response, setResponse] = useState<{query: Query; revision: number; data?: ChurnPage}>();
  const [customer, setCustomer] = useState<Customer>();
  const denied = useRef(onDenied);
  denied.current = onDenied;

  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    setCustomer(undefined);
    onLoading(true);
    const params = new URLSearchParams({
      days: String(query.days), band: query.band, page: String(query.page), size: "25",
    });
    const path = "/api/companies/" + encodeURIComponent(settings.companyId) + "/alerts/churn";
    void request<ChurnPage>(settings, path, {signal, cache: "no-store"}, params).then(data => {
      if (!signal.aborted) setResponse({query, revision, data});
    }).catch(reason => {
      if (signal.aborted) return;
      if (reason?.status === 401 || reason?.status === 403) denied.current(reason);
      setResponse({query, revision});
    }).finally(() => { if (!signal.aborted) onLoading(false); });
    return () => controller.abort();
  }, [query, revision, settings, onLoading]);

  // Hide old data immediately, even while React is scheduling the next request.
  const current = response?.query === query && response.revision === revision ? response : undefined;
  const data = current?.data;
  const total = data ? data.low + data.medium + data.high : 0;
  const choose = (band: Query["band"]) => setQuery({...query, page: 1, band});

  return <section className="ac-panel cr-panel" aria-labelledby="cr-title">
    <div className="ac-heading">
      <div>
        <h2 id="cr-title">{c("title")}</h2>
        <p>{c("index")}</p>
      </div>
      <label>{c("window")}
        <select value={query.days} onChange={e => setQuery({...query, days: Number(e.target.value), page: 1})}>
          {[7, 30, 90].map(days => <option key={days} value={days}>{c("days").replace("#", String(days))}</option>)}
        </select>
      </label>
    </div>
    {!current ? <p role="status">{t("loading")}</p> : !data ? <div className="ac-row" role="alert">
      {c("failed")}
      <button type="button" className="secondary-button small-button" onClick={() => setQuery({...query})}>{c("retry")}</button>
    </div> : <>
      <div className="score-summary-grid ac-metrics cr-metrics">
        {(Object.keys(bands) as Query["band"][]).map(band =>
          <button type="button" key={band} data-band={band} aria-pressed={query.band === band}
            onClick={() => {if (query.band !== band) choose(band);}}>
            <span>{c(band)}{bands[band] && " · " + bands[band]}</span>
            <strong>{formatNumber(band === "all" ? total : data[band])}</strong>
          </button>)}
      </div>
      <div className="ac-heading cr-coverage" role="status">
        <span>{c("scanned")} {formatNumber(data.scannedCalls)} · {c("unlinked")} {formatNumber(data.unlinkedCalls)} · {c("unscored")} {formatNumber(data.unscoredCalls)}</span>
        <span>{c("asOf")} <DateLabel at={data.asOf}/></span>
      </div>
      {data.limited && <p className="cr-limited">{c("limited")}</p>}
      {!data.items.length ? <div className="empty-state ac-empty">
        {!total ? <><h3>{c("empty")}</h3><p>{c("emptyHint")}</p></> :
          <><h3>{c("noneHere")}</h3><button type="button" className="secondary-button small-button"
            onClick={() => choose("all")}>{t("viewAll")}</button></>}
      </div> : <table className="ac-table cr-table" aria-label={c("title")}>
        <thead><tr>
          <th>{t("customer")}</th><th>{c("score")}</th><th>{c("summary")}</th><th>{c("calls")}</th><th>{c("latest")}</th>
        </tr></thead>
        <tbody>{data.items.map((row, index) => {
          const factors = ordered(row);
          return <tr key={row.history[0]?.conversationId ?? index}>
            <td><button className="ac-link" type="button" aria-haspopup="dialog" onClick={() => setCustomer(row)}>
              {row.customer}<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5"/></svg>
            </button></td>
            <td data-label={c("score")}><Score row={row}/></td>
            <td data-label={c("summary")}><div>{factors.length ?
              factors.slice(0, 2).map(f => <div key={f.code}>{c(f.code) ?? c("signal")} <strong>+{f.points}</strong></div>) :
              c("noSignals")}</div></td>
            <td data-label={c("calls")}>{formatNumber(row.calls)}</td>
            <td data-label={c("latest")}><DateLabel at={row.lastAt}/></td>
          </tr>;
        })}</tbody>
      </table>}
      {(data.page > 1 || data.total > data.size) && <div className="ac-pagination">
        <span>{formatNumber(Math.min((data.page - 1) * data.size + 1, data.total))}–{formatNumber(Math.min(data.page * data.size, data.total))} {t("of")} {formatNumber(data.total)}</span>
        <button type="button" className="secondary-button small-button" disabled={data.page <= 1}
          onClick={() => setQuery({...query, page: data.page - 1})}>{t("previous")}</button>
        <button type="button" className="secondary-button small-button" disabled={data.page * data.size >= data.total}
          onClick={() => setQuery({...query, page: data.page + 1})}>{t("next")}</button>
      </div>}
      <details className="cr-guide">
        <summary>{c("guide")}</summary>
        <p>{c("grouping")}</p>
        <p>{c("explanation")}</p>
      </details>
      {customer && <Dialog title={customer.customer} busy={false} close={() => setCustomer(undefined)}>
        <Signals row={customer} open={id => {setCustomer(undefined); onOpenCall(id, null);}} />
      </Dialog>}
    </>}
  </section>;
}


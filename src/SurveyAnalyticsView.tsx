import { useState, type ReactNode } from "react";
import { useI18n } from "./i18n";
import { designerMessages } from "./designerMessages";
import { surveyMessages } from "./surveyMessages";
import { campaignMessages } from "./surveyCampaignMessages";
import { collectionMessages } from "./surveyCollectionMessages";
import { feedbackMessages } from "./surveyFeedbackMessages";
import { causes, statuses } from "./surveyFeedbackApi";
import { analyticsViewMessages } from "./surveyAnalyticsViewMessages";
import type { SurveyAnalytics } from "./surveyAnalyticsApi";
import "./surveyAnalyticsView.css";

type Props = { data: SurveyAnalytics; onSurvey: (id: string) => void };
const activity = ["issued", "submitted", "responseRate"] as const;
const scores = ["nps", "csat", "ces", "friendliness"] as const;
const metrics = [...activity, ...scores];
type Metric = typeof metrics[number];
type Score = typeof scores[number];

function useLabels() {
  const { locale, intlLocale, formatNumber } = useI18n();
  const t = analyticsViewMessages(locale);
  const collection = collectionMessages(locale);
  const metric: Record<Metric, string> = {
    issued: collection("issued"), submitted: collection("responses"), responseRate: t("responseRate"),
    nps: "NPS", csat: "CSAT", ces: "CES", friendliness: designerMessages(locale)("friendliness"),
  };
  const num = (value: number) => formatNumber(value, { maximumFractionDigits: 1 });
  const value = (key: Metric, n: number | null) =>
    n == null ? "—" : num(n) + (key === "responseRate" || key === "csat" ? "%" : "");
  const dates = new Intl.DateTimeFormat(intlLocale, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const date = (iso: string) => new Date(iso + "T00:00:00Z");
  const range = (from: string, to: string) => dates.formatRange(date(from), date(to));
  return { t, collection, metric, value, num, range, feedback: feedbackMessages(locale),
    common: surveyMessages(locale), campaign: campaignMessages(locale) };
}

const icons = {
  issued: "M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2",
  submitted: "M9 5H5v16h14V5h-4M9 3h6v4H9zM8 13l3 3 5-5",
  responseRate: "M4 20 20 4M10 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0M20 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  trend: "M3 18l7-7 4 4 7-9m-7 0h7v7",
  scores: "M12 2l3 6.4 7 1-5 5 1.2 7L12 18l-6.2 3.4L7 14.4l-5-5 7-1Z",
  performance: "M4 4v16h16M9 15v-4m5 4V5m5 10V8",
  channels: "M3 10 21 3l-7 18-3-8-8-3ZM11 13 21 3",
  languages: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2q-8 10 0 20 8-10 0-20Z",
  workflow: "M3 6h2m4 0h12M3 12h2m4 0h12M3 18h2m4 0h6M16 18l2 2 4-5",
  causes: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6M10 7v3m0 3v.1",
};

function Label({ icon, children }: { icon: keyof typeof icons; children: ReactNode }) {
  return <span className="sav-label" data-icon={icon}>
    <span aria-hidden="true"><svg viewBox="0 0 24 24"><path d={icons[icon]} /></svg></span>
    {children}
  </span>;
}

function Overview({ data }: Pick<Props, "data">) {
  const { t, metric, value, num, range } = useLabels();
  return <>
    <small>{t("comparison")} · {range(data.previousFrom, data.previousTo)}</small>
    <dl className="sav-kpis">
      {activity.map(key => {
        const current = data.current[key], previous = data.previous[key];
        const diff = current == null || previous == null ? null : Math.round((current - previous) * 10) / 10;
        return <div key={key} className="report-card">
          <dt><Label icon={key}>{metric[key]}</Label></dt>
          <dd>
            <strong>{value(key, current)}</strong>
            <span>
              {diff != null && <b data-direction={Math.sign(diff)}>
                {diff > 0 ? "+" : ""}{num(diff)}{key === "responseRate" && " " + t("points")}
              </b>}
              <small>{t("previous")} · {value(key, previous)}</small>
            </span>
          </dd>
        </div>;
      })}
    </dl>
  </>;
}

function Trend({ data }: Pick<Props, "data">) {
  const { t, metric, value, range, num } = useLabels();
  const [key, select] = useState<Metric>("submitted");
  const [at, inspect] = useState<number>();
  const periods = data.trend;
  const points = periods.map(p => p.metrics[key]);
  const peak = Math.max(1, ...points.map(v => v ?? 0));
  const max = key === "issued" || key === "submitted" ? peak : key === "ces" ? 7 : key === "friendliness" ? 5 : 100;
  const min = key === "nps" ? -100 : 0;
  const position = (n: number) => 100 * (n - min) / (max - min);
  const selected = at != null && periods[at] ? at : periods.length - 1;
  const label = (i: number) => range(periods[i].from, periods[i].to);
  return <section className="report-card sav-trend">
    <div className="sav-header">
      <h3><Label icon="trend">{t("trend")}</Label></h3>
      <select aria-label={t("metric")} value={key} onChange={e => select(e.target.value as Metric)}>
        {metrics.map(k => <option key={k} value={k}>{metric[k]}</option>)}
      </select>
    </div>
    {points.some(v => v != null) ? <>
      <div className="sav-reading">{label(selected)} <strong>{value(key, points[selected])}</strong></div>
      <div className="sav-plot">
        <div className="sav-axis" aria-hidden="true">
          <span>{num(max)}</span><span>{num((max + min) / 2)}</span><span>{num(min)}</span>
        </div>
        <div className="sav-bars" role="group" aria-label={metric[key]}>
          {points.map((v, i) => <button key={periods[i].from} type="button"
            aria-pressed={i === selected} tabIndex={i === selected ? 0 : -1}
            aria-label={label(i) + " · " + value(key, v)}
            onClick={() => inspect(i)} onPointerEnter={e => { if (e.pointerType === "mouse") inspect(i); }}
            onKeyDown={e => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              e.preventDefault();
              const next = e.key === "ArrowLeft" ? e.currentTarget.previousElementSibling : e.currentTarget.nextElementSibling;
              if (next instanceof HTMLButtonElement) { next.click(); next.focus(); }
            }}>
            {v != null && <i data-negative={v < 0} style={{
              bottom: position(Math.min(v, 0)) + "%", height: Math.abs(position(v) - position(0)) + "%",
            }} />}
          </button>)}
        </div>
      </div>
      <div className="sav-ends"><small>{range(data.from, data.from)}</small>
        {data.from !== data.to && <small>{range(data.to, data.to)}</small>}</div>
    </> : <p>{t("noScore")}</p>}
    <small>{t("trendHint")}</small>
  </section>;
}

function Ratings({ data }: Pick<Props, "data">) {
  const { t, collection, metric, value, num } = useLabels();
  const [key, select] = useState<Score>(scores.find(k => data.current[k] != null) ?? "nps");
  const counts = data.ratings[key] ?? [];
  const total = counts.reduce((sum, n) => sum + n, 0);
  const peak = Math.max(1, ...counts);
  const group = (i: number) => i <= 6 ? "detractors" : i <= 8 ? "passives" : "promoters";
  return <section className="report-card sav-scores">
    <h3><Label icon="scores">{t("scores")}</Label></h3>
    <div className="sav-score-options">
      {scores.map(k => <button type="button" key={k} aria-pressed={key === k} onClick={() => select(k)}>
        <span>{metric[k]}</span>
        <strong>{value(k, data.current[k])}
          {data.current[k] != null && (k === "ces" || k === "friendliness") && <small> / {k === "ces" ? 7 : 5}</small>}
        </strong>
        <small>{t("previous")} · {value(k, data.previous[k])}</small>
      </button>)}
    </div>
    {total === 0 ? <p>{t("noScore")}</p> : <>
      <div className="sav-header">
        <strong>{t("ratings")} · {metric[key]}</strong>
        <small>{collection("count")} · {num(total)}</small>
      </div>
      <dl className="sav-histogram">
        {counts.map((n, i) => <div key={i} data-group={key === "nps" ? group(i) : undefined}>
          <dt>{num(i + (key === "nps" ? 0 : 1))}</dt>
          <dd title={num(n)}>
            <span>{num(n)}</span>
            <i aria-hidden="true" style={{ height: 3 * n / peak + "rem" }} />
          </dd>
        </div>)}
      </dl>
      {key === "nps" && <div className="sav-legend">
        {(["detractors", "passives", "promoters"] as const).map(g =>
          <span key={g} data-group={g}>{t(g)} <b>{num(counts.reduce((sum, n, i) => group(i) === g ? sum + n : sum, 0))}</b></span>)}
      </div>}
    </>}
    <details><summary>{t("definitions")}</summary><p>{collection("metricHelp")}</p></details>
  </section>;
}

function Performance({ data, onSurvey, channels = false }: Props & { channels?: boolean }) {
  const { t, common, metric, value, campaign, num } = useLabels();
  const [page, go] = useState(0);
  const rows = channels ? data.channels : data.surveys;
  if (!rows?.length) return null;
  const names = new Map(data.options.map(s => [s.id, s]));
  const channelName = (key: string) => key === "direct" ? t("direct") :
    key === "email" ? campaign("emailChannel") : key === "sms" || key === "push" ? campaign(key) : key;
  const columns = metrics.filter(k => activity.some(a => a === k) || data.current[k] != null);
  const icon = channels ? "channels" : "performance";
  const pages = Math.ceil(rows.length / 10);
  const index = Math.min(page, pages - 1);
  return <section className="report-card sav-performance">
    <h3><Label icon={icon}>{t(icon)}</Label></h3>
    <div className="sav-scroll" role="region" aria-label={t(icon)} tabIndex={0}>
      <table>
        <thead><tr>
          <th scope="col">{channels ? campaign("channelLabel") : common("survey")}</th>
          {columns.map(k => <th key={k} scope="col">{metric[k]}</th>)}
        </tr></thead>
        <tbody>
          {rows.slice(index * 10, index * 10 + 10).map(row => {
            const survey = names.get(row.key);
            return <tr key={row.key}>
              <th scope="row">
                {channels ? channelName(row.key) : survey ? <>
                  {data.surveyId ? survey.name :
                    <button type="button" onClick={() => onSurvey(row.key)}>{survey.name}</button>}
                  {survey.archived && <small>{common("archived")}</small>}
                </> : common("survey")}
              </th>
              {columns.map(k => <td key={k} data-label={metric[k]}>
                {value(k, row.metrics[k])}
                {k === "responseRate" && row.metrics[k] != null && <Track percent={row.metrics[k]} />}
              </td>)}
            </tr>;
          })}
        </tbody>
      </table>
    </div>
    {pages > 1 && <div className="sv-actions sv-pagination">
      <span>{num(index + 1)} / {num(pages)}</span>
      <button type="button" className="small-button secondary-button" disabled={!index}
        onClick={() => go(index - 1)}>{common("previous")}</button>
      <button type="button" className="small-button secondary-button" disabled={index >= pages - 1}
        onClick={() => go(index + 1)}>{common("next")}</button>
    </div>}
  </section>;
}

function Track({ percent }: { percent: number }) {
  return <span className="sav-track" aria-hidden="true"><i style={{ width: percent + "%" }} /></span>;
}

type Row = { name: string; count: number };
function Breakdown({ kind, rows, total, children }: {
  kind: "languages" | "workflow" | "causes"; rows: Row[]; total: number; children?: ReactNode;
}) {
  const { t, num } = useLabels();
  return <section className="report-card sav-breakdown">
    <h3><Label icon={kind}>{t(kind)}</Label></h3>
    <dl>{rows.map(({ name, count }) => {
      const share = total ? 100 * count / total : 0;
      return <div key={name}>
        <dt>{name}</dt>
        <dd>
          <span>{num(count)} <small>{num(share)}%</small></span>
          <Track percent={share} />
        </dd>
      </div>;
    })}</dl>
    {children}
  </section>;
}

function FollowUp({ data }: Pick<Props, "data">) {
  const { t, common, feedback, num } = useLabels();
  const info = data.feedback;
  const total = data.current.submitted;
  if (!total) return <p className="report-card">{t("noResponses")}</p>;
  const languages = (["en", "hy", "ru"] as const).map(code => ({
    name: common(code), count: data.languages[code] ?? 0,
  })).filter(row => row.count > 0);
  const byCause = causes.map(cause => ({ name: feedback(cause), count: info?.causes[cause] ?? 0 }))
    .filter(row => row.count > 0).sort((a, b) => b.count - a.count);
  const unclassified = total - byCause.reduce((sum, row) => sum + row.count, 0);
  if (unclassified > 0) byCause.push({ name: feedback("unclassified"), count: unclassified });
  return <div className="sav-breakdowns">
    <Breakdown kind="languages" rows={languages} total={total} />
    {info && <>
      <Breakdown kind="workflow" total={total}
        rows={statuses.map(key => ({ name: feedback(key), count: info[key] }))}>
        <div className="sav-late" data-late={info.overdue > 0}>{t("late")} <b>{num(info.overdue)}</b></div>
      </Breakdown>
      <Breakdown kind="causes" rows={byCause} total={total} />
    </>}
  </div>;
}

export function SurveyAnalyticsView({ data, onSurvey }: Props) {
  return <div className="sav-view">
    <Overview data={data} />
    <div className="sav-charts">
      <Trend data={data} />
      <Ratings data={data} />
    </div>
    {!data.surveyId && <Performance data={data} onSurvey={onSurvey} />}
    <Performance channels data={data} onSurvey={onSurvey} />
    <FollowUp data={data} />
  </div>;
}

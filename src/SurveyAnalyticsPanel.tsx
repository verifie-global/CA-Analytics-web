import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";
import { permits } from "./permissions";
import { surveyMessages } from "./surveyMessages";
import { collectionMessages } from "./surveyCollectionMessages";
import { campaignMessages } from "./surveyCampaignMessages";
import { analyticsMessages } from "./surveyAnalyticsMessages";
import { analyticsViewMessages } from "./surveyAnalyticsViewMessages";
import { getSurveyAnalytics, recentPeriod, type SurveyAnalytics, type AnalyticsFilters } from "./surveyAnalyticsApi";
import { downloadSurveyAnalytics } from "./surveyAnalyticsCsv";
import { SurveyAnalyticsView } from "./SurveyAnalyticsView";
import type { AppSettings } from "./types";
import "./surveyAnalyticsPanel.css";

type Props = { settings: AppSettings; onUnauthorized: () => void };
const defaults = (): AnalyticsFilters => ({ ...recentPeriod(30), surveyId: "", version: "", channel: "" });
const periods = [[7, "week"], [30, "month"], [90, "quarter"], [365, "year"]] as const;

function startingFilters(): AnalyticsFilters {
  const query = new URLSearchParams(window.location.search);
  const from = query.get("from"), to = query.get("to");
  const validDate = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
  if (query.get("tab") !== "analytics" || !from || !to || !validDate(from) || !validDate(to) ||
      from < "2000-01-01" || from > to || to > recentPeriod(1).to ||
      Date.parse(to) - Date.parse(from) >= 366 * 86400000) return defaults();
  return { ...defaults(), from, to };
}

export default function SurveyAnalyticsPanel({ settings, onUnauthorized }: Props) {
  const { locale, intlLocale } = useI18n();
  const common = surveyMessages(locale);
  const t = analyticsMessages(locale);
  const campaign = campaignMessages(locale);
  const channels = permits(settings, "surveyCampaigns");
  const feedback = permits(settings, "surveyFeedback") && permits(settings, "surveyResponses");
  const [scope, setScope] = useState(startingFilters);
  const [period, setPeriod] = useState(() => {
    const preset = periods.find(([days]) => {
      const range = recentPeriod(days);
      return range.from === scope.from && range.to === scope.to;
    });
    return preset ? String(preset[0]) : "custom";
  });
  const [dates, setDates] = useState({ from: scope.from, to: scope.to });
  const [options, setOptions] = useState<SurveyAnalytics["options"]>([]);
  const [data, setData] = useState<SurveyAnalytics>();
  const [issue, setIssue] = useState<"failed" | "denied">();
  const survey = useRef<HTMLSelectElement>(null);
  const unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;
  const versions = options.find(option => option.id === scope.surveyId)?.versions ?? [];
  const today = recentPeriod(1).to;
  const invalid = !dates.from || !dates.to || dates.from < "2000-01-01" || dates.to > today ||
    dates.to < dates.from || Date.parse(dates.to) - Date.parse(dates.from) >= 366 * 86400000;
  const busy = !data && !issue;
  const format = (value: string) => new Date(value + "T00:00:00Z").toLocaleDateString(intlLocale,
    { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void getSurveyAnalytics(settings, scope, signal).then(result => {
      if (signal.aborted) return;
      setOptions(result.options);
      setData({ ...result, channels: channels ? result.channels : null, feedback: feedback ? result.feedback : null });
    }).catch(error => {
      if (signal.aborted) return;
      if (error?.status === 401 || error?.status === 403) {
        setOptions([]);
        setIssue("denied");
        if (error.status === 401) unauthorized.current();
      } else setIssue("failed");
    });
    return () => controller.abort();
  }, [settings, scope, channels, feedback]);

  function apply(change: Partial<AnalyticsFilters>) {
    setIssue(undefined);
    setData(undefined);
    setScope(old => ({ ...old, ...change }));
  }
  function choosePeriod(value: string) {
    setPeriod(value);
    if (value === "custom") {
      setDates({ from: scope.from, to: scope.to });
    } else {
      const range = recentPeriod(Number(value));
      setDates(range);
      apply(range);
    }
  }
  function reset() {
    const next = defaults();
    setPeriod("30");
    setDates({ from: next.from, to: next.to });
    apply(next);
  }
  function focusSurvey(id: string) {
    apply({ surveyId: id, version: "" });
    survey.current?.focus({ preventScroll: true });
    survey.current?.scrollIntoView?.({ block: "center" });
  }
  if (issue === "denied") return <p role="alert">{common("denied")}</p>;
  return <section className="sva-panel" aria-label={common("analytics")}>
    <div className="sva-controls">
      <div className="sva-filter-row">
        <label>{t("period")}
          <select value={period} onChange={e => choosePeriod(e.target.value)}>
            {periods.map(([value, key]) => <option value={value} key={value}>{t(key)}</option>)}
            <option value="custom">{t("custom")}</option>
          </select>
        </label>
        <label className="sva-survey">{common("survey")}
          <select ref={survey} value={scope.surveyId} onChange={e => apply({ surveyId: e.target.value, version: "" })}>
            <option value="">{t("all")}</option>
            {options.map(item => <option key={item.id} value={item.id}>
              {item.name}{item.archived ? " · " + common("archived") : ""}
            </option>)}
          </select>
        </label>
        {scope.surveyId && <label>{collectionMessages(locale)("version")}
          <select value={scope.version} onChange={e => apply({ version: e.target.value })}>
            <option value="">{t("versions")}</option>
            {versions.map(version => <option key={version} value={version}>v{version}</option>)}
          </select>
        </label>}
        {channels && <label>{t("channel")}
          <select value={scope.channel} onChange={e => apply({ channel: e.target.value })}>
            <option value="">{t("channels")}</option>
            <option value="direct">{analyticsViewMessages(locale)("direct")}</option>
            <option value="email">{campaign("emailChannel")}</option>
            <option value="sms">{campaign("sms")}</option>
            <option value="push">{campaign("push")}</option>
          </select>
        </label>}
        <button type="button" className="secondary-button small-button" onClick={reset}>{t("reset")}</button>
      </div>
      {period === "custom" && <form className="sva-filter-row sva-range" onSubmit={event => {
        event.preventDefault();
        if (!invalid) apply(dates);
      }}>
        {(["from", "to"] as const).map(key => <label key={key}>{t(key)}
          <input type="date" min="2000-01-01" max={today} required value={dates[key]}
            onChange={e => setDates({ ...dates, [key]: e.target.value })} />
        </label>)}
        <button className="small-button" disabled={invalid} type="submit">{t("apply")}</button>
        {invalid && <small role="alert">{t("invalid")}</small>}
      </form>}
      <div className="sva-caption">
        <span>{t("dates")} · {format(scope.from)} – {format(scope.to)} UTC</span>
        <div className="sv-actions">
          <button type="button" className="secondary-button small-button button-with-icon" disabled={busy}
            onClick={() => apply(period === "custom" ? {} : recentPeriod(Number(period)))}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7" /></svg>{common("refresh")}
          </button>
          {permits(settings, "exports") && <button type="button" className="small-button button-with-icon"
            disabled={!data?.current.issued} onClick={() => data && downloadSurveyAnalytics(data)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5" /></svg>{t("export")}
          </button>}
        </div>
      </div>
    </div>
    {busy && <p role="status">{common("loading")}</p>}
    {issue === "failed" && <div role="alert" className="sv-actions">{t("failed")}
      <button type="button" className="secondary-button small-button" onClick={() => apply({})}>{common("retry")}</button>
    </div>}
    {data && (data.current.issued > 0 ? <SurveyAnalyticsView data={data} onSurvey={focusSurvey} /> :
      <div className="sv-empty">
        <span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4v16h16M9 15v-4m5 4V5m5 10V8" /></svg></span>
        <h2>{t("empty")}</h2><p>{t(data.options.length ? "emptyHelp" : "start")}</p>
      </div>)}
  </section>;
}

import { useEffect, useRef, useState } from "react";
import type { AppSettings } from "./types";
import { useI18n } from "./i18n";
import { DashboardWidgetTitle } from "./DashboardWidgetTitle";
import { dashboardText } from "./dashboardText";
import { getSurveyAnalytics, type AnalyticsMetrics } from "./surveyAnalyticsApi";
import { analyticsMessages } from "./surveyAnalyticsMessages";
import { analyticsViewMessages } from "./surveyAnalyticsViewMessages";
import { collectionMessages } from "./surveyCollectionMessages";
import { surveyMessages } from "./surveyMessages";

type Props = {
  settings: AppSettings; from: string; to: string; callFiltered: boolean;
  onUnauthorized: () => void; onOpen?: () => void;
};
type Summary = { current: AnalyticsMetrics; previous: AnalyticsMetrics };
const metrics = ["issued", "submitted", "responseRate", "nps", "csat", "ces"] as const;

function SurveyReadings({ current, previous }: Summary) {
  const { locale, formatNumber } = useI18n();
  const t = dashboardText(locale);
  const collection = collectionMessages(locale);
  const labels = {
    issued: collection("issued"), submitted: collection("responses"),
    responseRate: analyticsViewMessages(locale)("responseRate"), nps: "NPS", csat: "CSAT", ces: "CES",
  };
  const format = (n: number) => formatNumber(n, { maximumFractionDigits: 1 });
  return <dl className="db-survey-readings">
    {metrics.map(metric => {
      const now = current[metric], before = previous[metric];
      const percent = metric === "responseRate" || metric === "csat";
      const delta = now == null || before == null ? null : Math.round((now - before) * 10) / 10;
      return <div key={metric}>
        <dt>{labels[metric]}</dt>
        <dd>
          <strong>{now == null ? "—" : format(now) + (percent ? "%" : "")}
            {now != null && metric === "ces" && <small> / 7</small>}</strong>
          {before != null && <span className="db-survey-prior">
            {delta != null && delta !== 0 && <b className="db-change">
              {delta > 0 ? "+" : ""}{format(delta)}{percent ? " " + t("pp") : ""}
            </b>}
            {t("vs")} {format(before)}{percent ? "%" : ""}
          </span>}
        </dd>
      </div>;
    })}
  </dl>;
}

export function DashboardSurveys({ settings, from, to, callFiltered, onUnauthorized, onOpen }: Props) {
  const { locale } = useI18n();
  const t = dashboardText(locale), common = surveyMessages(locale), analytics = analyticsMessages(locale);
  const [state, setState] = useState<Summary | "loading" | "failed" | "denied">("loading");
  const [attempt, retry] = useState(0);
  const unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setState("loading");
    void getSurveyAnalytics(settings, { from, to, surveyId: "", version: "", channel: "" }, signal)
      .then(({ current, previous }) => {
        if (!signal.aborted) setState({ current, previous });
      })
      .catch(error => {
        if (signal.aborted) return;
        if (error?.status === 401 || error?.status === 403) {
          setState("denied");
          if (error.status === 401) unauthorized.current();
        } else setState("failed");
      });
    return () => controller.abort();
  }, [settings, from, to, attempt]);

  if (state === "denied") return null;
  return <section className="report-card db-tile db-full db-surveys" aria-label={t("surveyAnalytics")}>
    <div className="db-heading">
      <div className="db-survey-heading">
        <DashboardWidgetTitle kind="surveys" label={t("surveyAnalytics")} />
        <span>{t(callFiltered ? "surveyAll" : "surveyScope")}</span>
      </div>
      {onOpen && <button type="button" className="secondary-button small-button" onClick={onOpen}>
        {t("surveyReport")} <span aria-hidden="true">→</span>
      </button>}
    </div>
    {state === "loading" ? <p role="status">{common("loading")}</p> :
      state === "failed" ? <div className="db-controls db-survey-error" role="status">
        {analytics("failed")}
        <button type="button" className="secondary-button small-button" onClick={() => retry(n => n + 1)}>
          {common("retry")}
        </button>
      </div> : state.current.issued === 0 && state.previous.issued === 0 ?
        <p>{analytics("empty")}</p> : <SurveyReadings {...state} />}
  </section>;
}

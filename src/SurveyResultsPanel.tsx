import { useState } from "react";
import { useI18n } from "./i18n";
import { designerMessages } from "./designerMessages";
import { collectionMessages } from "./surveyCollectionMessages";
import { surveyMessages } from "./surveyMessages";
import { CollectionData, PageControls, SurveyTime } from "./SurveyCollectionData";
import type { CollectionApi, SurveyResults } from "./surveyCollectionApi";

type Props = { api: CollectionApi; onDenied: (status: number) => void; individual: boolean };

function Responses({ api, onDenied, results }: Omit<Props, "individual"> & { results: SurveyResults }) {
  const { locale } = useI18n();
  const common = surveyMessages(locale);
  const t = collectionMessages(locale);
  const designer = designerMessages(locale);
  const [page, setPage] = useState(1);
  const [show, setShow] = useState(false);
  return <section className="sc-stack">
    <button className="small-button secondary-button" aria-expanded={show} onClick={() => {
      setPage(1);
      setShow(!show);
    }}>{t(show ? "conceal" : "show")}</button>
    {show && <CollectionData key={page} load={signal => api.responses(signal, results.version, page)} onDenied={onDenied}>
      {data => <>
        {data.items.map(item => <details key={item.id} className="sc-response">
          <summary><SurveyTime value={item.submittedAt} /> · {common(item.language)}</summary>
          {!item.answers.length && <p>{t("skipped")}</p>}
          <dl>{item.answers.map(answer => {
            const q = results.questions.find(question => question.id === answer.questionId);
            if (!q) return null;
            const values = Array.isArray(answer.value) ? answer.value : [answer.value];
            return <div key={q.id}>
              <dt>{q.prompt}</dt>
              <dd>{values.map(value => {
                if (q.type === "yesNo" && (value === "yes" || value === "no")) return designer(value);
                return q.options.find(option => option.id === value)?.label ?? value;
              }).join(", ")}</dd>
            </div>;
          })}</dl>
        </details>)}
        <PageControls page={page} total={data.total} change={setPage} />
      </>}
    </CollectionData>}
  </section>;
}

export function SurveyResultsPanel({ api, individual, onDenied }: Props) {
  const { locale } = useI18n();
  const t = collectionMessages(locale);
  const common = surveyMessages(locale);
  const designer = designerMessages(locale);
  const [version, setVersion] = useState<number>();
  const [refresh, reload] = useState(0);
  function score(value: number | null, type: string) {
    if (value == null) return "—";
    const suffix = type === "csat" ? "%" : type === "ces" ? " / 7" : type === "friendliness" ? " / 5" : "";
    return value.toLocaleString(locale, { maximumFractionDigits: 2 }) + suffix;
  }
  return <CollectionData key={`${refresh}-${version}`} load={signal => api.results(signal, version)} onDenied={onDenied}>
    {results => <>
      <div className="sc-row">
        {results.versions.length > 0 && <label className="sv-actions">{t("version")}
          <select value={results.version} onChange={event => setVersion(Number(event.target.value))}>
            {results.versions.map(v => <option key={v} value={v}>{v}</option>)}
          </select>
        </label>}
        <button className="small-button secondary-button" onClick={() => reload(refresh + 1)}>{common("refresh")}</button>
      </div>
      {!results.versions.length ? <p className="sv-empty">{t("none")}</p> : <>
        <dl className="sc-metrics">
          <div><dt>{t("issued")}</dt><dd>{results.issued}</dd></div>
          <div><dt>{t("responses")}</dt><dd>{results.submitted}</dd></div>
          {(["nps", "csat", "ces", "friendliness"] as const).map(metric => (
            results.questions.some(q => q.type === metric) && <div key={metric}>
              <dt>{metric === "friendliness" ? designer(metric) : metric.toUpperCase()}</dt>
              <dd>{score(results[metric], metric)}</dd>
            </div>
          ))}
        </dl>
        {results.questions.some(q => ["nps", "csat", "ces", "friendliness"].includes(q.type)) &&
          <p>{t("metricHelp")}</p>}
        <table className="sc-scores">
          <thead><tr><th>{common("questions")}</th><th>{t("count")}</th><th>{t("score")}</th></tr></thead>
          <tbody>{results.questions.map(q => <tr key={q.id}>
            <td>{q.prompt}<small>{designer(q.type)}</small></td><td>{q.count}</td><td>{score(q.score, q.type)}</td>
          </tr>)}</tbody>
        </table>
        {individual && results.submitted > 0 && <Responses api={api} onDenied={onDenied} results={results} />}
      </>}
    </>}
  </CollectionData>;
}

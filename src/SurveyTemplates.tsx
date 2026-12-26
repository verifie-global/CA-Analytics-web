import { useEffect, useMemo, useState } from "react";
import { useI18n } from "./i18n";
import { getDesign, getSurveys, surveyPageSize, type Survey, type SurveyList } from "./surveysApi";
import type { AppSettings } from "./types";
import { templates, type Question } from "./surveyDesign";
import { designerMessages } from "./designerMessages";
import { surveyMessages } from "./surveyMessages";
import { DesignIcon } from "./SurveyQuestionEditor";

type Props = { survey: Survey; settings: AppSettings; apply: (items: Question[]) => void; onDenied: (status: number) => void };

export function SurveyTemplates({ survey, settings, apply, onDenied }: Props) {
  const { locale } = useI18n();
  const t = designerMessages(locale);
  const common = surveyMessages(locale);
  const catalog = useMemo(() => templates(survey.defaultLanguage), [survey.defaultLanguage]);
  const [page, setPage] = useState(0);
  const [list, setList] = useState<SurveyList>();
  const [source, setSource] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!page || (list && !source)) return;
    const controller = new AbortController();
    const { signal } = controller;
    const request = source
      ? getDesign(settings, source, signal).then(doc => {
        if (signal.aborted) return;
        if (!doc.questions.length) setError(t("empty"));
        else if (doc.survey.status !== "draft") setError(t("missing"));
        else apply(doc.questions);
        setSource("");
      })
      : getSurveys(settings, { status: "draft", q: "", page }, signal).then(result => {
        if (!signal.aborted) setList(result);
      });
    request.catch(reason => {
      if (signal.aborted) return;
      if (reason?.status === 401 || reason?.status === 403) return onDenied(reason.status);
      setError(common("error"));
      setSource("");
    });
    return () => controller.abort();
  }, [settings, source, page, retry]);

  function selectPage(next: number) {
    setError("");
    setList(undefined);
    setSource("");
    setPage(next);
  }
  const available = list?.items.filter(item => item.id !== survey.id);
  return <div className="sd-template">
    <h3>{t("start")}</h3>
    <div className="sd-catalog">
      {catalog.map((item, index) => <button className="secondary-button" key={index}
        lang={survey.defaultLanguage} onClick={() => apply(item.questions)}>
        <DesignIcon name="forms" />
        <strong>{item.name}</strong>
        <span>{item.description}</span>
        <small lang={locale}>{t("questions")} · {item.questions.length}</small>
      </button>)}
    </div>
    <button className="secondary-button small-button" aria-expanded={page > 0}
      onClick={() => selectPage(page ? 0 : 1)}>
      <DesignIcon name="copy" />{t("fromDraft")}<DesignIcon name={page ? "up" : "down"} />
    </button>
    {page > 0 && <div className="sd-source">
      <p>{t("copyHint")}</p>
      {error && <div role="alert">{error} {!list && <button className="small-button secondary-button"
        onClick={() => { setError(""); setRetry(retry + 1); }}>{common("retry")}</button>}</div>}
      {((!list && !error) || source) && <p role="status">{common("loading")}</p>}
      {available?.length === 0 && <p>{t("noSource")}</p>}
      {available?.map(item => <button className="secondary-button" key={item.id} disabled={!!source}
        onClick={() => { setError(""); setSource(item.id); }}>
        <strong>{item.name}</strong><span>{common(item.defaultLanguage)}</span>
      </button>)}
      {list && list.total > surveyPageSize && <div className="sv-actions">
        <button className="secondary-button small-button" disabled={page === 1 || !!source}
          onClick={() => selectPage(page - 1)}>{common("previous")}</button>
        <button className="secondary-button small-button" disabled={page * surveyPageSize >= list.total || !!source}
          onClick={() => selectPage(page + 1)}>{common("next")}</button>
      </div>}
    </div>}
  </div>;
}

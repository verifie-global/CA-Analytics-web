import { useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "./i18n";
import { surveyMessages } from "./surveyMessages";
import { surveyPageSize } from "./surveysApi";

// Key each view by its request (survey, version or page). A new view must never
// display the previous page of individual responses while it loads.
export function CollectionData<T>({ load, onDenied, children }: {
  load: (signal: AbortSignal) => Promise<T>;
  onDenied: (status: number) => void;
  children: (data: T) => ReactNode;
}) {
  const common = surveyMessages(useI18n().locale);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<T>();
  const [failed, setFailed] = useState(false);
  const callbacks = useRef({ load, onDenied });
  callbacks.current = { load, onDenied };

  useEffect(() => {
    const controller = new AbortController();
    callbacks.current.load(controller.signal).then(result => {
      if (!controller.signal.aborted) setData(result);
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (error?.status === 401 || error?.status === 403) callbacks.current.onDenied(error.status);
      else setFailed(true);
    });
    return () => controller.abort();
  }, [attempt]);

  if (failed) return <div role="alert" className="sv-actions">
    {common("error")}
    <button className="small-button secondary-button" onClick={() => {
      setFailed(false);
      setAttempt(attempt + 1);
    }}>{common("retry")}</button>
  </div>;
  return data == null ? <p role="status">{common("loading")}</p> : children(data);
}

export function PageControls({ page, total, change }: { page: number; total: number; change: (page: number) => void }) {
  const t = surveyMessages(useI18n().locale);
  if (total <= surveyPageSize) return null;
  return <div className="sv-actions sv-pagination">
    <span>{(page - 1) * surveyPageSize + 1}–{Math.min(total, page * surveyPageSize)} / {total}</span>
    <button className="secondary-button small-button" disabled={page === 1} onClick={() => change(page - 1)}>{t("previous")}</button>
    <button className="secondary-button small-button" disabled={total <= page * surveyPageSize} onClick={() => change(page + 1)}>{t("next")}</button>
  </div>;
}

export function SurveyTime({ value }: { value: string }) {
  const { locale } = useI18n();
  return <time dateTime={value}>{new Date(value).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}</time>;
}

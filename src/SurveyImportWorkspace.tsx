import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";
import { useStudioConfirm } from "./useStudioConfirm";
import { NpsIntegrations } from "./NpsIntegrations";
import { SurveyImportSources } from "./SurveyImportSources";
import { importMessages } from "./surveyImportMessages";
import { surveyMessages } from "./surveyMessages";
import { getSurveys, surveyPageSize, type SurveyFilter, type SurveyList } from "./surveysApi";
import type { AppSettings } from "./types";

type Props = {
  settings: AppSettings;
  write: boolean;
  onUnauthorized?: () => void;
  onDirty: (value: boolean) => void;
  onSaving: (value: boolean) => void;
};

export default function SurveyImportWorkspace(props: Props) {
  const { settings, write } = props;
  const identity = [settings.baseUrl, settings.companyId, settings.userId, settings.accessToken, !!settings.apiToken, write];
  return <Workspace key={JSON.stringify(identity)} {...props} />;
}

function Workspace({ settings, write, onUnauthorized, onDirty, onSaving }: Props) {
  const { locale } = useI18n();
  const t = importMessages(locale);
  const { discard, dialog } = useStudioConfirm();
  const [specific, setSpecific] = useState(false);
  const [saving, setSaving] = useState(false);
  const dirty = useRef(false);
  function navigate(proceed: () => void) {
    if (!saving) discard(dirty.current, proceed);
  }
  const editor = {
    settings, write: write && !!settings.userId && !settings.apiToken, onUnauthorized,
    onDirty(value: boolean) { dirty.current = value; onDirty(value); },
    onSaving(value: boolean) { setSaving(value); onSaving(value); },
  };

  return <div className="sc-stack" data-i18n-skip>
    <div role="group" aria-label={t("title")} className="si-scope">
      <button type="button" aria-pressed={!specific} disabled={saving}
        onClick={() => specific && navigate(() => setSpecific(false))}>{t("sharedSources")}</button>
      <button type="button" aria-pressed={specific} disabled={saving}
        onClick={() => !specific && navigate(() => setSpecific(true))}>{t("surveySpecific")}</button>
    </div>
    {specific ? <SurveyPicker {...editor} saving={saving} navigate={navigate} /> : <NpsIntegrations {...editor} />}
    {dialog}
  </div>;
}

function SurveyPicker({ settings, write, onUnauthorized, onSaving, onDirty, navigate, saving }:
  Props & { saving: boolean; navigate: (proceed: () => void) => void }) {
  const { locale, formatNumber } = useI18n();
  const t = importMessages(locale), common = surveyMessages(locale);
  const [filter, setFilter] = useState<SurveyFilter>({ status: "draft", page: 1, q: "" });
  const [search, setSearch] = useState("");
  const [data, setData] = useState<SurveyList>();
  const [selected, setSelected] = useState("");
  const [error, setError] = useState<"error" | "denied">();
  const unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void getSurveys(settings, filter, signal).then(result => {
      if (!signal.aborted) setData(result);
    }).catch(failure => {
      if (signal.aborted) return;
      setError(failure?.status === 403 ? "denied" : "error");
      if (failure?.status === 401) unauthorized.current?.();
    });
    return () => controller.abort();
  }, [settings, filter]);

  function reload(next: SurveyFilter) {
    navigate(() => {
      setSelected("");
      setData(undefined);
      setError(undefined);
      setSearch(next.q);
      setFilter(next);
    });
  }

  const survey = data?.items.find(item => item.id === selected);
  const first = (filter.page - 1) * surveyPageSize;
  const archived = filter.status === "archived";
  return <>
    <section className="sc-import sc-stack">
      <small>{t("specificHelp")}</small>
      <div className="si-survey-picker">
        <label>{t("surveyStatus")}
          <select disabled={saving} value={filter.status}
            onChange={event => reload({ status: event.target.value === "archived" ? "archived" : "draft", q: "", page: 1 })}>
            <option value="draft">{common("active")}</option>
            <option value="archived">{common("archived")}</option>
          </select>
        </label>
        <label>{common("survey")}
          <select value={selected} disabled={saving || !data?.items.length} onChange={event => {
            const value = event.target.value;
            navigate(() => setSelected(value));
          }}>
            <option value="">{t("pickSurvey")}</option>
            {data?.items.map(item => <option key={item.id} value={item.id}>{item.name} · v{item.version}</option>)}
          </select>
        </label>
      </div>
      {archived && <small>{t("archiveReadOnly")}</small>}
      {(filter.q || filter.page > 1 || (data && data.total > surveyPageSize)) && <div className="sc-row">
        <form className="sv-search" onSubmit={event => {
          event.preventDefault();
          reload({ ...filter, page: 1, q: search.trim() });
        }}>
          <input type="search" aria-label={common("search")} placeholder={common("search")} value={search}
            maxLength={100} disabled={saving} onChange={event => setSearch(event.target.value)} />
          <button className="small-button secondary-button" type="submit" disabled={saving}>{common("search")}</button>
          {filter.q && <button type="button" className="small-button secondary-button" disabled={saving}
            onClick={() => reload({ ...filter, page: 1, q: "" })}>{common("clear")}</button>}
        </form>
        {data && (filter.page > 1 || data.total > surveyPageSize) && <div className="sv-actions sv-pagination">
          <button className="small-button secondary-button" type="button" disabled={saving || filter.page === 1}
            onClick={() => reload({ ...filter, page: filter.page - 1 })}>{common("previous")}</button>
          <span>{formatNumber(data.items.length ? first + 1 : 0)}–{formatNumber(data.items.length ? first + data.items.length : 0)} / {formatNumber(data.total)}</span>
          <button className="small-button secondary-button" type="button" disabled={saving || first + surveyPageSize >= data.total}
            onClick={() => reload({ ...filter, page: filter.page + 1 })}>{common("next")}</button>
        </div>}
      </div>}
      {error ? <div className="sc-row" role="alert">{common(error)}
        <button className="small-button secondary-button" type="button"
          onClick={() => reload({ ...filter })}>{common("refresh")}</button>
      </div> : !data ? <small role="status">{common("loading")}</small> :
        data.items.length === 0 && <small role="status">{common(filter.q ? "noMatches" : archived ? "emptyArchive" : "none")}</small>}
    </section>
    {survey && <SurveyImportSources settings={settings} surveyId={survey.id} surveyVersion={survey.version}
      write={write && !archived && survey.status === "draft"} onUnauthorized={onUnauthorized}
      onDirty={onDirty} onSaving={onSaving} />}
  </>;
}

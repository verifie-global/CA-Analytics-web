import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";
import { surveyMessages } from "./surveyMessages";
import { campaignMessages } from "./surveyCampaignMessages";
import { surveyCampaignApi, type Action, type Campaign, type Details } from "./surveyCampaignApi";
import { SurveyCampaignDraft } from "./SurveyCampaignDraft";
import { CollectionData, PageControls, SurveyTime } from "./SurveyCollectionData";
import type { AppSettings, LocaleCode } from "./types";
import "./surveyCampaign.css";

type Props = {
  settings: AppSettings; id: string; version: number; languages: LocaleCode[];
  editable: boolean; ready: boolean; dirty: boolean;
  onDenied: (status: number) => void; onDirty: (value: boolean) => void; setBusy: (value: boolean) => void;
  ask: (message: string, action: string, accept: () => void) => void;
  discard: (dirty: boolean, proceed: () => void) => void;
};

function validTime(value: string) {
  const date = new Date(value);
  const delay = date.getTime() - Date.now();
  // Catch times in a local daylight-saving gap that Date would silently roll forward.
  return delay > 0 && delay <= 365 * 86400000 &&
    date.getHours() === Number(value.slice(11, 13)) && date.getMinutes() === Number(value.slice(14, 16));
}

function Controls({ campaign, canStart, mailReady, ask, transition }: {
  campaign: Campaign; canStart: boolean; mailReady: boolean; ask: Props["ask"];
  transition: (action: Action, startsAt?: string | null) => void;
}) {
  const { locale } = useI18n();
  const t = campaignMessages(locale);
  const [scheduled, schedule] = useState(false);
  const [time, setTime] = useState("");
  const [invalidTime, setInvalidTime] = useState(false);
  const draft = campaign.status === "draft";
  const paused = campaign.status === "paused";
  const label = paused ? t("resume") : scheduled ? t("scheduleAction") : t("start");
  const when = draft && scheduled ? time : paused && campaign.startsAt && Date.parse(campaign.startsAt) > Date.now()
    ? campaign.startsAt : null;
  function confirmDelivery() {
    if (!mailReady || (draft && !canStart)) return;
    if (scheduled && !validTime(time)) { setInvalidTime(true); return; }
    const date = when ? new Date(when) : null;
    const summary = [campaign.name, t("recipients") + " " + campaign.total,
      date?.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) ?? t("now")].join(" · ");
    ask(summary + ". " + t("consent"), label, () => {
      if (scheduled && !validTime(time)) { setInvalidTime(true); return; }
      transition(paused ? "resume" : "start", date?.toISOString() ?? null);
    });
  }
  const canPause = campaign.status === "scheduled" || campaign.status === "running";
  if (!draft && !paused && !canPause) return null;
  return <div className="sc-stack sc-question">
    {draft && !canStart && <p role="alert">{t("oldDraft")}</p>}
    {((draft && canStart) || paused) && !mailReady && <p role="alert">{t("noMail")}</p>}
    {draft && canStart && mailReady && <>
      <div className="sv-actions">
        <label className="sv-actions sc-check">
          <input type="checkbox" checked={scheduled} onChange={e => {
            schedule(e.target.checked); setInvalidTime(false);
          }} />{t("schedule")}
        </label>
        {scheduled && <label>{t("time")}
          <input type="datetime-local" required value={time} onChange={e => {
            setTime(e.target.value); setInvalidTime(false);
          }} />
        </label>}
      </div>
      {scheduled && (invalidTime || (time && !validTime(time))) && <p role="alert">{t("badTime")}</p>}
    </>}
    <div className="sv-actions">
      {((draft && canStart) || paused) && <button type="button" className="small-button"
        disabled={!mailReady || (scheduled && !validTime(time))} onClick={confirmDelivery}>{label}</button>}
      {canPause && <button type="button" className="small-button"
        onClick={() => ask(t("confirmPause"), t("pause"), () => transition("pause"))}>{t("pause")}</button>}
      <button type="button" className="small-button secondary-button"
        onClick={() => ask(t("confirmCancel"), t("cancel"), () => transition("cancel"))}>{t("cancel")}</button>
    </div>
  </div>;
}

function Overview({ data, page, change }: { data: Details; page: number; change: (value: number) => void }) {
  const { locale } = useI18n();
  const t = campaignMessages(locale);
  const common = surveyMessages(locale);
  return <>
    <h3>{t("recipients")} · {data.total}</h3>
    <ul className="sc-campaign-rows">
      {data.items.map(item => <li key={item.id}>
        <div><strong>{item.email}</strong><small>{[item.name, common(item.language)].filter(Boolean).join(" · ")}</small></div>
        <div>
          {item.sentAt && <small>{t("sent")} · <SurveyTime value={item.sentAt} /></small>}
          {item.remindedAt && <small>{t("reminded")} · <SurveyTime value={item.remindedAt} /></small>}
        </div>
        <span className="sc-badge" data-status={item.status}>{t(item.status)}</span>
      </li>)}
    </ul>
    <PageControls page={page} total={data.total} change={change} />
  </>;
}

export function SurveyCampaignPanel(props: Props) {
  const { settings, id, editable, ready, version, onDenied, onDirty, setBusy, ask, discard } = props;
  const { locale } = useI18n();
  const common = surveyMessages(locale);
  const t = campaignMessages(locale);
  const api = surveyCampaignApi(settings, id);
  const [view, setView] = useState<"list" | "create" | "detail">("list");
  const [selected, select] = useState("");
  const [page, change] = useState(1);
  const [revision, refresh] = useState(0);
  const [error, setError] = useState<"conflict" | "invalid" | "noMail" | "saveError">();
  const mounted = useRef(false);
  const locked = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  function open(next: typeof view, campaignId = "") {
    onDirty(false);
    setError(undefined);
    setView(next);
    select(campaignId);
    change(1);
    refresh(n => n + 1);
  }
  async function run<T>(send: () => Promise<T>, success: (data: T) => void) {
    if (locked.current || !editable) return;
    locked.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const result = await send();
      if (mounted.current) success(result);
    } catch (e) {
      if (!mounted.current) return;
      const status = (e as { status?: number })?.status;
      if (status === 401 || status === 403) onDenied(status);
      else if (status === 409 || status === 404) setError("conflict");
      else if (status === 400 || status === 422) setError("invalid");
      else if (status === 503) setError("noMail");
      else setError("saveError");
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  const key = [view, selected, page, revision].join("-");
  return <section className="sc-stack sc-campaign">
    <div className="sc-row">
      {view === "list" ? <h3>{t("campaigns")}</h3> :
        <button className="small-button secondary-button" type="button"
          onClick={() => discard(props.dirty, () => open("list"))}>← {t("goBack")}</button>}
      {view === "create" ? <h3>{t("newCampaign")} · v{version}</h3> :
        <button className="small-button secondary-button" type="button"
          onClick={() => { setError(undefined); refresh(revision + 1); }}>{common("refresh")}</button>}
    </div>
    {error && <p role="alert">{error === "saveError" ? common("saveError") : t(error)}</p>}
    {view === "create" && editable && ready && <SurveyCampaignDraft api={api} version={version} languages={props.languages}
      run={run} onDirty={onDirty} setBusy={setBusy} onSaved={campaign => open("detail", campaign.id)} />}
    {view === "list" && <CollectionData key={key} load={signal => api.list(page, signal)} onDenied={onDenied}>
      {data => <>
        {editable && !data.mailReady && <p role="status">{t("noMail")}</p>}
        {editable && !ready && <p role="status">{t("needsDesign")}</p>}
        {!data.total && <p className="sv-empty">{t("emptyList")}</p>}
        {editable && ready && <button type="button" className="small-button"
          onClick={() => open("create")}>{t("newCampaign")}</button>}
        <ul className="sc-campaign-rows">
          {data.items.map(c => <li key={c.id}>
            <div>
              <button type="button" className="sc-campaign-name" onClick={() => open("detail", c.id)}>{c.name}</button>
              <small>v{c.surveyVersion} · <SurveyTime value={c.startsAt ?? c.createdAt} /></small>
            </div>
            <div><small>{t("recipients")} · {c.total}</small><small>{t("submitted")} · {c.submitted}</small></div>
            <span className="sc-badge" data-status={c.status}>{t(c.status)}</span>
          </li>)}
        </ul>
        <PageControls page={page} total={data.total} change={change} />
      </>}
    </CollectionData>}
    {view === "detail" && <CollectionData key={key} load={signal => api.details(selected, page, signal)} onDenied={onDenied}>
      {data => {
        const c = data.campaign;
        return <>
          <div className="sc-row">
            <h3>{c.name} · v{c.surveyVersion}</h3>
            <span className="sc-badge" data-status={c.status}>{t(c.status)}</span>
          </div>
          <div className="sv-actions">
            {c.startsAt && <small>{t("time")} · <SurveyTime value={c.startsAt} /></small>}
            <small>{t("expiry")} · {c.expiresInDays}</small>
            <small>{c.reminderAfterDays ? t("afterDays") + " · " + c.reminderAfterDays : t("noReminder")}</small>
          </div>
          <dl className="sc-metrics">
            {(["pending", "sent", "reminded", "submitted", "failed"] as const).map(metric =>
              <div key={metric}><dt>{t(metric)}</dt><dd>{c[metric]}</dd></div>)}
          </dl>
          {editable && !error && <Controls campaign={c} mailReady={data.mailReady}
            canStart={ready && c.surveyVersion === version} ask={ask}
            transition={(action, startsAt) => void run(() => api.transition(c, action, startsAt), result => open("detail", result.id))} />}
          <Overview data={data} page={page} change={change} />
        </>;
      }}
    </CollectionData>}
  </section>;
}

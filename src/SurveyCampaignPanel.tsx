import { useEffect, useRef, useState } from "react";
import { customerText } from "./SurveyCustomers";
import { useI18n } from "./i18n";
import { surveyMessages } from "./surveyMessages";
import { campaignMessages } from "./surveyCampaignMessages";
import {
  canDeliver, channelLabel, channels, destination, providerLabel, providerNames, setupMessage, surveyCampaignApi,
  type Action, type Campaign, type Channel, type Details, type Integrations,
} from "./surveyCampaignApi";
import { SurveyMessageTemplates } from "./SurveyMessageTemplates";
import { templateMessages } from "./surveyTemplateMessages";
import { SurveyCampaignDraft } from "./SurveyCampaignDraft";
import { SurveyServiceCodes } from "./SurveyServiceCodes";
import { serviceCodeMessages } from "./surveyServiceCodeMessages";
import { SurveyImportSources } from "./SurveyImportSources";
import { CollectionData, PageControls, SurveyTime } from "./SurveyCollectionData";
import type { AppSettings, LocaleCode } from "./types";
import "./surveyCampaign.css";

type Props = {
  settings: AppSettings; id: string; version: number; languages: LocaleCode[];
  editable: boolean; ready: boolean; dirty: boolean; releaseCodes?: boolean;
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

function Controls({ campaign, canStart, integrations, ask, transition }: {
  campaign: Campaign; canStart: boolean; integrations: Integrations; ask: Props["ask"];
  transition: (action: Action, startsAt?: string | null, provider?: string) => void;
}) {
  const { locale } = useI18n();
  const t = campaignMessages(locale);
  const [scheduled, schedule] = useState(false);
  const [time, setTime] = useState("");
  const [invalidTime, setInvalidTime] = useState(false);
  const draft = campaign.status === "draft";
  const channel = campaign.channel ?? "email";
  const paused = campaign.status === "paused";
  const providers = providerNames(integrations, channel);
  const [choice, choose] = useState("");
  const preferred = channel === "sms" ? integrations.defaultSmsProvider :
    channel === "push" ? integrations.defaultPushProvider : null;
  const display = (key: string) => providerLabel(key, integrations, locale);
  const selected = choice || (preferred && providers.includes(preferred) ? preferred : "");
  const provider = draft ? (providers.length === 1 ? providers[0] : selected) : campaign.deliveryProvider;
  const routeMissing = !!campaign.deliveryProvider && !providers.includes(campaign.deliveryProvider);
  const deliveryReady = canDeliver(integrations, channel) && !routeMissing;
  const needsChoice = draft && providers.length > 1 && !providers.includes(selected);
  const label = paused ? t("resume") : scheduled ? t("scheduleAction") : t("start");
  const when = draft && scheduled ? time : paused && campaign.startsAt && Date.parse(campaign.startsAt) > Date.now()
    ? campaign.startsAt : null;
  function confirmDelivery() {
    if (!deliveryReady || needsChoice || (draft && !canStart)) return;
    if (scheduled && !validTime(time)) { setInvalidTime(true); return; }
    const date = when ? new Date(when) : null;
    const via = provider ? " · " + display(provider) : "";
    const summary = [campaign.name, t(channelLabel[channel]) + via, t("recipients") + " " + campaign.total,
      date?.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) ?? t("now")].join(" · ");
    ask(summary + ". " + t("consent"), label, () => {
      if (scheduled && !validTime(time)) { setInvalidTime(true); return; }
      transition(paused ? "resume" : "start", date?.toISOString() ?? null, draft && provider ? provider : undefined);
    });
  }
  const canPause = campaign.status === "scheduled" || campaign.status === "running";
  if (!draft && !paused && !canPause) return null;
  return <div className="sc-stack sc-question">
    {draft && !canStart && <p role="alert">{t("oldDraft")}</p>}
    {((draft && canStart) || paused) && !deliveryReady &&
      <p role="alert">{t(routeMissing ? "routePaused" : setupMessage[channel])}</p>}
    {draft && canStart && deliveryReady && <>
      {providers.length > 1 ? <label className="sv-actions">{t("provider")}
        <select value={selected} required onChange={e => choose(e.target.value)}>
          <option value="" disabled>{t("chooseProvider")}</option>
          {providers.map(name => <option key={name} value={name}>{display(name)}</option>)}
        </select>
      </label> : provider && <small>{t("provider")} · <strong>{display(provider)}</strong></small>}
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
        disabled={!deliveryReady || needsChoice || (scheduled && !validTime(time))} onClick={confirmDelivery}>{label}</button>}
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
        <div><strong>{item[destination[data.campaign.channel ?? "email"]]}</strong>
          <small>{[item.name, common(item.language)].filter(Boolean).join(" · ")}</small></div>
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
  const [view, setView] = useState<"list" | "create" | "detail" | "sources" | "templates" | "codes">("list");
  const [selected, select] = useState("");
  const [page, change] = useState(1);
  const [revision, refresh] = useState(0);
  const [integrations, setIntegrations] = useState<Integrations>();
  const [error, setError] = useState<"conflict" | "invalid" | "noMail" | "noSms" | "noPush" |
    "noS3" | "sourceChanged" | "s3File" | "saveError">();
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
  async function run<T>(send: () => Promise<T>, success: (data: T) => void, context?: Channel | "s3") {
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
      else if (context === "s3" && status === 409) setError("sourceChanged");
      else if (context === "s3" && (status === 422 || status === 404)) setError("s3File");
      else if (status === 409 || status === 404) setError("conflict");
      else if (status === 400 || status === 422) setError("invalid");
      else if (status === 503) setError(context === "s3" ? "noS3" : setupMessage[context ?? "email"]);
      else setError("saveError");
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  const key = [view, selected, page, revision].join("-");
  return <section className="sc-stack sc-campaign">
    {view !== "sources" && <div className="sc-row">
      {view === "list" ? <h3>{t("campaigns")}</h3> :
        <button className="small-button secondary-button" type="button"
          onClick={() => discard(props.dirty, () => open("list"))}>← {t("goBack")}</button>}
      {view === "templates" ? <h3>{templateMessages(locale)("title")}</h3> :
        view === "codes" ? <h3>{serviceCodeMessages(locale)("title")}</h3> :
        view === "create" ? <h3>{t("newCampaign")} · v{version}</h3> :
        <div className="sv-actions">
        {view === "list" && <button type="button" className="small-button secondary-button button-with-icon"
          onClick={() => open("templates")}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.8" strokeLinejoin="round"><rect x="2" y="5" width="20" height="14" rx="3" />
            <path d="m3 7 9 6 9-6" /></svg>
          {templateMessages(locale)("title")}
        </button>}
        {view === "list" && <button type="button" className="small-button secondary-button button-with-icon"
          onClick={() => open("codes")}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.8" strokeLinecap="round"><path d="M4 9h16M4 15h16M10 3 7 21M17 3l-3 18" /></svg>
          {serviceCodeMessages(locale)("title")}
        </button>}
        {view === "list" && <button type="button" className="small-button secondary-button"
          onClick={() => open("sources")}>{t("sources")}</button>}
        <button className="small-button secondary-button" type="button"
          onClick={() => { setError(undefined); refresh(revision + 1); }}>{common("refresh")}</button>
        </div>}
    </div>}
    {view === "templates" && <CollectionData key={JSON.stringify([key, settings.baseUrl, settings.companyId,
      settings.userId, settings.accessToken, id, editable, version])} load={api.templates} onDenied={onDenied}>
      {data => <SurveyMessageTemplates initial={data} api={api} languages={props.languages} editable={editable}
        onDenied={onDenied} onDirty={onDirty} setBusy={setBusy}
        onReload={() => discard(props.dirty, () => open("templates"))} />}
    </CollectionData>}
    {view === "codes" && <SurveyServiceCodes key={JSON.stringify([key, settings.baseUrl, settings.companyId,
      settings.userId, settings.accessToken, id, editable, version])}
      settings={settings} root={api.root} version={version} editable={editable} ready={ready}
      releaseCodes={props.releaseCodes}
      onDenied={onDenied} onDirty={onDirty} setBusy={setBusy} ask={ask}
      onReload={() => discard(props.dirty, () => open("codes"))} />}
    {view === "sources" && <SurveyImportSources key={JSON.stringify([settings.baseUrl, settings.companyId,
      settings.userId, settings.accessToken, id, editable, version])}
      settings={settings} surveyId={id} surveyVersion={version} write={editable}
      onBack={() => discard(props.dirty, () => open("list"))}
      onUnauthorized={() => onDenied(401)} onDirty={onDirty} onImported={() => refresh(n => n + 1)}/>}
    {error && <p role="alert">{error === "saveError" ? common("saveError") : t(error)}</p>}
    {view === "create" && editable && ready && integrations &&
      <SurveyCampaignDraft api={api} version={version} languages={props.languages} integrations={integrations}
        run={run} onDirty={onDirty} setBusy={setBusy} onSaved={campaign => open("detail", campaign.id)} />}
    {view === "list" && <CollectionData key={key} load={signal => api.list(page, signal)} onDenied={onDenied}>
      {data => <>
        {editable && <div className="sv-actions">
          {channels.map(channel => <span className="sc-badge" key={channel}
            data-status={canDeliver(data, channel) ? "sent" : undefined}>
            {t(channelLabel[channel])} · {t(canDeliver(data, channel) ? "configured" : "setup")}
          </span>)}
          <span className="sc-badge" data-status={data.s3Ready ? "sent" : undefined}>
            S3 · {t(data.s3Ready ? "configured" : "setup")}
          </span>
        </div>}
        {editable && !ready && <p role="status">{t("needsDesign")}</p>}
        {!data.total && <p className="sv-empty">{t("emptyList")}</p>}
        {editable && ready && <button type="button" className="small-button"
          onClick={() => {
            const { mailReady, smsReady, pushReady, s3Ready, smsProviders, pushProviders, defaultSmsProvider,
              defaultPushProvider, providerLabels } = data;
            setIntegrations({ mailReady, smsReady, pushReady, s3Ready, smsProviders, pushProviders, defaultSmsProvider,
              defaultPushProvider, providerLabels });
            open("create");
          }}>{t("newCampaign")}</button>}
        <ul className="sc-campaign-rows">
          {data.items.map(c => <li key={c.id}>
            <div>
              <button type="button" className="sc-campaign-name" onClick={() => open("detail", c.id)}>{c.name}</button>
              <small>{t(channelLabel[c.channel ?? "email"])}{c.deliveryProvider && " · " + providerLabel(c.deliveryProvider, data, locale)} · v{c.surveyVersion} · <SurveyTime value={c.startsAt ?? c.createdAt} /></small>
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
            <strong>{t(channelLabel[c.channel ?? "email"])}</strong>
            {c.deliveryProvider && <span className="sc-badge">{providerLabel(c.deliveryProvider, data, locale)}</span>}
            {c.startsAt && <small>{t("time")} · <SurveyTime value={c.startsAt} /></small>}
            <small>{t("expiry")} · {c.expiresInDays}</small>
            <small>{customerText(locale)[c.skipQuarantined === false ? 13 : 1]}</small>
            {!!c.quarantineMinutes && <small>{customerText(locale)[2]} · {customerText(locale)[3]} {c.quarantineMinutes}</small>}
            {!!c.quarantined && <small>{customerText(locale)[12]} · {c.quarantined}</small>}
            <small>{c.reminderAfterDays ? t("afterDays") + " · " + c.reminderAfterDays : t("noReminder")}</small>
          </div>
          <dl className="sc-metrics">
            {(["pending", "sent", "reminded", "submitted", "failed"] as const).map(metric =>
              <div key={metric}><dt>{t(metric)}</dt><dd>{c[metric]}</dd></div>)}
          </dl>
          {editable && !error && <Controls campaign={c} integrations={data}
            canStart={ready && c.surveyVersion === version} ask={ask}
            transition={(action, startsAt, provider) => void run(() => api.transition(c, action, startsAt, provider),
              result => open("detail", result.id), c.channel)} />}
          <Overview data={data} page={page} change={change} />
        </>;
      }}
    </CollectionData>}
  </section>;
}

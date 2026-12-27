import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";
import { useStudioConfirm } from "./useStudioConfirm";
import { channelLabel, channels, destination, setupMessage } from "./surveyCampaignApi";
import { campaignMessages } from "./surveyCampaignMessages";
import { surveyMessages } from "./surveyMessages";
import { SurveyTime } from "./SurveyCollectionData";
import { importMessages, type ImportText } from "./surveyImportMessages";
import { newSource, sourceApi, type Feed, type ScanResult, type Source, type Sources } from "./surveyImportApi";
import { NpsIntegrations } from "./NpsIntegrations";
import { npsMessages } from "./npsIntegrationMessages";
import { validImportFolder } from "./npsIntegrationApi";
import type { AppSettings } from "./types";
import "./surveyImportSources.css";

type Props = {
  settings: AppSettings; surveyId: string; surveyVersion: number; write: boolean;
  onUnauthorized?: () => void; onImported: () => void; onDirty?: (value: boolean) => void; onBack?: () => void;
};
type Operation = "load" | "save" | "scan" | "rotate" | "revoke";
const examples = { email: "alex@example.invalid", sms: "+12025550123", push: "000123" };
const intervals = [[0, "manual"], [15, "quarter"], [60, "hourly"], [1440, "daily"]] as const;

function reason(code: unknown): ImportText {
  switch (code) {
    case "ok": case "invalid": case "unavailable": case "stale": case "unauthorized":
    case "duplicate": case "changed": case "limit": case "provider": return code;
    default: return "failed";
  }
}

function PartnerInstructions({ source, settings }: { source: Feed; settings: AppSettings }) {
  const t = importMessages(useI18n().locale);
  const url = settings.baseUrl.replace(/\/+$/, "") + "/api/v1/survey-imports/" +
    encodeURIComponent(settings.companyId) + "/" + encodeURIComponent(source.id);
  const contact = { [destination[source.channel]]: examples[source.channel], name: "Alex", language: "hy" };
  return <div className="sc-stack sc-question">
    <div className="sc-row">
      <strong>{t("endpoint")}</strong>
      <span className="sc-badge" data-status={source.hasKey ? "sent" : undefined}>{t(source.hasKey ? "keySet" : "noKey")}</span>
    </div>
    <code className="sc-campaign-sample">POST {url}</code>
    <small>{t("instructions")}</small>
    <pre className="sc-campaign-sample">{JSON.stringify({ externalId: "batch-001", contacts: [contact] }, null, 2)}</pre>
  </div>;
}

function FileHelp({ source }: { source: Source }) {
  const t = importMessages(useI18n().locale);
  const { channel } = source;
  const legacy = [channel === "push" ? "" : examples[channel], "Alex", "Lee", "", "", "", "", "", "txn-001",
    { email: "3", sms: "1", push: "2" }[channel], "hy", channel === "push" ? examples.push : ""];
  return <details>
    <summary>{t("example")}</summary>
    {source.format === "satisfai" ? <>
      <p>{t("legacy")}</p>
      <code>contact;firstName;surname;employeeEmail;branchIndex;service;serviceDate;amount;transactionId;method;language;clientCode</code>
      <pre className="sc-campaign-sample">{legacy.join(";")}</pre>
    </> : <pre className="sc-campaign-sample">{destination[channel] + ",name,language\n" + examples[channel] + ",Alex,hy"}</pre>}
  </details>;
}

function History({ data }: { data: Sources }) {
  const { locale, formatNumber } = useI18n();
  const t = importMessages(locale);
  const campaign = campaignMessages(locale);
  return <section className="sc-stack">
    <h3>{t("history")}</h3>
    {!data.history.length ? <small>{t("noHistory")}</small> :
      <ul className="sc-campaign-rows">
        {data.history.map((entry, index) => <li key={index}>
          <div>
            <strong>{data.items.find(item => item.id === entry.sourceId)?.name ?? t("source")}</strong>
            <small><SurveyTime value={entry.at}/></small>
          </div>
          <div>
            <small>{campaign("recipients")} · {formatNumber(entry.count)}</small>
            {entry.code && entry.code !== "ok" && <small>{t(reason(entry.code))}</small>}
            {entry.campaignId && <code>{entry.campaignId}</code>}
          </div>
          <span className="sc-badge" data-status={entry.status === "created" ? "sent" : "failed"}>
            {t(entry.status === "created" ? "started" : "rejected")}
          </span>
        </li>)}
      </ul>}
  </section>;
}

export function SurveyImportSources(props: Props) {
  const { settings, surveyId, surveyVersion, write } = props;
  const session = [settings.baseUrl, settings.companyId, settings.userId, settings.accessToken, surveyId, surveyVersion, write];
  return <ImportView key={JSON.stringify(session)} {...props} write={write && !settings.apiToken}/>;
}

function ImportView(props: Props) {
  const [nps, setNps] = useState(false);
  return nps ? <NpsIntegrations {...props} onBack={() => setNps(false)}/> :
    <SourceWorkspace {...props} onNps={() => setNps(true)}/>;
}

function SourceWorkspace({ settings, surveyId, surveyVersion, write, onUnauthorized, onImported, onDirty, onBack, onNps }:
  Props & { onNps: () => void }) {
  const { locale, formatNumber } = useI18n();
  const t = importMessages(locale);
  const campaign = campaignMessages(locale);
  const common = surveyMessages(locale);
  const { ask, discard, dialog } = useStudioConfirm();
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<Sources>();
  const [id, select] = useState("");
  const [edited, setEdited] = useState<Source>();
  const [error, setError] = useState<ImportText>();
  const [notice, setNotice] = useState<ImportText>();
  const [scan, setScan] = useState<ScanResult>();
  const [key, setKey] = useState("");
  const saved = data?.items.find(item => item.id === id);
  const current = edited ?? saved;
  const dirty = !!edited && JSON.stringify(edited) !== JSON.stringify(saved);
  const stale = !!saved && saved.surveyVersion !== surveyVersion;

  function clearFeedback() {
    setError(undefined);
    setNotice(undefined);
    setScan(undefined);
    setKey("");
  }
  function choose(next: string, fresh?: Source) {
    clearFeedback();
    select(next);
    setEdited(fresh);
  }

  async function run(operation: Operation) {
    if (active.current || (operation !== "load" && (!write || !current))) return;
    if (operation === "scan" && (!saved?.enabled || dirty || stale || saved.kind === "partner")) return;
    if ((operation === "rotate" || operation === "revoke") && (dirty || saved?.kind !== "partner")) return;
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    setBusy(true);
    clearFeedback();
    const api = sourceApi(settings, surveyId, signal);
    let imported = false;
    try {
      if (operation === "save" && current) {
        await api.save(current, surveyVersion);
        if (signal.aborted) return;
        setNotice("saved");
      } else if (operation === "scan" && saved) {
        const result = await api.scan(saved);
        if (signal.aborted) return;
        setScan(result);
        imported = result.created > 0;
      } else if (operation === "rotate" && saved) {
        const result = await api.rotate(saved);
        if (signal.aborted) return;
        if (!result.key) throw new Error();
        setKey(result.key);
      } else if (operation === "revoke" && saved) {
        await api.revoke(saved);
        if (signal.aborted) return;
        setNotice("revoked");
      }
      setData(undefined);
      setEdited(undefined);
      const result = await api.list();
      if (signal.aborted) return;
      if (!Array.isArray(result.items) || !Array.isArray(result.history)) throw new Error();
      setData(result);
      select(result.items.find(item => item.id === id)?.id ?? result.items[0]?.id ?? "");
    } catch (failure) {
      if (signal.aborted) return;
      const { status, code } = (failure ?? {}) as { status?: number; code?: string };
      if (status === 401 || status === 403) {
        setData(undefined);
        setEdited(undefined);
        clearFeedback();
        setError("unauthorized");
        if (status === 401) onUnauthorized?.();
      } else if (operation === "save" && code === "duplicate") setError("taken");
      else setError(code && code !== "ok" ? reason(code) : status === 409 ? "changed" :
        status === 503 ? "unavailable" : status === 400 || status === 422 ? "invalid" : "failed");
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
        if (imported) onImported();
      }
    }
  }

  useEffect(() => {
    void run("load");
    return () => { active.current?.abort(); active.current = null; };
  }, []);
  useEffect(() => {
    onDirty?.(dirty || !!key);
    return () => { if (dirty || key) onDirty?.(false); };
  }, [dirty, key]);

  const creating = !saved && !!edited;
  return <section className="sc-stack sc-import" data-i18n-skip>
    <div className="sc-row">
      <div className="sv-actions">
        {onBack && <button type="button" className="small-button secondary-button" disabled={busy || !!key}
          onClick={onBack}>← {campaign("goBack")}</button>}
        <h3>{t("title")} · v{surveyVersion}</h3>
      </div>
      <div className="sv-actions">
        <button type="button" className="small-button secondary-button" disabled={busy || !!key}
          onClick={() => discard(dirty, () => void run("load"))}>{common("refresh")}</button>
        {data && <button type="button" className="small-button secondary-button" disabled={busy || !!key}
          onClick={() => discard(dirty, onNps)}>{npsMessages(locale)("title")}</button>}
        {write && data && <button type="button" className="small-button" disabled={busy || !!key || creating}
          onClick={() => discard(dirty, () => {
            const next = newSource(surveyVersion);
            choose(next.id, next);
          })}>{t("add")}</button>}
      </div>
    </div>
    <small>{t("help")}</small>
    {error && <p role="alert">{t(error)}</p>}
    {notice && <p role="status">{t(notice)}</p>}
    {scan && <div role="status" className="sv-actions">
      {(["created", "rejected", "skipped"] as const).map(label =>
        <span key={label} className="sc-badge" data-status={scan[label] ?
          label === "created" ? "sent" : label === "rejected" ? "failed" : undefined : undefined}>
          {t(label)} · {formatNumber(scan[label])}
        </span>)}
    </div>}
    {key && write && <div className="sc-stack sc-private">
      <strong role="status">{t("once")}</strong>
      <label>{t("key")}
        <input value={key} readOnly autoComplete="off" spellCheck={false} onFocus={e => e.currentTarget.select()}/>
      </label>
      <button type="button" className="small-button secondary-button" onClick={() => setKey("")}>{common("close")}</button>
    </div>}
    {busy && <small role="status">{t("loading")}</small>}
    {data && <>
      <div className="sv-actions">
        {(["folder", "s3"] as const).map(kind => {
          const ready = kind === "folder" ? data.folderReady : data.s3Ready;
          return <span className="sc-badge" data-status={ready ? "sent" : undefined} key={kind}>
            {t(kind)} · {campaign(ready ? "configured" : "setup")}
          </span>;
        })}
      </div>
      {data.items.length > 0 && <label>{t("source")}
        <select value={id} disabled={busy || !!key} onChange={event => {
          const next = event.target.value;
          discard(dirty, () => choose(next));
        }}>
          {creating && <option value={id}>{t("add")}</option>}
          {data.items.map(item => <option key={item.id} value={item.id}>
            {item.name} · {campaign(channelLabel[item.channel])} · {t(item.enabled ? "enabled" : "disabled")}
          </option>)}
        </select>
      </label>}
      {saved && <div className="sc-row">
        <small>{t("last")} · {saved.lastCheckedAt ? <SurveyTime value={saved.lastCheckedAt}/> : t("never")}
          {saved.lastResult && " · " + t(reason(saved.lastResult))}</small>
        <span className="sc-badge" data-status={saved.enabled ? "active" : undefined}>
          {t(saved.enabled ? "enabled" : "disabled")} · v{saved.surveyVersion}
        </span>
      </div>}
      {stale && <small role="alert">{t("updated")}</small>}
      {current ? <SourceForm source={current} {...{ saved, data, write, stale, dirty, ask, run }}
        busy={busy || !!key} change={next => { clearFeedback(); setEdited(next); }}
        reset={() => choose(saved?.id ?? data.items[0]?.id ?? "")}/> : <small>{t("empty")}</small>}
      {saved?.kind === "partner" && <PartnerInstructions source={saved} settings={settings}/>}
      <History data={data}/>
    </>}
    {dialog}
  </section>;
}

type FormProps = {
  source: Source; saved?: Feed; data: Sources; write: boolean; busy: boolean; dirty: boolean; stale: boolean;
  change: (source: Source) => void; reset: () => void; run: (operation: Operation) => void;
  ask: ReturnType<typeof useStudioConfirm>["ask"];
};

function SourceForm({ source, saved, data, write, busy, dirty, stale, change, reset, run, ask }: FormProps) {
  const { locale } = useI18n();
  const t = importMessages(locale);
  const campaign = campaignMessages(locale);
  const common = surveyMessages(locale);
  const { channel, kind, provider, enabled, expiresInDays, reminderAfterDays } = source;
  const partner = kind === "partner";
  const providers = (channel === "sms" ? data.smsProviders : data.pushProviders) ?? [];
  const label = (key: string) => data.providerLabels?.[key] ?? (key.startsWith("custom:") ? t("missingProvider") :
    key === "NikitaMobile" ? "Nikita Mobile" : key);
  const ready = channel === "email" ? data.mailReady : providers.includes(provider);
  const storage = partner || (kind === "folder" ? data.folderReady : data.s3Ready);
  const validName = !!source.name.trim() && source.name.trim().length <= 80 && !/[\p{Cc}<>]/u.test(source.name);
  const validPath = partner || validImportFolder(source.folder);
  const validExpiry = Number.isInteger(expiresInDays) && expiresInDays >= 1 && expiresInDays <= 90;
  const validReminder = reminderAfterDays == null ||
    Number.isInteger(reminderAfterDays) && reminderAfterDays >= 1 && reminderAfterDays < expiresInDays;
  const canSave = (dirty || stale) && validName && validPath && validExpiry && validReminder && (!enabled || ready && storage);
  function edit(patch: Partial<Source>) {
    if (write && !busy) change({ ...source, ...patch });
  }
  function confirm(action: "save" | "scan" | "rotate" | "revoke", title: ImportText) {
    if (action === "save" && !enabled) return run("save");
    const details = [source.name.trim(), campaign(channelLabel[channel]), channel !== "email" && provider && label(provider),
      action === "save" && !partner && t(intervals.find(pair => pair[0] === source.intervalMinutes)?.[1] ?? "manual")];
    const message = t(action === "save" ? "automatic" : action === "scan" ? "confirmScan" :
      action === "rotate" ? "confirmRotate" : "confirmRevoke");
    const scheduled = action === "save" && !partner && source.intervalMinutes > 0;
    ask(details.filter(Boolean).join(" · ") + ". " + message + (scheduled ? " " + t("immediate") : ""),
      t(title), () => run(action));
  }

  return <div className="sc-stack sc-question">
    <fieldset className="sc-stack" disabled={busy || !write}>
      <div className="si-fields">
        <label>{t("name")}
          <input type="text" autoComplete="off" maxLength={80} required value={source.name}
            aria-invalid={!!source.name && !validName} onChange={e => edit({ name: e.target.value })}/>
        </label>
        <label>{t("type")}
          <select value={kind} disabled={!!saved} onChange={e => {
            const next = e.target.value as Source["kind"];
            edit({ kind: next, intervalMinutes: next === "partner" ? 0 : 15, enabled: false,
              format: "contacts", folder: "" });
          }}>
            {(["folder", "s3", "partner"] as const).map(value =>
              <option key={value} value={value}>{t(value)}</option>)}
          </select>
        </label>
        <label>{campaign("channelLabel")}
          <select value={channel} disabled={!!saved} onChange={e =>
            edit({ channel: e.target.value as Source["channel"], enabled: false, provider: "" })}>
            {channels.map(value => <option key={value} value={value}>{campaign(channelLabel[value])}</option>)}
          </select>
        </label>
        {channel !== "email" && <label>{campaign("provider")}
          <select value={provider ?? ""} disabled={!providers.length} required={enabled}
            onChange={e => edit({ provider: e.target.value })}>
            <option value="">{campaign("chooseProvider")}</option>
            {provider && !ready && <option value={provider} disabled>{t("missingProvider")}</option>}
            {providers.map(value => <option key={value} value={value}>{label(value)}</option>)}
          </select>
        </label>}
      </div>
      {!!source.name && !validName && <small role="alert">{t("invalidName")}</small>}
      {!ready && <small role="status">{channel !== "email" && providers.length ?
        t("provider") : campaign(setupMessage[channel])}</small>}
      {!partner && <>
        <label>{t("path")}
          <input value={source.folder} autoComplete="off" spellCheck={false} maxLength={240}
            aria-invalid={!validPath} placeholder="imports/surveys" onChange={e => edit({ folder: e.target.value })}/>
        </label>
        <small>{t(kind === "s3" ? "s3Help" : "folderHelp")}</small>
        {!validPath && <small role="alert">{t("invalidPath")}</small>}
        {!storage && <small role="status">{t("unavailable")}</small>}
        <div className="si-fields">
          <label>{t("format")}
            <select value={source.format} onChange={e => edit({ format: e.target.value as Source["format"] })}>
              <option value="contacts">{t("contacts")}</option><option value="satisfai">{t("satisfai")}</option>
            </select>
          </label>
          <label>{t("interval")}
            <select value={source.intervalMinutes} onChange={e => edit({ intervalMinutes: Number(e.target.value) })}>
              {intervals.map(([value, text]) => <option key={value} value={value}>{t(text)}</option>)}
            </select>
          </label>
        </div>
        <FileHelp source={source}/>
      </>}
      <div className="si-fields">
        <label>{campaign("expiry")}
          <input type="number" value={expiresInDays || ""} required min={1} max={90}
            aria-invalid={!validExpiry} onChange={e => edit({ expiresInDays: Number(e.target.value) })}/>
        </label>
        <label className="sv-actions sc-check">
          <input type="checkbox" checked={reminderAfterDays != null}
            onChange={e => edit({ reminderAfterDays: e.target.checked ? Math.max(1, Math.min(3, expiresInDays - 1)) : null })}/>
          {campaign("reminder")}
        </label>
        {reminderAfterDays != null && <label>{campaign("afterDays")}
          <input type="number" value={reminderAfterDays || ""} required min={1} max={expiresInDays - 1}
            aria-invalid={!validReminder} onChange={e => edit({ reminderAfterDays: Number(e.target.value) })}/>
        </label>}
      </div>
      {!validReminder && <small role="alert">{campaign("reminderHelp")}</small>}
      <label className="sv-actions sc-check">
        <input type="checkbox" checked={enabled} disabled={!enabled && (!ready || !storage)}
          onChange={e => edit({ enabled: e.target.checked })}/>
        {t("enable")}
      </label>
    </fieldset>
    {write && <div className="sv-actions">
      <button type="button" className="small-button" disabled={busy || !canSave}
        onClick={() => confirm("save", "save")}>{t("save")}</button>
      {(dirty || !saved) && <button type="button" className="small-button secondary-button" disabled={busy}
        onClick={reset}>{saved ? t("reset") : common("cancel")}</button>}
      {saved && !partner && <button type="button" className="small-button secondary-button"
        disabled={busy || dirty || stale || !enabled || !ready || !storage}
        onClick={() => confirm("scan", "scan")}>{t("scan")}</button>}
      {saved && partner && <>
        <button type="button" className="small-button secondary-button" disabled={busy || dirty}
          onClick={() => confirm("rotate", saved.hasKey ? "rotate" : "create")}>{t(saved.hasKey ? "rotate" : "create")}</button>
        {saved.hasKey && <button type="button" className="small-button secondary-button si-revoke"
          disabled={busy || dirty} onClick={() => confirm("revoke", "revoke")}>{t("revoke")}</button>}
      </>}
    </div>}
  </div>;
}

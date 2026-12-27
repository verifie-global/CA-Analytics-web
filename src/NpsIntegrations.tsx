import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";
import { useStudioConfirm } from "./useStudioConfirm";
import { SurveyTime } from "./SurveyCollectionData";
import { channelLabel, setupMessage } from "./surveyCampaignApi";
import { campaignMessages } from "./surveyCampaignMessages";
import { surveyMessages } from "./surveyMessages";
import { importMessages } from "./surveyImportMessages";
import type { ScanResult } from "./surveyImportApi";
import { npsMessages } from "./npsIntegrationMessages";
import {
  integrationMode, newIntegration, newRoute, npsApi, routeChannels, validImportFolder,
  type Integration, type Method, type NpsData, type Route, type Credentials,
} from "./npsIntegrationApi";
import type { AppSettings } from "./types";
import "./surveyCollection.css";
import "./surveyCampaign.css";
import "./surveyImportSources.css";
import "./npsIntegrations.css";

type Props = {
  settings: AppSettings; write: boolean; onBack?: () => void; onImported?: () => void;
  onSaving?: (busy: boolean) => void;
  onDirty?: (value: boolean) => void; onUnauthorized?: () => void;
};
type Operation = "load" | "save" | "rotate" | "revoke" | "scan";
const intervals = [[0, "manual"], [15, "quarter"], [60, "hourly"], [1440, "daily"]] as const;
const methods: Method[] = [1, 2, 3];

function useText() {
  const { locale, formatNumber } = useI18n();
  const t = npsMessages(locale), source = importMessages(locale), campaign = campaignMessages(locale);
  function status(code: string) {
    switch (code) {
      case "unknownRoute": case "quarantined":
      case "unmappedService": case "unmappedMethod": case "missingMethod": return t(code);
      case "stale": case "invalid": case "ok": case "duplicate": case "provider": case "limit":
      case "unauthorized": case "unavailable": case "changed": case "taken": case "saved": case "revoked":
        return source(code);
      default: return source("failed");
    }
  }
  return { t, source, campaign, common: surveyMessages(locale), formatNumber, status };
}

function Guide({ base, partner }: { base: string; partner: boolean }) {
  const { t } = useText();
  const root = base.replace(/\/+$/, "");
  const sample = {
    customerPhone: "37491000000", customerName: "Alex", customerSurname: "Lee",
    customerEmail: "alex@example.invalid", employeeEmail: "staff@example.invalid", clientCode: "000123",
    distributionMethod: 1, languageCode: "hy", transaction: {
      branchIndex: "001", service: "A", serviceDate: "2026-12-27T10:00:00Z", transactionAmount: "1500",
      transactionID: "txn-001", trackingID: "ref-001",
    },
  };
  return <details className="sc-question">
    <summary>{t(partner ? "api" : "csv")}</summary>
    {partner ? <>
      <p>{t("step1")}</p>
      <pre className="sc-campaign-sample">POST {root}/Api/Trigger/Token{"\nContent-Type: application/json\n\n"}
        {'{"key":"<key>","secret":"<secret>"}'}</pre>
      <p>{t("step2")}</p>
      <pre className="sc-campaign-sample">POST {root}/Api/Trigger{"\nContent-Type: application/json\nAuthorization: Bearer <token>\n\n"}
        {JSON.stringify(sample, null, 2)}</pre>
    </> : <>
      <p>{t("csvHelp")}</p>
      <code>contact;customerName;customerSurname;employeeEmail;branchIndex;service;serviceDate;transactionAmount;transactionID;distributionMethod;languageCode;clientCode</code>
      <pre className="sc-campaign-sample">{[
        "37491000000;Alex;Lee;staff@example.invalid;001;A;2026-12-27;1500;txn-001;1;hy;000123",
        "37491000001;Sam;Lee;000458;002;B;2026-12-27;500;txn-002;2;en;000124",
        "alex@example.invalid;Alex;Lee;000459;003;C;2026-12-27;650;txn-003;3;ru;000125",
      ].join("\n")}</pre>
    </>}
    <small>{t("methods")}</small>
  </details>;
}

function History({ data }: { data: NpsData }) {
  const { t, source, campaign, status } = useText();
  return <section className="sc-stack">
    <h3>{t("history")}</h3>
    {!data.history.length ? <small>{source("noHistory")}</small> :
      <ul className="sc-campaign-rows">
        {data.history.map((entry, index) => {
          const survey = data.surveys.find(item => item.id === entry.surveyId);
          const channel = entry.method && routeChannels[entry.method];
          const fields = [
            [t("transaction"), entry.transactionID], [t("tracking"), entry.trackingID],
            [t("employee"), entry.employeeEmail], [t("branch"), entry.branchIndex],
            [t("date"), entry.serviceDate], [t("amount"), entry.transactionAmount],
            [t("campaign"), entry.campaignId],
          ].filter(([, value]) => value != null && value !== "");
          return <li key={index}>
            <div>
              <strong>{data.items.find(item => item.id === entry.sourceId)?.name ?? source("source")}</strong>
              <small><SurveyTime value={entry.at}/></small>
            </div>
            <div>
              <strong>{[entry.service, channel && campaign(channelLabel[channel]), survey?.name].filter(Boolean).join(" · ")}</strong>
              {!!fields.length && <details>
                <summary>{t("details")}</summary>
                <dl>{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
              </details>}
            </div>
            {entry.status === "skipped" ? <div>
              <span className="sc-badge" data-status="skipped">{source("skipped")}</span>
              <small>{status(entry.code)}</small>
            </div> : <span className="sc-badge" data-status={entry.status === "created" ? "sent" :
              entry.status === "rejected" ? "failed" : undefined}>
              {entry.status === "created" ? source("started") : entry.status === "rejected" ?
                source("rejected") + " · " + status(entry.code) : status(entry.status)}
            </span>}
          </li>;
        })}
      </ul>}
  </section>;
}

function routeState(route: Route, routes: Route[], data: NpsData) {
  const { service, method, surveyId, surveyVersion, provider } = route;
  const survey = data.surveys.find(s => s.id === surveyId);
  const providers = method === 1 ? data.smsProviders : method === 2 ? data.pushProviders : [];
  const duplicate = !!service.trim() && routes.some(r => r !== route &&
    service.trim() === r.service.trim() && method === r.method);
  const stale = !survey?.ready || survey.version !== surveyVersion;
  const deliverable = method === 3 ? data.mailReady : providers.includes(provider);
  const validService = !!service.trim() && service.trim().length <= 100 && !/\p{Cc}/u.test(service);
  return { providers, duplicate, stale, deliverable, survey, validService,
    valid: !!surveyId && surveyVersion > 0 && !duplicate && validService };
}

function Routing({ routes, data, update }: {
  routes: Route[]; data: NpsData; update: (routes: Route[]) => void;
}) {
  const { t, campaign, source, formatNumber } = useText();
  return <section className="sc-stack">
    <h3>{t("routes")}</h3>
    <small>{t("routeHelp")}</small>
    {routes.map((route, index) => {
      const { survey, duplicate, stale, providers, deliverable, validService } = routeState(route, routes, data);
      const change = (patch: Partial<Route>) => update(routes.map((r, i) => i === index ? { ...r, ...patch } : r));
      const channel = routeChannels[route.method];
      return <fieldset key={index} className="sc-stack nps-rule">
        <legend>{t("route")} {formatNumber(index + 1)}</legend>
        <div className="nps-fields">
          <label>{t("service")}
            <input value={route.service} maxLength={100} required autoComplete="off" spellCheck={false}
              aria-invalid={duplicate || (!!route.service && !validService)} placeholder="A"
              onChange={e => change({ service: e.target.value })}/>
          </label>
          <label>{t("method")}
            <select value={route.method} onChange={e => change({ method: Number(e.target.value) as Method, provider: "" })}>
              {methods.map(m => <option key={m} value={m}>{m} · {campaign(channelLabel[routeChannels[m]])}</option>)}
            </select>
          </label>
          <label>{t("survey")}
            <select required value={stale && route.surveyId ? "stale" : route.surveyId}
              aria-invalid={!!route.surveyId && stale} onChange={e => {
                const next = data.surveys.find(s => s.id === e.target.value);
                change({ surveyId: next?.id ?? "", surveyVersion: next?.version ?? 0 });
              }}>
              <option value="">{t("select")}</option>
              {stale && route.surveyId && <option value="stale" disabled>
                {survey?.name || t("notReady")} · v{route.surveyVersion}
              </option>}
              {data.surveys.map(s => <option key={s.id} value={s.id} disabled={!s.ready}>
                {s.name} · v{s.version}{s.ready ? "" : " · " + t("notReady")}
              </option>)}
            </select>
          </label>
          <label>{campaign("provider")}
            {route.method === 3 ? <input value="SMTP" disabled readOnly/> :
              <select value={route.provider} disabled={!providers.length}
                onChange={e => change({ provider: e.target.value })}>
                <option value="">{campaign("chooseProvider")}</option>
                {!!route.provider && !deliverable && <option disabled value={route.provider}>{source("missingProvider")}</option>}
                {providers.map(id => <option key={id} value={id}>
                  {data.providerLabels?.[id] ?? (id.startsWith("custom:") ? source("missingProvider") : id)}
                </option>)}
              </select>}
          </label>
        </div>
        {duplicate && <small role="alert">{t("repeat")}</small>}
        {route.surveyId && stale && <small role="alert">{t("stale")}</small>}
        {!deliverable && <small role="status">{providers.length ? source("provider") : campaign(setupMessage[channel])}</small>}
        {routes.length > 1 && <button type="button" className="small-button secondary-button si-revoke"
          onClick={() => update(routes.filter((_, i) => i !== index))}>{t("remove")}</button>}
      </fieldset>;
    })}
    <div className="sv-actions">
      <button type="button" className="small-button secondary-button" disabled={routes.length >= 100}
        onClick={() => update([...routes, newRoute()])}>+ {t("addRoute")}</button>
    </div>
  </section>;
}

export function NpsIntegrations({ settings, write, onBack, onDirty, onImported, onUnauthorized, onSaving }: Props) {
  const { t, source, campaign, common, status, formatNumber } = useText();
  const { ask, discard, dialog } = useStudioConfirm();
  const [data, setData] = useState<NpsData>();
  const [id, select] = useState("");
  const [draft, change] = useState<Integration>();
  const [credentials, showCredentials] = useState<Credentials>();
  const [scan, setScan] = useState<ScanResult>();
  const [feedback, setFeedback] = useState<{ error: boolean; code: string }>();
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const saved = data?.items.find(item => item.id === id);
  const current = draft ?? saved;
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(saved);
  const frozen = busy || !!credentials;
  const partner = current?.kind === "partner";
  const shared = current?.useServiceCodes === true && !partner;
  const noCodes = shared && data?.serviceCodeCount === 0;
  const storage = partner || (current?.kind === "s3" ? data?.s3Ready : data?.folderReady);
  const states = current && data ? current.routes.map(route => routeState(route, current.routes, data)) : [];
  const ready = !!storage && (shared || (states.length > 0 && states.every(s => s.valid && s.deliverable && !s.stale)));
  const validName = !!current?.name.trim() && current.name.trim().length <= 80 && !/[\p{Cc}<>]/u.test(current.name);
  const canSave = dirty && current && validName && validImportFolder(current.folder) &&
    Number.isInteger(current.expiresInDays) && current.expiresInDays >= 1 && current.expiresInDays <= 90 &&
    Number.isInteger(current.quarantineDays) && current.quarantineDays >= 0 && current.quarantineDays <= 365 &&
    (shared || (states.length > 0 && states.every(s => s.valid))) && (!current.enabled || ready);

  function clear() {
    setFeedback(undefined);
    setScan(undefined);
    showCredentials(undefined);
  }
  function choose(next: string, fresh?: Integration) {
    select(next);
    change(fresh);
    clear();
  }
  function edit(patch: Partial<Integration>) {
    if (!current || frozen || !write) return;
    clear();
    change({ ...current, ...patch });
  }

  async function run(action: Operation) {
    if (active.current || credentials || (action !== "load" && (!write || !current))) return;
    if (action === "save" && !canSave) return;
    if (action === "scan" && (partner || dirty || !saved?.enabled || !ready)) return;
    if ((action === "revoke" || action === "rotate") && (!saved || !partner || dirty)) return;
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    setBusy(true);
    if (action !== "load") onSaving?.(true);
    clear();
    const api = npsApi(settings, signal);
    try {
      if (action === "save" && current) {
        await api.save(current);
        if (signal.aborted) return;
        setFeedback({ error: false, code: "saved" });
      } else if (action === "scan" && saved) {
        const result = await api.scan(saved);
        if (signal.aborted) return;
        setScan(result);
        if (result.created > 0) onImported?.();
      } else if (action === "rotate" && saved) {
        const pair = await api.rotate(saved);
        if (signal.aborted) return;
        if (!pair.key || !pair.secret) throw new Error();
        showCredentials(pair);
      } else if (action === "revoke" && saved) {
        await api.revoke(saved);
        if (signal.aborted) return;
        setFeedback({ error: false, code: "revoked" });
      }
      setData(undefined);
      change(undefined);
      const result = await api.list();
      if (signal.aborted) return;
      if (![result.items, result.surveys, result.history, result.smsProviders, result.pushProviders].every(Array.isArray))
        throw new Error();
      setData(result);
      select(result.items.find(item => item.id === id)?.id ?? result.items[0]?.id ?? "");
    } catch (failure) {
      if (signal.aborted) return;
      const { status: http, code } = (failure ?? {}) as { status?: number; code?: string };
      if (http === 401 || http === 403) {
        clear();
        change(undefined);
        setData(undefined);
        setFeedback({ error: true, code: "unauthorized" });
        if (http === 401) onUnauthorized?.();
      } else setFeedback({ error: true, code: action === "save" && code === "duplicate" ? "taken" :
        code || (http === 409 ? "changed" : http === 503 ? "unavailable" : http === 400 ? "invalid" : "failed") });
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
        onSaving?.(false);
      }
    }
  }
  useEffect(() => {
    void run("load");
    return () => { active.current?.abort(); active.current = null; };
  }, []);
  useEffect(() => {
    onDirty?.(dirty || !!credentials);
    return () => { if (dirty || credentials) onDirty?.(false); };
  }, [dirty, credentials]);

  const rotateTitle = source(saved?.hasKey ? "rotate" : "create");
  const save = () => {
    if (!current?.enabled) return void run("save");
    const message = current.name.trim() + ". " + source("automatic") +
      (!partner && current.intervalMinutes ? " " + source("immediate") : "") +
      (noCodes ? " " + t("noCodes") : "");
    ask(message, source("save"), () => void run("save"));
  };

  return <section className="sc-import sc-stack nps-integrations" data-i18n-skip>
    <div className="sc-row">
      <div className="sv-actions">
        {onBack && <button type="button" className="small-button secondary-button" disabled={frozen}
          onClick={() => discard(dirty, onBack)}>← {source("title")}</button>}
        <h3>{onBack ? t("title") : common("importSources")}</h3>
      </div>
      <div className="sv-actions">
        <button type="button" className="small-button secondary-button" disabled={frozen}
          onClick={() => discard(dirty, () => void run("load"))}>{common("refresh")}</button>
        {write && data && <button type="button" className="small-button" disabled={frozen || (!!draft && !saved)}
          onClick={() => discard(dirty, () => { const next = newIntegration("folder"); choose(next.id, next); })}>
          {onBack ? t("add") : source("add")}
        </button>}
      </div>
    </div>
    <small>{t("intro")}</small>
    {feedback && <p role={feedback.error ? "alert" : "status"}>{status(feedback.code)}</p>}
    {scan && <div role="status" className="sv-actions">
      {(["created", "rejected", "skipped"] as const).map(field =>
        <span key={field} className="sc-badge">{source(field)} · {formatNumber(scan[field])}</span>)}
    </div>}
    {credentials && write && <div className="sc-stack sc-private">
      <strong role="status">{t("credentials")}</strong>
      {(["key", "secret"] as const).map(field => <label key={field}>
        {field === "key" ? source("key") : t("secret")}
        <input value={credentials[field]} readOnly autoComplete="off" spellCheck={false} onFocus={e => e.currentTarget.select()}/>
      </label>)}
      <button type="button" className="small-button secondary-button"
        onClick={() => showCredentials(undefined)}>{common("close")}</button>
    </div>}
    {busy && <small role="status">{source("loading")}</small>}
    {data && <>
      {data.items.length > 0 && <label>{source("source")}
        <select value={id} disabled={frozen} onChange={e => {
          const next = e.target.value;
          discard(dirty, () => choose(next));
        }}>
          {draft && !saved && <option value={id}>{t("add")}</option>}
          {data.items.map(item => <option key={item.id} value={item.id}>
            {item.name} · {source(item.kind)} · {source(item.enabled ? "enabled" : "disabled")}
          </option>)}
        </select>
      </label>}
      {saved && <div className="sc-row">
        <small>{source("last")} · {saved.lastCheckedAt ? <SurveyTime value={saved.lastCheckedAt}/> : source("never")}
          {saved.lastResult && " · " + status(saved.lastResult)}</small>
        <div className="sv-actions">
          {partner && <span className="sc-badge">{source(saved.hasKey ? "keySet" : "noKey")}</span>}
          <span className="sc-badge" data-status={saved.enabled ? "active" : undefined}>
            {source(saved.enabled ? "enabled" : "disabled")}
          </span>
        </div>
      </div>}
      {current ? <>
        <fieldset className="sc-question sc-stack" disabled={frozen || !write}>
          <div className="si-fields">
            <label>{source("name")}
              <input value={current.name} required maxLength={80} autoComplete="off"
                aria-invalid={!!current.name && !validName} onChange={e => edit({ name: e.target.value })}/>
            </label>
            <label>{source("type")}
              <select value={current.kind} disabled={!!saved} onChange={e => {
                const kind = e.target.value as Integration["kind"];
                edit(integrationMode(kind));
              }}>
                {(["partner", "folder", "s3"] as const).map(kind =>
                  <option key={kind} value={kind}>{source(kind)}</option>)}
              </select>
            </label>
            {!partner && <>
              <label>{source("path")}
                <input value={current.folder} maxLength={240} autoComplete="off" spellCheck={false}
                  placeholder="imports/nps" aria-invalid={!validImportFolder(current.folder)}
                  onChange={e => edit({ folder: e.target.value })}/>
              </label>
              <label>{source("interval")}
                <select value={current.intervalMinutes} onChange={e => edit({ intervalMinutes: Number(e.target.value) })}>
                  {intervals.map(([value, label]) => <option key={value} value={value}>{source(label)}</option>)}
                </select>
              </label>
            </>}
            <label>{campaign("expiry")}
              <input type="number" min={1} max={90} required value={current.expiresInDays || ""}
                onChange={e => edit({ expiresInDays: e.target.valueAsNumber })}/>
            </label>
            <label>{t("quarantine")}
              <input type="number" min={0} max={365} required value={Number.isNaN(current.quarantineDays) ? "" : current.quarantineDays}
                onChange={e => edit({ quarantineDays: e.target.valueAsNumber })}/>
            </label>
          </div>
          {!!current.name && !validName && <small role="alert">{source("invalidName")}</small>}
          <small>{t("quarantineHelp")}</small>
          {!partner && <small>{source(current.kind === "folder" ? "folderHelp" : "s3Help")}</small>}
          {!validImportFolder(current.folder) && <small role="alert">{source("invalidPath")}</small>}
          {!storage && <small role="status">{source("unavailable")}</small>}
          {shared ? <div className="sc-stack">
            <strong>{t("sharedRouting")}</strong>
            <small>{t("sharedHelp")}</small>
            {noCodes && <small role="alert">{t("noCodes")}</small>}
          </div> : <Routing routes={current.routes} data={data} update={routes => edit({ routes })}/>}
          <label className="sv-actions sc-check">
            <input type="checkbox" checked={current.enabled} disabled={!current.enabled && !ready}
              onChange={e => edit({ enabled: e.target.checked })}/>
            {source("enable")}
          </label>
        </fieldset>
        {write && <div className="sv-actions">
          <button type="button" className="small-button" disabled={frozen || !canSave} onClick={save}>{source("save")}</button>
          {(dirty || !saved) && <button type="button" className="small-button secondary-button" disabled={frozen}
            onClick={() => choose(saved?.id ?? data.items[0]?.id ?? "")}>{saved ? source("reset") : common("cancel")}</button>}
          {saved && !partner && <button type="button" className="small-button secondary-button"
            disabled={frozen || dirty || !saved.enabled || !ready}
            onClick={() => ask(source("confirmScan"), source("scan"), () => void run("scan"))}>{source("scan")}</button>}
          {saved && partner && <>
            <button type="button" className="small-button secondary-button" disabled={frozen || dirty}
              onClick={() => ask(source("confirmRotate"), rotateTitle, () => void run("rotate"))}>{rotateTitle}</button>
            {saved.hasKey && <button type="button" className="small-button secondary-button si-revoke"
              disabled={frozen || dirty} onClick={() => ask(source("confirmRevoke"), source("revoke"), () => void run("revoke"))}>
              {source("revoke")}
            </button>}
          </>}
        </div>}
      </> : <small>{onBack ? t("empty") : source("empty")}</small>}
      {(!current || partner) && <Guide base={settings.baseUrl} partner/>}
      {(!current || !partner) && <Guide base={settings.baseUrl} partner={false}/>}
      <History data={data}/>
    </>}
    {dialog}
  </section>;
}

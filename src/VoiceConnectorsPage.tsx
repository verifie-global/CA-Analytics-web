import { useEffect, useEffectEvent, useState } from "react";
import {
  fetchVoiceConnectorAccounts,
  fetchVoiceConnectorAudit,
  fetchVoiceConnectorCatalog,
  testVoiceConnector,
  updateVoiceConnector,
  type RequestError,
} from "./api";
import { useI18n } from "./i18n";
import { permits } from "./permissions";
import type {
  AppSettings,
  VoiceConnectorAccount,
  VoiceConnectorAuditEvent,
  VoiceConnectorCatalogItem,
  VoiceConnectorTestResult,
} from "./types";
import { directConfig, directOktell, oktellDraft, OktellSetup, validateDirect } from "./OktellSetup";
import { VoiceBackgroundImport } from "./VoiceBackgroundImport";
import { isSocial, platforms, socialIds, SocialVoiceConnector } from "./SocialVoiceConnector";
import type { SocialSource } from "./studioDeploymentApi";
import { VoiceRecordingImport, isUuid, type RecordingSource } from "./VoiceRecordingImport";
import { useSourceText, type SourceText } from "./voiceSourceMessages";
import "./voiceSources.css";

type Props = { settings: AppSettings; onUnauthorized: () => void };

const sources = [
  { id: "genesys", name: "Genesys Cloud", icon: "M6 18a4 4 0 0 1-.6-8 6.5 6.5 0 0 1 12.8-1A4.5 4.5 0 0 1 18 18Z" },
  { id: "oktell", name: "Oktell", icon: "M4 12v1m4-5v9m4-14v18m4-15v12m4-8v4" },
  { id: "asterisk", name: "Asterisk / FreePBX", icon: "M12 3v18M4 7.5l16 9m0-9-16 9" },
] as const;

type Source = typeof sources[number];

// The live gateway setup belongs to Agent Studio.
function isLivePhoneProvider(provider: string) {
  return provider === "sip" || provider === "asterisk-live";
}

export function AsteriskSetup({ baseUrl, accountId, provider }: {
  baseUrl: string;
  accountId?: string;
  provider: string;
}) {
  const { t } = useI18n();
  if (!isLivePhoneProvider(provider)) return null;
  const connection = provider === "sip" ? "satisfai-sip" : "satisfai-pbx";
  let endpoint = "";
  try {
    const api = new URL(baseUrl, window.location.origin);
    if (api.protocol === "https:" || api.protocol === "http:") endpoint = `wss://${api.host}/api/voice/asterisk`;
  } catch { /* A missing API host cannot be used to configure the PBX. */ }
  return (
    <details className="connector-setup">
      <summary>{t("Connect Asterisk")}</summary>
      <p>{t("Route the inbound number or extension to this connection in your PBX. The connector ID determines the agent. The line label is for reference only.")}</p>
      {accountId && endpoint ? (
        <>
          <p>{t("Use the connector ID as the HTTP Basic username. Replace the placeholder on the PBX with this connector’s unique media password.")}</p>
          <strong>websocket_client.conf</strong>
          <pre><code>{`[${connection}]
type = websocket_client
connection_type = per_call_config
uri = ${endpoint}
protocols = media
username = ${accountId}
password = <gateway_token>
tls_enabled = yes
verify_server_cert = yes
verify_server_hostname = yes`}</code></pre>
          <strong>extensions.conf</strong>
          <pre><code>{`Dial(WebSocket/${connection}/c(ulaw)f(json))`}</code></pre>
          <p>{t("Callers press 1 to consent before the agent session starts.")}</p>
        </>
      ) : <p>{t("Save this connector to see the PBX configuration.")}</p>}
    </details>
  );
}

const readinessWindow = 15 * 60 * 1000;

function useRecentTest(result: VoiceConnectorTestResult | null) {
  const [expired, setExpired] = useState(false);
  const expiresAt = Date.parse(result?.tested_at ?? "") + readinessWindow;
  useEffect(() => {
    setExpired(false);
    if (!Number.isFinite(expiresAt)) return;
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expiresAt]);
  return !expired && expiresAt > Date.now();
}

function testResult(account?: VoiceConnectorAccount) {
  return account?.last_test ?? (account?.last_test_status
    ? { status: account.last_test_status, tested_at: account.last_tested_at }
    : null);
}

function statusText(status: string): SourceText {
  switch (status) {
    case "ready": return "ready";
    case "organization_mismatch": return "orgMismatch";
    case "permission_denied": return "denied";
    case "credentials_rejected": return "rejected";
    default: return "failed";
  }
}

function uploadUrl(baseUrl: string, source: RecordingSource, id?: string) {
  if (!id) return "";
  try {
    const api = new URL(baseUrl, window.location.origin);
    if (api.protocol === "https:" || api.protocol === "http:") {
      return `https://${api.host}/api/voice/${source}/${encodeURIComponent(id)}/recordings`;
    }
  } catch { /* The API URL is unavailable. */ }
  return "";
}

function draftFor(source: Source, account?: VoiceConnectorAccount) {
  const config = account?.configuration;
  return {
    ...oktellDraft(account),
    name: account?.display_name || source.name,
    region: String(config?.region ?? ""),
    organization: String(config?.organization_id ?? ""),
    client: String(config?.oauth_client_id ?? ""),
    credential: "",
  };
}

export function VoiceConnectorsPage(props: Props) {
  const { companyId, userId, baseUrl } = props.settings;
  return <Workspace key={JSON.stringify([companyId, userId, baseUrl])} {...props} />;
}

function Workspace({ settings, onUnauthorized }: Props) {
  const t = useSourceText();
  const [catalog, setCatalog] = useState<VoiceConnectorCatalogItem[]>();
  const [accounts, setAccounts] = useState<VoiceConnectorAccount[]>([]);
  const [failed, setFailed] = useState<SourceText>();
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<RecordingSource>();
  const [platform, setPlatform] = useState<SocialSource | undefined>(() => {
    const requested = new URLSearchParams(window.location.search).get("source") ?? "";
    return isSocial(requested) ? requested : undefined;
  });
  const [dirty, setDirty] = useState(false);
  const [filePending, setFilePending] = useState(false);
  const [busy, setBusy] = useState(false);
  const canRead = permits(settings, "voiceConnectors");

  // Keep the loaded version with its draft when the parent rerenders or changes tabs.
  const load = useEffectEvent(() =>
    Promise.all([fetchVoiceConnectorCatalog(settings), fetchVoiceConnectorAccounts(settings)]));
  const unauthorized = useEffectEvent(onUnauthorized);

  useEffect(() => {
    if (!canRead) return;
    let cancelled = false;
    load()
      .then(([items, saved]) => {
        if (cancelled) return;
        setCatalog(items);
        setAccounts(saved);
      })
      .catch((reason: RequestError) => {
        if (cancelled) return;
        if (reason?.status === 401) unauthorized();
        else setFailed(reason?.status === 403 ? "denied" : "loadError");
      });
    return () => { cancelled = true; };
  }, [revision, canRead]);

  const available = sources.filter(({ id }) => catalog?.some(item => item.provider === id));
  const social = socialIds.filter(id => catalog?.some(item => item.provider === id));
  const active = platform && social.includes(platform) ? platform : !available.length ? social[0] : undefined;
  const source = available.find(item => item.id === selected) ?? available[0];
  const item = catalog?.find(item => item.provider === source?.id);
  const accountFor = (id: string) => accounts.find(account => account.provider === id);
  function leave() {
    if (busy || ((dirty || filePending) && !window.confirm(t("discard")))) return false;
    setDirty(false);
    setFilePending(false);
    return true;
  }
  function reload() {
    if (!leave()) return;
    setCatalog(undefined);
    setFailed(undefined);
    setRevision(value => value + 1);
  }

  return (
    <section className="vs-workspace" data-i18n-skip>
      {!canRead ? <h2>{t("denied")}</h2> : failed ? (
        <div role="alert">
          <p>{t(failed)}</p>
          <button type="button" className="secondary-button" onClick={reload}>{t("reload")}</button>
        </div>
      ) : !catalog ? <p role="status">{t("loading")}</p> : !active && (!source || !item) ? <h2>{t("empty")}</h2> : (
        <>
          {social.length > 0 && available.length > 0 && <div className="vs-actions">
            <button className={active ? "secondary-button" : "primary-button"} disabled={busy} aria-pressed={!active}
              onClick={() => { if (active && leave()) setPlatform(undefined); }}>{t("title")}</button>
            <button className={active ? "primary-button" : "secondary-button"} disabled={busy} aria-pressed={!!active}
              onClick={() => { if (!active && leave()) setPlatform(social[0]); }}>{t("social")}</button>
          </div>}
          {active ? <>
            <header><h2>{t("social")}</h2><p>{t("socialIntro")}</p></header>
            <div className="vs-sources" role="group" aria-label={t("social")}>
              {social.map(id => <button key={id} type="button" disabled={busy} aria-pressed={active === id}
                onClick={() => { if (active !== id && leave()) setPlatform(id); }}>
                <span><strong>{platforms[id]}</strong>
                  <small className={accountFor(id)?.runtime_active ? "vs-active" : ""}>
                    {t(id === "telegram-voice" ? "botVoice" : "metaVoice")} · {t(accountFor(id)?.runtime_active
                      ? "routingOn" : accountFor(id)?.secret_fields?.access_token ? "routingOff" : "needsAccount")}
                  </small>
                </span>
              </button>)}
            </div>
            <SocialVoiceConnector key={active} settings={settings} provider={active} account={accountFor(active)}
              update={next => setAccounts(prev => [...prev.filter(a => a.provider !== active), next])}
              busy={busy} setBusy={setBusy} dirty={dirty} setDirty={setDirty} reload={reload} onUnauthorized={onUnauthorized} />
          </> : source && item && <>
          <header><h2>{t("title")}</h2><p>{t("intro")}</p></header>
          <div className="vs-sources" role="group" aria-label={t("sources")}>
            {available.map(({ id, name, icon }) => {
              const enabled = accountFor(id)?.enabled;
              const direct = id === "oktell" && directOktell(accountFor(id)) &&
                catalog.some(entry => entry.provider === id && entry.fields.some(field => field.name === "mode"));
              return (
                <button type="button" key={id} disabled={busy} aria-pressed={source.id === id}
                  onClick={() => { if (source.id !== id && leave()) setSelected(id); }}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg>
                  <span><strong>{name}</strong>
                    <small className={enabled ? "vs-active" : ""}>
                      {t(id === "genesys" ? "lookup" : direct ? "direct" : "pbx")} · {enabled ? t("on") : t("off")}
                    </small>
                  </span>
                </button>
              );
            })}
          </div>
          <SourcePanel key={source.id} settings={settings} onUnauthorized={onUnauthorized}
            source={source} catalog={item} account={accountFor(source.id)}
            update={next => setAccounts(previous => [...previous.filter(entry => entry.provider !== source.id), next])}
            busy={busy} setBusy={setBusy} dirty={dirty} setDirty={setDirty}
            setFilePending={setFilePending} reload={reload} />
          </>}
        </>
      )}
    </section>
  );
}

type PanelProps = Props & {
  source: Source;
  catalog: VoiceConnectorCatalogItem;
  account?: VoiceConnectorAccount;
  update: (next: VoiceConnectorAccount) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  dirty: boolean;
  setDirty: (dirty: boolean) => void;
  setFilePending: (pending: boolean) => void;
  reload: () => void;
};

function SourcePanel({ settings, source, account, catalog, update, busy, setBusy, dirty, setDirty,
  setFilePending, reload, onUnauthorized }: PanelProps) {
  const t = useSourceText();
  const { formatDate } = useI18n();
  const [draft, setDraft] = useState(() => draftFor(source, account));
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState<SourceText>();
  const [saved, setSaved] = useState(false);
  const [history, setHistory] = useState<VoiceConnectorAuditEvent[]>();
  const canEdit = permits(settings, "voiceConnectors", "write");
  const canImport = canEdit && permits(settings, "calls.upload", "write");
  const canTest = permits(settings, "voiceConnectors.test", "write");
  const showResult = permits(settings, "voiceConnectors.test");
  const genesys = source.id === "genesys";
  const oktell = source.id === "oktell" && catalog.fields.some(field => field.name === "mode");
  const direct = oktell && draft.mode === "direct";
  const modeChange = oktell && !!account && directOktell(account) !== direct;
  const key = genesys ? "oauth_client_secret" : direct ? "password" : "recording_token";
  const hasSecret = !modeChange && !!account?.secret_fields?.[key];
  const regions = catalog.fields.find(field => field.name === "region")?.allowed_values ?? [];
  const endpoint = uploadUrl(settings.baseUrl, source.id, account?.id);
  const enabled = !!account?.enabled;
  const locked = busy || !canEdit || enabled || conflict;
  const result = testResult(account);
  const recent = useRecentTest(result);
  const canCheck = canTest && !busy && !!account && hasSecret && !dirty && !conflict;
  const canEnable = canImport && !!catalog.runtime_activation_supported && !busy && !enabled
    && !dirty && !conflict && hasSecret && result?.status === "ready" && recent;

  function edit(field: keyof typeof draft, value: string) {
    const next = { ...draft, [field]: value };
    if (field === "mode") {
      next.credential = "";
      next.password = "";
      next.downloadPass = "";
    }
    if (field === "separate" && value === "no") {
      next.downloadUser = "";
      next.downloadPass = "";
    }
    const initial = draftFor(source, account);
    setDraft(next);
    setDirty((Object.keys(initial) as (keyof typeof initial)[]).some(key => initial[key] !== next[key]));
    setSaved(false);
    setError(undefined);
  }

  type Action = "save" | "test" | "enable" | "disable" | "clear" | "audit";
  async function run(action: Action) {
    if (busy || conflict) return;
    if (action === "test" && !canCheck) return;
    if (action === "save" && (locked || !dirty)) return;
    if (action === "clear" && (locked || !hasSecret || dirty || !window.confirm(t("clearConfirm")))) return;
    if (action === "disable" && (!canEdit || !enabled || !window.confirm(t("confirmOff")))) return;
    if (action === "enable" && (!canEnable || !window.confirm(t(genesys ? "confirmLookup" : direct ? "confirmDirect" : "confirmPush")))) return;
    if (action === "audit" && !permits(settings, "voiceConnectors.audit")) return;
    setError(undefined);
    setSaved(false);
    setBusy(true);
    try {
      if (action === "audit") {
        setHistory(await fetchVoiceConnectorAudit(settings, source.id));
        return;
      }
      setHistory(undefined);
      if (action === "test" && account) {
        const check = await testVoiceConnector(settings, source.id);
        update({
          ...account, runtime_active: account.enabled && check.status === "ready",
          last_test: { status: check.status, tested_at: check.tested_at },
        });
        return;
      }
      const client = draft.client.trim();
      const organization = draft.organization.trim();
      const credential = draft.credential.trim();
      if (action === "save" && direct) {
        const issue = validateDirect(draft, account);
        if (issue || !draft.name.trim()) { setError(issue ?? "invalidDirect"); return; }
      } else if (action === "save") {
        const valid = genesys
          ? regions.includes(draft.region) && isUuid(client) && isUuid(organization) && (credential || hasSecret)
          : credential ? /^[A-Za-z0-9_-]{32,96}$/.test(credential) : hasSecret;
        if (!valid || !draft.name.trim()) { setError(genesys ? "missing" : "missingToken"); return; }
      }
      const secrets: Record<string, string> = {};
      const clear: string[] = [];
      if (action === "save") {
        if (direct) {
          if (draft.password) secrets.password = draft.password;
          if (draft.separate === "yes" && draft.downloadPass) secrets.download_password = draft.downloadPass;
          if (draft.separate !== "yes" && account?.secret_fields?.download_password) clear.push("download_password");
        } else if (credential) secrets[key] = credential;
      }
      if (action === "clear") {
        clear.push(key);
        if (direct && account?.secret_fields?.download_password) clear.push("download_password");
      }
      const next = await updateVoiceConnector(settings, source.id, {
        display_name: draft.name.trim(),
        enabled: action === "enable",
        configuration: genesys ? { region: draft.region, organization_id: organization, oauth_client_id: client }
          : direct ? directConfig(action === "clear" ? { ...draft, separate: "no" } : draft)
          : oktell ? { mode: "worker" } : {},
        secrets,
        clear_secrets: clear,
        expected_version: account?.configuration_version ?? 0,
      });
      update(next);
      setDraft(draftFor(source, next));
      setDirty(false);
      setSaved(action === "save" || action === "clear");
    } catch (reason) {
      const status = (reason as RequestError)?.status;
      if (status === 401) return onUnauthorized();
      if (status === 409 || status === 412) setConflict(true);
      else setError(status === 403 ? "denied" : status === 503 && action === "save" ? "storage"
        : direct && action === "save" && status === 400 ? "invalidEndpoints" : "failed");
      if (action === "test" && account) update({ ...account, runtime_active: false, last_test: null, last_test_status: null });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="vs-columns">
      {canImport ? (
        <VoiceRecordingImport settings={settings} source={source.id} direct={direct}
          previewAllowed={direct && !dirty && (enabled ? account?.runtime_active === true : result?.status === "ready")}
          account={conflict || !catalog.runtime_activation_supported ? undefined : account}
          busy={busy} setBusy={setBusy} setFilePending={setFilePending}
          onUnauthorized={onUnauthorized} onConflict={() => setConflict(true)} />
      ) : <p className="vs-card">{t("importDenied")}</p>}
      <section className="vs-card" aria-labelledby="vs-setup-heading">
        <h3 id="vs-setup-heading">{t(genesys ? "lookup" : direct ? "direct" : "pbx")}</h3>
        <p>{t(genesys ? "lookupHelp" : direct ? "directHint" : "pushHint")}</p>
        <div className="vs-fields">
          {oktell && <label>{t("mode")}
            <select value={draft.mode} disabled={locked} onChange={event => edit("mode", event.target.value)}>
              <option value="direct">{t("direct")}</option>
              <option value="worker">{t("worker")}</option>
            </select>
          </label>}
          <label>{t("name")}
            <input value={draft.name} required disabled={locked} onChange={event => edit("name", event.target.value)} />
          </label>
          {genesys && (
            <>
              <label>{t("region")}
                <select required disabled={locked} value={draft.region} onChange={event => edit("region", event.target.value)}>
                  <option value="">{t("choose")}</option>
                  {regions.map(value => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
              <label>{t("org")}
                <input required disabled={locked} value={draft.organization}
                  onChange={event => edit("organization", event.target.value)} />
              </label>
              <label>{t("client")}
                <input required disabled={locked} value={draft.client} onChange={event => edit("client", event.target.value)} />
              </label>
            </>
          )}
          {modeChange && <p className="vs-full vs-error">{t("modeWarning")}</p>}
          {direct ? <OktellSetup account={account} draft={draft} locked={locked} edit={edit} /> :
          <label className="vs-full">{genesys ? t("secret") : t("token")}
            <input type="password" autoComplete="new-password" required={!hasSecret} disabled={locked} value={draft.credential}
              placeholder={hasSecret ? t("keep") : ""} onChange={event => edit("credential", event.target.value)} />
          </label>}
        </div>
        {!genesys && !direct && !enabled && <p>{t("tokenHelp")}</p>}
        {enabled && canEdit && <p>{t("disabled")}</p>}
        {canEdit && !enabled && (
          <div className="vs-actions">
            <button type="button" disabled={locked || !dirty} onClick={() => void run("save")}>{t("save")}</button>
            {hasSecret && <button type="button" className="secondary-button" disabled={locked || dirty}
              onClick={() => void run("clear")}>{t("clear")}</button>}
          </div>
        )}
        {saved && <p role="status" className="vs-ok">{t("saved")}</p>}
        {!genesys && !direct && (endpoint ? (
          <div className="vs-endpoint">
            <strong>{t("address")}</strong>
            <code>{endpoint}</code>
            <code>{"Authorization: Bearer <recording_token>"}</code>
            <p>{t("pushApi")}</p>
          </div>
        ) : <p>{t("pushSetup")}</p>)}
        <div className="vs-check">
          {showResult && (
            <>
              <p>{t(genesys ? "testScope" : direct ? "directScope" : "validateScope")}</p>
              {dirty ? <p>{t("dirty")}</p> : result ? (
                <p role="status" className={result.status === "ready" ? "vs-ok" : "vs-error"}>
                  {t(statusText(result.status))}
                  {result.tested_at && " · " + formatDate(result.tested_at, { dateStyle: "medium", timeStyle: "short" })}
                </p>
              ) : null}
            </>
          )}
          {canImport && !enabled && !dirty && hasSecret &&
            <p>{t(result?.status === "ready" && !recent ? "expired" : "window")}</p>}
          <div className="vs-actions">
            {canTest && <button type="button" className="secondary-button" disabled={!canCheck}
              onClick={() => void run("test")}>{genesys || direct ? t("test") : t("verify")}</button>}
            {enabled && canEdit ? (
              <button type="button" className="secondary-button" disabled={busy || conflict}
                onClick={() => void run("disable")}>{t("disable")}</button>
            ) : canImport && (
              <button type="button" disabled={!canEnable} onClick={() => void run("enable")}>
                {t(genesys ? "enableLookup" : direct ? "enableDirect" : "enablePush")}
              </button>
            )}
          </div>
        </div>
        {error && <p role="alert" className="vs-error">{t(error)}</p>}
        {conflict && (
          <div role="alert">
            <p className="vs-error">{t("conflict")}</p>
            <button type="button" className="secondary-button" onClick={reload}>{t("reload")}</button>
          </div>
        )}
        {account && permits(settings, "voiceConnectors.audit") && (
          <details className="vs-history" onToggle={event => {
            if (event.currentTarget.open && !history) void run("audit");
          }}>
            <summary>{t("audit")}</summary>
            {history?.length === 0 && <p>{t("noEvents")}</p>}
            {history?.map((entry, index) => (
              <p key={entry.id ?? index}>
                {formatDate(entry.occurred_at, { dateStyle: "medium", timeStyle: "short" })} · {entry.action} · {entry.actor}
              </p>
            ))}
          </details>
        )}
      </section>
      <VoiceBackgroundImport
        key={JSON.stringify([account?.id, account?.configuration_version, enabled, account?.runtime_active])}
        settings={settings} source={source.id} account={account} canImport={canImport} direct={direct}
        active={catalog.runtime_activation_supported && enabled && account?.runtime_active === true}
        locked={busy || conflict || dirty} setBusy={setBusy}
        onUnauthorized={onUnauthorized} onConflict={() => setConflict(true)} />
    </div>
  );
}

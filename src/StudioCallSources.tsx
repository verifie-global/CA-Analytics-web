import { useEffect, useEffectEvent, useState } from "react";
import type { StudioAgent } from "./agentStudioApi";
import type { Panel } from "./StudioDeployment";
import type { CallSource, CallSourceKind, SourceAction } from "./studioDeploymentApi";
import type { AppSettings } from "./types";
import { AsteriskSetup } from "./VoiceConnectorsPage";
import { useI18n } from "./i18n";
import { deploymentText } from "./studioDeploymentMessages";
import { StudioSipAccount } from "./StudioSipAccount";
import { isSocial, platforms } from "./SocialVoiceConnector";
import { useSourceText } from "./voiceSourceMessages";
import "./studioCallSources.css";

type Props = Panel & {
  agent: StudioAgent; settings: AppSettings;
  leave: (next: () => void) => void; setDirty: (dirty: boolean) => void;
};
const name = (kind: CallSourceKind) => isSocial(kind) ? platforms[kind] : kind === "sip-account" ? "Viva / SIP" :
  kind === "sip" ? "SIP / PSTN" : "Asterisk / FreePBX";

export function StudioCallSources(props: Props) {
  const { api, run, busy, leave, agent } = props;
  const v = useSourceText();
  const t = deploymentText(useI18n().locale);
  const [rows, setRows] = useState<CallSource[]>();
  const [selected, select] = useState<CallSourceKind>("sip");
  const load = useEffectEvent(() => run(api.sources, sources => {
    setRows(sources);
    select(sources.find(row => row.state === "assigned")?.provider ??
      (sources.some(row => row.provider === "sip-account" && row.state === "free") ? "sip-account" : sources[0]?.provider ?? "sip"));
  }));
  useEffect(() => { load(); }, []);
  const item = rows?.find(row => row.provider === selected);
  if (!rows || !item) return null;
  return <div className="as-body scs-layout">
    <div>
      <h3>{t("incoming")} · {agent.draft.name}</h3>
      <p className="as-hint">{t("sourceHint")}</p>
    </div>
    <div className="scs-options" role="group" aria-label={t("sources")}>
      {[...rows].sort((a,b) => Number(b.provider === "sip-account") - Number(a.provider === "sip-account"))
        .map(row => <button key={row.provider} type="button" aria-pressed={row.provider === selected}
        disabled={busy} onClick={() => { if (row.provider !== selected) leave(() => select(row.provider)); }}>
        <span className="scs-title"><strong>{name(row.provider)}</strong>
          <span className="as-badge" data-archived={row.state !== "assigned" || !row.enabled}>
            {t(row.state === "occupied" ? "used" : row.state === "free" ? "free" : row.enabled ? "routingOn" : "assigned")}
          </span>
        </span>
        <small>{isSocial(row.provider) ? v(row.provider === "telegram-voice" ? "botVoice" : "metaVoice") :
          row.line || t(row.provider === "sip-account" ? "sipHint" : row.provider === "sip" ? "lineHint" : "extensionHint")}</small>
      </button>)}
    </div>
    {item.provider === "sip-account" ? <StudioSipAccount {...props} key={item.provider + "/" + item.version}
      source={item} refresh={next => setRows(prev => prev?.map(row => row.provider === next.provider ? next : row))} /> :
    <SourceEditor {...props} key={item.provider + "/" + item.version + "/" + item.testedAt}
      source={item} refresh={next => setRows(rows.map(row => row.provider === next.provider ? next : row))} />}
  </div>;
}

function SourceEditor({ source, refresh, settings, agent, data, run, api, busy, ask, setDirty }:
    Props & { source: CallSource; refresh: (next: CallSource) => void }) {
  const t = deploymentText(useI18n().locale);
  const [line, setLine] = useState(source.line);
  const initial = source.language || agent.draft.defaultLanguage || "hy";
  const [language, setLanguage] = useState(initial);
  const [studioKey, setKey] = useState("");
  const [password, setPassword] = useState("");
  const dirty = line !== source.line || language !== initial || !!studioKey || !!password;
  useEffect(() => { setDirty(dirty); }, [dirty, setDirty]);
  const assigned = source.state === "assigned";
  const occupied = source.state === "occupied";
  const sip = source.provider === "sip";
  const social = isSocial(source.provider);
  const v = useSourceText();
  const link = <a href={"/admin/voice-connectors?source=" + source.provider}
    target="_blank" rel="noopener noreferrer">{v("socialSetup")}</a>;
  const usesTools = data.versions.find(item => item.version === data.version)?.usesTools;
  const published = data.version != null;
  const ready = data.active && data.apiEnabled && data.hasKey && !usesTools;
  const paired = !social || source.gatewayConfigured !== false;
  const saved = source.published && source.hasKey && source.hasPassword;
  const expires = Date.parse(source.testedAt ?? "") + 15 * 60 * 1000;
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!Number.isFinite(expires)) return;
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, expires - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expires]);
  const tested = source.status === "ready" && !expired && expires > Date.now();

  function change(action: SourceAction) {
    const editing = action === "save" || action === "replace";
    run(signal => api.source(signal, source.provider, {
      action, version: source.version, revision: data.revision,
      ...(editing ? { language, studioKey: studioKey || undefined,
        ...(!social && { line: line.trim(), password: password || undefined }) } : {}),
    }), next => {
      setPassword(""); setKey(""); setDirty(false);
      refresh(next);
    });
  }

  if (occupied && source.enabled) return <p className="as-notice">{t("alreadyActive")}</p>;
  if (social && !source.configured && !assigned)
    return <p className="as-notice">{v("socialFirst")} {link}</p>;
  return <>
    {occupied && <div className="as-notice">{t("ownedByOther")}</div>}
    <div className="scs-route">
      <strong>{name(source.provider)}{line.trim() ? " · " + line.trim() : ""}</strong>
      <span aria-hidden="true">→</span>
      <strong>{agent.draft.name}</strong>
    </div>
    <p className="as-hint">{social ? <>{v(source.provider === "telegram-voice" ? "socialBotHelp" : "socialMetaHelp")} {link}</> :
      t(sip ? "sipPath" : "pbxPath")}</p>
    <fieldset className="as-fields scs-fields" disabled={busy || source.enabled}>
      {!social && <label>{t(sip ? "number" : "extension")}
        <input value={line} maxLength={64} autoComplete="off" placeholder={sip ? "+374…" : "101"}
          onChange={event => setLine(event.target.value)} />
      </label>}
      <label>{t("callLanguage")}
        <select value={language} onChange={event => setLanguage(event.target.value)}>
          <option value="hy">Հայերեն</option><option value="en">English</option><option value="ru">Русский</option>
        </select>
      </label>
      {published && data.hasKey && <label>{t("agentKey")}
        <input type="password" autoComplete="new-password" maxLength={96} value={studioKey}
          placeholder={source.hasKey ? t("storedSecret") : ""} onChange={event => setKey(event.target.value)} />
      </label>}
      {!social && <label>{t("mediaPassword")}
        <input type="password" autoComplete="new-password" maxLength={96} value={password}
          placeholder={source.hasPassword ? t("storedSecret") : ""} onChange={event => setPassword(event.target.value)} />
      </label>}
    </fieldset>
    {!ready && <p className="as-notice">{t(!published ? "draftRoute" : usesTools ? "sourceTools" :
        !data.apiEnabled || !data.hasKey ? "sourceApi" : "sourcePaused")}</p>}
    {!social && !source.enabled && <small>{t("keyHint")}</small>}
    {!paired && <p className="as-notice">{t("social_gateway_missing")}</p>}
    {assigned && !dirty && published && !source.published && <p className="as-notice">{t("bindPublished")}</p>}
    {assigned && !dirty && source.status && !source.enabled &&
      <p role="status" className={source.status === "ready" ? "as-hint" : "as-alert"}>
        {tested && social ? v("socialReady") : t(tested ? "testPassed" : source.status === "ready" ? "checkExpired" : "testFailed")}
      </p>}
    {assigned && source.enabled && ready && <p role="status" className="as-notice">{social ? v("socialTry") : t("forwardHint")}</p>}
    <div className="as-actions scs-actions">
      {source.enabled ? <button type="button" className="secondary-button" disabled={busy}
        onClick={() => ask(social ? v("socialDisable") : t("disablePrompt"), t("disableSource"), () => change("disable"))}>{t("disableSource")}</button> :
        <>
          <button type="button" className={assigned && !dirty && (!published || source.published) ? "secondary-button" : "as-primary"}
            disabled={busy || (assigned && !dirty && (!published || source.published))}
            onClick={() => occupied ? ask(t("replacePrompt"), t("replaceSource"), () => change("replace")) : change("save")}>
            {t(occupied ? "replaceSource" : assigned ? "saveSource" : "assignSource")}
          </button>
          {assigned && <>
            <button type="button" className={tested ? "secondary-button" : "as-primary"}
              disabled={busy || dirty || !ready || !saved || !paired} onClick={() => change("test")}>{t("testSource")}</button>
            <button type="button" className="as-primary" disabled={busy || dirty || !ready || !saved || !tested || !paired}
              onClick={() => ask((social ? v("socialEnable") : t("enablePrompt")) + " " + name(source.provider) + " → " + agent.draft.name,
                t("enableSource"), () => change("enable"))}>{t("enableSource")}</button>
            <button type="button" className="secondary-button" disabled={busy || dirty}
              onClick={() => ask(social ? v("socialRemove") : t("removePrompt"), t("removeSource"), () => change("remove"))}>{t("removeSource")}</button>
          </>}
        </>}
    </div>
    {assigned && !social && <AsteriskSetup baseUrl={settings.baseUrl} provider={source.provider} accountId={source.accountId ?? undefined} />}
  </>;
}

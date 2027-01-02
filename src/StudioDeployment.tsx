import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useI18n } from "./i18n";
import { isCompanyAdmin } from "./permissions";
import type { AppSettings } from "./types";
import { asrDecoders, phoneModels, StudioError, type StudioAgent } from "./agentStudioApi";
import { studioMessages } from "./agentStudioMessages";
import { flowText } from "./studioFlowMessages";
import { useStudioConfirm } from "./useStudioConfirm";
import { deploymentText, issueLabel, type DeploymentLabel } from "./studioDeploymentMessages";
import {
  pageSize, studioDeploymentApi, type Activity, type Candidate, type Conversation, type Deployment,
  type Release, type Transcript, type Validation, type VoiceTiming,
} from "./studioDeploymentApi";
import { StudioCallSources } from "./StudioCallSources";
import "./studioDeployment.css";

type Props = {
  initialTab?: "releases" | "sources";
  settings: AppSettings; agent: StudioAgent; onUnauthorized: () => void;
  onExit: () => void; onDirtyChange: (dirty: boolean) => void;
};
type Action<T> = (signal: AbortSignal) => Promise<T>;
type Tab = "releases" | "channels" | "sources" | "conversations";
export type Panel = {
  api: ReturnType<typeof studioDeploymentApi>;
  data: Deployment;
  ask: ReturnType<typeof useStudioConfirm>["ask"];
  busy: boolean;
  run: <T>(action: Action<T>, apply: (result: T) => void) => void;
  update: (next: Deployment) => void;
};

function useLabels() {
  const { locale, formatDate } = useI18n();
  return {
    t: deploymentText(locale), s: studioMessages(locale), flow: flowText(locale),
    date: (value: string) => formatDate(value, { dateStyle: "medium", timeStyle: "short" }),
  };
}

export default function StudioDeployment(props: Props) {
  const { settings, agent } = props;
  if (!isCompanyAdmin(settings) || !settings.accessToken || agent.companyId !== Number(settings.companyId) || agent.archived)
    return null;
  return <Workspace key={JSON.stringify([settings.baseUrl, settings.userId, agent.companyId, agent.id])} {...props} />;
}

function Workspace({ settings, agent, onUnauthorized, onExit, onDirtyChange, initialTab }: Props) {
  const { s, t, flow } = useLabels();
  const { ask, discard, dialog } = useStudioConfirm();
  const api = studioDeploymentApi(settings, agent);
  const [data, setData] = useState<Deployment>();
  const [tab, setTab] = useState<Tab>(initialTab ?? "releases");
  const [busy, setBusy] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [secret, setSecret] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [stale, setStale] = useState(false);
  const pending = useRef<AbortController | null>(null);

  function run<T>(action: Action<T>, apply: (result: T) => void) {
    if (pending.current) return;
    const control = new AbortController();
    const {signal} = control;
    pending.current = control;
    setBusy(true);
    setError("");
    setSaved(false);
    void (async () => {
      try {
        const result = await action(signal);
        if (!signal.aborted) apply(result);
      } catch (reason) {
        if (signal.aborted) return;
        if (reason instanceof StudioError && (reason.status === 401 || reason.status === 403)) {
          setData(undefined);
          setSecret("");
          setDirty(false);
          setError(s("noAccess"));
          if (reason.status === 401) onUnauthorized();
        } else if (reason instanceof StudioError && (reason.status === 412 || reason.status === 404 ||
                    issueLabel(reason.code) === "changed")) {
          setStale(true);
          setError(t("changed"));
        } else {
          setError(reason instanceof StudioError && reason.status >= 400 && reason.status < 500
            ? t(issueLabel(reason.code)) : reason instanceof StudioError && reason.code === "source_unavailable"
            ? t("source_unavailable") : data ? s("saveError") : s("loadError"));
        }
      } finally {
        if (!signal.aborted) { pending.current = null; setBusy(false); }
      }
    })();
  }
  function load() {
    setSecret(""); setDirty(false); setStale(false); setData(undefined);
    run(api.get, setData);
  }
  const initial = useEffectEvent(load);
  useEffect(() => {
    initial();
    return () => { pending.current?.abort(); pending.current = null; };
  }, []);
  useEffect(() => {
    onDirtyChange(dirty || !!secret || busy);
    return () => onDirtyChange(false);
  }, [dirty, secret, busy, onDirtyChange]);

  function leave(next: () => void) {
    if (busy) return;
    const proceed = () => {
      setSecret(""); setDirty(false); setSaved(false);
      if (!stale) setError("");
      next();
    };
    if (secret) ask(t("loseKey"), s("close"), proceed);
    else discard(dirty, proceed);
  }
  function update(next: Deployment) {
    setData(next); setDirty(false); setSecret(""); setSaved(true);
  }
  const canActivate = data && (data.widgetEnabled && data.origins.length > 0 || data.apiEnabled && data.hasKey);
  const panel = data && { data, ask, api, busy: busy || stale, run, update };
  const state = data?.version == null ? "unpublished" : data.active ? "active" : "paused";
  return <div className="sd-workspace">
    {dialog}
    <header className="as-row as-top">
      <div className="as-actions">
        <button className="secondary-button" disabled={busy} onClick={() => leave(onExit)}>
          <span aria-hidden="true">←</span>{flow("back")}
        </button>
        <div>
          <h2>{agent.draft.name}</h2>
          <small>{s("deployment")}</small>
        </div>
      </div>
      <div className="as-actions">
        {data && <span className="as-badge" data-archived={state !== "active"}>
          {t(state)}{data.version != null && " · v" + data.version}
        </span>}
        {data && data.version != null && <button className={data.active ? "secondary-button" : "as-primary"}
          disabled={busy || dirty || stale || !!secret || (!data.active && !canActivate)}
          onClick={() => ask(t(data.active ? "pausePrompt" : "startPrompt"), t(data.active ? "pause" : "activate"),
            () => run(signal => api.change(signal, data.revision, data.active ? "pause" : "activate"), update))}>
          {t(data.active ? "pause" : "activate")}
        </button>}
        {data && tab !== "conversations" && !error &&
          <button disabled={busy} onClick={() => leave(load)}>{s("reload")}</button>}
      </div>
    </header>
    {error && <div role="alert" className="as-alert">
      {error}<button disabled={busy} onClick={() => leave(load)}>{s("reload")}</button>
    </div>}
    {busy && <p className="as-hint" role="status">{s("loading")}</p>}
    {saved && !secret && <p role="status" className="as-hint">{t("applied")}</p>}
    {panel && <section className="as-editor">
      <div className="as-tabs" role="group" aria-label={s("deployment")}>
        {(["releases", "channels", "sources", "conversations"] as const).map(name =>
          <button key={name} aria-pressed={name === tab} disabled={busy}
            onClick={() => { if (name !== tab) leave(() => setTab(name)); }}>{t(name)}</button>)}
      </div>
      {data?.version != null && !data.active && !canActivate && tab === "releases" && <div className="as-body sd-channel-prompt">
        <div className="as-row as-notice">{t("needsChannel")}
          <button disabled={busy} onClick={() => leave(() => setTab("channels"))}>{t("channels")} →</button>
        </div>
      </div>}
      {tab === "releases" && <Releases {...panel} agent={agent} key={panel.data.revision} />}
      {tab === "channels" && (panel.data.version == null ? <div className="as-body"><p className="as-hint">{t("empty")}</p></div> :
        <ChannelPanel {...panel} key={panel.data.revision} base={settings.baseUrl}
          secret={secret} setSecret={setSecret} setDirty={setDirty} />)}
      {tab === "sources" && <StudioCallSources {...panel} key={panel.data.revision} agent={agent}
        settings={settings} setDirty={setDirty} leave={leave} />}
      {tab === "conversations" && <Conversations api={api} onUnauthorized={onUnauthorized} />}
    </section>}
  </div>;
}

function privateRelease(row: Release) {
  return row.version === 3 && row.name === "Ani · NURI Test · Private SIP 900" &&
    row.agentRevision === 7 && row.workflowRevision === 3 && row.usesTools;
}

function PrivateReserve900({data, busy, api, run, ask, update}: Panel) {
  const {t} = useLabels();
  const [validation, setValidation] = useState<Validation>();
  const candidate: Candidate = {
    revision: data.revision, agentRevision: data.agentRevision, workflowRevision: data.workflowRevision,
    mode: "workflow", useLlm: false, allowTools: true,
  };
  const valid = validation?.scope === "private-sip-900" && validation.valid && validation.tools.length === 5 &&
    ["lookup", "suggest", "book", "change", "cancel"].every(name => validation.tools.includes("reserve.desk." + name));
  const ready = valid && validation.validationId;
  function publish() {
    if (!ready || !data.reserve900 || !data.active || data.version !== 2) return;
    const proof = ready;
    ask(t("reservePrompt"), t("reservePublish"),
      () => run(signal => api.publishReserve900(signal, candidate, proof), update));
  }
  const released = data.versions.some(privateRelease);
  return <div className="as-body">
    <h3>{t("reserveTitle")}</h3>
    <p>{t("reserveDescription")}</p>
    <small>{t("workflow")} · v3 · {t("tools")} · 5 · {t("model")} · {t("off")}</small>
    {released ? <strong role="status">{t("reserveSaved")}</strong> : <>
      {validation && <div className="sd-validation">
        <strong role="status">{t(ready ? "ready" : "blocked")}</strong>
        {!!validation.issues.length && <ul role="alert">{validation.issues.map((issue, i) =>
          <li key={i}>{t(issueLabel(issue))}</li>)}</ul>}
        <ul>{validation.tools.map(name => <li key={name}>{name}</li>)}</ul>
      </div>}
      <div className="as-actions">
        <button disabled={busy} className={ready ? "secondary-button" : "as-primary"} onClick={() => {
          setValidation(undefined);
          run(signal => api.validateReserve900(signal, candidate), setValidation);
        }}>{t("reserveCheck")}</button>
        <button disabled={busy || !ready} className={ready ? "as-primary" : "secondary-button"}
          onClick={publish}>{t("reservePublish")}</button>
      </div>
    </>}
    <p className="as-hint">{t("reserveRoute")}</p>
  </div>;
}

function Releases({api, data, busy, run, ask, update, agent}: Panel & { agent: StudioAgent }) {
  const {t, s, flow, date} = useLabels();
  const {revision, agentRevision, workflowRevision} = data;
  const current = data.versions.find(row => row.version === data.version);
  const [candidate, setCandidate] = useState<Candidate>({
    revision, agentRevision, workflowRevision, mode: current?.mode ?? (workflowRevision ? "workflow" : "conversation"),
    useLlm: current?.useLlm ?? false, allowTools: false,
  });
  const [validation, setValidation] = useState<Validation>();
  function change(patch: Partial<Candidate>) {
    setCandidate({...candidate, ...patch}); setValidation(undefined);
  }
  const publish = () => validation?.valid && validation.validationId && ask(t(data.active ? "publishActive" : "publishPaused"), t("publish"),
    () => run(signal => api.publish(signal, candidate, validation.validationId), update));
  const rollback = (row: Release) => ask(t("rollbackPrompt") + " · v" + row.version, t("rollback"),
    () => run(signal => api.rollback(signal, revision, row.version), update));
  return <div className="sd-grid">
    {data.reserve900 ? <PrivateReserve900 {...{api, data, busy, run, ask, update}} /> :
    <div className="as-body">
      <div className="as-row">
        <h3>{t("candidate")} · v{agentRevision}</h3>
        {!!workflowRevision && <small>{t("workflow")} · v{workflowRevision}</small>}
      </div>
      <fieldset className="as-fields" disabled={busy}>
        <label>{t("mode")}
          <select value={candidate.mode === "workflow" && candidate.useLlm ? "hybrid" : candidate.mode}
            onChange={event => change({
              mode: event.target.value === "conversation" ? "conversation" : "workflow",
              useLlm: event.target.value === "hybrid" || (event.target.value === "conversation" && candidate.useLlm),
              allowTools: false,
            })}>
            <option value="workflow">{t("workflow")}</option>
            <option value="hybrid">{t("hybrid")}</option>
            <option value="conversation">{t("conversation")}</option>
          </select>
        </label>
        <div className="sd-option">
          {candidate.mode === "conversation" && <label className="as-check">
            <input type="checkbox" checked={candidate.useLlm} onChange={e => change({ useLlm: e.target.checked })} />
            {t("model")}
          </label>}
          {agent.draft.asrEngine && <small>ASR · {{
            default: s("asrDefault"), tinyasr: "TinyASR", tensorrt: "Triton + TensorRT FP16",
          }[agent.draft.asrEngine]}{agent.draft.asrEngine === "tensorrt" && agent.draft.asrDecoder &&
            " · " + asrDecoders[agent.draft.asrDecoder]}</small>}
          {candidate.useLlm && agent.draft.phoneModel && <small>OpenRouter · {phoneModels[agent.draft.phoneModel]}</small>}
          {candidate.useLlm && <small>{t("external")}</small>}
        </div>
        {candidate.mode === "workflow" && <div className="sd-option">
          <label className="as-check">
            <input type="checkbox" checked={candidate.allowTools} onChange={e => change({ allowTools: e.target.checked })} />
            {t("tools")}
          </label>
          <small>{t("toolHint")}</small>
        </div>}
      </fieldset>
      {validation && <div className="sd-validation">
        <strong role="status">{t(validation.valid ? "ready" : "blocked")}</strong>
        {!!validation.issues.length && <ul role="alert">{validation.issues.map((issue, i) =>
          <li key={i}>{t(issueLabel(issue))}</li>)}</ul>}
        <span>{t("knowledge")} · {validation.knowledgeCount}</span>
        <span>{t("model")} · {validation.externalProvider ||
          t(!candidate.useLlm ? "off" : validation.issues.includes("llm_unavailable") ? "llm_unavailable" : "local")}</span>
        <span>{t("tools")} · {validation.tools.length}</span>
        {!!validation.tools.length && <ul>{validation.tools.map((name, i) => <li key={i}>{name}</li>)}</ul>}
      </div>}
      <div className="as-actions">
        <button disabled={busy} className={validation?.valid ? "secondary-button" : "as-primary"}
          onClick={() => { setValidation(undefined); run(signal => api.validate(signal, candidate), setValidation); }}>{flow("validate")}</button>
        <button disabled={busy || !validation?.valid || !validation.validationId} className={validation?.valid ? "as-primary" : "secondary-button"}
          onClick={publish}>{t("publish")}</button>
      </div>
    </div>}
    <div className="as-body">
      <h3>{flow("versions")} · {data.versions.length}</h3>
      {!data.versions.length && <p className="as-hint">{t("empty")}</p>}
      <ol className="sd-versions">
        {data.versions.map(row => <li key={row.version}>
          <div className="as-row">
            <strong>v{row.version} · {row.name}</strong>
            {row.version === data.version && <span className="as-badge">{t("current")}</span>}
          </div>
          <small>{date(row.createdAt)} · {s("user")} #{row.createdBy}</small>
          <span>{[s("draft") + " v" + row.agentRevision, t(row.mode) + (row.mode === "workflow" ? " v" + row.workflowRevision : ""),
            row.useLlm && t("model"), row.usesTools && t("tools")].filter(Boolean).join(" · ")}</span>
          {row.version !== data.version && !privateRelease(row) && <button disabled={busy} className="secondary-button small-button"
            onClick={() => rollback(row)}>{t("rollback")}</button>}
        </li>)}
      </ol>
    </div>
  </div>;
}

function CopyField({value, label}: {value: string; label: string}) {
  const {t} = useLabels();
  const [notice, setNotice] = useState<"copied" | "manual">();
  return <div className="sd-copy">
    <div className="as-row">
      <small>{label}</small>
      <div className="as-actions">
        {notice && <span role="status">{t(notice)}</span>}
        <button className="secondary-button small-button" onClick={async () => {
          try { await navigator.clipboard.writeText(value); setNotice("copied"); }
          catch { setNotice("manual"); }
        }}>{t("copy")}</button>
      </div>
    </div>
    <textarea rows={Math.min(6, Math.ceil(value.length / 50))} aria-label={label} readOnly spellCheck={false}
      autoComplete="off" onFocus={event => event.currentTarget.select()} value={value} />
  </div>;
}

// Only validated origins enter copyable code, never a query, credential, or key.
function origin(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && url.pathname === "/" &&
        !url.search && !url.hash && !value.includes("*") && /^https:\/\/[^/?#@\\\s]+\/?$/i.test(value)) return url.origin;
  } catch { /* Incomplete input. */ }
  return "";
}

function ChannelPanel({api, data, busy, run, ask, update, base, secret, setSecret, setDirty}: Panel & {
  base: string; secret: string; setSecret: (key: string) => void; setDirty: (value: boolean) => void;
}) {
  const {t, s} = useLabels();
  const [server, setServer] = useState(data.apiEnabled);
  const [widget, setWidget] = useState(data.widgetEnabled);
  const [sites, setSites] = useState(data.origins.join("\n"));
  const dirty = server !== data.apiEnabled || widget !== data.widgetEnabled || sites !== data.origins.join("\n");
  useEffect(() => { setDirty(dirty); }, [dirty, setDirty]);
  const origins = [...new Set(sites.split(/\r?\n/).map(site => site.trim()).filter(Boolean).map(site => {
    const accepted = origin(site);
    if (!accepted || accepted.length > 320) return "";
    const { hostname, port } = new URL(accepted);
    return hostname.startsWith("[") || /^\d+(?:\.\d+){3}$/.test(hostname) || port === "0" ? "" : accepted;
  }))];
  const problem = origins.length > 20 || origins.includes("") || (widget && !origins.length) ? "invalid_origins" :
    server && !data.hasKey ? "key_required" : data.active && !server && !widget ? "no_channel" : undefined;
  const save = () => run(signal => api.channels(signal, data.revision, {apiEnabled: server, widgetEnabled: widget, origins}), update);
  const issue = () => run(signal => api.key(signal, data.revision), response => {
    update(response.deployment); setSecret(response.key);
  });
  const revoke = () => run(signal => api.change(signal, data.revision, "revoke-key"), update);
  const id = data.publicId && /^[a-f\d-]{36}$/i.test(data.publicId) ? data.publicId : "";
  const host = origin(base), web = origin(location.origin);
  const script = '<script defer src="' + web + '/studio-widget.js" data-api="' + host + '" data-agent="' + id + '"></script>';
  if (secret) return <div className="as-body">
    <div className="as-notice" role="status">{t("oneTime")}</div>
    <CopyField label="X-Studio-Key" value={secret} />
    <div className="as-actions"><button className="as-primary" onClick={() => setSecret("")}>{t("clearKey")}</button></div>
  </div>;
  return <>
    <div className="sd-grid">
      <div className="as-body">
        <label className="as-check">
          <input type="checkbox" disabled={busy || (!data.hasKey && !server)} checked={server} onChange={e => setServer(e.target.checked)} />
          <strong>{t("server")}</strong>
        </label>
        <p className="as-hint">{!data.hasKey && t("key_required") + " "}{t("apiHelp")}</p>
        {host && id && <CopyField label="API" value={host + "/api/studio-live/" + id} />}
        <div className="as-row">
          <span className="as-badge" data-archived={!data.hasKey}>
            X-Studio-Key · {t(data.hasKey ? "configured" : "off")}
          </span>
          <div className="as-actions">
            <button disabled={busy || dirty} className="secondary-button small-button"
              onClick={() => data.hasKey ? ask(t("keyWarning"), t("rotate"), issue) : issue()}>
              {t(data.hasKey ? "rotate" : "issue")}</button>
            {data.hasKey && <button className="secondary-button small-button" disabled={busy || dirty}
              onClick={() => ask(t("keyWarning"), t("revoke"), revoke)}>{t("revoke")}</button>}
          </div>
        </div>
      </div>
      <div className="as-body">
        <label className="as-check">
          <input type="checkbox" disabled={busy} checked={widget} onChange={e => setWidget(e.target.checked)} />
          <strong>{t("widget")}</strong>
        </label>
        <label>{t("domains")}
          <textarea disabled={busy} rows={3} spellCheck={false} autoComplete="off" placeholder="https://www.example.com"
            value={sites} onChange={event => setSites(event.target.value)} />
          <small>{t("format")}</small>
        </label>
        {host && web && id && widget && <CopyField label={t("embed")} value={script} />}
      </div>
    </div>
    <footer className="as-footer">
      <div className="as-row">
        {problem && <small role="alert">{t(problem)}</small>}
        <div className="as-actions">
          {dirty && <button disabled={busy} onClick={() => {
            setServer(data.apiEnabled); setWidget(data.widgetEnabled); setSites(data.origins.join("\n"));
          }}>{s("discard")}</button>}
          <button className="as-primary" disabled={busy || !!problem || !dirty}
            onClick={() => data.active ? ask(t("changeChannels"), t("saveChannels"), save) : save()}>{t("saveChannels")}</button>
        </div>
      </div>
    </footer>
  </>;
}

function summarizeTimes(times: number[]) {
  return {
    average: Math.floor(times.reduce((sum, ms) => sum + ms, 0) / times.length),
    fastest: Math.min(...times), slowest: Math.max(...times),
  };
}

function responseTimes(detail: Transcript | undefined) {
  if (!detail?.conversation.turns) return;
  const { messages, conversation: { turns } } = detail;
  // The opening greeting is recorded with zero latency, before turn one.
  // Actual replies can also take zero milliseconds. Keep them in the average.
  const times = messages
    .filter((line, index) => line.role === "agent" && !(index === 0 && line.latencyMs === 0))
    .map(line => line.latencyMs);
  // An active call may advance between the summary and transcript reads.
  if (times.length !== turns || times.some(ms => !Number.isFinite(ms) || ms < 0)) return;
  return summarizeTimes(times);
}

function measuredVoice(value: VoiceTiming | null | undefined) {
  if (!value || typeof value.cached !== "boolean" || typeof value.streamed !== "boolean") return;
  // Match the gateway's 30-minute ceiling. Model duration can include multiple requests.
  const {waitMs, silenceMs, recognitionMs, synthesisMs, llmMs} = value;
  if (!Number.isSafeInteger(waitMs) || waitMs < 1 || waitMs > 30 * 60 * 1000 ||
      [silenceMs, recognitionMs, synthesisMs].some(ms => !Number.isSafeInteger(ms) || ms < 0 || ms > waitMs) ||
      (value.cached && synthesisMs !== 0) ||
      (llmMs != null && (!Number.isSafeInteger(llmMs) || llmMs < 0))) return;
  return value;
}

const pauseReasons = {
  question: "pauseQuestion", complete: "pauseComplete", acoustic: "pauseAcoustic",
  nopartial: "pauseNoWords", position: "pausePosition", continuing: "pauseContinuing",
  hesitation: "pauseHesitation", fragment: "pauseFragment", restart: "pauseRestart",
  short: "pauseShort", noise: "pauseNoise", silence: "pauseClock", buffered: "pauseBuffered",
  timeout: "pauseTimeout", unavailable: "pauseOffline", cancelled: "pauseOffline",
} as const satisfies Record<string, DeploymentLabel>;

// The gateway reports the chosen pause only for measured calls with endpoint data.
// A missing or unknown detail must not invalidate an otherwise valid wait.
function measuredEndpoint(voice: VoiceTiming) {
  const end = voice.endpoint;
  if (!end || typeof end.reason !== "string" || !Object.hasOwn(pauseReasons, end.reason) ||
      ![0, 1, 2].includes(end.retries)) return;
  if (end.reason === "timeout" ? end.targetMs != null :
      end.targetMs == null || ![100, 200, 280, 360, 500, 600, 700].includes(end.targetMs)) return;
  const recovery = end.recoveryMs;
  return {...end, label: pauseReasons[end.reason as keyof typeof pauseReasons],
    recoveryMs: end.retries > 0 && recovery != null && Number.isSafeInteger(recovery) &&
      recovery >= voice.waitMs && recovery <= 30 * 60 * 1000 ? recovery : undefined};
}

function ReplyTiming({voice, processing}: {voice: VoiceTiming; processing: number}) {
  const {t} = useLabels();
  const end = measuredEndpoint(voice);
  const ms = (value: number) => Number.isFinite(value) && value >= 0 ? value + " " + t("ms") : "—";
  return <details className="sd-reply-timing">
    <summary>{t("waitTime")} {ms(voice.waitMs)} · {t("processingTime")} {ms(processing)}
      {end && end.retries > 0 && <> · {t("voiceRetries")} {end.retries}</>}</summary>
    <dl>
      <div><dt>{t("silence")}</dt><dd>{ms(voice.silenceMs)}</dd></div>
      {end && <div><dt>{t("pauseTarget")} · {t(end.label)}</dt><dd>{end.targetMs == null ? "—" : ms(end.targetMs)}</dd></div>}
      <div><dt>{t("recognition")}{voice.streamed && " · " + t("streamed")}</dt><dd>{ms(voice.recognitionMs)}</dd></div>
      <div><dt>{t("modelTime")}</dt><dd>{voice.llmMs == null ? t("unused") : ms(voice.llmMs)}</dd></div>
      <div><dt>{t("voiceStartup")}{voice.cached && " · " + t("cached")}</dt><dd>{ms(voice.synthesisMs)}</dd></div>
      {end?.recoveryMs != null && <div><dt>{t("voiceRecovery")}</dt><dd>{ms(end.recoveryMs)}</dd></div>}
    </dl>
    {end?.recoveryMs != null && <small>{t("voiceRecoveryHint")}</small>}
  </details>;
}

function Conversations({api, onUnauthorized}: Pick<Panel, "api"> & Pick<Props, "onUnauthorized">) {
  const {s, t, date} = useLabels();
  const [activity, setActivity] = useState<Activity>();
  const [transcript, setTranscript] = useState<Transcript>();
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const auth = useEffectEvent(() => ({api, onUnauthorized}));
  useEffect(() => {
    const control = new AbortController();
    const {signal} = control;
    const {api, onUnauthorized} = auth();
    setBusy(true); setError(""); setTranscript(undefined);
    void (async () => {
      try {
        if (!selection) {
          const list = await api.activity(signal, page);
          if (!signal.aborted) setActivity(list);
        } else {
          const detail = await api.transcript(signal, selection);
          if (signal.aborted) return;
          setTranscript(detail);
          // A call can finish while its history page is open.
          setActivity(list => list && {
            ...list, items: list.items.map(row => row.id === selection ? detail.conversation : row),
          });
        }
      } catch (reason) {
        if (signal.aborted) return;
        if (reason instanceof StudioError && (reason.status === 401 || reason.status === 403)) {
          if (reason.status === 401) onUnauthorized();
          setActivity(undefined); setError("noAccess");
        } else setError("loadError");
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    })();
    return () => control.abort();
  }, [page, selection, refresh]);
  function reload(delta = 0) {
    setSelection(""); setPage(current => current + delta);
    setActivity(undefined); setTranscript(undefined); setRefresh(count => count + 1);
  }
  const detail = transcript?.conversation.id === selection ? transcript : undefined;
  const selected = detail?.conversation ?? activity?.items.find(row => row.id === selection);
  const timing = responseTimes(detail);
  const messages = detail?.messages.filter(item => item.role === "agent" || item.role === "visitor")
    .map((item, index, lines) => ({...item, voiceTiming: detail.conversation.channel === "api" &&
      lines[index - 1]?.role === "visitor" && item.role === "agent" ? measuredVoice(item.voiceTiming) : undefined}));
  // Measure only replies for which the gateway actually sent audio. A greeting,
  // an unfinished turn and older calls have no sample. Stage times can overlap.
  const waits = messages?.flatMap(item => item.voiceTiming ? [item.voiceTiming.waitMs] : []) ?? [];
  const voice = selected && waits.length && waits.length <= selected.turns ? summarizeTimes(waits) : undefined;
  const stats: [DeploymentLabel, number | string | undefined, string?][] = selected && voice ? [
    ["status", t(issueLabel(selected.status))], ["turns", selected.turns],
    ["averageWait", voice.average, t("ms")], ["shortestWait", voice.fastest, t("ms")],
    ["longestWait", voice.slowest, t("ms")],
  ] : selected ? [
    ["status", t(issueLabel(selected.status))], ["turns", selected.turns],
    ["latency", timing?.average, t("ms")], ["fastest", timing?.fastest, t("ms")],
    ["slowest", timing?.slowest, t("ms")],
  ] : activity ? [
    ["total", activity.total], ["ongoing", activity.active], ["completed", activity.completed],
    ["meanTurns", activity.averageTurns], ["latency", activity.averageLatencyMs, t("ms")],
  ] : [];
  const summary = (row: Conversation) => <small>
    {row.channel === "api" ? "API" : t("widget")} · v{row.version} · {row.language.toUpperCase()} · {t("turns")} {row.turns}
  </small>;
  return <div className="as-body">
    <div className="as-row">
      <h3>{selected ? t("selectedConversation") + " · " + date(selected.startedAt) : t("recent")}</h3>
      <div className="as-actions">
        {selected && <button className="secondary-button small-button" onClick={() => reload()}>
          {t("allConversations")}
        </button>}
        <button className="secondary-button small-button" onClick={() => selected ? setRefresh(n => n + 1) : reload()}>
          {s("reload")}
        </button>
      </div>
    </div>
    {error && <div className="as-alert" role="alert">{s(error === "noAccess" ? "noAccess" : "loadError")}</div>}
    {busy && <p role="status">{s("loading")}</p>}
    {activity && <>
      <dl className="sd-stats" aria-live="polite" aria-atomic="true" aria-busy={busy}>
        {stats.map(([label, value, unit]) => <div key={label}>
          <dt>{t(label)}</dt><dd>{value ?? "—"}{unit && value != null && " " + unit}</dd>
        </div>)}
      </dl>
      {voice && selected && <div className="sd-voice-note">
        <strong>{t("measuredReplies")} {waits.length} / {selected.turns}</strong>
        {timing && <strong>{t("averageProcessing")} {timing.average} {t("ms")}</strong>}
        <small>{t("waitHint")}</small>
      </div>}
      <div className="sd-grid sd-records">
        <div>
          {!activity.items.length && <p className="as-hint">{t("noConversations")}</p>}
          <div className="as-list">
            {activity.items.map(row => <button key={row.id} aria-current={selection === row.id}
              onClick={() => { setTranscript(undefined); setSelection(row.id); setRefresh(n => n + 1); }}>
              <span className="sd-option"><strong>{date(row.startedAt)}</strong>{summary(row)}</span>
              <span className="as-badge">{t(issueLabel(row.status))}</span>
            </button>)}
          </div>
          {(activity.total > pageSize || page > 0) && <div className="as-row sd-page">
            <button disabled={!page} onClick={() => reload(-1)}>{t("previous")}</button>
            <span>{page + 1} / {Math.max(1, Math.ceil(activity.total / pageSize))}</span>
            <button disabled={(page + 1) * pageSize >= activity.total} onClick={() => reload(1)}>{t("next")}</button>
          </div>}
        </div>
        <section>
          <h3>{t("transcript")}</h3>
          <small>{t("historyHint")}</small>
          {detail && messages && <>
            <div className="sd-option">{summary(detail.conversation)}</div>
            {!messages.length && <p>{t("noMessages")}</p>}
            <ol className="sd-log">
              {messages.map((item, index) => <li key={index} data-role={item.role}>
                <small>
                  {t(item.role === "visitor" ? "visitor" : "agent")} · {date(item.at)}
                  {item.role === "agent" && !item.voiceTiming && item.latencyMs > 0 &&
                    " · " + (voice ? t("processingTime") + " " : "") + item.latencyMs + " " + t("ms")}
                </small>
                <p lang={detail.conversation.language}>{item.text}</p>
                {item.voiceTiming && <ReplyTiming voice={item.voiceTiming} processing={item.latencyMs} />}
              </li>)}
            </ol>
          </>}
        </section>
      </div>
    </>}
  </div>;
}

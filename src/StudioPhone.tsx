import { permits } from "./permissions";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { AppSettings } from "./types";
import { useI18n } from "./i18n";
import { StudioError, type StudioAgent, type StudioLanguage } from "./agentStudioApi";
import { studioMessages } from "./agentStudioMessages";
import { kindTitle } from "./studioFlowModel";
import { flowText } from "./studioFlowMessages";
import { chatText } from "./studioChatMessages";
import { studioChatApi, type ChatOptions, type ChatReply } from "./studioChatApi";
import { StudioVoice, VoiceConsent, type SpeechMetrics, type VoiceControls, type VoiceMetric } from "./StudioVoice";
import { EarlyModelNote, QuickReplyNote, StudioPhoneCheck } from "./StudioPhoneCheck";
import { earlyModelTiming, isPhoneRoute, studioPhoneApi, type CallDirection, type EarlyModelTiming,
  type PhoneCall, type PhoneEvent, type PhoneStart } from "./studioPhoneApi";
import { phoneText, type PhoneLabel } from "./studioPhoneMessages";
import { hasPhonePcm } from "./studioPhonePcm";
import { PhoneIcon, PhonePanel, duration } from "./StudioPhonePanel";
import "./studioChat.css";
import "./studioPhone.css";

type Props = {
  settings: AppSettings;
  agent: StudioAgent;
  onExit: () => void;
  onUnauthorized: () => void;
  onDirtyChange: (dirty: boolean) => void;
};

type Entry = {
  label: string; at: number; echo?: string; messages: string[];
  language?: StudioLanguage; citation?: ChatReply["citation"];
};
type Snapshot = { call: PhoneCall; received: number; submitted: number };
type Metrics = EarlyModelTiming & {
  reply?: Pick<ChatReply, "turn" | "elapsedMs" | "llmMs" | "source">;
  quickReply?: PhoneCall["quickReply"];
  textMs?: number;
  combined?: boolean;
  synthesis?: SpeechMetrics;
  interruptions: number; greeting?: number; pause?: number; asr?: number; elapsed?: number; speech?: number;
};

function CallMetrics({ values, voice }: { values: Metrics; voice: boolean }) {
  const { locale } = useI18n();
  const c = chatText(locale);
  const t = phoneText(locale);
  const { reply, interruptions, greeting, pause, asr, elapsed, speech, textMs, synthesis } = values;
  const server = synthesis?.server;
  if (!reply) return null;
  const ms = (title: string, value?: number) => value == null ? null :
    <div><dt>{title}</dt><dd>{value} {c("ms")}</dd></div>;
  return <section className="sp-metrics" aria-label={c("lastReply")}>
    <dl>
      <div><dt>{c("source")}</dt><dd>{c(reply.source)}</dd></div>
      {ms(c("elapsed"), reply.elapsedMs)}
      {ms(c("llmMs"), reply.llmMs > 0 || reply.source === "llm" ? reply.llmMs : undefined)}
      {ms(t("greetingMs"), greeting)}
      {ms(t("pauseMs"), pause)}
      {ms(t("asrMs"), asr)}
      {ms(t("sendMs"), elapsed)}
      {ms(t("speechMs"), speech)}
      {voice && <div><dt>{t("interruptCount")}</dt><dd>{interruptions}</dd></div>}
    </dl>
    <QuickReplyNote kind={values.quickReply} />
    <EarlyModelNote timing={values} />
    {voice && textMs != null && <details className="sp-timing">
      <summary>{t("speechTiming")}{values.combined && <span> · {t("combinedSpeech")}</span>}</summary>
      <dl>
        {ms(t("sendText"), textMs)}
        {ms(t("requestHeaders"), synthesis?.headersMs)}
        {ms(t("requestBlock"), synthesis?.firstBlockMs)}
        {ms(t("requestSound"), synthesis?.audibleMs)}
      </dl>
      {server && <>
        <small>{t("synthesisClock")}</small>
        <dl>
          {ms(t("synthesisStart"), server.start)}
          {ms(t("pocketHeaders"), server.headers)}
          {ms(t("pocketPcm"), server.pcm)}
          {ms(t("pocketVoiced"), server.voiced)}
          {ms(t("speechLead"), server.lead)}
          {server.parts != null && <div><dt>{t("parts")}</dt><dd>{server.parts}</dd></div>}
          {server.hits != null && <div><dt>{t("hits")}</dt><dd>{server.hits}</dd></div>}
        </dl>
      </>}
    </details>}
    {voice && <small>{t("timingHint")}</small>}
  </section>;
}

// One output device per answered voice call. Opening it on the user gesture
// overlaps device startup with the request, without a source or microphone.
function createPhoneOutput() {
  let context: AudioContext | undefined;
  function close() {
    const previous = context;
    context = undefined;
    if (!previous) return;
    previous.removeEventListener?.("statechange", interrupted);
    if (previous.state !== "closed") void previous.close?.().catch(() => {});
  }
  function interrupted() {
    if (context?.state !== "running") close();
  }
  function prime() {
    if (context || typeof AudioContext === "undefined" || typeof WebSocket === "undefined") return;
    try {
      const opened = context = new AudioContext({ latencyHint: "interactive" });
      const ready = () => {
        if (opened !== context) return;
        if (opened.state !== "running") return close();
        opened.addEventListener?.("statechange", interrupted);
      };
      if (opened.state === "running") ready();
      else void opened.resume().then(ready, () => { if (opened === context) close(); });
    } catch { close(); }
  }
  function running() {
    // A blocked or interrupted warm-up must not delay normal playback.
    if (context?.state !== "running") close();
    return context;
  }
  return { prime, running, close };
}

function Transcript({ entries }: { entries: Entry[] }) {
  const { locale } = useI18n();
  const c = chatText(locale);
  const t = phoneText(locale);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [entries]);
  return <div className="sc-log sp-log" role="log" aria-label={t("events")} aria-live="polite"
    aria-relevant="additions" tabIndex={0} ref={log}>
    {entries.map(({ label, messages, language, echo, at, citation }, i) => <div className="sp-entry" key={i}>
      <div className="sp-event"><span>{duration(at)}</span>{label}</div>
      {echo && <div className="sc-line" data-speaker="you"><small>{t("customer")}</small><p dir="auto">{echo}</p></div>}
      {messages.map((message, j) => <div className="sc-line" data-speaker="agent" key={j}>
        <small>{c("agent")}</small>
        <p lang={j === 0 && citation ? citation.language : language} dir="auto">{message}</p>
        {j === 0 && citation && <small>{c("source")} · {citation.title} · {c("kbRevision")} {citation.revision}</small>}
      </div>)}
    </div>)}
  </div>;
}

export default function StudioPhone(props: Props) {
  const [attempt, setAttempt] = useState(0);
  const { settings, agent } = props;
  const scope = JSON.stringify([settings.baseUrl, settings.companyId, settings.userId, agent.companyId, agent.id,
    agent.revision, attempt]);
  return <PhoneSession key={scope} {...props} restart={() => setAttempt(n => n + 1)} />;
}

function PhoneSession({ settings, agent, onExit, onDirtyChange, onUnauthorized, restart }: Props & { restart: () => void }) {
  const { locale } = useI18n();
  const t = phoneText(locale);
  const c = chatText(locale);
  const s = studioMessages(locale);
  const wf = flowText(locale);
  const chat = studioChatApi(settings, agent);
  const phone = studioPhoneApi(settings, agent);

  const [options, setOptions] = useState<ChatOptions>();
  const [language, setLanguage] = useState(agent.draft.defaultLanguage);
  const [direction, setDirection] = useState<CallDirection>("inbound");
  const [voice, setVoice] = useState(false);
  const [mode, setMode] = useState<NonNullable<PhoneStart["mode"]>>("workflow");
  const conversation = mode === "conversation";
  const hybrid = mode === "hybrid";
  const [prepare, setPrepare] = useState(false);
  const [useLlm, setUseLlm] = useState(false);
  const [consent, setConsent] = useState(false);
  const [earlyRoute, setEarlyRoute] = useState<string>();
  const [checking, setChecking] = useState(false);
  const [output] = useState(createPhoneOutput);
  const [metrics, setMetrics] = useState<Metrics>({ interruptions: 0 });
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [stopped, setStopped] = useState<"stopped" | "timeout">();
  const [pending, setPending] = useState<PhoneEvent["kind"] | "start">();

  const request = useRef<AbortController | null>(null);
  const release = useRef<(() => void) | null>(null);
  const voiceControls = useRef<VoiceControls>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const call = snapshot?.call;
  const live = !!call && !stopped && call.state !== "ended";
  const active = live && call.state === "connected";
  const busy = pending !== undefined || checking;
  const external = (hybrid || (conversation && useLlm)) && !!options?.external;
  const validAgent = !!options && options.agentRevision === agent.revision && !agent.archived;
  const voiceAllowed = permits(settings, "studioVoice", "write");
  const pocket = options?.voiceEngine === "pocket";
  const withVoice = voiceAllowed && voice && !!options?.voiceReady && (!hybrid || pocket);
  const guidedSpeech = !conversation && withVoice && pocket;
  const phoneRouter = options?.provider === "openrouter" && isPhoneRoute(options.consentRoute) &&
    options.consentRoute === "openrouter/" + options.model;
  const streamSpeech = withVoice && external && consent && pocket && phoneRouter;
  const canConverse = permits(settings, "studioChat", "write");
  const canPhone = validAgent && permits(settings, "agentStudio") && permits(settings, "studioPhone", "write");
  const canHybrid = canPhone && canConverse && options.workflowValid && options.workflowRevision > 0 &&
    options.llmReady && options.external && phoneRouter;
  const canStart = hybrid ? canHybrid && consent : canPhone &&
    (conversation ? canConverse && (useLlm ? !!options.llmReady && (!external || consent) : !!options.knowledgeReady)
      : !!options.workflowValid);
  const offerPrepare = canStart && guidedSpeech;
  const prepareWorkflow = offerPrepare && prepare;
  const offerEarly = canStart && streamSpeech;
  const earlyModel = offerEarly && earlyRoute === options?.consentRoute;
  const safety = t(conversation || hybrid ? "conversationSafety" : "safety");
  function resetConsent() {
    setConsent(false); setVoice(false); setPrepare(false); setEarlyRoute(undefined); setError("");
  }
  function metric(event: VoiceMetric) {
    setMetrics(old => {
      if (event.kind === "interrupt") return { ...old, interruptions: old.interruptions + 1 };
      if (event.kind === "asr") return { ...old, asr: event.ms, pause: event.pause };
      if (old.reply?.turn !== event.turn) return old;
      if (event.kind === "synthesis") return { ...old, synthesis: event.timing };
      return event.turn === 0 ? { ...old, greeting: event.elapsed }
        : { ...old, elapsed: event.elapsed, speech: event.speech };
    });
  }
  const answer = call?.reply;
  const [audioFailed, setAudioFailed] = useState(false);
  function hasClosingLine(result: PhoneCall) {
    return voice && !stopped && result.state === "ended" &&
      (result.reason === "completed" || result.reason === "declined" || result.reason === "cancelled") &&
      (result.reply?.status === "completed" || result.reply?.status === "cancelled") && !!result.reply.messages.length;
  }
  const closing = !!call && hasClosingLine(call);
  const step = active ? answer?.steps.at(-1) : undefined;
  const final = stopped ?? (call?.state === "ended" ?
    (call.reason === "hangup" || !call.reason ? "ended" : call.reason) : undefined);

  function stopVoice() { voiceControls.current?.stop(); }
  function stop(reason: "stopped" | "timeout" = "stopped") {
    stopVoice();
    output.close();
    request.current?.abort();
    request.current = null;
    setPending(undefined);
    release.current?.();
    release.current = null;
    setMessage("");
    if (call) setStopped(reason);
  }

  function fail(reason: unknown) {
    if (reason instanceof StudioError && reason.status === 401) {
      onUnauthorized();
      return;
    }
    const code = reason instanceof StudioError ? reason.code : "";
    const handled = ["archived", "configuration_changed", "invalid_workflow", "no_workflow", "expired",
      "busy", "stale_session", "mock_unknown", "invalid_mapping", "limit"] as const;
    const label = handled.find(key => key === code);
    const invalid = code === "invalid_signal" || code === "invalid_chat";
    const response = code === "llm_unavailable" || code === "external_consent_required" ? c(code)
      : code === "voice_unavailable" ? t("voiceUnavailable")
      : reason instanceof StudioError && reason.status === 403 ? c("noAccess")
      : reason instanceof StudioError && reason.status === 429 ? c("limit")
      : invalid ? t("invalid") : label ? c(label) : c("failed");
    setError(response);
    // A lost response could have advanced the call. Never assume a retry is safe.
    if (call && !(invalid || code === "busy" || code === "invalid_mapping" || code === "mock_unknown")) {
      stop(code === "expired" ? "timeout" : "stopped");
    }
  }

  const load = useEffectEvent(async (signal: AbortSignal) => {
    try {
      const config = await chat.options(signal, true);
      if (!signal.aborted) setOptions(config);
    } catch (reason) {
      if (!signal.aborted) fail(reason);
    }
  });
  const leave = useEffectEvent(() => {
    if (live || pending === "start") stop();
    else {
      stopVoice();
      output.close();
      if (closing) setAudioFailed(true);
      release.current?.();
      release.current = null;
    }
  });
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    const onHide = () => leave();
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      controller.abort();
      request.current?.abort();
      output.close();
      release.current?.();
    };
  }, [output]);
  useEffect(() => {
    if (!withVoice || audioFailed) output.close();
  }, [output, withVoice, audioFailed]);
  useEffect(() => {
    onDirtyChange(live || busy);
    return () => onDirtyChange(false);
  }, [live, busy, onDirtyChange]);

  function entry(result: PhoneCall, event?: PhoneEvent): Entry {
    const reply = result.reply;
    let label: string = t("ringing");
    let echo: string | undefined;
    if (event?.kind === "speech") {
      label = t("speech");
      echo = reply?.visitorEcho || c("sent");
    } else if (event?.kind === "dtmf") {
      // Keep all digits out of the transcript and the event history.
      label = t("sentKeys");
      if (answer?.actions.includes("accepted")) echo = c(event.value === "1" ? "accepted" : "declined");
    } else if (event?.kind === "action") label = c(event.value);
    else if (event?.kind === "unavailable") label = c("unavailable");
    else if (event) label = t(event.kind === "answer" ? "connected" : event.kind);
    if (result.state === "transferring") label = t("transferring");
    if (result.state === "ended" && result.reason) {
      const outcome: PhoneLabel = result.reason === "hangup" ? "ended" : result.reason;
      if (event?.kind === "hangup" || result.reason === "timeout") label = t(outcome);
    }
    return {
      label, at: result.ringMs + result.talkMs, echo,
      messages: reply?.messages ?? [], language: reply?.language, citation: reply?.citation,
    };
  }

  async function send(event?: PhoneEvent, handsFree = false, recognition?: { signal: AbortSignal; final: Promise<void> }) {
    if (!options || request.current || stopped || checking) return;
    if (event ? !live : !canStart || call) return;
    // Avoid starting server synthesis for a muted call or a browser using WAV playback.
    if (event?.kind === "speech" && streamSpeech && !document.hidden && voiceControls.current?.autoPcm)
      event = { ...event, streamSpeech: true };
    // The read-aloud controls mount only once the call is answered.
    if (event && guidedSpeech && !document.hidden &&
      (event.kind === "answer" ? typeof AudioContext !== "undefined" && typeof WebSocket !== "undefined"
        : (event.kind === "speech" || event.kind === "dtmf" || event.kind === "action") && voiceControls.current?.autoPcm))
      event = { ...event, preSpeak: true };
    if (!handsFree) stopVoice();
    const submitted = performance.now();
    if (withVoice && (event?.kind === "answer" || event?.kind === "unavailable")) output.prime();
    if (event?.kind === "hangup") output.close();
    const controller = new AbortController();
    request.current = controller;
    const cancel = () => controller.abort();
    recognition?.signal.addEventListener("abort", cancel, { once: true });
    setPending(event?.kind ?? "start");
    setError("");
    try {
      const response = event && call
        ? phone.event(controller.signal, call, event)
        : phone.start(controller.signal, {
          direction, language, agentRevision: options.agentRevision, voiceConsent: withVoice,
          ...(prepareWorkflow ? { prepareWorkflow: true as const } : {}),
          ...(hybrid ? { mode: "hybrid" as const, workflowRevision: options.workflowRevision,
            useLlm: true as const, externalConsent: true as const, consentRoute: options.consentRoute!,
            ...(earlyModel ? { earlyModel: true as const } : {}) } :
            conversation ? { mode: "conversation" as const, workflowRevision: 0 as const, useLlm,
            externalConsent: external && consent,
            ...(earlyModel ? { earlyModel: true as const } : {}),
            ...(useLlm && external && consent && options.consentRoute ? { consentRoute: options.consentRoute } : {}) } :
            { workflowRevision: options.workflowRevision }),
        });
      // Buffer an early HTTP result until local ASR timing is captured. An
      // error on either transport must close the other without resubmission.
      const [result] = await Promise.all([response, recognition?.final]);
      const received = performance.now();
      recognition?.signal.removeEventListener("abort", cancel);
      if (!event) {
        const close = () => { void phone.close(result.sessionId).catch(() => {}); };
        if (controller.signal.aborted) { close(); return; }
        release.current = close;
      }
      if (controller.signal.aborted) return;
      if (result.state === "ended" || result.state === "transferring") stopVoice();
      if (result.state !== "connected" && !hasClosingLine(result)) output.close();
      if (result.state === "ended" && !hasClosingLine(result)) {
        release.current?.();
        release.current = null;
      }
      const item = entry(result, event);
      if (result.reply) {
        // A later hangup or transfer can carry no reply. Keep the last spoken language for the summary.
        setLanguage(result.reply.language);
        const { turn, elapsedMs, llmMs, source } = result.reply;
        setMetrics(previous => ({ ...previous, reply: { turn, elapsedMs, llmMs, source },
          textMs: !conversation && withVoice && result.reply?.messages.length ? Math.round(received - submitted) : undefined,
          combined: !!result.reply && hasPhonePcm(result.reply),
          synthesis: undefined,
          quickReply: source === "local" ? result.quickReply : undefined,
          // Direct ASR delivery is independent of permission to send an early draft.
          ...earlyModelTiming(earlyModel ? result : { serverFinal: result.serverFinal },
            earlyModel || (guidedSpeech && !!recognition)),
          elapsed: undefined, speech: undefined, asr: handsFree ? previous.asr : undefined,
          pause: handsFree ? previous.pause : undefined }));
      }
      setEntries(current => [...current, item]);
      setMessage("");
      setSnapshot({ call: result, submitted, received });
      if (result.state === "connected" && event?.kind === "speech" && !handsFree) {
        input.current?.focus({ preventScroll: true });
      }
    } catch (reason) {
      recognition?.signal.removeEventListener("abort", cancel);
      if (!controller.signal.aborted) {
        if (recognition) controller.abort();
        stopVoice();
        output.close();
        fail(reason);
      }
    } finally {
      if (request.current === controller) {
        if (recognition && controller.signal.aborted) stop();
        request.current = null;
        setPending(undefined);
      }
    }
  }

  function hangup(expired = false) {
    stopVoice();
    if (request.current) stop(expired ? "timeout" : "stopped");
    else void send({ kind: "hangup" });
  }

  const expire = useEffectEvent(() => hangup(true));
  useEffect(() => {
    if (!live || !snapshot) return;
    const remaining = snapshot.received + snapshot.call.remainingMs - performance.now();
    const timer = window.setTimeout(() => expire(), Math.max(0, remaining));
    return () => window.clearTimeout(timer);
  }, [snapshot, live]);

  const alert = error && <div className="as-alert" role="alert">
    {error}
    {!call && <button type="button" onClick={restart}>{s("retry")}</button>}
  </div>;

  return <div className="studio-chat studio-phone">
    <header className="as-row sc-head">
      <div className="as-identity">
        <button type="button" title={wf("back")} aria-label={wf("back")} onClick={onExit}><PhoneIcon name="back" /></button>
        <div className="as-truncate"><h2>{agent.draft.name}</h2><small>{t("title")} · {wf("simulation")}</small></div>
      </div>
      {options && <span className="as-badge">{conversation ? c("conversation") :
        <>{hybrid ? t("hybrid") : wf("workflow")} · v{options.workflowRevision}</>}</span>}
    </header>
    {!options ? alert || <p role="status">{s("loading")}</p> : !call ? <section className="sc-card sp-setup">
      <div className="sp-cover">
        <span className="sp-handset"><PhoneIcon name="phone" /></span>
        <h2>{t("title")}</h2>
        <p>{t(direction === "inbound" ? "inboundHint" : "outboundHint")}</p>
      </div>
      <div className="sc-setup">
        <h3>{t("setup")}</h3>
        <div className="as-segment" role="group" aria-label={t("direction")}>
          {(["inbound", "outbound"] as const).map(key =>
            <button key={key} disabled={busy} aria-pressed={direction === key}
              onClick={() => { setDirection(key); resetConsent(); }}>
              <PhoneIcon name={key} />{t(key)}
            </button>)}
        </div>
        <div className="as-pair">
          <label>{c("mode")}
            <select value={mode} disabled={busy}
              onChange={e => { setMode(e.target.value as typeof mode); setUseLlm(false); resetConsent(); }}>
              <option value="workflow">{wf("workflow")}</option>
              <option value="hybrid" disabled={!canHybrid}>{t("hybrid")}</option>
              <option value="conversation" disabled={!canConverse}>{c("conversation")}</option>
            </select>
          </label>
          <label>{t("language")}
            <select value={language} disabled={busy}
              onChange={e => { setLanguage(e.target.value as StudioLanguage); resetConsent(); }}>
              {agent.draft.supportedLanguages.map(code => <option value={code} key={code}>{s(code)}</option>)}
            </select>
          </label>
        </div>
        {(hybrid || conversation) && canConverse && validAgent && <div className="sc-model">
          {conversation && <label className="as-check">
            <input type="checkbox" disabled={busy || !options.llmReady} checked={useLlm}
              onChange={e => { setUseLlm(e.target.checked); setConsent(false); setEarlyRoute(undefined); setError(""); }} />
            {c("useLlm")}
          </label>}
          {options.llmReady && <small>{[options.external && c("external"), options.provider, options.model].filter(Boolean).join(" · ")}</small>}
          {!options.llmReady && <small>{options.reason === "openrouter_key_missing" ? t("routerKey") :
            c(options.reason === "local_only" || options.reason === "unconfigured" ||
            options.reason === "model_denied" ? options.reason : "llm_unavailable")}</small>}
          <small>{hybrid ? t("hybridHint") : c(useLlm ? "free" : options.knowledgeReady ? "knowledgeChat" : "needsModel")}</small>
          {external && <label className="as-check sc-consent">
            <input type="checkbox" checked={consent} disabled={busy}
              onChange={e => { setConsent(e.target.checked); setEarlyRoute(undefined); setPrepare(false); }} />
            {c("consent")}
          </label>}
        </div>}
        {!validAgent || (!conversation && !options.workflowValid) ? <p className="as-notice">
          {c(agent.archived ? "archived" : options.agentRevision !== agent.revision ? "configuration_changed"
            : options.workflowRevision ? "invalid_workflow" : "no_workflow")}
        </p> : voiceAllowed && (hybrid && !pocket ? <small>{t("pocketOnly")}</small> :
          <VoiceConsent options={options} enabled={voice} disabled={busy}
            change={next => { setVoice(next); setEarlyRoute(undefined); setPrepare(false); }} />)}
        {offerPrepare && <div className="sc-model">
          <label className="as-check">
            <input type="checkbox" checked={prepareWorkflow} disabled={busy} aria-describedby="sp-prepare-disclosure"
              onChange={e => setPrepare(e.target.checked)} />
            {t("prepareWorkflow")}
          </label>
          <small id="sp-prepare-disclosure">{t("prepareHint")}</small>
        </div>}
        {offerEarly && <div className="sc-model">
          <label className="as-check">
            <input type="checkbox" checked={earlyModel} disabled={busy} aria-describedby="sp-early-disclosure"
              onChange={e => setEarlyRoute(e.target.checked ? options.consentRoute ?? undefined : undefined)} />
            {t("earlyModel")}
          </label>
          <small id="sp-early-disclosure">{t("earlyModelHint")}</small>
        </div>}
        <small>{safety}</small>
        {voiceAllowed && (conversation ? canConverse : options.voiceEngine === "pocket" && options.workflowValid) &&
          <StudioPhoneCheck settings={settings} agent={agent} language={language}
          workflowRevision={conversation ? undefined : options.workflowRevision}
          enabled={canStart && withVoice && (!conversation || useLlm) && pending === undefined}
          hybrid={hybrid} prepareWorkflow={prepareWorkflow}
          serverCheck={direction === "inbound" && options.serverCheck === true}
          externalConsent={external && consent} consentRoute={conversation || hybrid ? options.consentRoute ?? undefined : undefined}
          streamSpeech={streamSpeech} earlyModel={earlyModel}
          onBusy={setChecking} onUnauthorized={onUnauthorized} />}
        {alert}
        <button type="button" className="as-primary" disabled={busy || !canStart} onClick={() => void send()}>
          <PhoneIcon name="phone" />{pending ? c("wait") : t("start")}
        </button>
      </div>
    </section> : <div className="sp-grid">
      {live && snapshot && <PhonePanel call={call} received={snapshot.received} busy={busy} send={send} conversation={conversation}
        ending={pending === "hangup"} stopVoice={stopVoice} hangup={() => hangup()} />}
      {final && <aside className="sc-card sp-result">
        <div className="sp-display" data-state="ended">
          <span className="sp-direction"><PhoneIcon name={call.direction} />{t(call.direction)}</span>
          <strong role="status">{t(final)}</strong>
        </div>
        <div className="sc-info">
          <h3>{t("outcome")}</h3>
          <dl>
            <dt>{t("ringTime")}</dt><dd>{duration(call.ringMs)}</dd>
            <dt>{t("talkTime")}</dt><dd>{duration(call.talkMs)}</dd>
            <dt>{t("turns")}</dt><dd>{call.turns}</dd>
            <dt>{t("language")}</dt><dd>{s(language)}</dd>
          </dl>
          <button type="button" className="as-primary" onClick={restart}>{t("again")}</button>
        </div>
      </aside>}
      <section className="sc-card sp-thread">
        <div className="sc-banner as-row">
          <div>
            {step ? <><small>{c("active")}</small><strong>{step.label || kindTitle(step.kind, locale)}</strong></>
              : <strong>{t("events")}</strong>}
          </div>
          <small>{t("mode")} · {t("line")}</small>
        </div>
        <Transcript entries={entries} />
        {(conversation || hybrid || withVoice) && <CallMetrics values={metrics} voice={withVoice} />}
        {call.state === "ringing" && live && <p className="as-hint sp-empty">{t("empty")}</p>}
        {(active || closing) && answer && snapshot ? <div className="sc-compose">
          {alert}
          {closing && audioFailed && <small>{t("audioFailed")}</small>}
          {withVoice && !audioFailed &&
            <StudioVoice ref={voiceControls} api={chat} answer={answer} busy={busy} submitted={snapshot.submitted}
              onMetric={metric} phoneOutput={output} phonePause={agent.draft.voiceSettings?.pauseMode} measureSpeech={!conversation}
              onServerFinal={active && !busy && (earlyModel || guidedSpeech) ? (listenId, signal, final) =>
                void send({ kind: "speech", listenId, streamSpeech: true }, true, { signal, final }) : undefined}
              hasText={!!message} seconds={closing ? 60 : agent.draft.maxDurationSeconds}
              onFailure={reason => {
                if (closing) setAudioFailed(true);
                else fail(reason);
              }}
              onTranscript={(text, automatic) => {
                if (!active) return;
                if (automatic) void send({ kind: "speech", value: text }, true);
                else { setMessage(text); input.current?.focus({ preventScroll: true }); }
              }} />}
          {active && <><form autoComplete="off" onSubmit={e => {
            e.preventDefault();
            if (message.trim()) void send({ kind: "speech", value: message.trim() });
          }}>
            <textarea ref={input} aria-label={t("speak")} placeholder={t("speak")} value={message} readOnly={busy}
              rows={2} maxLength={2048} spellCheck={false} autoComplete="off"
              onChange={e => { stopVoice(); setMessage(e.target.value); }}
              onKeyDown={e => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (!e.repeat && message.trim()) void send({ kind: "speech", value: message.trim() });
                }
              }} />
            <button className="as-primary" type="submit" disabled={!message.trim() || busy}>{c("send")}</button>
          </form>
          <small>{busy ? c("wait") : safety}</small></>}
        </div> : alert}
      </section>
    </div>}
  </div>;
}

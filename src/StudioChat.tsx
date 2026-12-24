import { permits } from "./permissions";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { AppSettings } from "./types";
import { useI18n } from "./i18n";
import { StudioError, type StudioAgent, type StudioLanguage } from "./agentStudioApi";
import { studioMessages } from "./agentStudioMessages";
import { flowText } from "./studioFlowMessages";
import { kindTitle, portTitle } from "./studioFlowModel";
import { studioChatApi, type ChatOptions, type ChatReply, type ChatStart, type ChatStep } from "./studioChatApi";
import { chatText, intentTitle, type ChatLabel } from "./studioChatMessages";
import { VoiceConsent, StudioVoice, type VoiceControls } from "./StudioVoice";
import { useSessionPhrases } from "./studioPreload";
import { StudioIncomingTest } from "./StudioIncomingTest";
import "./studioChat.css";

type Props = {
  settings: AppSettings;
  agent: StudioAgent;
  onExit: () => void;
  onUnauthorized: () => void;
};
type Mode = ChatStart["mode"];
type Line = { speaker: "agent" | "you"; text: string; language?: StudioLanguage; fallback?: boolean; citation?: ChatReply["citation"] };
const actions = ["accepted", "declined", "mockTool", "success", "error", "transferred", "unavailable"] as const;
type Action = typeof actions[number];
const isAction = (value: string): value is Action => actions.some(action => action === value);
const errors = [
  "no_workflow", "invalid_workflow", "llm_unavailable", "expired", "stale_session", "configuration_changed",
  "limit", "archived", "busy", "external_consent_required",
  "invalid_mapping", "mock_unknown",
] as const;

function failure(reason: unknown): ChatLabel {
  if (!(reason instanceof StudioError)) return "failed";
  if (reason.status === 401 || reason.status === 403) return "noAccess";
  return errors.find(code => code === reason.code) ?? (reason.status === 429 ? "busy" : "failed");
}

function unavailable(options: ChatOptions): ChatLabel {
  switch (options.reason) {
    case "model_denied": case "unconfigured": case "local_only": return options.reason;
    default: return "llm_unavailable";
  }
}

function StepTitle({ step, locale }: { step: ChatStep; locale: StudioLanguage }) {
  const node = { id: step.nodeId, kind: step.kind, label: step.label, config: {} };
  return <>
    <span>{step.label || kindTitle(step.kind, locale)}</span>
    {step.port && <small>{portTitle(step.port, locale, node)}</small>}
  </>;
}

function Diagnostics({ answer }: { answer: ChatReply }) {
  const { locale, formatNumber } = useI18n();
  const t = chatText(locale);
  const wf = flowText(locale);
  const values = Object.entries(answer.variables);
  const latest = answer.steps.length - 1;
  const timeline = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (timeline.current) timeline.current.scrollTop = timeline.current.scrollHeight;
  }, [answer]);

  return <>
    <section className="sc-info">
      <h3>{t("lastReply")} <small>{t("turn")} {answer.turn}</small></h3>
      <dl>
        <dt>{t("source")}</dt><dd>{t(answer.source)}</dd>
        <dt>{t("intent")}</dt><dd>{intentTitle(answer.intent, locale)}</dd>
        <dt>{t("elapsed")}</dt><dd>{formatNumber(answer.elapsedMs)} {t("ms")}</dd>
        {(answer.llmMs > 0 || answer.source === "llm") &&
          <><dt>{t("llmMs")}</dt><dd>{formatNumber(answer.llmMs)} {t("ms")}</dd></>}
        {answer.inputTokens != null && <><dt>{t("inputTokens")}</dt><dd>{formatNumber(answer.inputTokens)}</dd></>}
        {answer.outputTokens != null && <><dt>{t("outputTokens")}</dt><dd>{formatNumber(answer.outputTokens)}</dd></>}
        {answer.costUsd != null && <><dt>{t("cost")}</dt><dd>
          {formatNumber(answer.costUsd, { style: "currency", currency: "USD", maximumFractionDigits: 8 })}
        </dd></>}
      </dl>
    </section>
    {(latest >= 0 || values.length > 0) && <section className="sc-info">
      <h3>{wf("variables")}</h3>
      {values.length ? <dl className="sc-values">
        {values.map(([name, value]) => <div key={name}><dt>{name}</dt><dd dir="auto">{value}</dd></div>)}
      </dl> : <p className="as-hint">{t("empty")}</p>}
    </section>}
    {latest >= 0 && <section className="sc-info">
      <h3>{t("path")} <small>{answer.steps.length}</small></h3>
      <ol className="sc-trail" ref={timeline} tabIndex={0} aria-label={t("path")}>
        {answer.steps.map((step, index) => <li key={index} aria-current={index === latest ? "step" : undefined}>
          <span>{index + 1}</span><div><StepTitle step={step} locale={locale} /></div>
        </li>)}
      </ol>
    </section>}
  </>;
}

function SourceNote({ citation: c }: { citation: NonNullable<ChatReply["citation"]> }) {
  const t = chatText(useI18n().locale);
  const href = c.sourceUrl && /^https:\/\//i.test(c.sourceUrl) ? c.sourceUrl : undefined;
  return <small className="sc-citation">
    {t("source")} · {href ? <a href={href} target="_blank" rel="noreferrer noopener">{c.title}</a> : c.title}
    {" · "}{t("kbRevision")} {c.revision} · {t("kbChunk")} {c.chunk} · {c.language.toUpperCase()}
  </small>;
}

function Transcript({ lines, busy }: { lines: Line[]; busy: boolean }) {
  const t = chatText(useI18n().locale);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [lines]);
  return <div ref={log} className="sc-log" role="log" aria-label={t("transcript")} aria-live="polite"
    aria-relevant="additions" tabIndex={0}>
    {lines.map((line, i) => <div key={i} className="sc-line" data-speaker={line.speaker}>
      <small>{t(line.speaker)}</small>
      <p lang={line.language} dir="auto">{line.text}</p>
      {line.citation && <SourceNote citation={line.citation} />}
      {line.fallback && <small className="sc-fallback">{t("fallbackHint")}</small>}
    </div>)}
    {busy && <small role="status">{t("wait")}</small>}
  </div>;
}

// A new scope discards every previous message, draft, diagnostic value and consent.
export function StudioChat(props: Props) {
  const [attempt, setAttempt] = useState(0);
  const { settings, agent } = props;
  const key = JSON.stringify([settings.baseUrl, settings.companyId, settings.userId, agent.companyId, agent.id, agent.revision, attempt]);
  return <ChatSession {...props} key={key} restart={() => setAttempt(value => value + 1)} />;
}

function ChatSession({ settings, agent, onExit, onUnauthorized, restart }: Props & { restart: () => void }) {
  const { locale } = useI18n();
  const t = chatText(locale);
  const wf = flowText(locale);
  const s = studioMessages(locale);
  const api = studioChatApi(settings, agent);
  const [options, setOptions] = useState<ChatOptions>();
  const [language, setLanguage] = useState(agent.draft.defaultLanguage);
  const [mode, setMode] = useState<Mode>("workflow");
  const [model, setModel] = useState(false);
  const [voice, setVoice] = useState(false);
  const voiceControls = useRef<VoiceControls>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ChatLabel | null>(null);
  const [answer, setAnswer] = useState<ChatReply>();
  const [lines, setLines] = useState<Line[]>([]);
  const [text, setText] = useState("");
  const pending = useRef<AbortController | null>(null);
  const close = useRef<(() => void) | null>(null);
  const composer = useRef<HTMLTextAreaElement>(null);

  function fail(reason: unknown) {
    if (reason instanceof StudioError && reason.status === 401) onUnauthorized();
    setError(failure(reason));
  }

  const load = useEffectEvent(async (signal: AbortSignal) => {
    try {
      const next = await api.options(signal);
      if (signal.aborted) return;
      setOptions(next);
      setModel(next.llmReady && !next.external);
      if (!next.workflowValid && (next.llmReady || next.knowledgeReady)) setMode("conversation");
    } catch (reason) {
      if (!signal.aborted) fail(reason);
    }
  });

  useEffect(() => {
    const optionsRequest = new AbortController();
    void load(optionsRequest.signal);
    return () => {
      optionsRequest.abort();
      pending.current?.abort();
      close.current?.();
    };
  }, []);

  const blocked = !!error && !["failed", "busy", "invalid_mapping", "mock_unknown"].includes(error);
  const preload = useSessionPhrases(api, agent, settings, options, voice && !blocked, mode, language);
  const [submitted, setSubmitted] = useState<number>();
  const external = !!options?.external && model;
  const canStart = permits(settings, "studioChat", "write") && options && !agent.archived && !busy && !blocked && (!external || consent) &&
    (mode === "workflow" ? options.workflowValid : (options.llmReady && model) || !!options.knowledgeReady);
  const choices = answer?.actions.filter(isAction) ?? [];
  const active = answer?.status === "waiting" ? answer.steps.at(-1) : undefined;
  const label = options && [options.provider, options.model].filter(Boolean).join(" · ");

  async function submit(action?: Action, transcript?: string) {
    const message = (transcript ?? text).trim();
    if (!options || pending.current || blocked) return;
    if (answer) {
      if (answer.status !== "waiting" || (action ? !choices.includes(action) : !message)) return;
    } else if (!canStart || action) return;
    const submittedAt = performance.now();
    if (!answer) preload.bank.current?.prime();
    if (!transcript) voiceControls.current?.stop();
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    setError(null);
    try {
      const result = answer
        ? await api.turn(request.signal, {
          sessionId: answer.sessionId, turn: answer.turn, ...(action ? { action } : { text: message }),
        })
        : await api.start(request.signal, {
          agentRevision: options.agentRevision, workflowRevision: options.workflowRevision,
          language, mode, useLlm: model, externalConsent: external && consent,
          ...(voice && options.voiceReady ? {voiceConsent: true} : {}),
        });
      if (!answer) {
        const release = () => { void api.close(new AbortController().signal, result.sessionId).catch(() => {}); };
        if (request.signal.aborted) { release(); return; }
        close.current = release;
      }
      if (request.signal.aborted) return;
      if (answer && result.sessionId !== answer.sessionId) { setError("stale_session"); return; }
      preload.bank.current?.bind(result, agent.draft.maxDurationSeconds, submittedAt);
      setSubmitted(submittedAt);
      const additions: Line[] = [];
      // Do not mirror unfiltered user input into the transcript or diagnostic state.
      if (answer) additions.push({ speaker: "you", text: action ? t(action) : result.visitorEcho || t("sent") });
      result.messages.forEach((message, index) => additions.push({
        speaker: "agent", text: message, language: index === 0 && result.citation ? result.citation.language : result.language,
        citation: index === 0 ? result.citation : undefined,
        fallback: index === result.messages.length - 1 && result.source === "fallback",
      }));
      setLines(current => [...current, ...additions]);
      setAnswer(result);
      setText("");
      if (answer && result.status === "waiting") composer.current?.focus({ preventScroll: true });
    } catch (reason) {
      if (!request.signal.aborted) {
        voiceControls.current?.stop();
        if (transcript) setText(transcript);
        fail(reason);
      }
    } finally {
      if (pending.current === request) pending.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  }

  const alert = error && <div className="as-alert" role="alert">
    {error === "failed" && !options ? s("loadError") : t(error)}
    {!answer && (!options || blocked) && error !== "noAccess" && <button type="button" onClick={restart}>{s("retry")}</button>}
  </div>;

  return <div className="studio-chat">
    <header className="as-row sc-head">
      <div className="as-identity">
        <button type="button" title={wf("back")} aria-label={wf("back")} onClick={onExit}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
            <path d="M20 12H4m7-7-7 7 7 7" />
          </svg>
        </button>
        <div className="as-truncate"><h2>{agent.draft.name}</h2><small>{t("chat")} · {wf("simulation")}</small></div>
      </div>
      {answer && <button type="button" onClick={restart}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
          <path d="M3 4v6h6M3 10a9 9 0 1 1 2 8" />
        </svg>{t("restart")}
      </button>}
    </header>
    {!options ? alert || <p role="status">{s("loading")}</p> : <div className="sc-grid">
      {!answer ? <section className="sc-card sc-setup">
        <h2>{t("setup")}</h2>
        <div className="as-pair">
          <label>{t("mode")}
            <select disabled={busy} value={mode} onChange={e => setMode(e.target.value as Mode)}>
              <option disabled={!options.workflowValid} value="workflow">{wf("workflow")}</option>
              <option disabled={!options.llmReady && !options.knowledgeReady} value="conversation">{t("conversation")}</option>
            </select>
          </label>
          <label>{t("language")}
            <select disabled={busy} value={language} onChange={e => setLanguage(e.target.value as StudioLanguage)}>
              {agent.draft.supportedLanguages.map(code => <option value={code} key={code}>{s(code)}</option>)}
            </select>
          </label>
        </div>
        <p className="as-hint">{t(mode === "conversation" ? (!model && options.knowledgeReady ? "knowledgeChat" : "free") : "guided")}</p>
        {!options.workflowValid && <p className="as-notice">{t(options.workflowRevision ? "invalid_workflow" : "no_workflow")}</p>}
        <div className="sc-model">
          <label className="as-check">
            <input type="checkbox" checked={model} disabled={!options.llmReady || busy}
              onChange={e => { setModel(e.target.checked); setConsent(false); }} />
            {t("useLlm")}
          </label>
          {options.llmReady && label && <small>{options.external && t("external") + " · "}{label}</small>}
          {!options.llmReady ? <small>{t(unavailable(options))}</small> :
            !model && <small>{t(options.knowledgeReady ? "approvedOnly" : mode === "workflow" ? "localOnly" : "needsModel")}</small>}
          {external && <label className="as-check sc-consent">
            <input type="checkbox" checked={consent} disabled={busy} onChange={e => setConsent(e.target.checked)} />
            {t("consent")}
          </label>}
        </div>
        {permits(settings, "studioVoice", "write") && <VoiceConsent options={options} enabled={voice} disabled={busy} change={setVoice} />}
        {preload.eligible && <small role="status" className="as-hint">
          {preload.count === undefined ? t("warming") : preload.count ? t("warmed") + " · " + preload.count : t("noWarm")}
        </small>}
        {alert}
        <button type="button" className="as-primary" disabled={!canStart} onClick={() => void submit()}>
          {busy ? t("wait") : t("start")}
        </button>
      </section> : <section className="sc-card sc-thread">
        <div className="as-row sc-banner">
          {active ? <div><small>{t("active")}</small><strong>{active.label || kindTitle(active.kind, locale)}</strong></div> :
            <strong>{mode === "conversation" ? t("conversation") : wf("workflow")}</strong>}
          <span role="status" className="as-badge">{t(answer.status)}</span>
        </div>
        <Transcript lines={lines} busy={busy} />
        <div className="sc-compose">
          {alert}
          {voice && !blocked && <StudioVoice ref={voiceControls} api={api} answer={answer} busy={busy}
            getClip={() => preload.bank.current?.find(answer)} submitted={submitted}
            hasText={!!text} seconds={agent.draft.maxDurationSeconds} onFailure={fail}
            onTranscript={(message, send) => {
              if (send) void submit(undefined, message);
              else { setText(message); composer.current?.focus({preventScroll: true}); }
            }} />}
          {answer.status === "waiting" && !blocked && <>
            {choices.length > 0 && <>
              <small>{choices.includes("accepted") || choices.includes("declined") ? t("confirmHint") : wf("mock")}</small>
              <div className="as-actions">
                {choices.map(action => <button key={action} type="button" disabled={busy}
                  onClick={() => void submit(action)}>{t(action)}</button>)}
              </div>
            </>}
            <form autoComplete="off" onSubmit={event => { event.preventDefault(); void submit(); }}>
              <textarea ref={composer} aria-label={t("write")} placeholder={t("write")}
                value={text} readOnly={busy} rows={2} maxLength={2048} autoComplete="off" spellCheck={false}
                onChange={event => { voiceControls.current?.stop(); setText(event.target.value); }}
                onKeyDown={event => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    if (!event.repeat) void submit();
                  }
                }} />
              <button className="as-primary" disabled={busy || !text.trim()} type="submit">{t("send")}</button>
            </form>
            <small className="sc-shortcut">{t("shortcut")}</small>
          </>}
          {answer.status !== "waiting" && <strong>{t(answer.status)}</strong>}
        </div>
      </section>}
      <aside className="sc-side" aria-label={t("settings")}>
        <section className="sc-info">
          <h3>{t("settings")}</h3>
          <dl>
            <dt>{t("agent")}</dt><dd>{s("revision")} {options.agentRevision}</dd>
            <dt>{wf("workflow")}</dt><dd>{mode === "workflow" && options.workflowRevision > 0
              ? s("revision") + " " + options.workflowRevision : "—"}</dd>
            <dt>{t("language")}</dt><dd>{s(answer?.language ?? language)}</dd>
            <dt>{t("model")}</dt><dd>{model ? label || t("llm") : t("disabled")}</dd>
          </dl>
          <p className="as-notice">{wf("safe")}</p>
        </section>
        {!answer && voice && options.voiceReady && !blocked && !agent.archived &&
          <StudioIncomingTest key={mode + language} api={api} options={options} mode={mode} language={language}
            disabled={busy} onError={fail} />}
        {answer && <Diagnostics answer={answer} />}
      </aside>
    </div>}
  </div>;
}

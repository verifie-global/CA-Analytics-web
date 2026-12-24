import { useEffect, useEffectEvent, useRef, useState } from "react";
import { callStudio, StudioError, type AgentDraft, type StudioAgent, type StudioLanguage } from "./agentStudioApi";
import { studioMessages } from "./agentStudioMessages";
import { useI18n } from "./i18n";
import type { AppSettings } from "./types";

type State = "draft" | "queued" | "checking" | "ready" | "failed";
type Status = { agentRevision: number; reason: string | null; states: State[] };
type StatusProps = { settings: AppSettings; agent: StudioAgent; onUnauthorized: () => void; compact?: boolean };

export function validPhrases(draft: AgentDraft) {
  const list = draft.commonPhrases ?? [];
  return list.length <= 20 && list.every(({ text, language }) =>
    draft.supportedLanguages.includes(language) && text.length <= 180 && /\p{L}/u.test(text) &&
    !/[{}<>[\]•\p{Cc}]/u.test(text) && !/(?:\d[\s().-]*){7,}|\S+@\S+\.\S+|(?:bearer\s+|sk-|api[_-]?key\s*[:=]\s*)[\w./+=-]+/i.test(text)) &&
    new Set(list.map(p => p.language + "|" + p.text.trim().normalize())).size === list.length;
}

export function PhraseStatus({ settings, agent, onUnauthorized, compact }: StatusProps) {
  const t = studioMessages(useI18n().locale);
  const [status, setStatus] = useState<Status>();
  const [error, setError] = useState<"loadError" | "stale">();
  const [busy, setBusy] = useState(false);
  const operation = useRef<AbortController | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const list = agent.draft.commonPhrases ?? [];
  const active = list.length > 0 && !agent.archived && agent.draft.processingMode === "approvedExternal";
  function stop() {
    operation.current?.abort();
    window.clearTimeout(timer.current);
  }
  async function load(publish: boolean) {
    stop();
    const request = new AbortController();
    operation.current = request;
    setError(undefined);
    setBusy(true);
    try {
      const result = await callStudio<Status>(settings, agent.companyId,
        "agents/" + encodeURIComponent(agent.id) + "/phrases" + (publish ? "/publish" : ""), {
          signal: request.signal, method: publish ? "POST" : "GET",
          headers: publish ? { "If-Match": '"' + agent.revision + '"' } : {},
        });
      if (request.signal.aborted) return;
      if (result.agentRevision !== agent.revision || result.states?.length !== list.length) {
        setError("stale");
        return;
      }
      setStatus(result);
      if (result.states.some(x => x === "checking" || x === "queued"))
        timer.current = window.setTimeout(() => void load(false), 1800);
    } catch (e) {
      if (request.signal.aborted) return;
      if (e instanceof StudioError && e.status === 401) onUnauthorized();
      setError(e instanceof StudioError && e.status === 412 ? "stale" : "loadError");
    } finally {
      if (!request.signal.aborted) setBusy(false);
    }
  }
  const refresh = useEffectEvent(() => void load(false));
  useEffect(() => {
    setStatus(undefined);
    if (active) refresh();
    return stop;
  }, [agent.companyId, agent.id, agent.revision, settings.baseUrl, settings.userId, settings.accessToken, active]);

  if (!list.length || agent.archived) return null;
  if (!active || status?.reason) return <p className="as-notice">{t("phrasePolicy")}</p>;
  if (error) return <div role="alert" className="as-alert">{t(error)}
    {error !== "stale" && <button type="button" onClick={() => void load(false)}>{t("retry")}</button>}
  </div>;
  if (!status) return <small>{t("loading")}</small>;
  const ready = status.states.filter(x => x === "ready").length;
  const pending = status.states.some(x => x === "queued" || x === "checking");
  const failed = status.states.includes("failed");
  return <div className="as-phrase-status">
    <div className="as-row">
      <strong role="status">{t("phraseReady")} · {ready}/{list.length}{pending && " · " + t("phraseChecking")}</strong>
      {!compact && !pending && ready < list.length && <button type="button" disabled={busy}
        onClick={() => void load(true)}>{t(failed ? "phraseRetry" : "phrasePublish")}</button>}
    </div>
    {failed && <p className="as-hint">{t("phraseFailed")}</p>}
    {!compact && status.states.some(state => state !== "draft") && <ul>
      {list.map((p, i) => <li key={i}>
        <span lang={p.language}>{p.text}</span>
        <small data-state={status.states[i]}>{t(status.states[i] === "ready" ? "phraseReady" :
          status.states[i] === "failed" ? "phraseLive" : status.states[i] === "queued" ? "phraseQueued" :
          status.states[i] === "checking" ? "phraseChecking" : "draft")}</small>
      </li>)}
    </ul>}
  </div>;
}

export function StudioPhrases({ draft, change, disabled }: {
  draft: AgentDraft; change: (patch: Partial<AgentDraft>) => void; disabled: boolean;
}) {
  const t = studioMessages(useI18n().locale);
  const list = draft.commonPhrases ?? [];
  const [language, setLanguage] = useState<StudioLanguage>(draft.defaultLanguage);
  function add(text = "") { change({ commonPhrases: [...list, { language, text }] }); }
  return <fieldset className="as-fields" disabled={disabled}>
    <div className="as-row"><h3>{t("phrases")}</h3><small>{list.length} / 20</small></div>
    <p className="as-hint">{t("phraseHint")}</p>
    <div className="as-actions">
      <select aria-label={t("messageLanguage")} value={language} onChange={e => setLanguage(e.target.value as StudioLanguage)}>
        {draft.supportedLanguages.map(code => <option key={code} value={code}>{t(code)}</option>)}
      </select>
      <button type="button" disabled={list.length >= 20} onClick={() => add()}>+ {t("phraseAdd")}</button>
      {(["greeting", "goodbye"] as const).map(key => {
        const text = draft[key][language].trim();
        if (!text || text.length > 180 || list.some(p => p.language === language && p.text.trim() === text)) return null;
        return <button type="button" key={key} disabled={list.length >= 20}
          onClick={() => add(text)}>+ {t(key)}</button>;
      })}
    </div>
    {list.map((item, index) => <div className="as-phrase-row" key={index}>
      <select aria-label={t("messageLanguage") + " " + (index + 1)} value={item.language}
        onChange={event => change({ commonPhrases: list.map((p, i) => i !== index ? p :
          { ...p, language: event.target.value as StudioLanguage }) })}>
        {[...new Set([item.language, ...draft.supportedLanguages])].map(code =>
          <option key={code} value={code}>{t(code)}</option>)}
      </select>
      <input aria-label={t("phraseLine") + " " + (index + 1)} lang={item.language} maxLength={180}
        value={item.text} placeholder={t("phraseLine")} onChange={e => change({
          commonPhrases: list.map((p, i) => i === index ? { ...p, text: e.target.value } : p) })} />
      <button type="button" aria-label={t("phraseDelete") + " " + (index + 1)}
        onClick={() => change({ commonPhrases: list.filter((_, i) => i !== index) })}>×</button>
    </div>)}
    {list.length > 0 && <p className="as-notice">{t("phraseNotice")}</p>}
  </fieldset>;
}

import { useStudioConfirm } from "./useStudioConfirm";
import { isCompanyAdmin, permits } from "./permissions";
import { lazy, Suspense, useEffect, useEffectEvent, useRef, useState } from "react";
import type { AppSettings } from "./types";
import { useI18n } from "./i18n";
import {
  asrDecoders, getStudioHistory, listStudioAgents, listStudioCompanies, liveQuestionPause, newAgentDraft, phoneModels,
  saveStudioAgent, setStudioArchived, StudioError,
  type AgentDraft, type StudioAgent, type StudioAudit, type StudioCompany, type StudioLanguage,
} from "./agentStudioApi";
import { studioMessages, type StudioMessage } from "./agentStudioMessages";
import "./agentStudio.css";
import { PhraseStatus, StudioPhrases, validPhrases } from "./StudioPhrases";
import { flowText } from "./studioFlowMessages";
import { chatText } from "./studioChatMessages";
import { generatorText } from "./studioGeneratorMessages";
import { StudioVoiceSettings } from "./StudioVoiceSettings";
import { StudioVoiceLibrary } from "./StudioVoiceLibrary";
import { deploymentText } from "./studioDeploymentMessages";
import { phoneText } from "./studioPhoneMessages";

const StudioFlowBuilder = lazy(() => import("./StudioFlowBuilder").then(module => ({default: module.StudioFlowBuilder})));
const StudioChat = lazy(() => import("./StudioChat").then(module => ({default: module.StudioChat})));
const StudioPhone = lazy(() => import("./StudioPhone"));
const StudioDeployment = lazy(() => import("./StudioDeployment"));
const StudioGenerator = lazy(() => import("./StudioGenerator"));
const StudioKnowledge = lazy(() => import("./StudioKnowledge"));
const StudioApiBuilder = lazy(() => import("./StudioApiBuilder").then(module => ({default: module.StudioApiBuilder})));

type Props = {
  settings: AppSettings;
  onUnauthorized: () => void;
  onDirtyChange?: (dirty: boolean) => void;
};

const languages: StudioLanguage[] = ["hy", "ru", "en"];
const editableSections = ["profile", "messages", "phrases", "settings"] as const;
const sections = [...editableSections, "history"] as const;
type Section = typeof sections[number];
type Editor = { original: StudioAgent | null; initial: AgentDraft; draft: AgentDraft };
type FieldsProps = { draft: AgentDraft; change: (patch: Partial<AgentDraft>) => void };

const glyphs = {
  add: "M12 5v14M5 12h14",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
  agent: "M12 3v4M5 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2ZM9 12v2m6-2v2",
  archive: "M3 4h18v4H3zM5 8v12h14V8M10 12h4",
  restore: "M4 4v6h6M4 10a8 8 0 1 1 2 8",
  check: "m5 12 4 4L19 6",
  history: "M3 5v5h5M4 9a9 9 0 1 1 1 9M12 7v5l3 2",
} as const;

function Icon({ name }: { name: keyof typeof glyphs }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={glyphs[name]} /></svg>;
}

function Avatar({ name }: { name: string }) {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return <span className="as-avatar" aria-hidden="true">
    {name.trim() ? parts.map(part => Array.from(part)[0]).join("").toUpperCase() : <Icon name="agent" />}
  </span>;
}

function failure(error: unknown, onUnauthorized: Props["onUnauthorized"], fallback: StudioMessage): StudioMessage {
  if (error instanceof StudioError) {
    if (error.status === 401) onUnauthorized();
    if (error.status === 401 || error.status === 403) return "noAccess";
    if (error.status === 412 || error.status === 404) return "stale";
    if (error.code === "duplicate_name") return "duplicate";
    if (error.code === "storage_unavailable") return "offline";
    if (error.status === 400 || error.status === 422) return "invalid";
  }
  return fallback;
}

function validate(draft: AgentDraft): [Section, StudioMessage] | undefined {
  if (!validPhrases(draft)) return ["phrases", "phraseInvalid"];
  if (!draft.name.trim()) return ["profile", "requiredName"];
  if (draft.fallback === "transfer" && !draft.transferTarget.trim()) return ["settings", "requiredTarget"];
  if (!Number.isFinite(draft.temperature) || draft.temperature < 0 || draft.temperature > 2 ||
      !Number.isInteger(draft.maxTurns) || draft.maxTurns < 1 || draft.maxTurns > 1000 ||
      !Number.isInteger(draft.maxDurationSeconds) || draft.maxDurationSeconds < 1 || draft.maxDurationSeconds > 86400) {
    return ["settings", "invalidLimits"];
  }
}

function ProfileFields({ draft, change }: FieldsProps) {
  const t = studioMessages(useI18n().locale);
  const prose = (key: "description" | "personality" | "businessObjective" | "systemInstructions",
    label: StudioMessage, hint: StudioMessage, rows: number) => (
    <label>{t(label)}
      <textarea rows={rows} maxLength={key === "systemInstructions" ? 16000 : 2000}
        value={draft[key]} onChange={event => change({ [key]: event.target.value })} placeholder={t(hint)} />
    </label>
  );
  return <>
    <label>{t("name")}
      <input required maxLength={120} value={draft.name} placeholder={t("nameHint")}
        onChange={event => change({ name: event.target.value })} />
    </label>
    {prose("description", "description", "descriptionHint", 2)}
    <div className="as-pair">
      {prose("personality", "personality", "personalityHint", 3)}
      {prose("businessObjective", "objective", "objectiveHint", 3)}
    </div>
    {prose("systemInstructions", "instructions", "instructionsHint", 6)}
    <p className="as-hint">{t("secrets")}</p>
  </>;
}

function supportsNlm(draft: AgentDraft) {
  return draft.defaultLanguage === "hy" && draft.supportedLanguages.length === 1 && draft.supportedLanguages[0] === "hy";
}

function MessageFields({ draft, change, disabled, canEditSettings }: FieldsProps & {
  disabled: boolean; canEditSettings: boolean;
}) {
  const t = studioMessages(useI18n().locale);
  const [language, setLanguage] = useState(draft.defaultLanguage);
  const enabled = draft.supportedLanguages;
  const nlm = draft.asrEngine === "tensorrt" && draft.asrDecoder?.endsWith("_nlm");
  function toggle(code: StudioLanguage, checked: boolean) {
    if (code === draft.defaultLanguage) return;
    change({
      supportedLanguages: checked ? [...enabled, code] : enabled.filter(item => item !== code),
      ...(nlm && checked && canEditSettings ? { asrDecoder: null } : {}),
    });
    if (checked) setLanguage(code);
    else if (code === language) setLanguage(draft.defaultLanguage);
  }

  return <>
    <fieldset className="as-fields" disabled={disabled}>
      <div>
        <h3>{t("languages")}</h3>
        <div className="as-languages">
          {languages.map(code => <label key={code} className="as-check">
            <input type="checkbox" checked={enabled.includes(code)}
              disabled={code === draft.defaultLanguage || (nlm && !canEditSettings)}
              onChange={event => toggle(code, event.target.checked)} />{t(code)}
          </label>)}
        </div>
        {nlm && <p className="as-hint">{t(canEditSettings ? "nlmReset" : "nlmLanguage")}</p>}
      </div>
      <div className="as-pair">
        <label>{t("defaultLanguage")}
          <select value={draft.defaultLanguage} onChange={event => {
            const code = event.target.value as StudioLanguage;
            change({ defaultLanguage: code });
            setLanguage(code);
          }}>
            {enabled.map(code => <option key={code} value={code}>{t(code)}</option>)}
          </select>
        </label>
        <div className="as-auto">
          <label className="as-check">
            <input type="checkbox" checked={draft.autoDetectLanguage}
              onChange={event => change({ autoDetectLanguage: event.target.checked })} />
            {t("auto")}
          </label>
          <p className="as-hint">{t("autoHint")}</p>
        </div>
      </div>
    </fieldset>
    <div className="as-divider" />
    <div className="as-row">
      <h3>{t("messageLanguage")}</h3>
      <div className="as-segment" role="group" aria-label={t("messageLanguage")}>
        {enabled.map(code => <button key={code} type="button" aria-pressed={code === language}
          onClick={() => setLanguage(code)}>{t(code)}</button>)}
      </div>
    </div>
    {(["greeting", "goodbye"] as const).map(key => <label key={key}>{t(key)}
      <textarea lang={language} rows={4} disabled={disabled} maxLength={2000} value={draft[key][language]}
        onChange={event => change({ [key]: { ...draft[key], [language]: event.target.value } })} />
    </label>)}
  </>;
}

function SettingsFields({ draft, change, session, liveAgent }: FieldsProps & {
  session: AppSettings; liveAgent?: string;
}) {
  const t = studioMessages(useI18n().locale);
  const [pauseMs, setPauseMs] = useState<100 | 200>();
  useEffect(() => {
    setPauseMs(undefined);
    if (!liveAgent) return;
    const controller = new AbortController();
    const { signal } = controller;
    liveQuestionPause(session, liveAgent, signal).then(ms => {
      if (!signal.aborted && (ms === 100 || ms === 200)) setPauseMs(ms);
    }).catch(() => { if (!signal.aborted) setPauseMs(undefined); });
    return () => controller.abort();
  }, [liveAgent, session.baseUrl, session.companyId, session.accessToken]);
  function numeric(field: "temperature" | "maxDurationSeconds" | "maxTurns", label: StudioMessage,
    min: number, max: number, step: number | "any" = 1) {
    return <label>{t(label)}
      <input type="number" min={min} max={max} step={step} required placeholder={min + " – " + max}
        value={Number.isFinite(draft[field]) ? draft[field] : ""}
        onChange={event => change({ [field]: event.target.valueAsNumber })} />
      <small className="as-hint" aria-hidden="true">{min} – {max}</small>
    </label>;
  }

  return <>
    <p className="as-notice">{t("declarative")}</p>
    <h3>{t("providers")}</h3>
    <div className="as-pair">
      <label>{t("model")}
        <input value={draft.model} maxLength={120} placeholder={t("companyDefault")}
          onChange={event => change({ model: event.target.value })} />
      </label>
      <label>{t("voice")}
        <select value={draft.voiceEngine} onChange={e => change({ voiceEngine: e.target.value as AgentDraft["voiceEngine"] })}>
          <option value="company">{t("companyDefault")}</option>
          <option value="pocket">TTS Engine</option><option value="higgs">Higgs TTS</option>
        </select>
      </label>
    </div>
    <div className="as-pair">
      <label>{t("asrEngine")}
        <select value={draft.asrEngine ?? ""}
          onChange={e => change({
            asrEngine: (e.target.value || null) as AgentDraft["asrEngine"],
            ...(draft.asrDecoder && e.target.value !== "tensorrt" ? { asrDecoder: null } : {}),
          })}>
          <option value="">{t("companyDefault")}</option>
          <option value="default">{t("asrDefault")}</option>
          <option value="tensorrt">Triton + TensorRT FP16</option>
          <option value="tinyasr">TinyASR</option>
        </select>
      </label>
      <label>{t("phoneModel")}
        <select value={draft.phoneModel ?? ""}
          onChange={e => change({ phoneModel: (e.target.value || null) as AgentDraft["phoneModel"] })}>
          <option value="">{t("companyDefault")}</option>
          {Object.entries(phoneModels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
    </div>
    {draft.asrEngine === "tensorrt" && <div className="as-pair">
      <label>{t("asrDecoder")}
        <select value={draft.asrDecoder ?? ""} aria-describedby="asr-decoder-hint"
          onChange={e => change({ asrDecoder: (e.target.value || null) as AgentDraft["asrDecoder"] })}>
          <option value="">{t("decoderDefault")}</option>
          {Object.entries(asrDecoders).map(([id, label]) =>
            <option key={id} value={id} disabled={id.endsWith("_nlm") && !supportsNlm(draft)}>{label}</option>)}
        </select>
      </label>
      <p id="asr-decoder-hint" className="as-hint as-auto">{t(supportsNlm(draft) ? "decoderHint" : "nlmLanguage")}</p>
    </div>}
    <p className="as-hint">{t("speechHint")}</p>
    {permits(session,"studioVoice") && <StudioVoiceLibrary key={session.companyId + "/" + (liveAgent ?? "new") + "/" + draft.processingMode} session={session} draft={draft} change={change} writable={permits(session,"studioVoice","write")}/>}
    <StudioVoiceSettings settings={draft.voiceSettings} livePauseMs={pauseMs}
      change={voiceSettings => change({ voiceSettings })} />
    <h3>{t("limits")}</h3>
    <div className="as-trio">
      {numeric("temperature", "temperature", 0, 2, "any")}
      {numeric("maxTurns", "maxTurns", 1, 1000)}
      {numeric("maxDurationSeconds", "duration", 1, 86400)}
    </div>
    <div className="as-pair">
      <label>{t("fallback")}
        <select value={draft.fallback} onChange={e => change({ fallback: e.target.value as AgentDraft["fallback"] })}>
          {(["clarify", "transfer", "end"] as const).map(item => <option key={item} value={item}>{t(item)}</option>)}
        </select>
      </label>
      {draft.fallback === "transfer" && <label>{t("destination")}
        <input required maxLength={160} value={draft.transferTarget} onChange={e => change({ transferTarget: e.target.value })} />
      </label>}
    </div>
    <h3>{t("privacy")}</h3>
    <div className="as-pair">
      <label>{t("mode")}
        <select value={draft.processingMode} onChange={e => change({ processingMode: e.target.value as AgentDraft["processingMode"], ...(e.target.value==="localOnly" && draft.voiceId ? {voiceId:null}: {}) })}>
          <option value="localOnly">{t("local")}</option><option value="approvedExternal">{t("approved")}</option>
        </select>
      </label>
      <label>{t("record")}
        <select value={draft.recordingPolicy} onChange={e => change({ recordingPolicy: e.target.value as AgentDraft["recordingPolicy"] })}>
          <option value="off">{t("off")}</option><option value="explicitConsent">{t("consent")}</option>
        </select>
      </label>
    </div>
  </>;
}

function AgentHistory({ agent, settings, onUnauthorized }: Props & { agent: StudioAgent }) {
  const { locale, formatDate } = useI18n();
  const t = studioMessages(locale);
  const [rows, setRows] = useState<StudioAudit[] | null>(null);
  const [error, setError] = useState<StudioMessage | null>(null);
  const [retry, setRetry] = useState(0);
  const auth = useEffectEvent(() => ({ settings, onUnauthorized }));

  useEffect(() => {
    const { settings, onUnauthorized } = auth();
    const controller = new AbortController();
    getStudioHistory(settings, agent.companyId, agent.id, controller.signal).then(events => {
      if (!controller.signal.aborted) setRows(events);
    }).catch(reason => {
      if (!controller.signal.aborted) setError(failure(reason, onUnauthorized, "loadError"));
    });
    return () => controller.abort();
  }, [agent.id, agent.companyId, retry]);

  if (error) return <div role="alert" className="as-alert">{t(error)}
    <button type="button" onClick={() => { setError(null); setRetry(retry + 1); }}>{t("retry")}</button>
  </div>;
  if (!rows) return <p role="status">{t("loading")}</p>;
  if (!rows.length) return <p>{t("emptyHistory")}</p>;
  return <ol className="as-history">
    {rows.map(item => <li key={item.revision}>
      <Icon name="history" />
      <div>
        <strong>{t(item.action)}</strong>
        <small>{t("user")} #{item.actorUserId} · {t("revision")} {item.revision}</small>
      </div>
      <time dateTime={item.occurredAt}>{formatDate(item.occurredAt, { dateStyle: "medium", timeStyle: "short" })}</time>
    </li>)}
  </ol>;
}

export function AgentStudioPage(props: Props) {
  const { baseUrl, companyId, userId, userRole, permissions } = props.settings;
  // Discard open drafts, previews and unsaved fields on a permission change.
  const grants = Object.entries(permissions ?? {}).sort(([a], [b]) => a.localeCompare(b));
  return <StudioSession key={JSON.stringify([baseUrl, companyId, userId, userRole, grants])} {...props} />;
}

function StudioSession({ settings, onUnauthorized, onDirtyChange }: Props) {
  const { locale, formatDate } = useI18n();
  const t = studioMessages(locale);
  const readable = sections.filter(key => permits(settings, "agentStudio." + key));
  const writable = (key: Section) => key !== "history" && permits(settings, "agentStudio." + key, "write");
  const canEdit = editableSections.some(writable);
  const canManage = permits(settings, "agentStudio", "write") && editableSections.every(writable);
  const canPreview = editableSections.every(key => readable.includes(key));
  const canGenerate = canManage && permits(settings, "studioGenerator", "write") && permits(settings, "studioWorkflows", "write");
  const [companies, setCompanies] = useState<StudioCompany[]>([]);
  const [companyId, setCompanyId] = useState<number | null>(null);
  const [agents, setAgents] = useState<StudioAgent[] | null>(null);
  const [reload, setReload] = useState(0);
  const [loadError, setLoadError] = useState<StudioMessage | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [section, setSection] = useState<Section | null>(readable[0] ?? null);
  const [archived, setArchived] = useState(false);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [workflow, setWorkflow] = useState(false);
  const [chat, setChat] = useState(false);
  const [phone, setPhone] = useState(false);
  const [deployment, setDeployment] = useState<"sources" | "releases" | null>(null);
  const [generator, setGenerator] = useState<"create" | "edit" | null>(null);
  const [knowledge, setKnowledge] = useState(false);
  const [apiBuilder, setApiBuilder] = useState(false);
  const [apiDirty, setApiDirty] = useState(false);
  const [workflowDirty, setWorkflowDirty] = useState(false);
  const wf = flowText(locale);
  const [error, setError] = useState<StudioMessage | null>(null);
  const [notice, setNotice] = useState<StudioMessage | null>(null);
  const pending = useRef(false);
  const request = useRef<{ draft: AgentDraft; key: string } | null>(null);
  const mounted = useRef(true);
  const auth = useEffectEvent(() => ({ settings, onUnauthorized }));

  // Only the display copy has placeholders for fields omitted by the server.
  // Preserve the API projection for edits so no placeholder can be submitted.
  function displayDraft(draft: AgentDraft, id?: string): AgentDraft {
    const fallback = newAgentDraft(locale);
    if (id) delete fallback.voiceSettings;
    fallback.name = id ? "#" + id.slice(0, 8) : "";
    fallback.supportedLanguages = languages;
    return { ...fallback, ...draft };
  }
  const source = editor?.original;
  const agent = source && { ...source, draft: displayDraft(source.draft, source.id) };
  const dirty = Boolean(editor && JSON.stringify(editor.draft) !== JSON.stringify(editor.initial));
  const locked = !section || !writable(section) || busy || Boolean(agent?.archived);
  const loading = !agents && !loadError;

  function open(next?: StudioAgent, initial?: AgentDraft) {
    const draft = next?.draft ?? initial;
    setEditor(draft ? { original: next ?? null, initial: draft, draft } : null);
    setSection(readable[0] ?? null);
    setError(null);
    setNotice(null);
    request.current = null;
  }

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!dirty && !busy && !apiDirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy, apiDirty]);

  useEffect(() => {
    onDirtyChange?.(dirty || busy || workflowDirty || apiDirty);
    return () => onDirtyChange?.(false);
  }, [dirty, busy, workflowDirty, apiDirty, onDirtyChange]);

  const loaded = useEffectEvent((rows: StudioAgent[]) => {
    setAgents(rows);
    const selected = rows.find(item => item.id === agent?.id) ?? rows.find(item => item.archived === archived);
    if (selected) setArchived(selected.archived);
    open(selected);
  });

  useEffect(() => {
    const { settings, onUnauthorized } = auth();
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        if (companyId == null) {
          const options = (await listStudioCompanies(settings, signal)).filter(item => item.id === Number(settings.companyId));
          if (signal.aborted) return;
          if (!options.length) { setLoadError("noAccess"); return; }
          setCompanies(options);
          setCompanyId((options.find(item => item.id === Number(settings.companyId)) ?? options[0]).id);
        } else {
          const rows = await listStudioAgents(settings, companyId, signal);
          if (!signal.aborted) loaded(rows);
        }
      } catch (reason) {
        if (!signal.aborted) setLoadError(failure(reason, onUnauthorized, "loadError"));
      }
    }
    void load();
    return () => controller.abort();
  }, [companyId, reload]);

  const pool = agents ?? [];
  const archiveCount = pool.filter(item => item.archived).length;
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = pool.filter(item => item.archived === archived &&
    (displayDraft(item.draft, item.id).name + " " + (item.draft.description ?? "")).toLowerCase().includes(normalizedQuery));

  const { ask, discard, dialog } = useStudioConfirm();
  function leave(proceed: () => void) {
    if (!pending.current) discard(dirty, proceed);
  }

  function changeCompany(id: number) {
    leave(() => {
      setAgents(null);
      setQuery("");
      setArchived(false);
      open();
      setLoadError(null);
      setCompanyId(id);
    });
  }

  function refresh() {
    leave(() => {
      setLoadError(null);
      setAgents(null);
      setReload(count => count + 1);
    });
  }

  function change(patch: Partial<AgentDraft>) {
    if (!editor || locked) return;
    setEditor({ ...editor, draft: { ...editor.draft, ...patch } });
    setNotice(null);
    if (error !== "stale") setError(null);
  }

  function create() {
    if (!canManage) return;
    leave(() => {
      setQuery("");
      setArchived(false);
      open(undefined, newAgentDraft(locale));
    });
  }

  function selectGroup(group: boolean) {
    if (group === archived) return;
    leave(() => {
      setQuery("");
      setArchived(group);
      open(pool.find(item => item.archived === group));
    });
  }

  async function commit(action: "save" | "archive" | "restore") {
    if (!canEdit || (action !== "save" && !canManage)) return;
    if (pending.current || !editor || !companyId || !agents || error === "stale") return;
    const { draft, original } = editor;
    if (action === "save") {
      if (!dirty || busy || original?.archived || (!original && !canManage)) return;
      const invalid = validate(displayDraft(draft, original?.id));
      if (invalid) {
        if (readable.includes(invalid[0])) setSection(invalid[0]);
        setError(invalid[1]);
        return;
      }
    } else if (!original || dirty) return;

    pending.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      let result: StudioAgent;
      if (action === "save") {
        if (request.current?.draft !== draft) request.current = { draft, key: crypto.randomUUID() };
        result = await saveStudioAgent(settings, companyId, draft, original, request.current.key);
      } else {
        if (!original) return;
        result = await setStudioArchived(settings, companyId, original, action === "archive");
      }
      if (!mounted.current) return;
      setAgents([result, ...agents.filter(item => item.id !== result.id)]);
      setArchived(result.archived);
      setQuery("");
      open(result);
      if (action === "save") setSection(section);
      setNotice(action === "archive" ? "archived" : action === "restore" ? "restored" : "saved");
    } catch (reason) {
      if (mounted.current) setError(failure(reason, onUnauthorized, "saveError"));
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const fields = editor && { draft: displayDraft(editor.draft, agent?.id), change };
  if (deployment && isCompanyAdmin(settings) && agent && !agent.archived)
    return <section className="agent-studio" data-i18n-skip="true">
      <Suspense fallback={<p role="status">{t("loading")}</p>}>
        <StudioDeployment initialTab={deployment} key={agent.id} settings={settings} agent={agent} onDirtyChange={setApiDirty}
          onExit={() => { setApiDirty(false); setDeployment(null); }} onUnauthorized={onUnauthorized} />
      </Suspense>
    </section>;
  if (generator && canGenerate && companyId) return <section className="agent-studio" data-i18n-skip="true">
    <Suspense fallback={<p role="status">{t("loading")}</p>}>
      <StudioGenerator settings={settings} companyId={companyId} agent={generator === "edit" ? agent ?? undefined : undefined}
        onDirtyChange={setApiDirty} onExit={() => { setApiDirty(false); setGenerator(null); }} onUnauthorized={onUnauthorized}
        onApplied={saved => {
          setAgents(list => [saved, ...(list ?? []).filter(item => item.id !== saved.id)]);
          setQuery("");
          setArchived(false);
          open(saved);
          setApiDirty(false);
          setGenerator(null);
          setWorkflow(true);
        }} />
    </Suspense>
  </section>;
  if (knowledge && agent) return <section className="agent-studio" data-i18n-skip="true">
    <Suspense fallback={<p role="status">{t("loading")}</p>}>
      <StudioKnowledge key={agent.id} settings={settings} agent={agent} onDirtyChange={setApiDirty}
        onExit={() => setKnowledge(false)} onUnauthorized={onUnauthorized} />
    </Suspense>
  </section>;
  if (apiBuilder && agent) return <section className="agent-studio" data-i18n-skip="true">
    <Suspense fallback={<p role="status">{t("loading")}</p>}>
      <StudioApiBuilder key={agent.id} settings={settings} agent={agent} onDirtyChange={setApiDirty}
        onExit={() => setApiBuilder(false)} onUnauthorized={onUnauthorized} />
    </Suspense>
  </section>;
  if (phone && canPreview && agent) return <section className="agent-studio" data-i18n-skip="true">
    <Suspense fallback={<p role="status">{t("loading")}</p>}>
      <StudioPhone key={agent.id} settings={settings} agent={agent} onDirtyChange={setApiDirty}
        onExit={() => { setApiDirty(false); setPhone(false); }} onUnauthorized={onUnauthorized} />
    </Suspense>
  </section>;
  if (chat && canPreview && agent) return <section className="agent-studio" data-i18n-skip="true">
    <Suspense fallback={<p role="status">{t("loading")}</p>}>
      <StudioChat key={agent.id} settings={settings} agent={agent} onExit={() => setChat(false)}
        onUnauthorized={onUnauthorized} />
    </Suspense>
  </section>;
  if (workflow && agent) return <section className="agent-studio" data-i18n-skip="true">
    <Suspense fallback={<p role="status">{t("loading")}</p>}>
      <StudioFlowBuilder key={agent.id} settings={settings} agent={agent} onDirtyChange={setWorkflowDirty}
        onExit={() => setWorkflow(false)} onUnauthorized={onUnauthorized} />
    </Suspense>
  </section>;
  return <section className="agent-studio" data-i18n-skip="true">
    {dialog}
    <header className="as-row as-top as-page-heading">
      <div className="section-heading">
        <h1>Agent Studio</h1>
        <p>{t("subtitle")}</p>
      </div>
      <div className="as-actions">
        {companies.length > 1 && <select aria-label={t("company")} value={companyId ?? ""} disabled={busy}
          onChange={event => changeCompany(Number(event.target.value))}>
          {companies.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
        </select>}
        {canGenerate && (
        <button className="secondary-button" type="button" disabled={busy || !agents} onClick={() => leave(() => setGenerator("create"))}>{generatorText(locale)("create")}</button>
        )}
        {canManage && <button className="as-primary button-with-icon" type="button" disabled={busy || !agents} onClick={create}>
          <Icon name="add" />{t("newAgent")}
        </button>}
      </div>
    </header>
    {loadError ? <div role="alert" className="as-alert">
      {t(loadError)}<button type="button" onClick={refresh}>{t("retry")}</button>
    </div> : loading ? <p role="status">{t("loading")}</p> :
      <div className="as-layout">
        <aside className="as-catalog" aria-label={t("agents")}>
          <div className="as-segment">
            <button type="button" disabled={busy} aria-pressed={!archived} aria-label={t("drafts")}
              onClick={() => selectGroup(false)}>{t("drafts")} <span>{pool.length - archiveCount}</span></button>
            <button type="button" disabled={busy} aria-pressed={archived} aria-label={t("archiveGroup")}
              onClick={() => selectGroup(true)}>{t("archiveGroup")} <span>{archiveCount}</span></button>
          </div>
          <div className="as-search">
            <Icon name="search" />
            <input type="search" aria-label={t("search")} value={query} placeholder={t("search")}
              onChange={event => setQuery(event.target.value)} />
          </div>
          <div className="as-list">
            {filtered.map(item => {
              const label = displayDraft(item.draft, item.id).name;
              return <button key={item.id} type="button" disabled={busy} aria-current={item.id === agent?.id}
                aria-label={label} onClick={() => {
                  if (item.id !== agent?.id) leave(() => open(item));
                }}>
                <Avatar name={label} />
                <span className="as-truncate">
                  <strong>{label}</strong>
                  <small>{item.draft.supportedLanguages?.length ? item.draft.supportedLanguages.join(" · ").toUpperCase() + " · " : ""}{t("revision")} {item.revision}</small>
                </span>
              </button>;
            })}
            {!filtered.length && <div className="as-hint">
              {t(normalizedQuery ? "noResults" : archived ? "emptyArchive" : "empty")}
              {normalizedQuery && <button type="button" onClick={() => setQuery("")}>{t("clearSearch")}</button>}
            </div>}
          </div>
        </aside>

        {editor && fields ? <form className="as-editor" autoComplete="off" noValidate
          onSubmit={event => { event.preventDefault(); void commit("save"); }}>
          <header className="as-row as-editor-head">
            <div className="as-identity">
              <Avatar name={fields.draft.name} />
              <div className="as-truncate">
                <h2>{fields.draft.name.trim() || t("newAgent")}</h2>
                {agent && <small>{t("revision")} {agent.revision} · <time dateTime={agent.updatedAt}>
                  {formatDate(agent.updatedAt, { dateStyle: "medium", timeStyle: "short" })}
                </time></small>}
              </div>
            </div>
            <div className="as-actions">
              <span className="as-badge" data-archived={archived}>{t(archived ? "archivedBadge" : "draft")}</span>
              {isCompanyAdmin(settings) && agent && !archived &&
                <button className="as-primary small-button" type="button" disabled={busy || dirty || error === "stale"}
                  title={dirty ? t("save") : undefined} onClick={() => setDeployment("releases")}>{t("deployment")}</button>}
            </div>
          </header>

          <div className="as-tools">
            {isCompanyAdmin(settings) && agent && !archived &&
              <button className="secondary-button small-button" type="button" disabled={busy || dirty || error === "stale"}
                title={dirty ? t("save") : undefined} onClick={() => setDeployment("sources")}>
                {deploymentText(locale)("sources")}
              </button>}
            {permits(settings, "studioWorkflows") && agent && <button className="secondary-button small-button" type="button" disabled={busy || dirty} title={dirty ? wf("saveAgent") : undefined}
              onClick={() => setWorkflow(true)}>{wf("workflow")}</button>}
            {canGenerate && agent && !archived && <button className="secondary-button small-button" type="button" disabled={busy || dirty} title={dirty ? wf("saveAgent") : undefined}
              onClick={() => setGenerator("edit")}>{generatorText(locale)("edit")}</button>}
            {permits(settings, "studioTools") && agent && !archived && <button className="secondary-button small-button" type="button" disabled={busy || dirty} title={dirty ? wf("saveAgent") : undefined}
              onClick={() => setApiBuilder(true)}>API Builder</button>}
            {permits(settings, "studioKnowledge") && agent && !archived && <button className="secondary-button small-button" type="button" disabled={busy || dirty} title={dirty ? t("save") : undefined}
              onClick={() => setKnowledge(true)}>{chatText(locale)("knowledge")}</button>}
            {canPreview && permits(settings, "studioChat") && agent && !archived && <button className="secondary-button small-button" type="button" disabled={busy || dirty} title={dirty ? t("save") : undefined}
              onClick={() => setChat(true)}>{chatText(locale)("chat")}</button>}
            {canPreview && permits(settings, "studioPhone") && agent && !archived && <button className="secondary-button small-button" type="button" disabled={busy || dirty} title={dirty ? t("save") : undefined}
              onClick={() => setPhone(true)}>{phoneText(locale)("title")}</button>}
          </div>
          <div className="as-tabs" role="group" aria-label={t("sections")}>
            {readable.map(key => (key !== "history" || agent) && <button key={key} type="button" disabled={busy}
              aria-pressed={section === key} onClick={() => setSection(key)}>{t(key)}</button>)}
          </div>
          <div className="as-body" key={agent?.id ?? "new"}>
            {archived && canManage && <p className="as-notice">{t("archivedHint")}</p>}
            {section === "profile" && <fieldset className="as-fields" disabled={locked}><ProfileFields {...fields} /></fieldset>}
            {section === "messages" && <MessageFields {...fields} disabled={locked} canEditSettings={writable("settings")} />}
            {section === "phrases" && <>
              <StudioPhrases {...fields} disabled={locked} />
              {agent && !dirty && canPreview && permits(settings, "studioVoice") &&
                <PhraseStatus settings={settings} agent={agent} onUnauthorized={onUnauthorized}
                  compact={locked || !permits(settings, "studioVoice", "write")} />}
            </>}
            {section === "settings" && <fieldset className="as-fields" disabled={locked}>
              <SettingsFields {...fields} key={agent?.id} session={settings} liveAgent={agent?.archived ? undefined : agent?.id} />
            </fieldset>}
            {section === "history" && agent && <AgentHistory key={agent.revision}
              settings={settings} agent={agent} onUnauthorized={onUnauthorized} />}
          </div>
          {(canManage || (canEdit && !archived && (!locked || dirty || notice || error))) && <footer className="as-footer">
            {error && <div role="alert" className="as-alert">{t(error)}
              {error === "stale" && <button type="button" onClick={refresh}>{t("reload")}</button>}
            </div>}
            <div className="as-row">
              <div className="as-actions">
                {canManage && agent && !archived && !dirty && <button type="button" className="secondary-button button-with-icon" disabled={busy || error === "stale"}
                  onClick={() => ask(t("confirmArchive"), t("archive"), () => void commit("archive"))}><Icon name="archive" />{t("archive")}</button>}
                <span className="as-hint" role="status">
                  {busy ? t("saving") : notice ? t(notice) : dirty ? t("editing") : null}
                </span>
              </div>
              <div className="as-actions">
                {archived ? <button type="button" className="as-primary button-with-icon" disabled={busy || error === "stale"}
                  onClick={() => void commit("restore")}><Icon name="restore" />{t("restore")}</button> :
                  <>
                    {(!agent || dirty) && <button className="secondary-button" type="button" disabled={busy}
                      onClick={() => leave(() => open(source ?? pool.find(item => !item.archived)))}>{t(agent ? "discard" : "cancel")}</button>}
                    <button type="submit" className="as-primary button-with-icon" disabled={busy || !dirty || error === "stale"}>
                      <Icon name="check" />{t("save")}
                    </button>
                  </>}
              </div>
            </div>
          </footer>}
        </form> : <div className="as-empty">
          <span className="as-avatar"><Icon name={archived ? "archive" : "agent"} /></span>
          <h2>{t(archived ? "archiveGroup" : "drafts")}</h2>
          <p className="as-hint">{t(archived ? "emptyArchive" : "empty")}</p>
          {(archived || canManage) && <button className={archived ? "secondary-button" : "as-primary"} type="button" onClick={archived ? () => selectGroup(false) : create}>
            {archived ? t("drafts") : t("createFirst")}
          </button>}
        </div>}
      </div>}
  </section>;
}

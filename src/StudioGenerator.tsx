import { useStudioConfirm } from "./useStudioConfirm";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useI18n } from "./i18n";
import { StudioError, type StudioAgent, type StudioLanguage } from "./agentStudioApi";
import { studioMessages } from "./agentStudioMessages";
import { apiText } from "./studioApiMessages";
import { flowText } from "./studioFlowMessages";
import { knowledgeText } from "./studioKnowledgeMessages";
import { fileSupported } from "./studioKnowledgeApi";
import { openApiLimit, parseOpenApi } from "./studioOpenApi";
import type { AppSettings } from "./types";
import {
  isHttpsBase, readUpload, selectedTools, studioGeneratorApi,
  type GeneratorInput, type GeneratorOptions, type Materials, type Proposal,
} from "./studioGeneratorApi";
import { generatorText } from "./studioGeneratorMessages";
import { GeneratorInputs } from "./StudioGeneratorInputs";
import { GeneratorPreview } from "./StudioGeneratorPreview";
import { FaqReview } from "./StudioFaqBuilder";
import "./studioGenerator.css";

type Props = {
  settings: AppSettings; companyId: number; agent?: StudioAgent;
  onExit: () => void; onApplied: (agent: StudioAgent) => void;
  onUnauthorized: () => void; onDirtyChange: (dirty: boolean) => void;
};
type Stage = "options" | "upload" | "preview" | "apply";
type Failure = { code: string; stage: Stage };

function errorText({ code, stage }: Failure, locale: StudioLanguage) {
  const t = generatorText(locale);
  const s = studioMessages(locale);
  const a = apiText(locale);
  switch (code) {
    case "expired": return t("expired");
    case "configuration_changed": return t("conflict");
    case "llm_unavailable": return t("unavailable");
    case "invalid_generator": return t("invalid");
    case "invalid_workflow": case "generation_failed": return t("failed");
    case "unsupported_edit": return t("unsupported");
    case "duplicate_name": return s("duplicate");
    case "knowledge_limit": return t("knowledgeLimit");
    case "invalid_file": return knowledgeText(locale)("invalidFile");
    case "invalid_spec": case "spec_too_large": case "invalid_tool": case "limit": return a(code);
    case "denied": return s("noAccess");
    default: return s(stage === "apply" ? "saveError" : "loadError");
  }
}

export default function StudioGenerator(props: Props) {
  const { settings, companyId, agent } = props;
  return <GeneratorSession key={JSON.stringify([settings.baseUrl, settings.companyId, settings.userId,
    companyId, agent?.id, agent?.revision])} {...props} />;
}

function GeneratorSession({ settings, agent, companyId, onExit, onApplied, onUnauthorized, onDirtyChange }: Props) {
  const { locale, formatDate } = useI18n();
  const t = generatorText(locale);
  const s = studioMessages(locale);
  const f = flowText(locale);
  const api = studioGeneratorApi(settings, companyId, agent);
  const languages: StudioLanguage[] = agent?.draft.supportedLanguages ?? ["hy", "ru", "en"];
  const [options, setOptions] = useState<GeneratorOptions>();
  const [input, setInput] = useState<GeneratorInput>(() => ({
    language: agent?.draft.defaultLanguage ?? locale, name: "", prompt: "", materials: { bases: [], selected: [] },
    useModel: false, consent: false,
  }));
  const [proposal, setProposal] = useState<Proposal>();
  const [faqLines, setFaqLines] = useState<number[]>([]);
  const [failure, setFailure] = useState<Failure>();
  const [busy, setBusy] = useState<Stage>();
  const pending = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { name, prompt, language, useModel, consent, materials, faqMode = false } = input;
  const editing = !!agent && !!options?.workflowRevision;
  const sample = t(editing ? "sampleEdit" : "sample");
  const dirty = !!(name || prompt || materials.file || materials.spec || materials.bases.length || useModel || proposal || faqMode);
  const { discard, dialog } = useStudioConfirm();
  const reload = ["configuration_changed", "llm_unavailable"].includes(failure?.code ?? "");
  const blocked = reload || failure?.code === "denied";
  const needsConsent = useModel && options?.external;
  const invalidMapping = materials.spec?.operations.some(({ draft }) =>
    materials.selected.includes(draft.alias) && !isHttpsBase(draft.baseUrl) && !isHttpsBase(materials.spec!.baseUrl.trim()));
  const canPreview = !!options && !busy && !blocked &&
    (faqMode ? !agent && !useModel && !materials.spec && (!!materials.file || materials.bases.length > 0)
      : prompt.trim().length >= 5 && prompt.length <= 3000)
    && (!needsConsent || consent) && !invalidMapping && (!materials.spec || materials.selected.length > 0);

  async function run(stage: Stage, task: (signal: AbortSignal) => Promise<void>) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setFailure(undefined);
    setBusy(stage);
    try {
      await task(controller.signal);
    } catch (error) {
      if (controller.signal.aborted) return;
      const { status, code } = error instanceof StudioError ? error : { status: 0, code: "" };
      if (status === 401) onUnauthorized();
      const reason = status === 401 || status === 403 ? "denied"
        : status === 410 ? "expired" : status === 413 ? "invalid_file" : status === 429 ? "limit"
        : code === "duplicate_name" || code === "llm_unavailable" || code === "knowledge_limit" ? code
        : status === 409 || status === 412 || status === 404 ? "configuration_changed" : code;
      setFailure({ code: reason, stage });
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(undefined);
      }
    }
  }

  function load() {
    void run("options", async signal => {
      const next = await api.options(signal);
      signal.throwIfAborted();
      setInput(current => ({ ...current, consent: false, useModel: false,
        materials: { ...current.materials, bases: [] } }));
      setOptions(next);
      setProposal(undefined);
    });
  }
  const initialLoad = useEffectEvent(load);
  useEffect(() => {
    initialLoad();
    return () => { pending.current?.abort(); pending.current = null; };
  }, []);
  useEffect(() => {
    onDirtyChange(dirty || !!busy);
    return () => onDirtyChange(false);
  }, [dirty, busy, onDirtyChange]);
  useEffect(() => {
    if (!proposal) return;
    heading.current?.focus();
    const timer = window.setTimeout(() => setFailure({ code: "expired", stage: "apply" }),
      Math.max(0, Date.parse(proposal.expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [proposal]);

  function update(patch: Partial<GeneratorInput>) {
    setInput(current => ({ ...current, consent: false, ...patch }));
    if (!blocked) setFailure(undefined);
  }
  function updateMaterials(patch: Partial<Materials>) {
    update({ materials: { ...materials, ...patch } });
  }
  function upload(kind: "file" | "spec", file?: File) {
    if (kind === "file") {
      if (file && !fileSupported(file)) setFailure({ code: "invalid_file", stage: "upload" });
      else updateMaterials({ file });
      return;
    }
    if (!file) return updateMaterials({ spec: undefined, selected: [] });
    void run("upload", async signal => {
      if (file.size > openApiLimit) throw new StudioError(400, "spec_too_large");
      try {
        const source = await readUpload(file, signal, "text");
        signal.throwIfAborted();
        updateMaterials({ spec: { name: file.name, operations: parseOpenApi(source), baseUrl: "" }, selected: [] });
      } catch (error) {
        throw new StudioError(400, error instanceof Error && error.message === "spec_too_large"
          ? "spec_too_large" : "invalid_spec");
      }
    });
  }
  function preview() {
    if (!canPreview || !options) return;
    setInput(current => ({ ...current, consent: false }));
    void run("preview", async signal => {
      const next = await api.preview(options, faqMode ? { ...input, prompt: t("faqMode") } : input, signal);
      signal.throwIfAborted();
      setFaqLines([]);
      setProposal(next);
    });
  }
  function apply() {
    if (!proposal || failure || Date.parse(proposal.expiresAt) <= Date.now()) return;
    void run("apply", async signal => {
      const saved = await api.apply(proposal.proposalId, signal, faqLines);
      signal.throwIfAborted();
      onApplied(saved);
    });
  }

  const alert = failure && <div role="alert" className="as-alert">
    {errorText(failure, locale)}
    {(!options || reload) && failure.code !== "denied" &&
      <button disabled={!!busy} onClick={load}>{s("reload")}</button>}
  </div>;
  return <div className="sg-generator">
    {dialog}
    <header className="as-row as-top">
      <div className="as-identity">
        <button disabled={!!busy} onClick={() => discard(dirty, onExit)}>
          <span aria-hidden="true">←</span>{agent ? f("back") : t("back")}
        </button>
        <div>
          <h1 ref={heading} tabIndex={-1}>{t(proposal ? "review" : agent ? "edit" : "create")}</h1>
          {agent && <small>{agent.draft.name} {editing && " · " + f("workflow") + " v" + options?.workflowRevision}</small>}
        </div>
      </div>
    </header>
    {!options && (alert || <p role="status">{s("loading")}</p>)}
    {options && <div className="as-editor" aria-busy={!!busy}>
      {proposal ? <>
        <GeneratorPreview proposal={proposal} mappings={selectedTools(materials)} />
        {proposal.faqPreview && <div className="as-body"><FaqReview preview={proposal.faqPreview}
          selected={faqLines} change={setFaqLines} busy={!!busy} language={proposal.draft.defaultLanguage} /></div>}
      </> :
        <fieldset className="as-fields" disabled={!!busy || blocked}>
          <div className="as-body">
            <div className={agent ? "sg-single" : "sg-columns"}>
              <div className="sg-stack sg-description">
                <div className={agent ? "" : "as-pair"}>
                  {!agent && <label>{s("name")}
                    <input value={name} placeholder={t("optional")} maxLength={120}
                      onChange={e => update({ name: e.target.value })} />
                  </label>}
                  <label>{s(agent ? "messageLanguage" : "defaultLanguage")}
                    <select value={language} onChange={e => update({ language: e.target.value as StudioLanguage })}>
                      {languages.map(item => <option key={item} value={item}>{s(item)}</option>)}
                    </select>
                  </label>
                </div>
                {!agent && !materials.spec && <label className="as-check">
                  <input type="checkbox" checked={faqMode} onChange={e => update({ faqMode: e.target.checked, useModel: false })} />
                  {t("faqMode")}
                </label>}
                {faqMode ? <p className="as-hint">{t("faqHelp")}</p> : <>
                <div className="sg-stack">
                  <label>{t(editing ? "change" : "brief")}
                    <textarea rows={editing ? 4 : 6} value={prompt} placeholder={sample} maxLength={3000}
                      onChange={e => update({ prompt: e.target.value })} />
                  </label>
                  <div className="as-row">
                    {!prompt && <button className="as-secondary" onClick={() => update({ prompt: sample })}>{t("example")}</button>}
                    <small>{prompt.trim().length < 5 ? t("size") : prompt.length + " / 3000"}</small>
                  </div>
                  <small>{s("secrets")}</small>
                </div>
                <div className="sg-stack">
                  <h3>{t("engine")}</h3>
                  <div className="as-segment" role="group" aria-label={t("engine")}>
                    <button aria-pressed={!useModel} onClick={() => update({ useModel: false })}>{t("local")}</button>
                    <button disabled={!options.modelReady} aria-pressed={useModel}
                      onClick={() => update({ useModel: true })}>{t("company")}</button>
                  </div>
                  {!useModel && <small>{t("localInfo")} {!options.modelReady && t("unavailable")}</small>}
                  {useModel && options.model && <small>{s("model")} · {options.model}</small>}
                  {needsConsent && <label className="as-check as-notice">
                    <input type="checkbox" checked={consent} onChange={e => update({ consent: e.target.checked })} />
                    {t("consent")}
                  </label>}
                </div>
                </>}
              </div>
              {!agent && <GeneratorInputs value={materials} options={options} update={updateMaterials} upload={upload} faqMode={faqMode} />}
            </div>
          </div>
        </fieldset>}
      <footer className="as-footer">
        {alert}
        <div className="as-row">
          <div className="sg-note">
            <small>{t("draft")}</small>
            {proposal && <time dateTime={proposal.expiresAt}>{t("valid")} {formatDate(proposal.expiresAt, { timeStyle: "short" })}</time>}
          </div>
          <div className="as-actions">
            {proposal ? <>
              <button disabled={!!busy} onClick={() => {
                setProposal(undefined);
                if (!blocked) setFailure(undefined);
                heading.current?.focus();
              }}>{t("adjust")}</button>
              <button className="as-primary" disabled={!!busy || !!failure} onClick={apply}>
                {busy === "apply" ? s("saving") : t("save")}
              </button>
            </> : <>
              {busy === "preview" && <button onClick={() => {
                pending.current?.abort();
                pending.current = null;
                setBusy(undefined);
              }}>{s("cancel")}</button>}
              <button className="as-primary" disabled={!canPreview} onClick={preview}>
                {busy === "preview" ? t("previewing") : busy ? s("loading") : t("preview")}
                {!busy && <span aria-hidden="true">→</span>}
              </button>
            </>}
          </div>
        </div>
      </footer>
    </div>}
  </div>;
}

import { useStudioConfirm } from "./useStudioConfirm";
import { permits } from "./permissions";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import { useI18n } from "./i18n";
import type { RequestError } from "./api";
import type { AppSettings } from "./types";
import type { StudioAgent } from "./agentStudioApi";
import { studioMessages } from "./agentStudioMessages";
import { PhraseStatus } from "./StudioPhrases";
import { workflowApi } from "./studioFlowApi";
import { studioToolsApi } from "./studioToolsApi";
import { flowText, type FlowMessage } from "./studioFlowMessages";
import {
  arrange, emptyWorkflow, kindTitle, link, newNode, ports, portTitle, removeNode,
  type FlowIssue, type FlowKind, type FlowNode, type FlowPosition, type FlowRecord,
  type FlowSimulation, type WorkflowDocument,
} from "./studioFlowModel";
import { template, templates, type Template } from "./studioFlowTemplates";
import { StudioFlowCanvas } from "./StudioFlowCanvas";
import { FlowInspector, FlowVariables } from "./StudioFlowFields";
import { FlowTest } from "./StudioFlowTest";
import "./studioFlow.css";

type BuilderProps = {
  settings: AppSettings;
  agent: StudioAgent;
  onUnauthorized: () => void;
  onExit: () => void;
  onDirtyChange: (dirty: boolean) => void;
};
const panels = ["edit", "variables", "checks", "trace", "versions"] as const;
type Panel = typeof panels[number];
type Timeline = { past: WorkflowDocument[]; doc: WorkflowDocument; future: WorkflowDocument[] };
const timeline = (doc: WorkflowDocument): Timeline => ({ past: [], doc, future: [] });

function exportDocument(doc: WorkflowDocument) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], {type: "application/json"}));
  const a = document.createElement("a");
  a.href = url;
  a.download = "agent-workflow.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function StudioFlowBuilder({ settings, agent, onExit, onDirtyChange, onUnauthorized }: BuilderProps) {
  const { locale, formatDate } = useI18n();
  const t = flowText(locale);
  const s = studioMessages(locale);
  const api = workflowApi(settings, agent);
  const { ask, discard, dialog } = useStudioConfirm();
  const [aliases, setAliases] = useState<string[]>([]);
  const fetchAliases = useEffectEvent(async (signal: AbortSignal) => {
    try {
      const tools = permits(settings, "studioTools") ? await studioToolsApi(settings, agent).list(signal) : [];
      if (!signal.aborted) setAliases(tools.map(tool => tool.draft.alias));
    } catch {
      // Manual references and the offline simulator remain usable without the catalog.
      if (!signal.aborted) setAliases([]);
    }
  });
  useEffect(() => {
    const request = new AbortController();
    void fetchAliases(request.signal);
    return () => request.abort();
  }, [agent.companyId, agent.id, settings.baseUrl, settings.userId]);
  const [record, setRecord] = useState<FlowRecord | null>(null);
  const [history, setHistory] = useState(() => timeline(emptyWorkflow()));
  const { doc, past, future } = history;
  const [selected, setSelected] = useState("");
  const [panel, setPanel] = useState<Panel>("edit");
  const [clipboard, setClipboard] = useState<FlowNode | null>(null);
  const [fit, setFit] = useState(0);
  const [busy, setBusy] = useState(true);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState("");
  const [issues, setIssues] = useState<FlowIssue[] | null>(null);
  const [result, setResult] = useState<FlowSimulation | null>(null);
  const [testLanguage, setTestLanguage] = useState(agent.draft.defaultLanguage);
  const [cursor, setCursor] = useState(0);
  const [reload, setReload] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const inputs = useRef<string[]>([]);
  const selectedNode = doc.nodes.find(n => n.id === selected);
  const dirty = useMemo(() => !!record && JSON.stringify(doc) !== JSON.stringify(record.document ?? emptyWorkflow()), [doc, record]);
  const available = !busy && !agent.archived && !stale;
  const canWrite = available && permits(settings, "studioWorkflows", "write");
  const canPublish = available && permits(settings, "studioWorkflows.publish", "write");
  const canSimulate = available && permits(settings, "studioWorkflows.simulate", "write");
  const canSeePhraseStatus = permits(settings, "studioVoice") &&
    ["profile", "messages", "phrases", "settings"].every(section => permits(settings, "agentStudio." + section));
  const locked = !canWrite;
  const steps = useMemo(() => panel === "trace" ? result?.steps.slice(0, cursor + 1) ?? [] : [], [panel, result, cursor]);
  const protect = dirty || (!!record && busy);
  useEffect(() => {
    onDirtyChange(protect);
    function warn(e: BeforeUnloadEvent) { e.preventDefault(); e.returnValue = true; }
    if (protect) window.addEventListener("beforeunload", warn);
    return () => { window.removeEventListener("beforeunload", warn); onDirtyChange(false); };
  }, [onDirtyChange, protect]);

  function resetTest() {
    inputs.current = [];
    setResult(null);
    setCursor(0);
    setIssues(null);
  }
  function install(data: FlowRecord, resetSelection: boolean) {
    const next = data.document ?? emptyWorkflow();
    setRecord(data);
    setHistory(timeline(next));
    if (resetSelection) { setSelected(next.start); setFit(v => v + 1); }
    setStale(false);
    resetTest();
  }
  async function run(task: (signal: AbortSignal) => Promise<() => void>) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    try {
      const apply = await task(controller.signal);
      if (!controller.signal.aborted) apply();
    } catch (e) {
      if (controller.signal.aborted) return;
      const { status, code } = e as RequestError;
      if (status === 401) onUnauthorized();
      if (status === 412 || status === 404 || status === 409) { setStale(true); setError(t("stale")); }
      else if (status === 401 || status === 403) setError(s("noAccess"));
      else if (status === 413) setError(t("full"));
      else if (status === 400 || status === 422 || e instanceof SyntaxError) setError(t("invalid_workflow"));
      else if (code === "storage_unavailable") setError(s("offline"));
      else setError(record ? s("saveError") : s("loadError"));
    } finally {
      if (pending.current === controller) { pending.current = null; setBusy(false); }
    }
  }

  const load = useEffectEvent(() => {
    void run(async signal => {
      const data = await api.get(signal);
      return () => { install(data, true); setPanel("edit"); };
    });
  });
  useEffect(() => {
    load();
    return () => { pending.current?.abort(); pending.current = null; inputs.current = []; };
  }, [reload]);

  function change(next: WorkflowDocument, focus?: string, refit = false) {
    if (locked || next === doc) return;
    if (next.nodes.length > 256 || next.edges.length > 1024) { setError(t("full")); return; }
    setHistory({ past: [...past.slice(-59), doc], doc: next, future: [] });
    if (focus !== undefined) { setSelected(focus); setPanel("edit"); }
    if (refit) setFit(v => v + 1);
    setError("");
    resetTest();
  }
  function navigate(redo: boolean) {
    const target = redo ? future[0] : past.at(-1);
    if (!target || locked) return;
    setHistory(redo ? { past: [...past, doc], doc: target, future: future.slice(1) }
      : { past: past.slice(0, -1), doc: target, future: [doc, ...future] });
    if (!target.nodes.some(n => n.id === selected)) setSelected(target.start);
    setError("");
    resetTest();
  }
  function add(kind: FlowKind, point?: FlowPosition, source?: FlowNode) {
    if (locked || kind === "start") return;
    const n = newNode(doc, kind, source);
    const origin = doc.positions[selected] ?? { x: 0, y: 0 };
    let position = point ?? { x: origin.x, y: origin.y + 185 };
    if (!point) {
      const taken = Object.values(doc.positions);
      while (taken.some(p => Math.abs(p.x - position.x) < 205 && Math.abs(p.y - position.y) < 165))
        position = { ...position, y: position.y + 180 };
    }
    let next = { ...doc, nodes: [...doc.nodes, n], positions: { ...doc.positions, [n.id]: position } };
    if (!source && !point && selectedNode) {
      const options = ports(selectedNode);
      const outlet = options.find(p => !doc.edges.some(e => e.from === selected && e.port === p)) ??
        (options.length === 1 && kind !== "end" ? options[0] : undefined);
      if (outlet) {
        const old = doc.edges.find(e => e.from === selected && e.port === outlet);
        next = link(next, selected, outlet, n.id);
        if (old && ports(n).length) next = link(next, n.id, ports(n)[0], old.to);
        next = arrange(next);
      }
    }
    change(next, n.id, !point);
  }
  function remove() {
    if (!locked && selectedNode && selectedNode.kind !== "start") {
      ask(t("delete"), t("removeStep"), () => change(removeNode(doc, selected), doc.start, true));
    }
  }
  const keyAction = useEffectEvent((e: KeyboardEvent) => {
    if (locked || dialog || e.defaultPrevented || !(e.target instanceof Element) ||
        e.target.closest("textarea,input,select,dialog,[contenteditable=true]")) return;
    if (e.ctrlKey || e.metaKey) {
      const key = e.key.toLowerCase();
      if (key === "z" || key === "y") navigate(key === "y" || e.shiftKey);
      else if (key === "c" && selectedNode && selectedNode.kind !== "start" && !window.getSelection()?.toString()) setClipboard(selectedNode);
      else if (key === "v" && clipboard) add(clipboard.kind, undefined, clipboard);
      else if (key === "s") persist("save");
      else return;
    } else if (e.key === "Delete" && panel === "edit") remove();
    else return;
    e.preventDefault();
  });
  useEffect(() => {
    function handler(event: KeyboardEvent) { keyAction(event); }
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  function persist(action: "save" | "publish" | "rollback", source?: number) {
    if (!record || (action === "save" ? !canWrite : !canPublish || dirty || !record.revision)) return;
    void run(async signal => {
      if (action === "publish" && canWrite) {
        const checked = await api.validate(signal, doc);
        if (checked.issues.length) return () => { setIssues(checked.issues); setPanel("checks"); };
      }
      const saved = action === "save" ? await api.save(signal, doc, record.revision)
        : action === "publish" ? await api.publish(signal, record.revision)
        : await api.rollback(signal, record.revision, source!);
      return () => install(saved, action === "rollback");
    });
  }
  function check(test: boolean, replies: string[] = []) {
    if (test ? !canSimulate : !canWrite) return;
    void run(async signal => {
      if (canWrite) {
        const checked = await api.validate(signal, doc);
        if (!test || checked.issues.length) return () => {
          setIssues(checked.issues); setPanel("checks");
        };
      }
      const trace = await api.simulate(signal, doc, replies, testLanguage);
      return () => {
        setIssues([]); setPanel("trace"); setResult(trace); setCursor(trace.steps.length - 1);
        inputs.current = replies;
      };
    });
  }
  function importFile(f: File) {
    if (locked) return;
    if (f.size > 1024 * 1024) { setError(t("full")); return; }
    void run(async signal => {
      const body = await f.text();
      // Send the original input to the strict parser before JSON.parse can discard duplicate properties.
      const checked = await api.validate(signal, body);
      const imported: WorkflowDocument = JSON.parse(body);
      return () => ask(t("replace"), t("replaceCanvas"), () => {
        change(imported, imported.start, true);
        setIssues(checked.issues);
        if (checked.issues.length) setPanel("checks");
      });
    });
  }
  function replace(name: Template) {
    const apply = () => {
      const next = template(name, locale);
      change(next, next.start, true);
    };
    if (dirty || record?.document) ask(t("replace"), t("replaceCanvas"), apply);
    else apply();
  }

  const fields = { doc, locale, disabled: locked, onChange: change };
  return <section className="wf-builder" aria-label={t("workflow")}>
    {dialog}
    <div className="as-row wf-heading">
      <div className="as-actions">
        <button type="button" disabled={busy && !!record} onClick={() => discard(dirty, onExit)}>
          <span aria-hidden="true">←</span>{t("back")}
        </button>
        <div><h2>{agent.draft.name}</h2>
          <small>{t("workflow")} · {t("simulation")} {record && " · v" + record.revision}
            {dirty ? " · " + s("editing") : record?.versions[0] && " · " + t(record.versions[0].action)}</small>
        </div>
      </div>
      {record && <div className="as-actions">
        <button type="button" disabled={locked} onClick={() => check(false)}><span aria-hidden="true">✓</span>{t("validate")}</button>
        <button type="button" className="wf-run" disabled={!canSimulate} onClick={() => check(true)}><span aria-hidden="true">▷</span>{t("run")}</button>
        <button type="button" className="as-primary" disabled={locked || (!dirty && !!record.revision)} onClick={() => persist("save")}>
          {s("save")}
        </button>
      </div>}
    </div>
    {error && <div className="as-alert" role="alert">{error}
      {(!record || stale) && <button type="button" onClick={() => discard(dirty, () => setReload(r => r + 1))}>{s("reload")}</button>}
    </div>}
    {!record ? busy && <p role="status">{s("loading")}</p> : <>
      <div className="wf-tools">
        <select aria-label={t("preset")} value="" disabled={locked} onChange={e => replace(e.target.value as Template)}>
          <option value="" disabled>{t("preset")}</option>
          {templates.map(name => <option key={name} value={name}>{t(name)}</option>)}
        </select>
        <button type="button" className="wf-icon" title={t("undo")} aria-label={t("undo")} disabled={locked || !past.length} onClick={() => navigate(false)}>↶</button>
        <button type="button" className="wf-icon" title={t("redo")} aria-label={t("redo")} disabled={locked || !future.length} onClick={() => navigate(true)}>↷</button>
        <button type="button" className="wf-icon" title={t("copy")} aria-label={t("copy")} disabled={locked || !selectedNode || selectedNode.kind === "start"} onClick={() => setClipboard(selectedNode!)}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V3H3v12h2"/></svg>
        </button>
        <button type="button" className="wf-icon" title={t("paste")} aria-label={t("paste")} disabled={locked || !clipboard} onClick={() => clipboard && add(clipboard.kind, undefined, clipboard)}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="8" y="2" width="8" height="5" rx="1"/><path d="M8 5H4v16h16V5h-4M8 12h8M8 16h5"/></svg>
        </button>
        <button type="button" disabled={locked} onClick={() => change(arrange(doc), undefined, true)}>{t("layout")}</button>
        <span className="wf-spacer" />
        <input type="file" ref={file} aria-label={t("import")} accept=".json,application/json" hidden onChange={e => {
          const f = e.target.files?.[0]; e.target.value = ""; if (f) importFile(f);
        }} />
        <button type="button" disabled={locked} onClick={() => file.current?.click()}>{t("import")}</button>
        <button type="button" onClick={() => exportDocument(doc)}>{t("export")}</button>
      </div>
      <div className="wf-content">
        <ReactFlowProvider>
          <StudioFlowCanvas {...fields} selected={selected} issues={issues ?? []} steps={steps} fit={fit} onAdd={add}
            onSelect={id => { setSelected(id); setPanel("edit"); }} />
        </ReactFlowProvider>
        <aside className="wf-side">
          <div role="group" className="as-tabs wf-tabs" aria-label={t("workflow")}>
            {panels.map(key => <button type="button" key={key} aria-pressed={panel === key} onClick={() => setPanel(key)}>
              {t(key)}{key === "checks" && !!issues?.length && " (" + issues.length + ")"}
            </button>)}
          </div>
          <div className="wf-panel" key={panel}>
            {panel === "edit" && (selectedNode
              ? <FlowInspector {...fields} key={selectedNode.id} node={selectedNode} aliases={aliases} onDelete={remove}
                  onDuplicate={() => add(selectedNode.kind, undefined, selectedNode)} onVariables={() => setPanel("variables")} />
              : <p className="as-hint">{t("select")}</p>)}
            {panel === "variables" && <FlowVariables {...fields} />}
            {panel === "checks" && <div className="wf-stack">
              {issues == null ? <p>{t("checkHint")}</p> : !issues.length ? <p className="wf-pass" role="status">{t("pass")}</p> :
                issues.map((issue, i) => {
                  const n = doc.nodes.find(item => item.id === issue.nodeId);
                  return <button key={i} className="wf-issue" type="button" disabled={!n} onClick={() => {
                    if (n) { setSelected(n.id); setPanel("edit"); }
                  }}>
                    {n && <strong>{n.label || kindTitle(n.kind, locale)}</strong>}
                    {t(issue.code as FlowMessage)} {issue.detail && issue.code === "missing_port" && n && portTitle(issue.detail, locale, n)}
                  </button>;
                })}
            </div>}
            {panel === "trace" && <FlowTest doc={doc} locale={locale} result={result} cursor={cursor} disabled={!canSimulate}
              key={testLanguage} language={testLanguage} onLanguage={language => { setTestLanguage(language); resetTest(); }}
              onCursor={setCursor} onReset={() => check(true)} onReply={value => check(true, [...inputs.current, value])} />}
            {panel === "versions" && <div className="wf-stack">
              <p className="as-hint">{t("internal")}</p>
              <button type="button" className="as-primary" disabled={!canPublish || dirty || !record.revision || record.versions[0]?.action === "published"}
                onClick={() => persist("publish")}>{t("publish")}</button>
              {canSeePhraseStatus && !!agent.draft.commonPhrases?.length && !agent.archived && <>
                {agent.draft.processingMode === "approvedExternal" && <p className="as-hint">{s("phraseAuto")}</p>}
                <PhraseStatus key={record.revision} settings={settings} agent={agent} onUnauthorized={onUnauthorized} compact />
              </>}
              {!record.versions.length ? <p>{t("noVersions")}</p> : dirty && <p>{t("checkSaved")}</p>}
              {record.versions.map(v => <div className="wf-version" key={v.revision}>
                <strong>v{v.revision} · {t(v.action)}</strong>
                <small>{formatDate(v.occurredAt, { dateStyle: "medium", timeStyle: "short" })} · {s("user")} #{v.actorUserId}</small>
                {v.revision === record.revision ? <small>{t("current")}</small> :
                  <button type="button" disabled={!canPublish || dirty} onClick={() => ask(t("restore"), t("rollback"), () => persist("rollback", v.revision))}>{t("rollback")}</button>}
              </div>)}
            </div>}
          </div>
        </aside>
      </div>
    </>}
  </section>;
}

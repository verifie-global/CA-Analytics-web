import { useStudioConfirm } from "./useStudioConfirm";
import { permits } from "./permissions";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useI18n } from "./i18n";
import type { AppSettings } from "./types";
import { StudioError, type StudioAgent } from "./agentStudioApi";
import { studioMessages } from "./agentStudioMessages";
import { apiError, apiText, type ApiLabel } from "./studioApiMessages";
import { cleanDraft, RequestFields, ResponseFields, SecurityFields } from "./StudioApiFields";
import { StudioApiImport, type ImportedOperation } from "./StudioApiImport";
import { StudioApiTest } from "./StudioApiTest";
import { emptyTool, studioToolsApi, type StudioTool, type ToolDraft } from "./studioToolsApi";
import "./studioApiBuilder.css";

type Props = {
  agent: StudioAgent;
  settings: AppSettings;
  onExit: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onUnauthorized: () => void;
};
type Editor = ImportedOperation & { original: StudioTool | null; secret: string };
const sections = ["request", "security", "mapping", "test"] as const;
type Tab = typeof sections[number];
const credentialFields = ["auth", "baseUrl", "path", "method", "headerName", "username"] as const;

function editorFor(tool: StudioTool | null, source?: ImportedOperation): Editor {
  return { original: tool, draft: tool?.draft ?? source?.draft ?? emptyTool(),
    secret: "", example: source?.example ?? {}, warnings: source?.warnings ?? [] };
}

function errorTab(code: ApiLabel): Tab | null {
  switch (code) {
    case "invalid_auth": case "invalid_secret": case "secret_required": return "security";
    case "invalid_mock": case "invalid_outputs": case "invalid_policy": return "mapping";
    case "invalid_headers": case "invalid_url": case "invalid_query": case "invalid_path":
    case "invalid_alias": case "duplicate_alias": case "invalid_operation": case "invalid_body":
    case "invalid_template": return "request";
    default: return null;
  }
}

export function StudioApiBuilder(props: Props) {
  const { baseUrl, companyId, userId } = props.settings;
  return <Workspace key={JSON.stringify([baseUrl, companyId, userId, props.agent.companyId, props.agent.id])} {...props} />;
}

function Workspace({ agent, settings, onExit, onDirtyChange, onUnauthorized }: Props) {
  const { locale } = useI18n();
  const t = apiText(locale);
  const s = studioMessages(locale);
  const api = studioToolsApi(settings, agent);
  const canWrite = !agent.archived && permits(settings, "studioTools", "write");
  const canImport = !agent.archived && permits(settings, "studioTools.import", "write");
  const canTest = !agent.archived && permits(settings, "studioTools.test", "write");
  const [tools, setTools] = useState<StudioTool[]>();
  const [imports, setImports] = useState<ImportedOperation[]>([]);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [tab, setTab] = useState<Tab>("request");
  const [reload, setReload] = useState(0);
  const [error, setError] = useState<ApiLabel>();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const original = editor?.original;
  const draft = editor?.draft;
  const dirty = !!editor && (!!editor.secret || JSON.stringify(draft) !== JSON.stringify(original?.draft ?? emptyTool()));
  const stale = error === "stale_revision";
  const reusable = !!original?.hasSecret && !!draft && credentialFields.every(key => draft[key] === original.draft[key]);

  function open(next: Editor | null) {
    setEditor(next);
    setTab("request");
    setSaved(false);
    setError(undefined);
  }

  function fail(reason: unknown) {
    if (!(reason instanceof StudioError)) { setError("failed"); return; }
    if (reason.status === 401) onUnauthorized();
    const key = reason.status === 412 ? "stale_revision" :
      reason.status === 401 || (reason.status === 403 && reason.code !== "endpoint_denied")
        ? "forbidden" : apiError(reason.code);
    setError(key);
    const target = errorTab(key);
    if (target) setTab(target);
  }

  const load = useEffectEvent(async (signal: AbortSignal) => {
    try {
      const list = await api.list(signal);
      if (signal.aborted) return;
      setTools(list);
      const first = list.find(item => item.id === original?.id) ?? list[0];
      open(first ? editorFor(first) : null);
    } catch (reason) {
      if (!signal.aborted) fail(reason);
    }
  });

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => { controller.abort(); pending.current?.abort(); };
  }, [reload]);

  useEffect(() => {
    onDirtyChange(dirty || busy);
    return () => onDirtyChange(false);
  }, [dirty, busy, onDirtyChange]);

  const { discard, dialog } = useStudioConfirm();
  function leave(proceed: () => void) {
    if (!busy) discard(dirty, proceed);
  }
  function refresh() {
    leave(() => {
      setError(undefined);
      setTools(undefined);
      setReload(n => n + 1);
    });
  }

  function change(patch: Partial<ToolDraft>) {
    setEditor(current => current && {
      ...current, draft: { ...current.draft, ...patch },
      secret: credentialFields.some(key => key in patch && patch[key] !== current.draft[key]) ? "" : current.secret,
    });
    setSaved(false);
    if (!stale) setError(undefined);
  }

  async function save() {
    if (!canWrite || !editor || busy || stale || !dirty || pending.current) return;
    const payload = cleanDraft(editor.draft);
    if (!payload.alias.trim()) { setTab("request"); setError("invalid_alias"); return; }
    if (!payload.baseUrl.trim()) { setTab("request"); setError("invalid_url"); return; }
    if (payload.operation === "sensitive" && payload.auth === "none") {
      setTab("security"); setError("invalid_auth"); return;
    }
    if (original?.hasSecret && !reusable && payload.auth !== "none" && !editor.secret) {
      setTab("security"); setError("reenter"); return;
    }
    if (!Number.isInteger(payload.mockStatus)) { setTab("mapping"); setError("invalid_mock"); return; }
    if (!Number.isInteger(payload.timeoutSeconds) || !Number.isInteger(payload.retries)) {
      setTab("mapping"); setError("invalid_policy"); return;
    }
    const controller = new AbortController();
    pending.current = controller;
    const signal = controller.signal;
    setError(undefined);
    setBusy(true);
    try {
      const result = await api.save(payload, editor.secret, editor.original, signal);
      if (signal.aborted) return;
      setTools(old => [result, ...(old ?? []).filter(item => item.id !== result.id)]);
      setEditor({ ...editorFor(result), example: editor.example });
      setSaved(true);
    } catch (reason) {
      if (!signal.aborted) fail(reason);
    } finally {
      pending.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }

  const alert = error && <div className="as-alert" role="alert">
    {t(error)}
    {(!tools || stale) && <button onClick={refresh}>{s("reload")}</button>}
  </div>;
  return <div className="sb-builder">
    {dialog}
    <header className="as-row as-top">
      <div className="as-identity">
        <button disabled={busy} onClick={() => leave(onExit)}>
          <span aria-hidden="true">←</span>{t("back")}
        </button>
        <div className="as-truncate"><h1>API Builder</h1><small>{agent.draft.name}</small></div>
      </div>
      <div className="as-actions">
        <button disabled={!canImport || !tools || busy} aria-pressed={!editor} onClick={() => leave(() => open(null))}>
          {t("importer")}{imports.length > 0 && <span aria-hidden="true">· {imports.length}</span>}
        </button>
        <button className="as-primary" disabled={!canWrite || !tools || busy} onClick={() => leave(() => open(editorFor(null)))}>
          <span aria-hidden="true">+</span>{t("addTool")}
        </button>
      </div>
    </header>
    {!tools ? alert || <p role="status">{s("loading")}</p> :
      <div className={"as-layout" + (tools.length ? "" : " sb-single")}>
        {tools.length > 0 && <aside className="as-catalog" aria-label={t("catalog")}>
          <h3>{t("catalog")} · {tools.length}</h3>
          <div className="as-list">
            {tools.map(item => <button key={item.id} disabled={busy} aria-current={item.id === original?.id}
              onClick={() => { if (item.id !== original?.id) leave(() => open(editorFor(item))); }}>
              <span className="sb-method" data-method={item.draft.method}>{item.draft.method}</span>
              <span className="as-truncate"><strong>{item.draft.alias}</strong><small>{item.draft.path}</small></span>
            </button>)}
          </div>
        </aside>}
        {!editor || !draft ? <div className="as-editor">
          {!canImport && <p className="as-hint">{t("empty")}</p>}
          {canImport && <StudioApiImport api={api} operations={imports} loaded={setImports} onUnauthorized={onUnauthorized}
            choose={item => open(editorFor(null, item))} />}
        </div> : <div className="as-editor">
          <header className="as-row as-editor-head">
            <div className="as-identity">
              <span className="sb-method" data-method={draft.method}>{draft.method}</span>
              <div className="as-truncate"><h2>{draft.alias || t("addTool")}</h2></div>
            </div>
            <small>{original ? s("revision") + " " + original.revision : s("draft")}</small>
          </header>
          <div className="as-tabs" role="group" aria-label={t("settings")}>
            {sections.map(key => <button key={key} aria-pressed={tab === key} disabled={busy || (!canTest && key === "test")}
              onClick={() => { setTab(key); setSaved(false); }}>{t(key)}</button>)}
          </div>
          <div className="as-body">
            {tab === "test" ? (!original || dirty ? <p className="as-notice">{t("saveFirst")}</p> :
              canTest && !stale && <StudioApiTest key={original.id + original.revision} api={api} tool={original} running={setBusy}
                example={editor.example} onUnauthorized={onUnauthorized} onStale={() => setError("stale_revision")} />) :
              <fieldset className="as-fields" disabled={!canWrite || busy || stale}>
                {editor.warnings.length > 0 && <p className="as-notice">{editor.warnings.map(w => t(w)).join(" ")}</p>}
                {tab === "request" && <RequestFields draft={draft} change={change} />}
                {tab === "security" && <SecurityFields draft={draft} change={change} secret={editor.secret}
                  reusable={reusable} onSecret={secret => {
                    setSaved(false);
                    if (!stale) setError(undefined);
                    setEditor(item => item && { ...item, secret });
                  }} />}
                {tab === "mapping" && <ResponseFields draft={draft} change={change} />}
              </fieldset>}
          </div>
          {(tab !== "test" || dirty || error) && <footer className="as-footer">
            {alert}
            <div className="as-row">
              <span className="as-hint" role="status">{busy ? s("saving") : saved ? t("saved") :
                dirty ? s("editing") : null}</span>
              <div className="as-actions">
                {dirty && <button disabled={busy}
                  onClick={() => leave(() => open(original ? editorFor(original) : null))}>{s("discard")}</button>}
                <button className="as-primary" disabled={!canWrite || busy || !dirty || stale} onClick={() => void save()}>
                  {t("save")}
                </button>
              </div>
            </div>
          </footer>}
        </div>}
      </div>}
  </div>;
}

import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";
import { StudioError } from "./agentStudioApi";
import { apiError, apiText, type ApiLabel } from "./studioApiMessages";
import type { StudioTool, ToolDraft, ToolResult, ToolRun, studioToolsApi } from "./studioToolsApi";

type Props = {
  tool: StudioTool;
  api: ReturnType<typeof studioToolsApi>;
  example: Record<string, string>;
  running: (busy: boolean) => void;
  onUnauthorized: () => void;
  onStale: () => void;
};

function variables(d: ToolDraft) {
  const names = new Set<string>();
  for (const value of [d.path, d.body, ...d.query.map(p => p.value), ...d.headers.map(p => p.value)]) {
    for (const match of value.matchAll(/\{\{([A-Za-z][A-Za-z0-9_]{0,47})(?::(?:integer|boolean|number))?\}\}/g)) {
      names.add(match[1]);
    }
  }
  return Array.from(names);
}

function Result({ result }: { result: ToolResult }) {
  const t = apiText(useI18n().locale);
  const outcome = result.outcome === "success" || result.outcome === "error" ? result.outcome : "unknown";
  const outputs = Object.entries(result.variables ?? {});
  return <section className="sb-result" data-outcome={outcome} aria-live="polite">
    <div className="as-row">
      <h3>{t(outcome)}</h3>
      <div className="as-actions">
        {result.status != null && <strong>HTTP {result.status}</strong>}
        <small>{result.elapsedMs} {t("ms")}</small>
        <small>{t("attempts")} · {result.attempts}</small>
      </div>
    </div>
    {result.error && <p className="as-hint">{t(apiError(result.error))}</p>}
    {outputs.length > 0 && <>
      <h3>{t("outputs")}</h3>
      <dl>{outputs.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
    </>}
    {result.responseBody && <><h3>{t("responsePreview")}</h3><pre>{result.responseBody}</pre></>}
    {(result.requestUrl || result.requestBody) && <details>
      <summary>{t("requestPreview")}</summary>
      <pre>{[result.requestUrl, result.requestBody].filter(Boolean).join("\n")}</pre>
    </details>}
  </section>;
}

export function StudioApiTest({ tool, api, running, example, onUnauthorized, onStale }: Props) {
  const t = apiText(useI18n().locale);
  const [mode, setMode] = useState<ToolRun["mode"]>("mock");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiLabel>();
  const [answer, setAnswer] = useState<ToolResult>();
  const [values, setValues] = useState(() => Object.fromEntries(variables(tool.draft)
    .map(name => [name, Object.hasOwn(example, name) ? example[name] : ""])));
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const entries = Object.entries(values);
  const { method, baseUrl, path, auth } = tool.draft;
  const sandbox = mode === "sandbox";
  const missing = sandbox && auth !== "none" && !tool.hasSecret;
  const blocked = missing || (sandbox && (!confirmed || answer?.outcome === "unknown" || error === "unknown")) ||
    busy || entries.some(([, v]) => !v.trim());
  function reset() { setConfirmed(false); setError(undefined); setAnswer(undefined); }
  async function run() {
    if (blocked || pending.current) return;
    reset();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    running(true);
    const { signal } = controller;
    try {
      const result = await api.run(tool, {
        revision: tool.revision, requestId: crypto.randomUUID(), mode, variables: values,
        confirmed: sandbox && confirmed,
      }, signal);
      if (!signal.aborted) setAnswer(result);
    } catch (reason) {
      if (signal.aborted) return;
      if (reason instanceof StudioError && reason.status === 401) onUnauthorized();
      if (reason instanceof StudioError && (reason.status === 412 || reason.code === "stale_revision")) onStale();
      else if (sandbox && method !== "GET" && (!(reason instanceof StudioError) || !reason.status || reason.status >= 500))
        setError("unknown");
      else setError(reason instanceof StudioError ? apiError(reason.code) : "failed");
    } finally {
      if (!signal.aborted) { setBusy(false); running(false); }
      pending.current = null;
    }
  }
  return <>
    <fieldset className="as-fields" disabled={busy}>
      <div className="as-segment" role="group" aria-label={t("testMode")}>
        {(["mock", "sandbox"] as const).map(key => <button key={key} aria-pressed={mode === key}
          onClick={() => { if (mode !== key) { reset(); setMode(key); } }}>{t(key)}</button>)}
      </div>
      <p className={sandbox ? "as-alert" : "as-notice"}>{t(sandbox ? "sandboxHint" : "testHint")}</p>
      <div className="sb-target"><span className="sb-method" data-method={method}>{method}</span>
        <code>{baseUrl.replace(/\/$/, "") + path}</code>
      </div>
      {entries.length ? <>
        <h3>{t("input")}</h3>
        <div className="sb-inputs">{entries.map(([key, value]) => <label key={key}>{key}
          <input value={value} required dir="auto" autoComplete="off" maxLength={2048}
            onChange={e => { reset(); setValues({ ...values, [key]: e.target.value }); }} />
        </label>)}</div>
      </> : <p className="as-hint">{t("noInput")}</p>}
      {missing ? <p className="as-alert">{t("secret_required")}</p> :
        sandbox && <label className="as-check">
          <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
          {t("confirm")}
        </label>}
      <div className="as-actions">
        <button className="as-primary" disabled={blocked} onClick={() => void run()}>
          {busy ? t("running") : t("run")}
        </button>
      </div>
    </fieldset>
    {error && <p className="as-alert" role="alert">{t(error)}</p>}
    {answer?.outcome === "error" && tool.draft.errorMessage && <p className="as-notice">{tool.draft.errorMessage}</p>}
    {answer && <Result result={answer} />}
  </>;
}

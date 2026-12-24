import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";
import { studioMessages } from "./agentStudioMessages";
import { apiError, apiText, type ApiLabel } from "./studioApiMessages";
import { sampleSpec, type studioToolsApi } from "./studioToolsApi";
import { StudioError } from "./agentStudioApi";

export type ImportedOperation = ReturnType<typeof import("./studioOpenApi").parseOpenApi>[number];
type Props = {
  operations: ImportedOperation[];
  loaded: (operations: ImportedOperation[]) => void;
  choose: (item: ImportedOperation) => void;
  api: ReturnType<typeof studioToolsApi>;
  onUnauthorized: () => void;
};

export function StudioApiImport({ operations, loaded, choose, api, onUnauthorized }: Props) {
  const { locale } = useI18n();
  const t = apiText(locale);
  const s = studioMessages(locale);
  const [source, setSource] = useState<"file" | "paste" | "URL">("file");
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiLabel>();
  const pending = useRef<AbortController | null>(null);
  const fileField = useRef<HTMLInputElement>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function inspect(input: string | File, fromUrl = false) {
    if (pending.current) return;
    setBusy(true);
    setError(undefined);
    const controller = new AbortController();
    pending.current = controller;
    const signal = controller.signal;
    try {
      const { parseOpenApi, openApiLimit } = await import("./studioOpenApi");
      if (signal.aborted) return;
      if (typeof input !== "string" && input.size > openApiLimit) throw Error("spec_too_large");
      const raw = fromUrl ? await api.importUrl(url.trim(), signal)
        : typeof input === "string" ? input : await input.text();
      if (signal.aborted) return;
      const list = parseOpenApi(raw, fromUrl ? url.trim() : undefined);
      if (!list.length) throw Error("invalid_spec");
      setText("");
      setUrl("");
      setFilter("");
      loaded(list);
    } catch (reason) {
      if (signal.aborted) return;
      if (reason instanceof StudioError) {
        if (reason.status === 401) onUnauthorized();
        setError(apiError(reason.code));
      } else if (reason instanceof Error && reason.message === "spec_too_large") setError("spec_too_large");
      else setError(reason instanceof DOMException ? "readFailed" : "invalid_spec");
    } finally {
      if (!signal.aborted) setBusy(false);
      pending.current = null;
    }
  }

  if (operations.length) {
    const rows = operations.filter(({ draft: d }) =>
      [d.method, d.path, d.alias, d.description].join(" ").toLowerCase().includes(filter.trim().toLowerCase()));
    return <section className="as-body">
      <div className="as-row">
        <h2>{t("operations")} · {operations.length}</h2>
        <button onClick={() => loaded([])}>{t("reset")}</button>
      </div>
      <p className="as-hint">{t("reviewHint")}</p>
      <input type="search" aria-label={t("search")} placeholder={t("search")} value={filter}
        onChange={e => setFilter(e.target.value)} />
      <div className="sb-operations">
        {rows.map((item, index) => <button key={index} aria-label={item.draft.method + " " + item.draft.path}
          onClick={() => choose(item)}>
          <span className="sb-method" data-method={item.draft.method}>{item.draft.method}</span>
          <span className="as-truncate"><strong>{item.draft.path}</strong><small>{item.draft.alias}</small></span>
          <span aria-hidden="true">›</span>
        </button>)}
        {!rows.length && <p className="as-hint">{t("empty")}</p>}
      </div>
    </section>;
  }

  return <section className="as-body">
    <div className="as-row">
      <h2>{t("importTitle")}</h2>
      <button disabled={busy} onClick={() => void inspect(sampleSpec)}>{t("example")}</button>
    </div>
    <p className="as-hint">{t("importHint")}</p>
    <fieldset className="as-fields" disabled={busy}>
      <div className="as-segment" role="group" aria-label={t("source")}>
        {(["file", "paste", "URL"] as const).map(key => <button key={key} aria-pressed={key === source}
          onClick={() => { setSource(key); setError(undefined); }}>{key === "URL" ? key : t(key)}</button>)}
      </div>
      {source === "file" ? <div className="sb-upload" onDragOver={e => e.preventDefault()} onDrop={e => {
        e.preventDefault();
        const file = e.dataTransfer.files[0];
        if (file) void inspect(file);
      }}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
          strokeLinecap="round" strokeLinejoin="round" width="32" height="32" aria-hidden="true">
          <path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4M12 15V3m-5 5 5-5 5 5" />
        </svg>
        <p>{t("upload")}</p>
        <button className="as-primary" onClick={() => fileField.current?.click()}>{t("chooseFile")}</button>
        <input type="file" ref={fileField} hidden accept=".json,.yaml,.yml" aria-label={t("file")}
          onChange={e => {
            const file = e.target.files?.[0];
            if (file) void inspect(file);
            e.target.value = "";
          }} />
      </div> : <>
        {source === "paste" ? <label>{t("spec")}
          <textarea className="sb-code" rows={9} spellCheck={false} maxLength={1048576} value={text}
            onChange={e => setText(e.target.value)} />
        </label> : <label>{t("importUrl")}
          <input autoComplete="off" type="url" value={url} maxLength={2048} placeholder="https://api.example.com/openapi.json"
            onChange={e => setUrl(e.target.value)} />
          <small>{t("urlHint")}</small>
        </label>}
        <div className="as-actions">
          <button className="as-primary" disabled={source === "paste" ? !text.trim() : !url.trim()}
            onClick={() => void inspect(text, source === "URL")}>{t("inspect")}</button>
        </div>
      </>}
    </fieldset>
    {busy && <p role="status">{s("loading")}</p>}
    {error && <p className="as-alert" role="alert">{t(error)}</p>}
  </section>;
}

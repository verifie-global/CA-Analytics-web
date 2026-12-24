import { useI18n } from "./i18n";
import { apiText } from "./studioApiMessages";
import type { ToolDraft } from "./studioToolsApi";

type Fields = { draft: ToolDraft; change: (patch: Partial<ToolDraft>) => void };
const operations = { GET: "read", POST: "create", PUT: "update", PATCH: "update", DELETE: "delete" } as const;
const authMethods = ["none", "apiKey", "bearer", "basic", "oauth2", "custom"] as const;
const withBody = (method: ToolDraft["method"]) => method !== "GET" && method !== "DELETE";

function Pairs({ kind, draft, change }: Fields & { kind: "query" | "headers" | "outputs" }) {
  const t = apiText(useI18n().locale);
  const pairs = draft[kind];
  const output = kind === "outputs";
  const key = output ? t("variable") : t("key");
  const value = output ? "JSON Pointer" : t("value");
  return <div className="sb-pairs" role="group" aria-label={t(kind)}>
    <div className="as-row">
      <h3>{t(kind)}</h3>
      <button type="button" disabled={pairs.length >= 32} aria-label={t("add") + " · " + t(kind)}
        onClick={() => change({ [kind]: [...pairs, { name: "", value: "" }] })}>
        <span aria-hidden="true">+</span> {t("add")}
      </button>
    </div>
    {output && <p className="as-hint">{t("outputsHint")}</p>}
    {pairs.map((pair, i) => {
      const update = (name: string, value: string) =>
        change({ [kind]: pairs.map((p, index) => index === i ? { name, value } : p) });
      return <div className="sb-pair" key={i}>
        <input aria-label={key + " " + (i + 1)} placeholder={output ? "result" : kind === "headers" ? "X-Locale" : "date"}
          spellCheck={false} value={pair.name} maxLength={output ? 48 : 64}
          onChange={e => update(e.target.value, pair.value)} />
        <input aria-label={value + " " + (i + 1)} placeholder={output ? "/data/id" : kind === "headers" ? "en" : "{{date}}"}
          spellCheck={false} value={pair.value} maxLength={output ? 512 : 1024}
          onChange={e => update(pair.name, e.target.value)} />
        <button type="button" aria-label={t("remove") + " " + (i + 1)}
          onClick={() => change({ [kind]: pairs.filter((_, index) => index !== i) })}>×</button>
      </div>;
    })}
  </div>;
}

export function RequestFields({ draft, change }: Fields) {
  const t = apiText(useI18n().locale);
  const operation = operations[draft.method];
  return <>
    <div className="as-pair">
      <label>{t("alias")}
        <input value={draft.alias} maxLength={160} spellCheck={false} placeholder="reservation.request"
          onChange={e => change({ alias: e.target.value })} />
        <small>{t("aliasHint")}</small>
      </label>
      <label>{t("operation")}
        <select value={draft.operation} onChange={e => change({ operation: e.target.value as ToolDraft["operation"] })}>
          <option value={operation}>{t(operation)}</option>
          {draft.method !== "GET" && <option value="sensitive">{t("sensitive")}</option>}
        </select>
      </label>
    </div>
    <label>{t("description")}
      <textarea rows={2} maxLength={1000} value={draft.description} onChange={e => change({ description: e.target.value })} />
    </label>
    <div className="sb-method-row">
      <label>{t("method")}
        <select value={draft.method} onChange={e => {
          const method = e.target.value as ToolDraft["method"];
          change({ method, operation: draft.operation === "sensitive" && method !== "GET" ? "sensitive" : operations[method],
            retries: method === "GET" ? draft.retries : 0 });
        }}>
          {Object.keys(operations).map(m => <option key={m}>{m}</option>)}
        </select>
      </label>
      <label>{t("baseUrl")}
        <input type="url" spellCheck={false} maxLength={512} value={draft.baseUrl}
          placeholder="https://api.example.com" onChange={e => change({ baseUrl: e.target.value })} />
      </label>
    </div>
    <label>{t("path")}
      <input value={draft.path} spellCheck={false} maxLength={1024} placeholder="/orders/{{id}}"
        onChange={e => change({ path: e.target.value })} />
    </label>
    <p className="as-notice">{t("bindings")}</p>
    <Pairs kind="query" draft={draft} change={change} />
    <Pairs kind="headers" draft={draft} change={change} />
    {withBody(draft.method) && <label>{t("requestBody")}
      <textarea className="sb-code" value={draft.body} spellCheck={false} rows={6} maxLength={32768}
        placeholder={'{"id":"{{id}}","count":"{{count:integer}}"}'} onChange={e => change({ body: e.target.value })} />
      <small>{t("typed")}</small>
    </label>}
  </>;
}

export function SecurityFields({ draft, change, secret, onSecret, reusable }: Fields & {
  secret: string; onSecret: (value: string) => void; reusable: boolean;
}) {
  const t = apiText(useI18n().locale);
  const { auth } = draft;
  return <>
    <label>{t("authType")}
      <select value={auth} onChange={e => {
        const next = e.target.value as ToolDraft["auth"];
        onSecret("");
        change({ auth: next, headerName: next === "apiKey" ? "X-API-Key" : "", username: "" });
      }}>
        {authMethods.map(a => <option key={a} value={a}>{a === "basic" ? "Basic" : a === "bearer"
          ? "Bearer" : a === "oauth2" ? "OAuth 2.0" : t(a)}</option>)}
      </select>
    </label>
    {auth === "oauth2" && <p className="as-hint">{t("oauthHint")}</p>}
    {(auth === "custom" || auth === "apiKey") && <label>{t("headerName")}
      <input spellCheck={false} value={draft.headerName} maxLength={64}
        onChange={e => change({ headerName: e.target.value })} />
    </label>}
    {auth === "basic" && <label>{t("username")}
      <input value={draft.username} spellCheck={false} autoComplete="off" maxLength={128}
        onChange={e => change({ username: e.target.value })} />
    </label>}
    {auth !== "none" && <>
      <label>{t(auth === "basic" ? "password" : auth === "bearer" || auth === "oauth2" ? "token" : "secret")}
        <input type="password" maxLength={4096} autoComplete="new-password" spellCheck={false} value={secret}
          onChange={e => onSecret(e.target.value)} />
      </label>
      <p className="as-hint">{reusable ? t("replace") : t("credentialHint")}</p>
      <p className="as-notice">{t("secretHint")}</p>
    </>}
  </>;
}

export function ResponseFields({ draft, change }: Fields) {
  const t = apiText(useI18n().locale);
  function numberField(field: "timeoutSeconds" | "retries" | "mockStatus", min: number, max: number) {
    return <label>{t(field === "timeoutSeconds" ? "timeout" : field)}
      <input type="number" min={min} max={max} step={1} disabled={field === "retries" && draft.method !== "GET"}
        value={Number.isFinite(draft[field]) ? draft[field] : ""}
        onChange={e => change({ [field]: e.target.valueAsNumber })} />
    </label>;
  }
  return <>
    <Pairs draft={draft} change={change} kind="outputs" />
    <div className="as-divider" />
    {numberField("mockStatus", 200, 599)}
    <label>{t("mockBody")}
      <textarea className="sb-code" spellCheck={false} maxLength={32768} rows={6} value={draft.mockBody}
        onChange={e => change({ mockBody: e.target.value })} />
    </label>
    <div className="as-divider" />
    <div className="as-pair">
      {numberField("timeoutSeconds", 1, 30)}
      {numberField("retries", 0, 2)}
    </div>
    <p className="as-hint">{t("retryHint")}</p>
    <label>{t("onError")}
      <textarea rows={2} maxLength={500} value={draft.errorMessage} onChange={e => change({ errorMessage: e.target.value })} />
    </label>
  </>;
}

export function cleanDraft(draft: ToolDraft): ToolDraft {
  return { ...draft, body: withBody(draft.method) ? draft.body : "" };
}

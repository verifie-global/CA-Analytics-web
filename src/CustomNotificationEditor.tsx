import { useId, useRef, useState } from "react";
import { useI18n } from "./i18n";
import { defaultSpec, type NotificationDraft, type NotificationProfile, type NotificationSpec } from "./customNotificationApi";
import { notificationEditorMessages } from "./customNotificationEditorMessages";
import "./customNotificationEditor.css";

type Props = {
  draft: NotificationDraft;
  change: (next: NotificationDraft) => void;
  profile?: NotificationProfile;
  certificates?: string[];
  readOnly: boolean;
  busy: boolean;
  check: (sampleStatus: number, sampleResponse: string) => Promise<boolean | null>;
};

type Translate = ReturnType<typeof notificationEditorMessages>;
type Kind = "invitation" | "reminder";

// Only body fields participate in the preview. Credentials and headers never enter the renderer.
function preview({ body, channel, senderId }: NotificationSpec, kind: Kind, t: Translate) {
  const recipient = channel === "sms" ? "phone" : "customerId";
  const surveyUrl = kind === "invitation" ? "https://example.invalid/s/demo" : "";
  const sample: Record<string, string> = {
    [recipient]: channel === "sms" ? "+12025550123" : "000123",
    message: surveyUrl ? "Demo · Share your feedback " + surveyUrl : "Demo · Please use the link in your original survey invitation.",
    title: "Demo · Service survey", senderId, language: "en", surveyUrl, kind,
    deliveryId: "AB12".repeat(16),
  };
  const variables = Object.keys(sample).map(key => "{{" + key + "}}");
  const seen = new Set<string>();
  let invalid = false;
  let count = 0;
  try {
    const parsed = JSON.parse(body);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    const code = JSON.stringify(parsed, (key, value) => {
      if (key.includes("{{") || key.includes("}}")) invalid = true;
      if (typeof value !== "string") return value;
      const pattern = /\{\{([A-Za-z]+)\}\}/g;
      const rest = value.replace(pattern, "");
      if (rest.includes("{{") || rest.includes("}}")) invalid = true;
      return value.replace(pattern, (token, field: string) => {
        if (++count > 64 || !Object.hasOwn(sample, field)) { invalid = true; return token; }
        seen.add(field);
        return sample[field];
      });
    }, 2);
    const missing = [recipient, "message"].filter(key => !seen.has(key)).map(key => "{{" + key + "}}");
    const error = invalid ? t("badToken") : missing.length ? t("missing") + " · " + missing.join(", ") :
      seen.has("senderId") && !senderId ? t("missingSender") : "";
    return { variables, code, error, formatted: JSON.stringify(parsed, null, 2) };
  } catch {
    return { variables, code: "", error: t("badJson"), formatted: "" };
  }
}

function BodyEditor({ spec, edit, t, readOnly }: {
  spec: NotificationSpec; edit: (patch: Partial<NotificationSpec>) => void; t: Translate; readOnly: boolean;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [kind, setKind] = useState<Kind>("invitation");
  const { variables, code, error, formatted } = preview(spec, kind, t);

  function insert(variable: string) {
    const box = field.current;
    if (!box) return;
    const before = box.value.slice(0, box.selectionStart);
    const after = box.value.slice(box.selectionEnd);
    // Insert a JSON string at a value boundary, or just the token inside an existing string.
    const inside = before.replace(/\\./g, "").split('"').length % 2 === 0;
    const text = inside ? variable : JSON.stringify(variable);
    const body = before + text + after;
    if (body.length > 16384) return;
    edit({ body });
    const next = before.length + text.length;
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(next, next);
    });
  }

  return <section className="processing-stage">
    <header className="processing-stage-heading">
      <h2>{t("body")}</h2>
      {!readOnly && <button type="button" className="secondary-button small-button"
        disabled={!formatted || formatted.length > 16384 || formatted === spec.body}
        onClick={() => edit({ body: formatted })}>{t("format")}</button>}
    </header>
    {!readOnly && <div className="cn-variables" role="group" aria-label={t("insert")}>
      <span>{t("insert")}</span>
      {variables.map(variable => <button key={variable} type="button" className="secondary-button"
        onClick={() => insert(variable)} disabled={spec.body.length >= 16384}>{variable}</button>)}
    </div>}
    <div className="cn-panes">
      <label className="cn-pane">
        <span className="cn-line">{t("template")}<small aria-hidden="true">{spec.body.length} / 16384</small></span>
        <textarea ref={field} aria-label={t("template")} rows={11} value={spec.body} spellCheck={false} maxLength={16384}
          aria-invalid={!!error} autoCapitalize="none" autoComplete="off" onChange={e => edit({ body: e.target.value })}/>
      </label>
      <div className="cn-pane">
        <div className="cn-line">{t("sample")}
          <select aria-label={t("kind")} value={kind} onChange={e => setKind(e.target.value as Kind)}>
            <option value="invitation">{t("invite")}</option><option value="reminder">{t("reminder")}</option>
          </select>
        </div>
        <pre aria-label={t("sample")} tabIndex={0}>{code || t("badJson")}</pre>
      </div>
    </div>
    {error && <small className="cn-issue" role="status">{error}</small>}
    <p className="processing-stage-help">{t("local")}</p>
  </section>;
}

function parseStatuses(input: string) {
  const parts = input.split(",").map(x => x.trim());
  return parts.length <= 10 && new Set(parts).size === parts.length && parts.every(s => /^2\d\d$/.test(s))
    ? parts.map(Number) : [];
}

const retryCodes = [429, 502, 503, 504];

function DeliveryRetries({ spec, edit, t }: {
  spec: NotificationSpec; edit: (patch: Partial<NotificationSpec>) => void; t: Translate;
}) {
  const retries = spec.maxRetries ?? 0;
  const statuses = spec.retryStatuses ?? [];
  const header = spec.idempotencyHeader ?? "";
  return <section className="processing-stage">
    <header className="processing-stage-heading"><h2>{t("retryPolicy")}</h2></header>
    <div className="cn-fields cn-retries">
      <label className="stt-settings-field">{t("retryCount")}
        <select value={retries} onChange={event => {
          const maxRetries = Number(event.target.value);
          edit({
            maxRetries,
            retryStatuses: maxRetries ? (retries ? statuses : [429, 503]) : [],
            idempotencyHeader: maxRetries && !retries && !header.trim() ? "Idempotency-Key" : header,
          });
        }}>
          <option value="0">{t("noRetries")}</option><option value="1">1</option><option value="2">2</option>
        </select>
      </label>
      <label className="stt-settings-field">{t("idempotencyHeader")}
        <input autoComplete="off" autoCapitalize="none" spellCheck={false}
          value={header} maxLength={64} required={retries > 0}
          aria-invalid={retries > 0 && !header.trim()} placeholder={retries ? "Idempotency-Key" : t("optional")}
          onChange={event => edit({ idempotencyHeader: event.target.value })}/>
      </label>
      {retries > 0 && <fieldset className="cn-retry-codes">
        <legend>{t("retryCodes")}</legend>
        <div>
          {retryCodes.map(code => <label key={code}>
            <input type="checkbox" checked={statuses.includes(code)}
              onChange={event => edit({ retryStatuses: event.target.checked
                ? [...statuses, code].sort((a, b) => a - b) : statuses.filter(value => value !== code) })}/>
            {code}
          </label>)}
        </div>
      </fieldset>}
    </div>
    {retries > 0 && (!statuses.length || !header.trim()) && <small className="cn-issue" role="alert">{t("retryRequired")}</small>}
    <p className="processing-stage-help">{t("idempotencyHelp")} {retries > 0 && t("retryHelp")}</p>
  </section>;
}

export function CustomNotificationEditor({ draft, change, profile, readOnly, busy, check, certificates = [] }: Props) {
  const t = notificationEditorMessages(useI18n().locale);
  const { spec, headers } = draft;
  const [statuses, setStatuses] = useState(spec.acceptedStatuses.join(", "));
  const [status, setStatus] = useState("200");
  const [response, setResponse] = useState('{\n  "success": true,\n  "data": { "messageId": "sample-01" }\n}');
  const [match, setMatch] = useState<boolean | null>(null);

  function update(patch: Partial<NotificationDraft>) {
    setMatch(null);
    change({ ...draft, ...patch });
  }
  function edit(patch: Partial<NotificationSpec>) { update({ spec: { ...spec, ...patch } }); }

  function updateHeader(index: number, patch: Partial<NotificationDraft["headers"][number]>) {
    update({ headers: headers.map((h, i) => i === index ? { ...h, ...patch } : h) });
  }

  const sameIdentity = profile && (["url", "method", "environment", "auth", "headerName", "username",
    "tokenUrl", "clientId", "scope", "certificateAlias"] as const)
    .every(key => (spec[key] ?? "") === (profile.spec[key] ?? ""));
  const reenter = profile && !sameIdentity && (profile.hasSecret || profile.headerNames.length > 0);
  const savedHint = t(readOnly ? "stored" : "keep");
  const credentialLabel = spec.auth === "basic" ? t("password") : spec.auth === "oauth2" ? t("clientSecret") : t(spec.auth);
  const certificateList = useId();
  const alias = spec.certificateAlias ?? "";
  const invalidAlias = !!alias && !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(alias);
  const noAutofill = { autoComplete: "off", autoCapitalize: "none", spellCheck: false };

  return <fieldset disabled={readOnly || busy} className="cn-editor" data-i18n-skip>
    <div className="cn-pair">
      <section className="processing-stage">
        <header className="processing-stage-heading"><h2>{t("connection")}</h2></header>
        <div className="cn-fields">
          <label className="stt-settings-field cn-wide">{t("name")}
            <input value={spec.name} maxLength={80} autoComplete="off" onChange={e => edit({ name: e.target.value })}/>
          </label>
          <label className="stt-settings-field">{t("channel")}
            <select disabled={!!profile} value={spec.channel} onChange={e => {
              const channel = e.target.value as NotificationSpec["channel"];
              edit({ channel, body: defaultSpec(channel).body });
            }}>
              <option value="sms">SMS</option><option value="push">{t("push")}</option>
            </select>
          </label>
          <label className="stt-settings-field">{t("environment")}
            <select value={spec.environment} onChange={e => edit({ environment: e.target.value as NotificationSpec["environment"] })}>
              <option value="sandbox">{t("sandbox")}</option><option value="production">{t("production")}</option>
            </select>
          </label>
          {!profile && <p className="processing-stage-help cn-wide">{t("channelHint")}</p>}
          <label className="stt-settings-field cn-wide">{t("endpoint")}
            <input {...noAutofill} value={spec.url} maxLength={1024} type="url" placeholder="https://api.example.com/v1/messages"
              onChange={e => edit({ url: e.target.value })}/>
          </label>
          <p className="processing-stage-help cn-wide">{t("secureEndpoint")}</p>
          <label className="stt-settings-field">{t("method")}
            <select value={spec.method} onChange={e => edit({ method: e.target.value as NotificationSpec["method"] })}>
              <option>POST</option><option>PUT</option>
            </select>
          </label>
          <label className="stt-settings-field">{t("timeout")}
            <input type="number" min={1} max={20} step={1} value={spec.timeoutSeconds || ""}
              onChange={e => edit({ timeoutSeconds: Number(e.target.value) })}/>
          </label>
          <label className="stt-settings-field cn-wide">{t("sender")}
            <input {...noAutofill} maxLength={128} value={spec.senderId ?? ""} placeholder={t("optional")}
              onChange={e => edit({ senderId: e.target.value })}/>
          </label>
          <label className="stt-settings-field cn-wide">{t("certificate")}
            <input {...noAutofill} maxLength={64} value={alias} list={certificateList}
              placeholder={t("optional")} aria-invalid={invalidAlias}
              onChange={event => edit({ certificateAlias: event.target.value })}/>
          </label>
          <datalist id={certificateList}>
            {certificates.map(name => <option key={name} value={name}/>)}
          </datalist>
          <p className="processing-stage-help cn-wide">{t("certificateHelp")}</p>
          {invalidAlias ? <small className="cn-wide cn-issue" role="alert">{t("invalidAlias")}</small> :
            alias && !certificates.includes(alias) &&
              <small className="cn-wide cn-warning" role="status">{t("pendingCertificate")}</small>}
        </div>
      </section>
      <section className="processing-stage">
        <header className="processing-stage-heading"><h2>{t("credentials")}</h2></header>
        <div className="cn-fields">
          <label className="stt-settings-field cn-wide">{t("auth")}
            <select value={spec.auth} onChange={e => {
              const auth = e.target.value as NotificationSpec["auth"];
              update({ spec: { ...spec, auth, headerName: auth === "apiKey" ? "X-API-Key" : "",
                username: "", tokenUrl: "", clientId: "", scope: "" }, secret: "" });
            }}>
              {(["none", "apiKey", "bearer", "basic", "oauth2"] as const).map(value =>
                <option key={value} value={value}>{t(value)}</option>)}
            </select>
          </label>
          {spec.auth === "oauth2" && <>
            <label className="stt-settings-field cn-wide">{t("tokenUrl")}
              <input {...noAutofill} type="url" required maxLength={1024} placeholder="https://auth.example.com/oauth/token"
                value={spec.tokenUrl ?? ""} onChange={event => edit({ tokenUrl: event.target.value })}/>
            </label>
            <label className="stt-settings-field">{t("clientId")}
              <input {...noAutofill} required maxLength={256} value={spec.clientId ?? ""}
                onChange={event => edit({ clientId: event.target.value })}/>
            </label>
          </>}
          {spec.auth === "apiKey" && <label className="stt-settings-field">{t("headerName")}
            <input {...noAutofill} maxLength={64} value={spec.headerName ?? ""} onChange={e => edit({ headerName: e.target.value })}/>
          </label>}
          {spec.auth === "basic" && <label className="stt-settings-field">{t("username")}
            <input {...noAutofill} maxLength={128} value={spec.username ?? ""} onChange={e => edit({ username: e.target.value })}/>
          </label>}
          {spec.auth !== "none" && <label className={"stt-settings-field" + (spec.auth === "bearer" ? " cn-wide" : "")}>{credentialLabel}
            <input type="password" autoComplete="new-password" spellCheck={false} maxLength={2048}
              value={readOnly ? "" : draft.secret} placeholder={sameIdentity && profile?.hasSecret ? savedHint : ""}
              onChange={e => update({ secret: e.target.value })}/>
          </label>}
          {spec.auth === "oauth2" && <>
            <label className="stt-settings-field cn-wide">{t("scope")}
              <input {...noAutofill} maxLength={512} placeholder={t("optional")} value={spec.scope ?? ""}
                onChange={event => edit({ scope: event.target.value })}/>
            </label>
            <p className="processing-stage-help cn-wide">{t("oauthHelp")}</p>
          </>}
        </div>
        <p className="processing-stage-help">{t("secrets")}</p>
        {reenter && <p className="processing-stage-help cn-warning">{t("newCredentials")}</p>}
        {headers.map(({ key, value }, i) => <div className="cn-header" key={i}>
          <label className="stt-settings-field">{t("headerName")} {i + 1}
            <input {...noAutofill} maxLength={64} value={key} placeholder="X-Client-ID"
              onChange={e => updateHeader(i, { key: e.target.value })}/>
          </label>
          <label className="stt-settings-field">{t("headerValue")} {i + 1}
            <input type="password" autoComplete="new-password" spellCheck={false} maxLength={1024}
              value={readOnly ? "" : value} placeholder={sameIdentity && profile?.headerNames.includes(key) ? savedHint : ""}
              onChange={e => updateHeader(i, { value: e.target.value })}/>
          </label>
          {!readOnly && <button type="button" className="secondary-button cn-remove" aria-label={t("removeHeader") + " " + (i + 1)}
            title={t("removeHeader")} onClick={() => update({ headers: headers.filter((_, j) => j !== i) })}>×</button>}
        </div>)}
        {!readOnly && <button type="button" className="secondary-button small-button cn-add" disabled={headers.length >= 10}
          onClick={() => update({ headers: [...headers, { key: "", value: "" }] })}>
          <span aria-hidden="true">＋</span> {t("addHeader")}
        </button>}
      </section>
    </div>

    <BodyEditor {...{ spec, edit, t, readOnly }}/>

    <section className="processing-stage">
      <header className="processing-stage-heading"><h2>{t("response")}</h2></header>
      <div className="cn-fields cn-mapping">
        <label className="stt-settings-field">{t("accepted")}
          <input {...noAutofill} value={statuses} maxLength={65} placeholder="200, 202"
            aria-invalid={!spec.acceptedStatuses.length} onChange={e => {
              setStatuses(e.target.value);
              edit({ acceptedStatuses: parseStatuses(e.target.value) });
            }}/>
        </label>
        <label className="stt-settings-field">{t("successPath")}
          <input {...noAutofill} value={spec.successPath} placeholder="$.success" maxLength={256}
            onChange={e => edit({ successPath: e.target.value })}/>
        </label>
        <label className="stt-settings-field">{t("successValue")}
          <input {...noAutofill} value={spec.successValue} maxLength={128} placeholder="true"
            onChange={e => edit({ successValue: e.target.value })}/>
        </label>
        <label className="stt-settings-field">{t("idPath")}
          <input {...noAutofill} value={spec.messageIdPath ?? ""} placeholder={t("optional")} maxLength={256}
            onChange={e => edit({ messageIdPath: e.target.value })}/>
        </label>
        <label className="stt-settings-field">{t("errorPath")}
          <input {...noAutofill} value={spec.errorPath ?? ""} placeholder={t("optional")} maxLength={256}
            onChange={e => edit({ errorPath: e.target.value })}/>
        </label>
      </div>
      {!spec.acceptedStatuses.length && <small role="alert" className="cn-issue">{t("invalidStatuses")}</small>}
      <p className="processing-stage-help">{t("mapping")}</p>
      {!readOnly && <details className="cn-test">
        <summary>{t("simulation")}</summary>
        <div className="cn-panes">
          <label className="stt-settings-field">{t("example")}
            <textarea {...noAutofill} rows={6} maxLength={16384} value={response} onChange={e => {
              setResponse(e.target.value);
              setMatch(null);
            }}/>
          </label>
          <div className="cn-test-options">
            <label className="stt-settings-field">{t("status")}
              <input type="number" min={100} max={599} value={status} onChange={e => {
                setStatus(e.target.value);
                setMatch(null);
              }}/>
            </label>
            <p className="processing-stage-help">{t("synthetic")}</p>
            <button type="button" className="secondary-button small-button" disabled={!/^[1-5]\d{2}$/.test(status) || !response.trim()}
              onClick={async () => {
                setMatch(null);
                setMatch(await check(Number(status), response));
              }}>{t("simulate")}</button>
            {match !== null && <strong role="status" className={match ? "cn-ok" : "cn-issue"}>{t(match ? "responseMatch" : "mismatch")}</strong>}
          </div>
        </div>
      </details>}
    </section>
    <DeliveryRetries {...{ spec, edit, t }}/>
  </fieldset>;
}

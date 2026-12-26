import { useEffect, useRef, useState, type FormEvent } from "react";
import { useI18n } from "./i18n";
import { permits } from "./permissions";
import { useStudioConfirm } from "./useStudioConfirm";
import type { AppSettings } from "./types";
import { smsProviderMessages, type SmsText } from "./smsProviderMessages";
import { smsProvidersApi, type SmsChange, type SmsLogs, type SmsProvider, type SmsSettings } from "./smsProvidersApi";
import "./SmsProvidersPanel.css";

type Props = { settings: AppSettings; onUnauthorized?: () => void };
type Operation = "read" | "save" | "remove" | "check" | "send";

function deliveryAvailable(provider: SmsProvider) {
  return provider.deliveryAvailable ?? provider.name !== "Paradox";
}

function profileStatus(provider: SmsProvider): SmsText {
  if (provider.source === "pending") return "pending";
  if (!provider.configured) return "missing";
  if (!deliveryAvailable(provider)) return "offlineOnly";
  return provider.enabled ? "enabled" : "inactive";
}

function displayName(name: string) {
  return name === "NikitaMobile" ? "Nikita Mobile" : name;
}

function initialProfile(saved: SmsSettings, provider: SmsProvider): SmsChange {
  const values: Record<string, string> = {};
  // Server credentials cannot be copied into a company profile.
  if (provider.source === "company") {
    for (const field of provider.fields) {
      if (!field.secret && provider.values[field.key]) values[field.key] = provider.values[field.key];
    }
  }
  return {
    version: saved.version, values, enabled: deliveryAvailable(provider) && provider.enabled,
    makeDefault: deliveryAvailable(provider) && saved.defaultProvider === provider.name,
  };
}

const identityFields = new Set(["ApiHost", "Region", "AccountSid", "Username", "AuthId",
  "CustomerId", "ServicePlanId", "Sid", "MessagingProfileId"]);

function validate(provider: SmsProvider, base: SmsChange, draft: SmsChange) {
  const values: Record<string, string> = {};
  let changed = draft.enabled !== base.enabled || draft.makeDefault !== base.makeDefault;
  let reenter = false;
  for (const { key, secret } of provider.fields) {
    const value = draft.values[key] ?? "";
    if (value.trim()) values[key] = secret ? value : value.trim();
    if ((base.values[key] ?? "") !== value) {
      changed = true;
      if (identityFields.has(key) && base.values[key] !== values[key]) reenter = true;
    }
  }
  if (provider.name === "Vonage" && values.ApiKey) reenter = true;
  const twilio = provider.name === "Twilio";
  const { AuthToken, ApiKeySid, ApiKeySecret } = values;
  const replacing = twilio && !!(AuthToken || ApiKeySid || ApiKeySecret);
  const stored = provider.source === "company" ? provider.storedSecrets : [];
  const keep = reenter || replacing ? [] : stored;
  const incomplete = provider.fields.some(field => field.required && !values[field.key] && !keep.includes(field.key));
  let error: SmsText | undefined;
  if (reenter && !replacing && stored.some(key => !values[key])) error = "reenter";
  else if (twilio && !keep.length && (AuthToken ? ApiKeySid || ApiKeySecret : !ApiKeySid || !ApiKeySecret)) error = "credentials";
  else if (values.ApiHost && /[:/@?#\\\s]/.test(values.ApiHost)) error = "hostHelp";
  else if (values.InvitationTemplateId && values.InvitationTemplateId === values.ReminderTemplateId) error = "prelude";
  return { changed, keep, error, incomplete, input: { ...draft, values } };
}

// Provider responses can contain credentials or phone numbers. Only render local messages.
function safeError(reason: unknown, op: Operation): SmsText {
  const { status, code } = (reason ?? {}) as { status?: number; code?: string };
  if (status === 401 || status === 403) return "denied";
  if (status === 429) return "rate";
  switch (code) {
    case "invalid": case "credentials": case "reenter": case "encryption":
    case "conflict": case "disabled": case "recipient": case "rate": return code;
  }
  if (status === 409) return "conflict";
  return op === "read" ? "loadFailed" : op === "save" || op === "remove" ? "saveFailed" : "testFailed";
}

export function SmsProvidersPanel(props: Props) {
  const { settings } = props;
  if (!permits(settings, "smsSettings")) return null;
  const write = permits(settings, "smsSettings", "write");
  const key = JSON.stringify([settings.baseUrl, settings.companyId, settings.userId, settings.accessToken, write]);
  return <CompanyProviders key={key} {...props} write={write}/>;
}

function CompanyProviders({ settings, onUnauthorized, write }: Props & { write: boolean }) {
  const t = smsProviderMessages(useI18n().locale);
  const { ask, dialog, discard, dismiss } = useStudioConfirm();
  const [saved, setSaved] = useState<SmsSettings>();
  const [name, setName] = useState("");
  const [edits, setEdits] = useState<SmsChange>();
  const [recipient, setRecipient] = useState("");
  const [pending, setPending] = useState<Operation>();
  const [error, setError] = useState<SmsText>();
  const [success, setSuccess] = useState<SmsText>();
  const [attempts, setAttempts] = useState(0);
  const active = useRef<AbortController | null>(null);
  const unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;

  function reset() {
    setEdits(undefined);
    setRecipient("");
    setError(undefined);
    setSuccess(undefined);
  }

  function denied(status: number) {
    active.current?.abort();
    dismiss();
    reset();
    setSaved(undefined);
    setError("denied");
    if (status === 401) unauthorized.current?.();
  }

  async function run(op: Operation, input?: SmsChange) {
    if (active.current || (op !== "read" && (!write || !saved))) return;
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    setPending(op);
    setError(undefined);
    setSuccess(undefined);
    try {
      const api = smsProvidersApi(settings);
      if (op === "check" || op === "send") {
        const send = op === "send";
        const result = await api.test(name, { version: saved!.version, send,
          ...(send && { recipient, confirmed: true }) }, signal);
        if (signal.aborted) return;
        if (result.status !== (send ? "accepted" : "valid")) throw new Error();
        setSuccess(send ? "sent" : "valid");
        if (send) setRecipient("");
      } else {
        const next = op === "read" ? await api.read(signal) : op === "remove"
          ? await api.remove(name, saved!.version, signal) : await api.save(name, input!, signal);
        if (signal.aborted) return;
        if (!next.providers.length || !Number.isInteger(next.version)) throw new Error();
        const selected = next.providers.find(p => p.name === name)
          ?? next.providers.find(p => p.name === next.defaultProvider)
          ?? next.providers.find(p => p.configured) ?? next.providers[0];
        reset();
        setName(selected.name);
        setSaved(next);
        if (op !== "read") setSuccess(op === "remove" ? "removed" : "saved");
      }
    } catch (reason) {
      if (signal.aborted) return;
      const message = safeError(reason, op);
      if (message === "denied") denied((reason as { status: number }).status);
      else {
        if (op === "read") setSaved(undefined);
        if (message === "conflict" || message === "disabled") reset();
        setError(message);
      }
    } finally {
      if (active.current === controller) {
        if (op === "send" && !signal.aborted) setAttempts(count => count + 1);
        active.current = null;
        setPending(undefined);
      }
    }
  }

  useEffect(() => {
    void run("read");
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, []);

  const reload = <button type="button" className="secondary-button small-button" disabled={!!pending}
    onClick={() => void run("read")}>{t("reload")}</button>;
  const provider = saved?.providers.find(p => p.name === name);
  if (!saved || !provider) return <div data-i18n-skip>
    {error ? <><p role="alert" className="form-message error-message">{t(error)}</p>
      {error !== "denied" && reload}</> : <p role="status">{t("loading")}</p>}
  </div>;

  const base = initialProfile(saved, provider);
  const draft = edits ?? base;
  const { changed, keep, error: invalid, incomplete, input } = validate(provider, base, draft);
  const stale = error === "conflict" || error === "disabled";
  const locked = !write || stale || !!pending;
  const canSave = !locked && saved.canStoreSecrets && changed && !invalid && !incomplete;
  const canCheck = !locked && !changed && provider.configured;
  const available = deliveryAvailable(provider);
  const canSend = canCheck && saved.deliveryEnabled && available && provider.enabled;
  const validNumber = /^\+[1-9]\d{1,14}$/.test(recipient);
  const selectedName = displayName(name);
  const edit = (patch: Partial<SmsChange>) => {
    setEdits({ ...draft, ...patch });
    setError(undefined);
    setSuccess(undefined);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (canSave) void run("save", input);
  };

  return <div className="sms-providers" data-i18n-skip>
    {dialog}
    {!saved.deliveryEnabled && <div className="form-message sms-lock">
      <svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20" stroke="currentColor" fill="none" strokeWidth="1.8">
        <rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 14v4"/>
      </svg>
      <div><strong>{t("locked")}</strong>{write && <p>{t("lockedHelp")}</p>}</div>
    </div>}
    <div className="sms-layout">
      <section className="processing-stage sms-directory" aria-labelledby="sms-providers-title">
        <header className="processing-stage-heading">
          <h2 id="sms-providers-title">{t("providers")}</h2>
          <span className="sms-badge">{saved.providers.length}</span>
        </header>
        <div className="sms-choices">
          {saved.providers.map(item => {
            const state = item.name === saved.defaultProvider ? "default" : profileStatus(item);
            return <button type="button" key={item.name} aria-pressed={item.name === name} aria-label={item.name}
              aria-describedby={"sms-status-" + item.name} disabled={!!pending || stale}
              onClick={() => item !== provider && discard(changed, () => { reset(); setName(item.name); })}>
              {displayName(item.name)}
              <span id={"sms-status-" + item.name} className="sms-badge" data-state={state}>{t(state)}</span>
            </button>;
          })}
        </div>
      </section>

      <div className="sms-detail">
        <form key={name} className="processing-stage" aria-labelledby="sms-provider-name" autoComplete="off" onSubmit={submit}>
          <header className="processing-stage-heading">
            <h2 id="sms-provider-name">{selectedName}</h2>
            <div className="sms-badges">
              {!write && <span className="sms-badge">{t("readOnly")}</span>}
              {provider.source === "server" && <span className="sms-badge">{t("server")}</span>}
              <span className="sms-badge" data-state={profileStatus(provider)}>{t(profileStatus(provider))}</span>
            </div>
          </header>
          {provider.source === "pending" ? <p className="processing-stage-help">{t("pendingHelp")}</p> : <>
            {!available && <p className="form-message">{t("offlineHelp")}</p>}
            {write && provider.source === "server" && <p className="processing-stage-help">{t("override")}</p>}
            {write && !saved.canStoreSecrets && <div className="form-message error-message">{t("encryption")}</div>}
            {name === "Twilio" && <p className="processing-stage-help">{t("twilio")}</p>}
            {name === "Prelude" && <p className="processing-stage-help">{t("prelude")}</p>}
            <fieldset className="sms-fields" disabled={locked || !saved.canStoreSecrets}>
              {provider.fields.map(field => {
                const { key, secret, choices } = field;
                const label = t(key as SmsText);
                const retained = keep.includes(key);
                const props = {
                  "aria-label": label, value: draft.values[key] ?? "", required: field.required && !retained,
                  onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
                    edit({ values: { ...draft.values, [key]: event.target.value } }),
                };
                return <label className="stt-settings-field" key={key}>
                  <span>{label}{write && props.required && <span aria-hidden="true" className="sms-required"> *</span>}</span>
                  {choices.length ? <select {...props}>
                    <option value="">—</option>
                    {choices.map(value => <option key={value} value={value}>{value}</option>)}
                  </select> : <input {...props} type={secret ? "password" : "text"} autoComplete={secret ? "new-password" : "off"}
                    autoCapitalize="none" spellCheck={false} placeholder={retained ? t(write ? "keep" : "stored") : ""} maxLength={256}/>}
                </label>;
              })}
              {write && <small className="sms-required-note">* {t("required")}</small>}
              <div className="sms-toggles">
                <label><input type="checkbox" checked={draft.enabled} disabled={!available} onChange={event =>
                  edit({ enabled: event.target.checked, makeDefault: event.target.checked && draft.makeDefault })}/>
                  {t("enable")}</label>
                <label><input type="checkbox" checked={draft.makeDefault} disabled={!draft.enabled}
                  onChange={event => edit({ makeDefault: event.target.checked })}/>{t("useDefault")}</label>
              </div>
            </fieldset>
            {write && <div className="processing-stage-actions">
              {provider.source === "company" && <button type="button" className="secondary-button sms-remove"
                disabled={locked || changed} onClick={() => ask(t("confirmRemove").replace("{name}", selectedName),
                  t("remove"), () => void run("remove"))}>{t("remove")}</button>}
              <button type="button" className="secondary-button" disabled={locked || !changed} onClick={reset}>
                {t("reset")}
              </button>
              <button type="submit" disabled={!canSave}>{t("save")}{pending === "save" && "…"}</button>
            </div>}
          </>}
        </form>

        {(error || (changed && invalid)) && <div role="alert" className="form-message error-message">
          {t((error || invalid)!)} {stale && reload}
        </div>}
        {success && <p role="status" className="form-message success-message">{t(success)}</p>}

        {write && provider.source !== "pending" && <section className="processing-stage" aria-labelledby="sms-test-title">
          <header className="processing-stage-heading"><h2 id="sms-test-title">{t("verify")}</h2></header>
          <p className="processing-stage-help">{t(changed || !provider.configured ? "saveFirst" : "validateHelp")}</p>
          {saved.deliveryEnabled && available && <label className="stt-settings-field">{t("recipientLabel")}
            <input type="tel" autoComplete="off" value={recipient} maxLength={16} disabled={!canSend}
              placeholder="+374XXXXXXXX" aria-invalid={!!recipient && !validNumber}
              onChange={event => { setRecipient(event.target.value); setError(undefined); setSuccess(undefined); }}/>
          </label>}
          {recipient && !validNumber && <p className="processing-stage-help">{t("recipient")}</p>}
          <div className="processing-stage-actions">
            <button type="button" className="secondary-button" disabled={!canCheck} onClick={() => void run("check")}>
              {t("validate")}{pending === "check" && "…"}
            </button>
            <button type="button" disabled={!canSend || !validNumber}
              onClick={() => ask(t("confirmSend").replace("{name}", selectedName).replace("{number}", recipient)
                + (name === "Prelude" ? " " + t("preludeTest") : ""),
                t("send"), () => void run("send"))}>{t("test")}{pending === "send" && "…"}</button>
          </div>
        </section>}
      </div>
    </div>
    <DeliveryLogs key={attempts} settings={settings} denied={denied}/>
  </div>;
}

function DeliveryLogs({ settings, denied }: { settings: AppSettings; denied: (status: number) => void }) {
  const { locale, formatDate } = useI18n();
  const t = smsProviderMessages(locale);
  const [logs, setLogs] = useState<SmsLogs>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const active = useRef<AbortController | null>(null);

  async function load(page: number) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setLoading(true);
    setFailed(false);
    try {
      const result = await smsProvidersApi(settings).logs(page, controller.signal);
      if (!controller.signal.aborted) setLogs(result);
    } catch (reason) {
      if (controller.signal.aborted) return;
      const status = (reason as { status?: number })?.status;
      if (status === 401 || status === 403) denied(status);
      else setFailed(true);
    } finally {
      if (active.current === controller) {
        active.current = null;
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    void load(1);
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, []);

  return <section className="processing-stage sms-logs" aria-labelledby="sms-logs-title" aria-busy={loading}>
    <header className="processing-stage-heading">
      <h2 id="sms-logs-title">{t("logs")}</h2>
      <button type="button" className="secondary-button small-button" disabled={loading}
        onClick={() => void load(1)}>{t("reload")}</button>
    </header>
    {failed && <p role="alert" className="form-message error-message">{t("logsFailed")}</p>}
    {logs && (logs.items.length === 0 ? <p className="processing-stage-help">{t("empty")}</p> :
      <div className="sms-table"><table aria-labelledby="sms-logs-title">
        <thead><tr>{(["time", "provider", "kind", "status"] as const).map(key =>
          <th key={key} scope="col">{t(key)}</th>)}</tr></thead>
        <tbody>{logs.items.map((item, index) =>
          <tr key={index}>
            <td><time dateTime={item.createdAt}>{formatDate(item.createdAt, { dateStyle: "medium", timeStyle: "short" })}</time></td>
            <td>{displayName(item.provider)}</td>
            <td>{t(item.kind)}</td>
            <td><span className="sms-badge" data-state={item.status}>{t(item.status)}</span></td>
          </tr>)}</tbody>
      </table></div>)}
    {logs && logs.total > 25 && <div className="sms-pagination">
      <button type="button" className="secondary-button small-button" disabled={loading || logs.page <= 1}
        onClick={() => void load(logs.page - 1)}>{t("previous")}</button>
      <span>{logs.page} / {Math.ceil(logs.total / 25)}</span>
      <button type="button" className="secondary-button small-button" disabled={loading || logs.page * 25 >= logs.total}
        onClick={() => void load(logs.page + 1)}>{t("next")}</button>
    </div>}
  </section>;
}

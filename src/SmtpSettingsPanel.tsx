import { useEffect, useRef, useState, type FormEvent } from "react";
import { useI18n } from "./i18n";
import { InvitationSettings } from "./InvitationSettings";
import { isCompanyAdmin, permits } from "./permissions";
import { useStudioConfirm } from "./useStudioConfirm";
import type { AppSettings } from "./types";
import {
  getSmtpSettings, saveSmtpSettings, removeSmtpSettings, testSmtpSettings,
  type SmtpConfiguration, type SmtpSettings, type SmtpUpdate,
} from "./smtpApi";
import { smtpMessages, type SmtpText } from "./smtpMessages";
import "./SmtpSettingsPanel.css";

type Props = { settings: AppSettings; onUnauthorized?: () => void };
type Draft = SmtpConfiguration & { password: string };
type Operation = "load" | "save" | "delete" | "connect" | "send";

function toDraft(saved: SmtpSettings): Draft {
  const company = saved.source === "company";
  return {
    enabled: saved.enabled,
    host: company ? saved.host ?? "" : "",
    port: company && saved.port ? saved.port : 587,
    security: company && saved.security === "tls" ? "tls" : "starttls",
    senderEmail: company ? saved.senderEmail ?? "" : "",
    senderName: company ? saved.senderName ?? "" : "",
    username: company ? saved.username ?? "" : "",
    password: "",
  };
}

function validate(saved: SmtpSettings, draft: Draft) {
  const base = toDraft(saved);
  const { password, ...fields } = draft;
  const config = {
    ...fields, host: draft.host.trim(), senderEmail: draft.senderEmail.trim(),
    senderName: draft.senderName.trim(), username: draft.username.trim(),
  };
  const changed = !!password || (Object.keys(config) as (keyof SmtpConfiguration)[])
    .some(key => config[key] !== base[key]);
  const disablingServer = saved.source === "server" && !config.enabled && !config.host &&
    !config.senderEmail && !config.senderName && !config.username && !password;
  const hadPassword = saved.source === "company" && saved.hasPassword;
  const keep = hadPassword && config.host === base.host && config.port === base.port &&
    config.security === base.security && config.username === base.username;
  const update: SmtpUpdate = { ...config, version: saved.version };
  if (password) update.password = password;
  if (!config.username && hadPassword) update.clearPassword = true;
  let error: SmtpText | null = null;
  if (changed && !disablingServer) {
    if (!config.host.includes(".") || /[:/@?#\\\s]/.test(config.host)) error = "hostError";
    else if (!config.senderEmail || !config.senderEmail.includes("@")) error = "sender";
    else if (password && !saved.canStorePassword) error = "storage";
    else if (config.username && !password && !keep && hadPassword) error = "replace";
    else if (config.username ? !password && !keep : !!password) error = "credential";
  }
  return { changed, update, error, keep, disablingServer };
}

// Never show exception text from a mail server, which can echo authentication details.
function safeError(error: unknown, op: Operation): SmtpText {
  const { code, status } = (error ?? {}) as { code?: string; status?: number };
  if (status === 403 || status === 401) return "denied";
  if (status === 409) return "conflict";
  if (status === 429) return "tooMany";
  switch (code) {
    case "host": return "hostError";
    case "encryption": return "storage";
    case "connection": case "authentication": case "tls": case "recipient":
    case "timeout": case "delivery": case "sender": return code;
    default: return op === "load" ? "loadFailed" : op === "save" || op === "delete" ? "saveFailed" : "delivery";
  }
}

export function SmtpSettingsPanel(props: Props) {
  const { settings } = props;
  if (!permits(settings, "smtpSettings")) return null;
  const write = permits(settings, "smtpSettings", "write");
  const key = JSON.stringify([settings.baseUrl, settings.companyId, settings.userId, settings.accessToken, write]);
  return <MailForm key={key} {...props} write={write} />;
}

function MailForm({settings, onUnauthorized, write}: Props & {write: boolean}) {
  const t = smtpMessages(useI18n().locale);
  const {ask, dialog} = useStudioConfirm();
  const [saved, setSaved] = useState<SmtpSettings>();
  const [draft, setDraft] = useState<Draft>();
  const [pending, setPending] = useState<Operation>();
  const [error, setError] = useState<SmtpText>();
  const [status, setStatus] = useState<SmtpText>();
  const active = useRef<AbortController | null>(null);
  const unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;

  function accept(next: SmtpSettings) {
    setSaved(next);
    setDraft(toDraft(next));
  }

  async function run(op: Operation, data?: SmtpUpdate) {
    if (active.current || (op !== "load" && (!write || !saved))) return;
    const controller = new AbortController();
    const signal = controller.signal;
    active.current = controller;
    setError(undefined);
    setStatus(undefined);
    setPending(op);
    try {
      if (op === "send" || op === "connect") {
        const result = await testSmtpSettings(settings, saved!.version, op === "send", signal);
        if (!signal.aborted) {
          if (result?.ok) setStatus(op === "send" ? "testSent" : "testPassed");
          else setError("delivery");
        }
      } else {
        const next = op === "load" ? await getSmtpSettings(settings, signal)
          : op === "delete" ? await removeSmtpSettings(settings, saved!.version, signal)
          : await saveSmtpSettings(settings, data!, signal);
        if (!signal.aborted) {
          if (!next || !Number.isInteger(next.version)) throw new Error();
          accept(next);
          if (op !== "load") setStatus("saved");
        }
      }
    } catch (reason) {
      if (signal.aborted) return;
      const message = safeError(reason, op);
      setError(message);
      if (message === "denied") {
        setSaved(undefined);
        setDraft(undefined);
        if ((reason as {status?: number})?.status === 401) unauthorized.current?.();
      } else if (message === "conflict") {
        setDraft(value => value && { ...value, password: "" });
      }
    } finally {
      if (active.current === controller) {
        active.current = null;
        setPending(undefined);
      }
    }
  }

  // The parent keys the form by server, company, signed-in identity and access level.
  useEffect(() => {
    void run("load");
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, []);

  const reload = <button type="button" disabled={!!pending} className="secondary-button"
    onClick={() => void run("load")}>{t("reload")}</button>;
  if (!saved || !draft) return <div data-i18n-skip>
    {error ? <><p role="alert" className="form-message error-message">{t(error)}</p>
      {error !== "denied" && reload}</> : <p role="status">{t("loading")}</p>}
  </div>;

  const { changed, update, error: invalid, keep, disablingServer } = validate(saved, draft);
  const locked = !write || !!pending || error === "conflict";
  const needsSave = changed || !(saved.source === "company" ? saved.host : saved.configured);
  const canTest = !locked && !needsSave;
  const remove = saved.serverDefaultAvailable ? "restore" : "remove";
  const badge = saved.source === "server" ? "inherited" : saved.source === "none" ? "missing"
    : saved.enabled ? "active" : "inactive";
  const change = (patch: Partial<Draft>) => {
    setDraft({ ...draft, ...patch });
    setStatus(undefined);
    setError(undefined);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!locked && changed && !invalid) void run("save", update);
  };
  return <div className="smtp-settings" data-i18n-skip>
    {dialog}
    <form className="processing-stage" aria-labelledby="smtp-server" onSubmit={submit} autoComplete="off">
      <header className="processing-stage-heading">
        <h2 id="smtp-server">{t("server")}</h2>
        <span className="smtp-badge" data-active={saved.enabled && saved.configured}>{t(badge)}</span>
      </header>
      {saved.source === "server" && <p className="processing-stage-help">{t("inheritance")}</p>}
      <fieldset disabled={locked} className="smtp-fields">
        <div className="smtp-server-row">
          <label className="stt-settings-field">{t("host")}
            <input value={draft.host} placeholder="smtp.example.com" maxLength={253} required={!disablingServer}
              autoCapitalize="none" spellCheck={false} onChange={e => change({host:e.target.value})}/>
          </label>
          <label className="stt-settings-field">{t("security")}
            <select value={draft.security} onChange={e => change(e.target.value === "tls"
              ? {security:"tls", port:465} : {security:"starttls", port:587})}>
              <option value="starttls">STARTTLS</option><option value="tls">{t("implicit")}</option>
            </select>
          </label>
          <label className="stt-settings-field">{t("port")}
            <select value={draft.port} onChange={e => change({port:Number(e.target.value)})}>
              {(draft.security === "tls" ? [465] : [587, 2525]).map(port => <option key={port} value={port}>{port}</option>)}
            </select>
          </label>
        </div>
        <div className="smtp-pair">
          <label className="stt-settings-field">{t("from")}
            <input type="email" value={draft.senderEmail} placeholder="alerts@example.com" maxLength={254}
              required={!disablingServer} onChange={e => change({senderEmail:e.target.value})}/>
          </label>
          <label className="stt-settings-field">{t("name")}
            <input value={draft.senderName} maxLength={128} onChange={e => change({senderName:e.target.value})}/>
          </label>
        </div>
        <div className="smtp-pair">
          <label className="stt-settings-field">{t("login")}
            <input value={draft.username} maxLength={256} autoComplete="off" spellCheck={false}
              onChange={e => change({username:e.target.value, ...(!e.target.value && {password:""})})}/>
          </label>
          <label className="stt-settings-field">{t("password")}
            <input type="password" value={draft.password} autoComplete="new-password" maxLength={1024}
              disabled={!saved.canStorePassword} placeholder={keep ? t("keep") : ""}
              onChange={e => change({password:e.target.value})}/>
          </label>
        </div>
        <p className="processing-stage-help">{t(update.clearPassword ? "clear" : "loginHelp")}</p>
        {!saved.canStorePassword && write && <p className="processing-stage-help">{t("storage")}</p>}
        <label className="smtp-toggle">
          <input type="checkbox" checked={draft.enabled} onChange={e => change({enabled:e.target.checked})}/>
          {t("enable")}
        </label>
      </fieldset>
      {write && <div className="processing-stage-actions">
        {saved.source === "company" && <button type="button" className="secondary-button smtp-remove"
          disabled={locked || changed} onClick={() => ask(t(remove === "restore" ? "restoreConfirm" : "removeConfirm"),
            t(remove), () => void run("delete"))}>{t(remove)}</button>}
        <button type="button" className="secondary-button" disabled={locked || !changed}
          onClick={() => {accept(saved); setStatus(undefined); setError(undefined);}}>{t("reset")}</button>
        <button type="submit" disabled={locked || !changed || !!invalid}>{t("save")}</button>
      </div>}
    </form>
    {(error || invalid) && <div role="alert" className="form-message error-message">
      {t((error || invalid)!)} {error === "conflict" && reload}
    </div>}
    {status && <p role="status" className="form-message success-message">{t(status)}</p>}
    {write && <section className="processing-stage smtp-check" aria-labelledby="smtp-test">
      <header className="processing-stage-heading"><h2 id="smtp-test">{t("verify")}</h2></header>
      <p className="processing-stage-help">{t(needsSave ? "saveFirst" : saved.testRecipient ? "testHelp" : "connectOnly")}</p>
      {saved.testRecipient && <p className="smtp-recipient">{t("recipientLabel")} <strong>{saved.testRecipient}</strong></p>}
      <div className="processing-stage-actions">
        <button className="secondary-button" type="button" disabled={!canTest} onClick={() => void run("connect")}>
          {t("test")}{pending === "connect" && "…"}
        </button>
        {saved.testRecipient && <button type="button" disabled={!canTest} onClick={() => void run("send")}>
          {t("send")}{pending === "send" && "…"}
        </button>}
      </div>
    </section>}
    {write && isCompanyAdmin(settings) && <InvitationSettings settings={settings}/>}
  </div>;
}

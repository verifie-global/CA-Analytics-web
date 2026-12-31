import { useEffect, useRef, useState } from "react";
import { fetchMessagingGateway, testVoiceConnector, updateVoiceConnector, type RequestError } from "./api";
import { permits } from "./permissions";
import type { AppSettings, VoiceConnectorAccount } from "./types";
import type { SocialSource } from "./studioDeploymentApi";
import { useSourceText, type SourceText } from "./voiceSourceMessages";

export const platforms = {
  "whatsapp-live": "WhatsApp Business",
  "messenger-live": "Facebook Messenger",
  "telegram-voice": "Telegram",
} satisfies Record<SocialSource, string>;
export const socialIds = Object.keys(platforms) as SocialSource[];
export const isSocial = (id: string): id is SocialSource => Object.hasOwn(platforms, id);

function MessagingGateway({ settings, provider }: { settings: AppSettings; provider: SocialSource }) {
  const t = useSourceText();
  const [gateway, setGateway] = useState<Awaited<ReturnType<typeof fetchMessagingGateway>> | null>();
  const [copied, setCopied] = useState(false);
  const callback = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    async function refresh() {
      const result = await fetchMessagingGateway(settings, provider).catch(() => null);
      if (!active) return;
      setGateway(result);
      timer = window.setTimeout(refresh, 20000);
    }
    void refresh();
    return () => { active = false; window.clearTimeout(timer); };
  }, [settings, provider]);
  const url = gateway?.webhook_path ? settings.baseUrl.replace(/\/+$/, "") + gateway.webhook_path : "";
  return <>
    <p><strong>{t(gateway === undefined ? "gatewayLoading" : !gateway ? "gatewayUnavailable" :
      gateway.online ? "workerOnline" : gateway.paired ? "workerOffline" : "workerMissing")}</strong></p>
    {url && <>
      <div className="vs-fields"><label>{t("callbackUrl")}
        <input ref={callback} readOnly value={url} onFocus={event => event.currentTarget.select()} />
      </label></div>
      <div className="vs-actions">
        <button className="secondary-button" type="button" onClick={async () => {
          try { await navigator.clipboard.writeText(url); setCopied(true); }
          catch { callback.current?.focus(); callback.current?.select(); }
        }}>{t(copied ? "callbackCopied" : "copyCallback")}</button>
      </div>
      <p>{t(provider === "telegram-voice" ? "telegramCallback" : "metaCallback")}</p>
    </>}
  </>;
}

type Props = {
  provider: SocialSource; settings: AppSettings; account?: VoiceConnectorAccount;
  update: (value: VoiceConnectorAccount) => void; busy: boolean; setBusy: (value: boolean) => void;
  dirty: boolean; setDirty: (value: boolean) => void; reload: () => void; onUnauthorized: () => void;
};

export function SocialVoiceConnector({ provider, settings, account, update, busy, setBusy, dirty,
  setDirty, reload, onUnauthorized }: Props) {
  const t = useSourceText();
  const telegram = provider === "telegram-voice";
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState<SourceText>();
  const [saved, setSaved] = useState(false);
  const initial = (key: string) => String(account?.configuration[key] ?? "");
  const value = (key: string) => draft[key] ?? initial(key);
  const bound = !!(account?.enabled || initial("agent_id") || initial("deployment_id"));
  const canEdit = permits(settings, "voiceConnectors", "write");
  const locked = busy || !canEdit || bound || error === "conflict";
  const stored = (key: string) => value("line") === initial("line") && account?.secret_fields[key];
  const credentials = telegram ? ["access_token", "webhook_verify_token"] :
    ["access_token", "app_secret", "webhook_verify_token"];
  const valid = /^[1-9][0-9]{0,31}$/.test(value("line")) &&
    (telegram || /^v[1-9]\d{0,2}\.\d{1,2}$/.test(value("api_version"))) &&
    credentials.every(key => value(key) || stored(key)) &&
    (!draft.webhook_verify_token || /^[A-Za-z0-9_-]{16,256}$/.test(draft.webhook_verify_token));
  const status = account?.last_test?.status ?? account?.last_test_status;

  function field(key: string, label: SourceText) {
    const secret = credentials.includes(key);
    return <label>{t(label)}
      <input disabled={locked} type={secret ? "password" : "text"} value={value(key)}
        autoComplete={secret ? "new-password" : "off"} spellCheck={false}
        inputMode={key === "line" ? "numeric" : undefined} maxLength={key === "line" ? 32 : 16384}
        placeholder={stored(key) ? t("keep") : key === "api_version" ? "v27.0" : ""}
        onChange={event => {
          const next = { ...draft, [key]: event.target.value.trim() };
          setDraft(next); setDirty(Object.keys(next).some(k => next[k] !== initial(k)));
          setSaved(false); setError(undefined);
        }} />
    </label>;
  }

  async function run(action: "test" | "save" | "clear") {
    if (busy || (action === "clear" && !window.confirm(t("clearSocial")))) return;
    setBusy(true); setSaved(false); setError(undefined);
    try {
      if (action === "test" && account) {
        const result = await testVoiceConnector(settings, provider);
        update({ ...account, last_test: result });
        return;
      }
      const clear = action === "clear";
      const next = await updateVoiceConnector(settings, provider, {
        display_name: platforms[provider], enabled: false, expected_version: account?.configuration_version ?? 0,
        configuration: clear ? {} : telegram ? { line: value("line") } :
          { line: value("line"), api_version: value("api_version") },
        secrets: clear ? {} : Object.fromEntries(credentials.filter(k => draft[k]).map(k => [k, draft[k]])),
        clear_secrets: clear ? credentials : [],
      });
      update(next); setDraft({}); setDirty(false); setSaved(true);
    } catch (e) {
      const code = (e as RequestError)?.status;
      if (code === 401) return onUnauthorized();
      setError(code === 409 || code === 412 ? "conflict" : code === 503 ? "storage" : code === 403 ? "denied" : "failed");
    } finally { setBusy(false); }
  }

  return <section className="vs-card">
    <h3>{platforms[provider]}</h3>
    <MessagingGateway key={settings.companyId} settings={settings} provider={provider} />
    <p>{t(telegram ? "socialBotHelp" : "socialMetaHelp")}</p>
    <div className="vs-fields">
      {field("line", telegram ? "botId" : provider === "messenger-live" ? "pageId" : "phoneId")}
      {!telegram && field("api_version", "metaVersion")}
      {field("access_token", telegram ? "botToken" : "metaToken")}
      {!telegram && field("app_secret", "appSecret")}
      {field("webhook_verify_token", "webhookToken")}
    </div>
    <p>{t(bound ? "socialBound" : "socialTokenHelp")}</p>
    <div className="vs-actions">
      {canEdit && !bound && <button className="primary-button" disabled={locked || !valid || !dirty}
        onClick={() => void run("save")}>{t("save")}</button>}
      {permits(settings, "voiceConnectors.test", "write") && !account?.enabled &&
        <button className="secondary-button" disabled={busy || dirty || !account || !valid || error === "conflict"}
          onClick={() => void run("test")}>{t("test")}</button>}
      {canEdit && !bound && account?.secret_fields.access_token &&
        <button className="secondary-button" disabled={locked || dirty} onClick={() => void run("clear")}>{t("clear")}</button>}
      {error === "conflict" && <button className="secondary-button" onClick={reload}>{t("reload")}</button>}
    </div>
    {error ? <p className="vs-error" role="alert">{t(error)}</p> :
      saved ? <p role="status">{t("saved")}</p> : !dirty && status && permits(settings, "voiceConnectors.test") &&
        <p role="status">{t(status === "credentials_verified" ? "verified" : status === "ready" ? "socialReady" : "failed")}</p>}
  </section>;
}

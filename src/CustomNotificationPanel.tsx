import { useEffect, useRef, useState, type RefObject } from "react";
import type { AppSettings } from "./types";
import { useI18n } from "./i18n";
import { permits } from "./permissions";
import { useStudioConfirm } from "./useStudioConfirm";
import { CustomNotificationEditor } from "./CustomNotificationEditor";
import { NotificationCurlImport } from "./NotificationCurlImport";
import { NotificationMonitor } from "./NotificationMonitor";
import { notificationMessages, type NotificationText } from "./customNotificationMessages";
import { draftFor, notificationApi, type NotificationDraft, type NotificationProfile,
  type NotificationSettings, type NotificationSpec } from "./customNotificationApi";
import "./customNotificationPanel.css";

type Props = {
  settings: AppSettings; onUnauthorized?: () => void;
  pushOnly?: boolean; start?: string; openPush?: (id: string) => void;
  guard?: RefObject<((leave: () => void) => void) | null>;
};
type Operation = "read" | "save" | "remove" | "check";

function sameDestination(a: NotificationSpec, b: NotificationSpec) {
  return (["channel", "environment", "url", "method", "auth", "tokenUrl", "clientId", "scope", "certificateAlias"] as const)
    .every(key => (a[key] ?? "") === (b[key] ?? ""));
}

function problem(error: unknown): NotificationText {
  const { status, code } = (error ?? {}) as { status?: number; code?: string };
  if (status === 401 || status === 403) return "denied";
  if (status === 409 || status === 404) return "conflict";
  switch (code) {
    case "retry": return "retryInvalid";
    case "oauth2": case "certificate": return code;
    case "invalid": case "url": case "auth": case "headers": case "template": case "response":
    case "reenter": case "duplicate": case "approval": case "encryption": case "limit":
    case "sample": case "disabled": return code;
    default: return "failed";
  }
}

export function CustomNotificationPanel(props: Props) {
  const { settings, pushOnly, start } = props;
  if (!permits(settings, "smsSettings")) return null;
  const write = permits(settings, "smsSettings", "write");
  const key = JSON.stringify([settings.baseUrl, settings.companyId, settings.userId, settings.accessToken,
    write, !!pushOnly, start]);
  return <Workspace key={key} {...props} write={write}/>;
}

function Workspace({ settings, onUnauthorized, write, guard, pushOnly, start, openPush }: Props & { write: boolean }) {
  const t = notificationMessages(useI18n().locale);
  const { ask, discard, dialog, dismiss } = useStudioConfirm();
  const active = useRef<AbortController | null>(null);
  const [saved, setSaved] = useState<NotificationSettings>();
  const [id, setId] = useState("");
  const [edits, setEdits] = useState<NotificationDraft>();
  const [approved, setApproved] = useState<boolean>();
  const [feedback, setFeedback] = useState<NotificationText>();
  const [error, setError] = useState<NotificationText>();
  const [pending, setPending] = useState<Operation>();
  const [generation, setGeneration] = useState(0);
  const [monitor, setMonitor] = useState(false);
  const profile = saved?.profiles.find(p => p.id === id);
  const initial = draftFor(profile, start === "new-push" ? "push" : "sms");
  const draft = edits ?? initial;
  const dirty = !!edits && JSON.stringify(edits) !== JSON.stringify(initial);
  const busy = !!pending;
  const push = draft.spec.channel === "push";
  const unlocked = push ? saved?.pushEnabled : saved?.smsEnabled;
  const permittedUrl = approved ?? (profile?.approved && sameDestination(profile.spec, draft.spec));
  const canEnable = unlocked && permittedUrl && draft.spec.environment === "production";

  function select(item?: NotificationProfile) {
    setId(item?.id ?? crypto.randomUUID());
    setGeneration(g => g + 1);
    setEdits(undefined);
    setError(undefined);
    setFeedback(undefined);
    setApproved(undefined);
  }

  function change(next: NotificationDraft) {
    if (busy || !write) return;
    if (!sameDestination(next.spec, draft.spec)) {
      setApproved(undefined);
      next = { ...next, enabled: false, makeDefault: false };
    }
    setEdits(next);
    setFeedback(undefined);
    setError(undefined);
  }

  async function run(op: Operation, sampleStatus?: number, sampleResponse?: string): Promise<boolean | null> {
    if (active.current || op !== "read" && (!write || !saved || !id)) return null;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setPending(op);
    setFeedback(undefined);
    setError(undefined);
    const api = notificationApi(settings, signal);
    try {
      if (op === "check") {
        const result = await api.check(id, draft, saved!.version, sampleStatus, sampleResponse);
        if (signal.aborted) return null;
        setApproved(result.approved);
        if (sampleStatus === undefined) setFeedback("valid");
        return result.accepted;
      }
      const next = op === "save" ? await api.save(id, draft, saved!.version)
        : op === "remove" ? await api.remove(id, saved!.version) : await api.read();
      if (signal.aborted) return null;
      if (!Array.isArray(next.profiles) || !Number.isInteger(next.version)) throw new Error();
      setSaved(next);
      const requested = op === "read" && !saved ? start : id;
      select(requested === "new-push" && write ? undefined :
        next.profiles.find(p => p.id === requested) ?? next.profiles[0]);
      if (op !== "read") setFeedback(op === "remove" ? "removed" : "saved");
    } catch (e) {
      if (signal.aborted) return null;
      const reason = problem(e);
      setError(reason);
      if (reason === "denied") {
        setEdits(undefined);
        setSaved(undefined);
        dismiss();
        if ((e as { status?: number }).status === 401) onUnauthorized?.();
      }
    } finally {
      if (active.current === controller) {
        active.current = null;
        setPending(undefined);
      }
    }
    return null;
  }

  useEffect(() => {
    void run("read");
    return () => { active.current?.abort(); active.current = null; };
  }, []);
  useEffect(() => {
    if (!guard) return;
    guard.current = leave => { if (!active.current) discard(dirty, leave); };
    return () => { guard.current = null; };
  }, [guard, dirty, discard]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const notice = error ? <div className="form-message error-message" role="alert">{t(error)}
    {error !== "denied" && (!saved || error === "conflict") &&
      <button type="button" className="small-button secondary-button" disabled={busy}
        onClick={() => discard(dirty, () => void run("read"))}>{t("retry")}</button>}
  </div> : feedback && <p className="form-message" role="status">{t(feedback)}</p>;
  if (!saved) return <div data-i18n-skip>{notice ?? <p role="status">{t("loading")}</p>}</div>;

  if (pushOnly) return <div className="cn-workspace" data-i18n-skip>
    <p className="form-message">{t(saved.pushDeliveryEnabled ? "pushReady" : "pushLock")}</p>
    <div className="processing-stage cn-provider">
      <div><strong>Infobip</strong><p className="processing-stage-help">{t("managed")}</p></div>
      <span>{t(saved.infobipConfigured ? "ready" : "missingSetup")}</span>
    </div>
    <section className="processing-stage">
      <header className="processing-stage-heading"><h2>{t("tab")}</h2>
        {write && <button className="small-button" type="button" onClick={() => openPush?.("new-push")}>+ {t("addPush")}</button>}
      </header>
      {saved.profiles.every(p => p.spec.channel !== "push") && <p className="processing-stage-help">{t("empty")}</p>}
      {saved.profiles.filter(p => p.spec.channel === "push").map(p => <button className="secondary-button cn-provider"
        key={p.id} type="button" onClick={() => openPush?.(p.id)}>{p.spec.name}
        <span>{t(p.enabled && p.approved && saved.pushEnabled ? "enabled" : "inactive")}</span></button>)}
    </section>
  </div>;
  const lock = !unlocked ? t(push ? "customPushLock" : "smsLock") + " " + t("safe")
    : draft.spec.environment === "sandbox" ? t("sandbox") : !permittedUrl ? t("approval") : null;
  return <div className="cn-workspace" data-i18n-skip>
    <div className="cn-actions cn-toolbar">
      <button type="button" className="secondary-button small-button" aria-pressed={!monitor}
        onClick={() => setMonitor(false)}>{t("configuration")}</button>
      <button type="button" className="secondary-button small-button" aria-pressed={monitor}
        onClick={() => setMonitor(true)}>{t("activity")}</button>
      <div className="cn-gates">
        <span data-active={saved.smsEnabled}>SMS · {t(saved.smsEnabled ? "openGate" : "closedGate")}</span>
        <span data-active={saved.pushEnabled}>{t("push")} · {t(saved.pushEnabled ? "openGate" : "closedGate")}</span>
      </div>
    </div>
    {monitor && <NotificationMonitor settings={settings} onUnauthorized={onUnauthorized}/>}
    <div className="cn-setup" hidden={monitor}>
    <div className="cn-picker">
      {!!saved.profiles.length && <label className="stt-settings-field">{t("select")}
        <select value={profile ? id : ""} disabled={busy}
          onChange={e => {
            const item = saved.profiles.find(p => p.id === e.target.value);
            if (item) discard(dirty, () => select(item));
          }}>
          {!profile && <option value="" disabled>{t("create")}</option>}
          {saved.profiles.map(p => <option key={p.id} value={p.id}>
            {p.spec.name} · {p.spec.channel === "sms" ? "SMS" : t("push")}
          </option>)}
        </select>
      </label>}
      {write && !!profile && <button type="button" className="secondary-button small-button"
        disabled={busy || saved.profiles.length >= 32} onClick={() => discard(dirty, () => select())}>+ {t("create")}</button>}
    </div>
    {lock && <p className="form-message cn-lock">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>
      </svg>{lock}
    </p>}
    {!saved.canStoreSecrets && <p role="alert" className="form-message error-message">{t("encryption")}</p>}
    {!write && !profile ? <p>{t("empty")}</p> : <>
      {write && !profile && <NotificationCurlImport key={"curl-" + generation} draft={draft} busy={busy}
        onApply={next => { change(next); setGeneration(g => g + 1); }}/>}
      {write && <p className="processing-stage-help">{t("storage")}</p>}
      <CustomNotificationEditor key={generation} {...{ draft, change, profile, busy }} readOnly={!write}
        certificates={saved.certificates?.[draft.spec.channel]}
        check={(status, response) => run("check", status, response)}/>
      {write && <div className="processing-stage cn-controls">
        <div className="cn-actions">
          <label><input type="checkbox" checked={draft.enabled} disabled={busy || !draft.enabled && !canEnable}
            onChange={e => change({ ...draft, enabled: e.target.checked, makeDefault: false })}/>{t("activate")}</label>
          <label><input type="checkbox" checked={draft.makeDefault} disabled={busy || !draft.enabled || !canEnable}
            onChange={e => change({ ...draft, makeDefault: e.target.checked })}/>{t("preferred")}</label>
        </div>
        <p className="processing-stage-help">{t("priority")}</p>
        {notice}
        <div className="cn-actions">
          {profile && <button type="button" className="small-button secondary-button cn-delete"
            disabled={busy || !saved.canStoreSecrets} onClick={() => ask(t("confirm"), t("remove"), () => void run("remove"))}>
            {t("remove")}</button>}
          <button type="button" className="small-button secondary-button" disabled={busy || !dirty}
            onClick={() => discard(dirty, () => select(profile))}>{t("reset")}</button>
          <button type="button" className="small-button secondary-button" disabled={busy}
            onClick={() => void run("check")}>{t("check")}</button>
          <button type="button" className="small-button" disabled={busy || !dirty || !saved.canStoreSecrets || error === "conflict"}
            onClick={() => profile?.enabled || draft.enabled
              ? ask(profile?.enabled ? t("changeActive") : t("activate") + "?", t("save"), () => void run("save"))
              : void run("save")}>{t("save")}</button>
        </div>
      </div>}
    </>}
    </div>
    {dialog}
  </div>;
}

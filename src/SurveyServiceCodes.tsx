import { useEffect, useId, useRef, useState } from "react";
import { request } from "./api";
import { useI18n } from "./i18n";
import { CollectionData } from "./SurveyCollectionData";
import { surveyMessages } from "./surveyMessages";
import { serviceCodeMessages } from "./surveyServiceCodeMessages";
import type { AppSettings } from "./types";

type Mapping = {
  surveyVersion: number; mappedVersion: number | null;
  revision: string | null; codes: string[]; ready: boolean;
};
type Props = {
  settings: AppSettings; root: string; version: number; editable: boolean; ready: boolean; releaseCodes?: boolean;
  onDenied: (status: number) => void; onDirty: (value: boolean) => void;
  onReload: () => void; setBusy: (value: boolean) => void;
  ask: (message: string, action: string, accept: () => void) => void;
};

export function SurveyServiceCodes(props: Props) {
  const path = props.root + "/service-codes";
  return <CollectionData onDenied={props.onDenied}
    load={signal => request<Mapping>(props.settings, path, { signal, cache: "no-store" })}>
    {initial => <Editor {...props} initial={initial} path={path} />}
  </CollectionData>;
}

function Editor({ settings, initial, path, version, ready, editable, releaseCodes, onDirty, setBusy, onDenied, onReload, ask }:
    Props & { initial: Mapping; path: string }) {
  const { locale } = useI18n();
  const t = serviceCodeMessages(locale), common = surveyMessages(locale);
  const [saved, setSaved] = useState(initial);
  const [text, setText] = useState(initial.codes.join("\n"));
  const [status, setStatus] = useState<"saved" | "stale" | "duplicate" | "invalid" | "failed">();
  const locked = useRef(false);
  const mounted = useRef(false);
  const hint = useId();

  // Codes are opaque identifiers. Never parse numbers or change case.
  const lines = text.split(/\r?\n/);
  const codes = lines.map(line => line.trim()).filter(Boolean);
  const problem = codes.length > 100 ? "tooMany" :
    codes.some(code => code.length > 100) || lines.some(line => /[\u0000-\u001f\u007f-\u009f]/.test(line)) ? "invalid" :
    new Set(codes).size !== codes.length ? "repeated" : undefined;
  const dirty = !!problem || codes.join("\n") !== saved.codes.join("\n");
  const outdated = saved.codes.length > 0 && saved.mappedVersion !== saved.surveyVersion;
  const releaseOnly = !editable && !!releaseCodes && saved.codes.length > 0;
  const removing = releaseOnly || (saved.codes.length > 0 && codes.length === 0);
  const changedSurvey = saved.surveyVersion !== version;
  const canSave = (editable || releaseOnly) && !problem && status !== "stale" && !changedSurvey &&
    (removing || (saved.ready && ready && codes.length > 0 && (dirty || outdated)));
  const action = removing ? t("remove") : outdated ? t("confirmVersion") + " v" + version : common("saveChanges");

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);

  async function save() {
    if (!mounted.current || locked.current || !canSave) return;
    locked.current = true;
    setBusy(true);
    setStatus(undefined);
    try {
      const result = await request<Mapping>(settings, path, {
        method: "PUT", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ surveyVersion: saved.surveyVersion, revision: saved.revision, codes: removing ? [] : codes, confirmed: true }),
      });
      if (!mounted.current) return;
      setSaved(result);
      setText(result.codes.join("\n"));
      setStatus("saved");
    } catch (error) {
      if (!mounted.current) return;
      const { status: http, code } = (error ?? {}) as { status?: number; code?: string };
      if (http === 401 || http === 403) onDenied(http);
      else if (http === 409 && code === "duplicate") setStatus("duplicate");
      else if (http === 409 || http === 404) setStatus("stale");
      else setStatus(http === 400 || http === 422 ? "invalid" : "failed");
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return <>
    <div className="sc-stack sc-question">
      <div className="sc-row">
        <strong>{t("shared")}</strong>
        <span className="sc-badge" data-status={saved.codes.length && !outdated && saved.ready ? "sent" : undefined}>
          {saved.codes.length ? t("assigned") + " v" + saved.mappedVersion : t("empty")}
        </span>
      </div>
      <div>{t("scope")}</div>
      <small>{t("delivery")}</small>
    </div>
    {changedSurvey ? <div role="alert">{t("changed")}</div> :
      releaseOnly ? <div role="status">{t("archived")}</div> :
      !saved.ready || !ready ? <div role="status">{t("notReady")}</div> :
      outdated && <div role="status">{t("review")} v{saved.surveyVersion}.</div>}
    <div className="sc-stack">
      <div className="sc-row">
        <label htmlFor={hint + "-input"}>{t("title")}</label>
        <small>{codes.length} / 100</small>
      </div>
      <textarea id={hint + "-input"} aria-describedby={hint} aria-invalid={!!problem}
        rows={6} value={text} readOnly={!editable || changedSurvey} spellCheck={false}
        autoCapitalize="off" autoCorrect="off" placeholder={editable ? "0012\nBRANCH-01" : undefined}
        onChange={event => {
          if (!editable || changedSurvey || locked.current) return;
          setText(event.target.value);
          if (status !== "stale") setStatus(undefined);
        }} />
      <small id={hint}>{t("hint")}{editable && " " + t("clearHint")}</small>
    </div>
    {problem && <div role="alert">{t(problem)}</div>}
    {status === "saved" ? <div role="status">{t("saved")}</div> :
      status && <div role="alert">{t(status)}</div>}
    <div className="sv-actions">
      {(editable || releaseOnly) && <button type="button" className="small-button" disabled={!canSave} onClick={() => {
        const summary = removing ? t("confirmRemove") :
          t("title") + " · " + codes.length + " · v" + version + ". " + t("confirm");
        ask(summary, action, () => void save());
      }}>{action}</button>}
      <button type="button" className="small-button secondary-button" onClick={onReload}>{common("refresh")}</button>
    </div>
  </>;
}

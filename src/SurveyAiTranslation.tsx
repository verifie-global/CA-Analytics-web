import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "./i18n";
import { surveyMessages } from "./surveyMessages";
import { translationMessages } from "./surveyTranslationMessages";
import type { Suggestions, TranslationPreview, TranslationStyle } from "./surveyTranslationApi";
import type { LocaleCode } from "./types";
import "./surveyAiTranslation.css";

export type TranslationField = {
  key: string; label: string; source: string; current: string; limit: number;
  changed: boolean; channel?: "sms" | "email";
};
type Props = {
  version: number; source: LocaleCode; initial: LocaleCode; preview: TranslationPreview;
  fields: (target: LocaleCode) => TranslationField[];
  onApply: (suggestions: Partial<Record<LocaleCode, Suggestions>>) => void;
  onDenied: (status: number) => void; templates?: boolean; disabled?: boolean;
};
type Row = TranslationField & { lang: LocaleCode; text: string; use: boolean };
const languages: LocaleCode[] = ["hy", "en", "ru"];
const styles: TranslationStyle[] = ["professional", "banking", "friendly"];

function valid(row: Row) {
  const markers = (s: string) =>
    (s.trim().replace(/\r\n?/g, "\n").match(/https?:\/\/[^\s{}*]+|\{\{[^{}\r\n]+\}\}|[{}]|\*\*|__|\*|(?:^|\n)[ \t]*[-•][ \t]+|\n/gi) ?? [])
      .sort().join("\0");
  return !!row.text.trim() && row.text.length <= row.limit && markers(row.source) === markers(row.text);
}

// Each request includes only stable references into the saved version.
function batches(fields: TranslationField[]) {
  const chunks: TranslationField[][] = [];
  let size = 0;
  for (const field of fields) {
    if (!chunks.length || chunks[chunks.length - 1].length >= 48 || size + field.source.length > 4500) {
      chunks.push([]);
      size = 0;
    }
    chunks[chunks.length - 1].push(field);
    size += field.source.length;
  }
  return chunks;
}

export function SurveyAiTranslation(props: Props) {
  const t = translationMessages(useI18n().locale);
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="small-button secondary-button button-with-icon sta-trigger"
      disabled={props.disabled} onClick={() => setOpen(true)}>
      <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
        <path d="m10 3 2.2 6.8L19 12l-6.8 2.2L10 21l-2.2-6.8L1 12l6.8-2.2Z M19 1v7m-3.5-3.5h7M20 16v6m-3-3h6"/>
      </svg>
      {t("translate")}
    </button>
    {open && createPortal(<Review {...props} close={() => setOpen(false)} />, document.body)}
  </>;
}

function Review({ source, initial, version, preview, fields, templates, onApply, onDenied, close }: Props & { close: () => void }) {
  const { locale } = useI18n();
  const common = surveyMessages(locale), t = translationMessages(locale);
  const options = languages.filter(code => code !== source);
  const [targets, setTargets] = useState<LocaleCode[]>([options.includes(initial) ? initial : options[0]]);
  const [style, setStyle] = useState<TranslationStyle>("professional");
  const [all, setAll] = useState(false);
  const [channel, setChannel] = useState("both");
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<"failed" | "stale">();
  const [progress, setProgress] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const active = useRef<AbortController | null>(null);
  const title = useId();
  useLayoutEffect(() => {
    const el = dialog.current!;
    if (el.showModal) el.showModal(); else el.open = true;
    return () => { active.current?.abort(); el.close?.(); };
  }, []);

  const groups = targets.flatMap(lang => batches(fields(lang).filter(f =>
    (!templates || channel === "both" || channel === f.channel) &&
    (all || !f.current.trim() || f.changed))).map(batch => ({ lang, batch })));
  const count = groups.reduce((total, group) => total + group.batch.length, 0);
  const chosen = rows.filter(r => r.use);
  const invalid = chosen.some(row => !valid(row));

  async function generate() {
    if (active.current || !count) return;
    const controller = new AbortController();
    active.current = controller;
    setError(undefined);
    const next: Row[] = [];
    try {
      for (const [i, { lang, batch }] of groups.entries()) {
        setProgress(common(lang) + " · " + (i + 1) + "/" + groups.length);
        const values = await preview({ version, source, target: lang, style, fields: batch.map(f => f.key) }, controller.signal);
        if (controller.signal.aborted) return;
        for (const item of batch) next.push({ ...item, lang, text: values[item.key], use: true });
      }
      setRows(next);
    } catch (failure) {
      if (controller.signal.aborted) return;
      const status = (failure as { status?: number })?.status;
      if (status === 401 || status === 403) { close(); onDenied(status); }
      else setError(status === 409 ? "stale" : "failed");
    } finally {
      if (!controller.signal.aborted) setProgress("");
      active.current = null;
    }
  }
  function update(index: number, patch: Partial<Pick<Row, "text" | "use">>) {
    setRows(old => old.map((row, i) => i === index ? { ...row, ...patch } : row));
  }
  function apply() {
    if (!chosen.length || invalid) return;
    const result: Partial<Record<LocaleCode, Suggestions>> = {};
    for (const row of chosen) (result[row.lang] ??= {})[row.key] = row.text.trim();
    onApply(result);
    close();
  }

  return <dialog ref={dialog} className="modal-card sta-dialog" aria-labelledby={title} data-i18n-skip
    onCancel={e => { e.preventDefault(); close(); }}>
    <header>
      <div><small>{t("from")} · {common(source)}</small><h2 id={title}>{t(rows.length ? "review" : "translate")}</h2></div>
      <button type="button" className="call-dialog-close" aria-label={common("close")} onClick={close}>×</button>
    </header>
    <div className="sta-body">
      {!rows.length ? <>
        <fieldset disabled={!!progress}>
          <legend>{t("target")}</legend>
          <div className="sta-targets">{options.map(code => <label key={code}>
            <input type="checkbox" checked={targets.includes(code)} onChange={event => setTargets(event.target.checked
              ? [...targets, code] : targets.filter(c => c !== code))}/>{common(code)}
          </label>)}</div>
          {templates && <label>{t("channel")}<select value={channel} onChange={e => setChannel(e.target.value)}>
            <option value="both">{t("both")}</option><option value="sms">SMS</option><option value="email">{t("email")}</option>
          </select></label>}
          <label>{t("tone")}<select value={style} onChange={e => setStyle(e.target.value as TranslationStyle)}>
            {styles.map(value => <option key={value} value={value}>{t(value)}</option>)}
          </select></label>
          <label>{t("content")}<select value={all ? "all" : "changes"} onChange={e => setAll(e.target.value === "all")}>
            <option value="changes">{t("changes")}</option><option value="all">{t("all")}</option>
          </select></label>
        </fieldset>
        <p>{t("intro")}</p>
        {progress && <strong role="status">{t("generating")} · {progress}</strong>}
        {!count && targets.length > 0 && <p role="status">{t("none")}</p>}
        {error && <p role="alert">{t(error)}</p>}
      </> : <>
        <p>{t("hint")}</p>
        {rows.map((row, i) => <section key={row.lang + row.key} className="sta-row">
          <label className="sta-choice">
            <input type="checkbox" aria-label={t("use") + " · " + common(row.lang) + " · " + row.label}
              checked={row.use} onChange={e => update(i, { use: e.target.checked })}/>
            {row.label}
          </label>
          <div className="sta-pair">
            <div><small>{common(source)}</small><p lang={source}>{row.source}</p>
              {row.current && <><small>{t("keep")}</small><p lang={row.lang}>{row.current}</p></>}
            </div>
            <label>{common(row.lang)}
              <textarea lang={row.lang} rows={row.source.length > 100 ? 5 : 2}
                aria-label={common(row.lang) + " · " + row.label} aria-invalid={row.use && !valid(row)}
                disabled={!row.use} value={row.text} maxLength={row.limit} onChange={e => update(i, { text: e.target.value })}/>
              <small>{row.text.length} / {row.limit}</small>
            </label>
          </div>
        </section>)}
      </>}
    </div>
    {invalid && <p role="alert">{t("invalid")}</p>}
    <footer>
      <button className="small-button secondary-button" type="button" onClick={close}>{common("cancel")}</button>
      {rows.length ? <button type="button" className="small-button" disabled={!chosen.length || invalid}
        onClick={apply}>{t("apply")} · {chosen.length}</button> :
        <button type="button" className="small-button" disabled={!count || !!progress || error === "stale"}
          onClick={() => void generate()}>{t("generate")} · {count}</button>}
    </footer>
  </dialog>;
}

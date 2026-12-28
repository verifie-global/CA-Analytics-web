import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";
import { SurveyAiTranslation, type TranslationField } from "./SurveyAiTranslation";
import { translationMessages } from "./surveyTranslationMessages";
import type { Suggestions } from "./surveyTranslationApi";
import { campaignMessages } from "./surveyCampaignMessages";
import { surveyMessages } from "./surveyMessages";
import { templateMessages } from "./surveyTemplateMessages";
import type { CampaignApi, CampaignTemplates, MessageFields, TemplateOverrides } from "./surveyCampaignApi";
import type { LocaleCode } from "./types";
import "./surveyMessageTemplates.css";

type Props = {
  initial: CampaignTemplates; api: CampaignApi; languages: LocaleCode[]; editable: boolean;
  onDirty: (value: boolean) => void; setBusy: (value: boolean) => void;
  onDenied: (status: number) => void; onReload: () => void;
};
type Field = keyof MessageFields;
type TextField = Exclude<Field, "accent">;
type Input = HTMLInputElement | HTMLTextAreaElement;
const locales = ["en", "hy", "ru"] as const;
const limits = {
  sms: 320, smsReminder: 320, subject: 160, heading: 160, body: 3000, button: 60,
  footer: 500, accent: 7, reminderSubject: 160, reminderBody: 3000,
};
const fields = Object.keys(limits) as Field[];
const isSms = (key: Field) => key === "sms" || key === "smsReminder";
const isMultiline = (key: Field) => isSms(key) || key === "body" || key === "reminderBody" || key === "footer";
const variables = (key: Field) => ["{{name}}", "{{company}}", "{{survey}}",
  ...(!isSms(key) ? ["{{expires}}"] : key === "sms" ? ["{{link}}"] : [])];

function valid(key: Field, value: string) {
  if (key === "accent") return /^#[a-f0-9]{6}$/i.test(value);
  if (value.length > limits[key] || (value.match(/\{\{link\}\}/g)?.length ?? 0) > 1) return false;
  let rest = value;
  for (const token of variables(key)) rest = rest.replaceAll(token, "");
  return !/[{}]/.test(rest) && !/[\u0000-\u001f\u007f-\u009f]/.test(isMultiline(key) ? rest.replace(/\r?\n/g, "") : rest);
}

// Keep the request sparse so resetting a field restores the server's localized default.
function overrides(draft: TemplateOverrides) {
  const result: TemplateOverrides = {};
  for (const locale of locales) {
    for (const key of fields) {
      const value = draft[locale]?.[key]?.trim();
      if (value) (result[locale] ??= {})[key] = value;
    }
  }
  return result;
}

function Preview({ language, values, sms, reminder }: {
  language: LocaleCode; values: MessageFields; sms: boolean; reminder: boolean;
}) {
  const t = templateMessages(useI18n().locale), sample = templateMessages(language);
  const tokens = {
    company: sample("company"), name: sample("name"), survey: sample("survey"),
    link: "https://ca.satisfai.cx/s#ExampleSurveyLink12345", expires: "2030-05-10 12:00 UTC",
  };
  function fill(key: TextField) {
    return values[key].replace(/\{\{(company|name|survey|link|expires)\}\}/g,
      (match, name: keyof typeof tokens, offset: number, text: string) => {
        if (name !== "link" || key !== "sms") return variables(key).includes(match) ? tokens[name] : match;
        const before = offset > 0 && /\S/.test(text[offset - 1]) ? " " : "";
        const after = /\S/.test(text[offset + match.length] ?? "") ? " " : "";
        return before + tokens.link + after;
      }).trim();
  }
  const accent = values.accent;
  const [r, g, b] = [1, 3, 5].map(offset => parseInt(accent.slice(offset, offset + 2), 16));
  const color = r * 299 + g * 587 + b * 114 >= 150000 ? "#161b31" : "#fff";
  return <section className="smt-preview" aria-label={t("preview")}>
    <div className="sc-row"><h3>{t("preview")}</h3><small>{t("sample")}</small></div>
    {sms ? <div className="smt-device" lang={language}>
      <strong>{tokens.company}</strong>
      <p>{fill(reminder ? "smsReminder" : "sms")}
        {!reminder && !values.sms.includes("{{link}}") && " " + tokens.link}</p>
    </div> : <div lang={language}>
      <strong className="smt-subject">{fill(reminder ? "reminderSubject" : "subject")}</strong>
      <div className="smt-email" style={{ borderTopColor: accent }}>
        <strong>{tokens.company}</strong>
        <h4>{fill("heading")}</h4>
        <p>{fill(reminder ? "reminderBody" : "body")}</p>
        {!reminder && <span style={{ backgroundColor: accent, color }}>{fill("button")} →</span>}
        <small>{sample("validity")} {tokens.expires}</small>
        <p>{fill("footer")}</p>
      </div>
    </div>}
  </section>;
}

export function SurveyMessageTemplates({ initial, api, languages, editable, onDirty, setBusy, onDenied, onReload }: Props) {
  const { locale } = useI18n();
  const t = templateMessages(locale), common = surveyMessages(locale), campaign = campaignMessages(locale);
  const [baseline, setBaseline] = useState(initial);
  const [draft, setDraft] = useState(() => overrides(initial.templates));
  const [language, setLanguage] = useState<LocaleCode>(languages[0] ?? "en");
  const [sms, setSms] = useState(true);
  const [reminder, setReminder] = useState(false);
  const [focused, setFocused] = useState<TextField>("sms");
  const [status, setStatus] = useState<"saved" | "conflict" | "failed" | "invalid">();
  const locked = useRef(false);
  const mounted = useRef(false);
  const inputs = useRef<Partial<Record<TextField, Input>>>({});
  const changes = overrides(draft);
  const dirty = JSON.stringify(changes) !== JSON.stringify(overrides(baseline.templates));
  const invalid = locales.flatMap(code => fields.filter(key => {
    const value = changes[code]?.[key];
    return value && !valid(key, value);
  }).map(key => common(code) + " · " + t(key)));
  const defaults = baseline.defaults[language];
  const values = { ...defaults, ...changes[language] };
  const visible: TextField[] = sms ? [reminder ? "smsReminder" : "sms"] :
    reminder ? ["reminderSubject", "heading", "reminderBody", "footer"] : ["subject", "heading", "body", "button", "footer"];
  const active = visible.includes(focused) ? focused : visible[0];
  const source = baseline.sourceLanguage ?? languages[0] ?? "en";
  const sourceDirty = JSON.stringify(changes[source]) !== JSON.stringify(overrides(baseline.templates)[source]);
  function translationFields(target: LocaleCode): TranslationField[] {
    const originals = { ...baseline.defaults[source], ...baseline.templates[source] };
    return fields.filter((key): key is TextField => key !== "accent" && !!originals[key]).map(key => ({
      key, label: t(key), source: originals[key], current: changes[target]?.[key] ?? "", limit: limits[key],
      channel: isSms(key) ? "sms" : "email",
      changed: !!baseline.changed?.[target]?.includes(key) && changes[target]?.[key] === baseline.templates[target]?.[key],
    }));
  }
  function applyTranslations(suggestions: Partial<Record<LocaleCode, Suggestions>>) {
    const next = { ...draft };
    for (const target of locales) {
      if (suggestions[target]) next[target] = { ...next[target], ...suggestions[target] };
    }
    setDraft(next);
    const first = locales.find(code => suggestions[code]);
    if (first) {
      setLanguage(first);
      const keys = Object.keys(suggestions[first]!);
      setSms(keys.some(key => key.startsWith("sms")));
      setReminder(false);
    }
    setStatus(undefined);
  }

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);

  function edit(key: Field, value: string) {
    if (!editable || locked.current) return;
    setDraft(old => ({ ...old, [language]: { ...old[language], [key]: value } }));
    if (status !== "conflict") setStatus(undefined);
  }
  function insert(token: string) {
    const input = inputs.current[active];
    if (!input) return;
    const start = input.selectionStart ?? input.value.length, end = input.selectionEnd ?? start;
    const next = input.value.slice(0, start) + token + input.value.slice(end);
    if (next.length > limits[active]) return;
    edit(active, next);
    input.focus();
    requestAnimationFrame(() => input.setSelectionRange(start + token.length, start + token.length));
  }
  async function save() {
    if (!editable || !dirty || locked.current || invalid.length || status === "conflict") return;
    locked.current = true;
    setBusy(true);
    setStatus(undefined);
    try {
      const result = await api.saveTemplates(baseline.version, changes, baseline.sourceLanguage);
      if (!mounted.current) return;
      setBaseline(result);
      setDraft(overrides(result.templates));
      setStatus("saved");
    } catch (e) {
      if (!mounted.current) return;
      const code = (e as { status?: number })?.status;
      if (code === 401 || code === 403) onDenied(code);
      else setStatus(code === 409 ? "conflict" : code === 400 || code === 422 ? "invalid" : "failed");
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function reset(key: Field) {
    return editable && draft[language]?.[key] && <button type="button" className="small-button secondary-button"
      aria-label={t("reset") + " " + t(key)} onClick={() => edit(key, "")}>{t("reset")}</button>;
  }
  function field(key: TextField) {
    const value = draft[language]?.[key] ?? "";
    const props = {
      ref: (node: Input | null) => { inputs.current[key] = node ?? undefined; },
      value, placeholder: defaults[key], maxLength: limits[key], readOnly: !editable,
      onFocus: () => setFocused(key), onChange: (event: { target: Input }) => edit(key, event.target.value),
      "aria-label": t(key), "aria-invalid": !!value.trim() && !valid(key, value.trim()), lang: language,
    };
    return <div className="smt-field" key={key}>
      <div className="sc-row">
        <strong>{t(key)}</strong>
        <div className="sv-actions"><small>{value.length} / {limits[key]}</small>{reset(key)}</div>
      </div>
      {isMultiline(key) ? <textarea rows={key === "footer" ? 2 : 5} {...props} /> : <input {...props} />}
    </div>;
  }

  return <div className="sc-stack smt-panel">
    <p>{t("scope")}</p>
    <div className="smt-toolbar">
      <div className="sc-row">
        <div className="smt-switch">
          <button type="button" aria-pressed={sms} onClick={() => setSms(true)}>SMS</button>
          <button type="button" aria-pressed={!sms} onClick={() => setSms(false)}>{campaign("emailChannel")}</button>
        </div>
        <div className="smt-switch">
          <button type="button" aria-pressed={!reminder} onClick={() => setReminder(false)}>{t("invitation")}</button>
          <button type="button" aria-pressed={reminder} onClick={() => setReminder(true)}>{t("reminder")}</button>
        </div>
        <select aria-label={t("language")} value={language} onChange={e => setLanguage(e.target.value as LocaleCode)}>
          {locales.map(code => <option key={code} value={code}>{common(code)}{code === languages[0] ? " · " + common("language") : ""}</option>)}
        </select>
        {editable && <SurveyAiTranslation templates version={baseline.version} source={source} initial={language}
          disabled={sourceDirty || status === "conflict"} preview={api.previewTranslation}
          fields={translationFields} onApply={applyTranslations} onDenied={onDenied} />}
        {editable && <button type="button" className="small-button" disabled={!dirty || !!invalid.length || status === "conflict"}
          onClick={() => void save()}>{common("saveChanges")}</button>}
      </div>
      {editable && sourceDirty && <small>{translationMessages(locale)("sourceFirst")}</small>}
      {status === "saved" && <div role="status">{t("saved")}</div>}
      {(status === "conflict" || status === "failed" || status === "invalid") &&
        <div role="alert" className="sv-actions">
          {status === "failed" ? common("saveError") : t(status)}
          {status === "conflict" && <button type="button" className="small-button secondary-button"
            onClick={onReload}>{common("refresh")}</button>}
        </div>}
      {!!invalid.length && <div role="alert">{t("invalid")} {invalid.join(", ")}</div>}
    </div>
    {!languages.includes(language) && <small>{t("inactive")}</small>}
    <div className="smt-layout">
      <div className="sc-stack">
        {editable && <div className="smt-variables">
          <small>{t("insert")} · {t(active)}</small>
          <div className="sv-actions">
            {variables(active).map(token => <button type="button" className="small-button secondary-button" key={token}
              onMouseDown={e => e.preventDefault()} onClick={() => insert(token)}>{token}</button>)}
          </div>
        </div>}
        {visible.map(field)}
        {!sms && <div className="sc-row">
          <strong>{t("accent")}</strong>
          <div className="sv-actions">
            <input type="color" disabled={!editable} aria-label={t("accent")} value={values.accent}
              onChange={e => edit("accent", e.target.value)} />
            <code>{values.accent}</code>
            {reset("accent")}
          </div>
        </div>}
        {reminder && <small>{t("noLink")}</small>}
        {sms && !reminder && <small>{t("linkHint")}</small>}
        <small>{t(sms ? "provider" : "shared")}</small>
        {editable && <small>{t("fallback")}</small>}
      </div>
      <Preview language={language} values={values} sms={sms} reminder={reminder} />
    </div>
  </div>;
}

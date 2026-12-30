import { useState } from "react";
import { useI18n } from "./i18n";
import { studioMessages } from "./agentStudioMessages";
import { apiText } from "./studioApiMessages";
import { knowledgeText } from "./studioKnowledgeMessages";
import { fileTypes } from "./studioKnowledgeApi";
import { isHttpsBase, type GeneratorOptions, type Materials } from "./studioGeneratorApi";
import { generatorText } from "./studioGeneratorMessages";

function Upload({ title, hint, name, accept, choose }: {
  title: string; hint: string; name?: string; accept: string; choose: (file?: File) => void;
}) {
  const a = apiText(useI18n().locale);
  return <div className="sg-stack">
    <h3>{title}</h3>
    {name ? <div className="as-row sg-file">
      <strong>{name}</strong>
      <button type="button" aria-label={a("remove") + " " + name} onClick={() => choose()}>{a("remove")}</button>
    </div> : <label className="sg-upload">
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 15V3 M7 8l5-5 5 5 M4 14v4a2 2 0 002 2h12a2 2 0 002-2v-4" />
      </svg>
      {a("chooseFile")}
      <input type="file" accept={accept} aria-label={title} onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) choose(file);
      }} />
    </label>}
    <small>{hint}</small>
  </div>;
}

function toggle(items: string[], id: string) {
  return items.includes(id) ? items.filter(item => item !== id) : [...items, id];
}

type Props = {
  faqMode?: boolean;
  options: GeneratorOptions; value: Materials; update: (patch: Partial<Materials>) => void;
  upload: (kind: "spec" | "file", file?: File) => void;
};

function Operations({ spec, selected, update }: {
  spec: NonNullable<Materials["spec"]>; selected: string[]; update: Props["update"];
}) {
  const { locale } = useI18n();
  const a = apiText(locale);
  const t = generatorText(locale);
  const [query, setQuery] = useState("");
  const missing = spec.operations.some(({ draft }) => !isHttpsBase(draft.baseUrl));
  const filter = query.trim().toLowerCase();
  const rows = spec.operations.filter(({ draft }) =>
    [draft.method, draft.path, draft.alias, draft.description].join(" ").toLowerCase().includes(filter));
  return <div className="sg-stack">
    <div className="as-row">
      <strong>{t("tools")}</strong>
      <span className="sg-total" aria-live="polite">{selected.length} / 5</span>
    </div>
    <small>{t("select")}</small>
    {missing && <label>{a("baseUrl")}
      <input type="url" value={spec.baseUrl} placeholder="https://api.example.com" maxLength={512}
        onChange={e => update({ spec: { ...spec, baseUrl: e.target.value } })} />
      <small>{a("invalid_url")}</small>
    </label>}
    {spec.operations.length > 5 && <input type="search" value={query} placeholder={a("search")}
      aria-label={a("search")} onChange={e => setQuery(e.target.value)} />}
    <div className="sg-list">
      {!rows.length && <small>{a("empty")}</small>}
      {rows.map(({ draft, warnings }) => {
        const checked = selected.includes(draft.alias);
        const endpoint = isHttpsBase(draft.baseUrl) ? draft.baseUrl : spec.baseUrl.trim();
        const hints = warnings.filter(key => key !== "base_url");
        return <label className="as-check" key={draft.alias}>
          <input type="checkbox" checked={checked} disabled={!checked && (selected.length >= 5 || !isHttpsBase(endpoint))}
            onChange={() => update({ selected: toggle(selected, draft.alias) })} />
          <span>
            <strong><code>{draft.method}</code> {draft.alias}</strong>
            <small>{isHttpsBase(endpoint) ? endpoint.replace(/\/$/, "") + draft.path : a("base_url")}</small>
            {draft.description && <small>{draft.description}</small>}
            {hints.length > 0 && <small>{hints.map(a).join(" ")}</small>}
          </span>
        </label>;
      })}
    </div>
    <small>{t("mock")}</small>
  </div>;
}

export function GeneratorInputs({ options, value, update, upload, faqMode }: Props) {
  const { locale } = useI18n();
  const t = generatorText(locale);
  const a = apiText(locale);
  const k = knowledgeText(locale);
  const s = studioMessages(locale);
  return <div className="sg-stack sg-materials">
    <div className="as-row">
      <h2>{t("attachments")}</h2>
      <small>{t(faqMode ? "faqSource" : "optional")}</small>
    </div>
    <Upload title={t("document")} hint={value.file ? t("unapproved") : k("fileHint")} accept={fileTypes}
      name={value.file?.name} choose={file => upload("file", file)} />
    {!faqMode && <Upload title="Swagger / OpenAPI" hint={value.spec ? "" : a("importHint")} accept=".json,.yaml,.yml"
      name={value.spec?.name} choose={file => upload("spec", file)} />}
    {value.spec && <Operations spec={value.spec} selected={value.selected} update={update} />}
    {options.bases.length > 0 && <div className="sg-stack">
      <div className="as-row">
        <h3>{k("heading")}</h3>
        <span className="sg-total">{value.bases.length} / {options.bases.length}</span>
      </div>
      <div className="sg-list">
        {options.bases.map(base => <label key={base.id} className="as-check">
          <input type="checkbox" disabled={!base.approved} checked={value.bases.includes(base.id)}
            onChange={() => update({ bases: toggle(value.bases, base.id) })} />
          <span>{base.name}<small>{k("approved")} · {base.approved} · {s("revision")} {base.revision}</small></span>
        </label>)}
      </div>
    </div>}
  </div>;
}

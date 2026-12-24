import { useState, type ReactNode } from "react";
import { useI18n } from "./i18n";
import type { StudioLanguage } from "./agentStudioApi";
import { studioMessages } from "./agentStudioMessages";
import { knowledgeText } from "./studioKnowledgeMessages";
import {
  fileSupported, fileTypes, sourceKinds, sourceLink,
  type Base, type BaseInput, type KnowledgeMatch, type SearchInput, type SourceInput, type SourceKind, type Version,
} from "./studioKnowledgeApi";

type EditorProps = {
  busy: boolean;
  blocked: boolean;
  dirty: boolean;
  changed: (dirty: boolean) => void;
  cancel?: () => void;
  alert: ReactNode;
};

function Actions({ busy, dirty, blocked, cancel, alert, label, valid }: EditorProps & { label: string; valid: boolean }) {
  const s = studioMessages(useI18n().locale);
  return <footer className="as-footer">
    {alert}
    <div className="as-row">
      <span role="status" className="as-hint">{busy ? s("saving") : dirty && s("editing")}</span>
      <div className="as-actions">
        {cancel && <button type="button" disabled={busy} onClick={cancel}>{s("cancel")}</button>}
        <button type="submit" className="as-primary" disabled={!valid || busy || !dirty || blocked}>{label}</button>
      </div>
    </div>
  </footer>;
}

export function BaseForm({ base, save, ...editor }: EditorProps & {
  base?: Base; save: (input: BaseInput) => void;
}) {
  const t = knowledgeText(useI18n().locale);
  const initial = { name: base?.name ?? "", threshold: String(Math.round((base?.threshold ?? .65) * 100)),
    assigned: base?.assigned ?? false };
  const [fields, setFields] = useState(initial);
  function update(patch: Partial<typeof initial>) {
    const next = { ...fields, ...patch };
    setFields(next);
    editor.changed(JSON.stringify(next) !== JSON.stringify(initial));
  }
  const threshold = Number(fields.threshold);
  const valid = !!fields.name.trim() && Number.isInteger(threshold) && threshold >= 35 && threshold <= 100;
  return <form onSubmit={e => {
    e.preventDefault();
    if (valid && editor.dirty) save({ ...fields, threshold: threshold / 100 });
  }}>
    <div className="as-body">
      <fieldset className="as-fields" disabled={editor.busy}>
        <label>{t("baseName")}
          <input required maxLength={80} value={fields.name} placeholder={t("example")}
            onChange={e => update({ name: e.target.value })} />
        </label>
        <label>{t("threshold")}
          <input type="number" required min="35" max="100" step="1" value={fields.threshold}
            aria-describedby="sk-threshold" onChange={e => update({ threshold: e.target.value })} />
        </label>
        <p id="sk-threshold" className="as-hint">{t("thresholdHint")}</p>
        <label className="as-check">
          <input type="checkbox" checked={fields.assigned} onChange={e => update({ assigned: e.target.checked })} />
          {t("assign")}
        </label>
        <p className="as-notice">{t("scopeHint")}</p>
      </fieldset>
    </div>
    <Actions {...editor} label={t(base ? "saveBase" : "createBase")} valid={valid} />
  </form>;
}

function Language({ label, value, onChange }: {
  label: string; value: StudioLanguage; onChange: (language: StudioLanguage) => void;
}) {
  const s = studioMessages(useI18n().locale);
  return <label>{label}
    <select value={value} onChange={e => onChange(e.target.value as StudioLanguage)}>
      {(["en", "hy", "ru"] as const).map(key => <option key={key} value={key}>{s(key)}</option>)}
    </select>
  </label>;
}

function initialSource(source: Version | undefined, language: StudioLanguage): SourceInput {
  return {
    title: source?.title ?? "", language: source?.language ?? language,
    kind: source?.kind === "file" ? "article" : source?.kind ?? "article",
    tag: source?.tag ?? "", text: source?.text ?? "", question: source?.question ?? "",
    sourceUrl: source?.sourceUrl ?? "",
  };
}

export function SourceForm({ source, language, save, ...editor }: EditorProps & {
  source?: Version; language: StudioLanguage; save: (input: SourceInput) => void;
}) {
  const { locale } = useI18n();
  const t = knowledgeText(locale);
  const s = studioMessages(locale);
  const [fields, setFields] = useState(() => initialSource(source, language));
  function update(patch: Partial<SourceInput>) {
    const next = { ...fields, ...patch };
    if (next.kind !== "file") delete next.file;
    setFields(next);
    editor.changed(JSON.stringify(next) !== JSON.stringify(initialSource(source, language)));
  }
  const faq = fields.kind === "faq";
  const website = fields.kind === "website";
  const file = fields.kind === "file";
  const max = faq ? 700 : 60000;
  const invalidUrl = website && !!fields.sourceUrl && !sourceLink(fields.sourceUrl.trim());
  const valid = !!fields.title.trim() && (file ? !!fields.file && fileSupported(fields.file)
    : !!fields.text.trim() && fields.text.length <= max && (!faq || !!fields.question.trim())
      && (!website || !!fields.sourceUrl && !invalidUrl));
  return <form onSubmit={e => { e.preventDefault(); if (valid && editor.dirty) save(fields); }}>
    <div className="as-body">
      <h3>{t(source ? "newRevision" : "add")}{source && " · " + s("revision") + " " + (source.revision + 1)}</h3>
      <fieldset className="as-fields" disabled={editor.busy}>
        <div className="as-segment" role="group" aria-label={t("sourceKind")}>
          {sourceKinds.map((kind: SourceKind) => <button key={kind} type="button" aria-pressed={fields.kind === kind}
            onClick={() => update({ kind })}>{t(kind)}</button>)}
        </div>
        <p className="as-hint">{t("metadata")}</p>
        {source?.kind === "file" && <p className="as-notice">{t("editFile")}</p>}
        {file && <>
          <label>{t("file")}
            <input type="file" accept={fileTypes} required aria-describedby="sk-file"
              aria-invalid={!!fields.file && !fileSupported(fields.file)}
              onChange={e => {
                const selected = e.target.files?.[0];
                update({ file: selected, title: fields.title || selected?.name.replace(/\.[^.]+$/, "").slice(0, 160) || "" });
              }} />
          </label>
          <small id="sk-file">{t("fileHint")}</small>
          {fields.file && !fileSupported(fields.file) && <p className="as-alert" role="alert">{t("invalidFile")}</p>}
        </>}
        <label>{t("sourceTitle")}
          <input type="text" required maxLength={160} value={fields.title} onChange={e => update({ title: e.target.value })} />
        </label>
        <div className="as-pair">
          <Language label={t("language")} value={fields.language} onChange={language => update({ language })} />
          <label>{t("tag")}
            <input type="text" maxLength={50} value={fields.tag} onChange={e => update({ tag: e.target.value })} />
          </label>
        </div>
        {website && <>
          <label>{t("websiteUrl")}
            <input type="url" required value={fields.sourceUrl} maxLength={1400}
              placeholder="https://example.org/help" aria-invalid={invalidUrl} aria-describedby="sk-address"
              onChange={e => update({ sourceUrl: e.target.value })} />
          </label>
          <p id="sk-address" className={invalidUrl ? "as-alert" : "as-hint"}>{t("urlHint")}</p>
        </>}
        {faq && <label>{t("question")}
          <input required maxLength={300} value={fields.question} onChange={e => update({ question: e.target.value })} />
        </label>}
        {!file && <div>
          <label>{t(faq ? "answer" : website ? "webText" : "text")}
            <textarea required rows={faq ? 5 : 10} value={fields.text} maxLength={max} aria-invalid={fields.text.length > max}
              aria-describedby="sk-length" onChange={e => update({ text: e.target.value })} />
          </label>
          <div className="as-row sk-count">
            <small>{s("secrets")}</small>
            <small id="sk-length">{fields.text.length} / {max}</small>
          </div>
        </div>}
      </fieldset>
    </div>
    <Actions {...editor} label={s("save")} valid={valid} />
  </form>;
}

export function SourceUrl({ value }: { value: string | null }) {
  const url = value && sourceLink(value);
  return url ? <a href={url} target="_blank" rel="noopener noreferrer">{value} <span aria-hidden="true">↗</span></a> : null;
}

export function SourceSearch({ base, busy, language, run, matches, reset, open }: {
  base: Base; busy: boolean; language: StudioLanguage; run: (input: SearchInput) => void;
  matches?: KnowledgeMatch[]; reset: () => void; open: (id: string, revision: number) => void;
}) {
  const { locale } = useI18n();
  const t = knowledgeText(locale);
  const s = studioMessages(locale);
  const [input, setInput] = useState({ query: "", tag: "", language });
  function update(patch: Partial<SearchInput>) {
    setInput({ ...input, ...patch });
    reset();
  }
  return <div className="as-body">
    <p className="as-hint">{t("searchHint")} · {Math.round(base.threshold * 100)}%</p>
    <form onSubmit={e => { e.preventDefault(); if (input.query.trim()) run(input); }}>
      <fieldset className="as-fields" disabled={busy}>
        <label>{t("query")}
          <input type="search" required maxLength={500} value={input.query}
            onChange={e => update({ query: e.target.value })} />
        </label>
        <div className="as-pair">
          <Language label={t("queryLanguage")} value={input.language} onChange={language => update({ language })} />
          <label>{t("tag")}
            <input type="text" maxLength={50} value={input.tag} onChange={e => update({ tag: e.target.value })} />
          </label>
        </div>
        <div><button className="as-primary" type="submit" disabled={!input.query.trim()}>{t("run")}</button></div>
      </fieldset>
    </form>
    <div className="sk-results" aria-live="polite">
      {matches?.length === 0 && <p className="as-notice">{t("noMatches")}</p>}
      {matches?.map(match => <article key={[match.documentId,match.revision,match.chunk].join("/")}>
        <div className="as-row">
          <button className="sk-link" disabled={busy} onClick={() => open(match.documentId, match.revision)}>
            {match.title}
          </button>
          <span className="sk-score">{Math.round(match.score * 100)}%</span>
        </div>
        <small>{s(match.language)} · {s("revision")} {match.revision} · {t("fragment")} {match.chunk}</small>
        <p lang={match.language}>{match.excerpt}</p>
        <SourceUrl value={match.sourceUrl} />
      </article>)}
    </div>
  </div>;
}

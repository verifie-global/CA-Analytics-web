import { useState } from "react";
import { SurveyAiTranslation, type TranslationField } from "./SurveyAiTranslation";
import { translationMessages } from "./surveyTranslationMessages";
import type { TranslationPreview, Changes, Suggestions } from "./surveyTranslationApi";
import { useI18n } from "./i18n";
import { designerMessages } from "./designerMessages";
import { collectionMessages } from "./surveyCollectionMessages";
import { surveyMessages } from "./surveyMessages";
import type { SurveyDesign } from "./surveysApi";
import type { Translation, Translations } from "./surveyCollectionApi";
import type { LocaleCode } from "./types";

const languages: LocaleCode[] = ["en", "hy", "ru"];

function textBlocks(design: SurveyDesign) {
  return (design.appearance?.blocks ?? []).filter(b => b.kind !== "image" && b.kind !== "divider" && b.text?.trim());
}

function translated(design: SurveyDesign, saved: Translation | undefined, values: Suggestions) {
  const item = align(design, saved);
  item.name = values.name ?? item.name;
  for (const q of item.questions) {
    q.prompt = values["q:" + q.id] ?? q.prompt;
    for (const o of q.options) o.label = values["o:" + q.id + ":" + o.id] ?? o.label;
  }
  for (const block of textBlocks(design)) {
    const value = values["b:" + block.id];
    if (value) (item.blocks ??= {})[block.id] = value;
  }
  return item;
}

// Keep text attached to stable IDs when the source questions or options move.
function align(design: SurveyDesign, saved?: Translation): Translation {
  const blocks: Record<string, string> = {};
  for (const block of textBlocks(design)) {
    const text = saved?.blocks?.[block.id]?.trim();
    if (text) blocks[block.id] = text;
  }
  return {
    ...(Object.keys(blocks).length ? { blocks } : {}),
    name: saved?.name.trim() ?? "",
    questions: design.questions.map(q => {
      const previous = saved?.questions.find(item => item.id === q.id);
      return {
        id: q.id, prompt: previous?.prompt.trim() ?? "",
        options: q.options.map(o => ({
          id: o.id, label: previous?.options.find(item => item.id === o.id)?.label.trim() ?? "",
        })),
      };
    }),
  };
}

export function alignTranslations(design: SurveyDesign, saved: Translations): Translations {
  const translations: Translations = {};
  for (const code of languages) {
    if (code !== design.survey.defaultLanguage && saved[code]) translations[code] = align(design, saved[code]);
  }
  return translations;
}

function incomplete(item: Translation) {
  return !item.name.trim() || item.questions.some(q => {
    const labels = q.options.map(o => o.label.toLowerCase().trim());
    return !q.prompt.trim() || labels.includes("") || new Set(labels).size !== labels.length;
  });
}

type Props = {
  design: SurveyDesign; translations: Translations; stale: boolean; editable: boolean; dirty: boolean;
  original?: Translations; changed?: Changes; preview?: TranslationPreview; onDenied: (status: number) => void;
  onChange: (next: Translations) => void; onSave: () => void;
  ask: (message: string, action: string, accept: () => void) => void;
};

export function SurveyLanguagePanel({ design, translations, editable, stale, dirty, onChange, onSave, ask,
  preview, changed, original, onDenied }: Props) {
  const { locale } = useI18n();
  const t = collectionMessages(locale);
  const common = surveyMessages(locale);
  const designer = designerMessages(locale);
  const ai = translationMessages(locale);
  const secondary = languages.filter(code => code !== design.survey.defaultLanguage);
  const [active, select] = useState(secondary.find(code => translations[code]) ?? secondary[0]);
  const translation = translations[active];
  const invalid = secondary.filter(code => translations[code] && incomplete(translations[code]));
  const empty = !design.questions.length;
  const blocks = textBlocks(design);
  const blockLabel = (anchor: string, index: number) =>
    (anchor === "welcome" || anchor === "done" ? ai(anchor) : ai("block")) + " · " + (index + 1);
  function fields(target: LocaleCode) {
    const result: TranslationField[] = [];
    const draft = translations[target], baseline = original?.[target];
    function add(key: string, label: string, source: string, current: string | undefined, saved: string | undefined, limit: number) {
      result.push({ key, label, source, current: current ?? "", limit,
        changed: (changed?.[target]?.includes(key) ?? stale) && current === saved });
    }
    add("name", common("name"), design.survey.name, draft?.name, baseline?.name, 160);
    design.questions.forEach((q, i) => {
      const label = ai("question") + " " + (i + 1);
      add("q:" + q.id, label, q.prompt, draft?.questions[i]?.prompt, baseline?.questions[i]?.prompt, 500);
      q.options.forEach((option, j) => {
        add("o:" + q.id + ":" + option.id, label + " · " + designer("option") + " " + (j + 1), option.label,
          draft?.questions[i]?.options[j]?.label, baseline?.questions[i]?.options[j]?.label, 160);
      });
    });
    blocks.forEach((b, i) => add("b:" + b.id, blockLabel(b.anchor, i), b.text!,
      draft?.blocks?.[b.id], baseline?.blocks?.[b.id], 2000));
    return result;
  }
  function apply(values: Partial<Record<LocaleCode, Suggestions>>) {
    const next = { ...translations };
    for (const code of secondary) {
      const texts = values[code];
      if (texts) next[code] = translated(design, next[code], texts);
    }
    select(secondary.find(code => values[code]) ?? active);
    onChange(next);
  }
  function change(item: Translation) {
    onChange({ ...translations, [active]: item });
  }
  function remove() {
    ask(t("confirmRemove"), t("remove"), () => {
      const next = { ...translations };
      delete next[active];
      onChange(next);
    });
  }
  return <>
    {stale && <div role="alert">{t("stale")}</div>}
    <div className="sc-row sc-language-bar">
      <label className="sv-actions">{t("languages")}
        <select value={active} onChange={event => select(event.target.value as LocaleCode)}>
          {secondary.map(code => <option key={code} value={code}>
            {common(code)}{translations[code] ? " · " + (invalid.includes(code) ? designer("unsaved") : t("available")) : ""}
          </option>)}
        </select>
      </label>
      {editable && <div className="sv-actions">
        {preview && !empty && <SurveyAiTranslation source={design.survey.defaultLanguage}
          initial={active} version={design.survey.version} preview={preview} fields={fields}
          onApply={apply} onDenied={onDenied} />}
        {translation && <button className="small-button secondary-button" onClick={remove}>{t("remove")}</button>}
        <button className="small-button" onClick={onSave} disabled={(!dirty && !stale) || !!invalid.length || (empty && !!Object.keys(translations).length)}>
          {common("saveChanges")}
        </button>
      </div>}
    </div>
    {editable && (dirty || stale) && <small>{ai("version")}</small>}
    {!!invalid.length && <p role="status">{invalid.map(common).join(", ")} · {t("complete")}</p>}
    {empty && <p>{designer("empty")}</p>}
    {!translation ? <div className="sv-empty">
      <p>{common(design.survey.defaultLanguage)} → {common(active)}</p>
      {editable && !empty && <button className="small-button" onClick={() => change(align(design))}>{t("add")}</button>}
    </div> : <fieldset className="sc-stack sc-fields" disabled={!editable}>
      <label>{common("name")} · {design.survey.name}
        <input required maxLength={160} lang={active} value={translation.name}
          onChange={e => change({ ...translation, name: e.target.value })} />
      </label>
      {translation.questions.map((q, index) => {
        const source = design.questions[index];
        const update = (next: typeof q) => change({
          ...translation, questions: translation.questions.map(item => item.id === q.id ? next : item),
        });
        return <div className="sc-stack sc-question" key={q.id}>
          <label>{index + 1}. {source.prompt}
            <textarea lang={active} rows={2} required maxLength={500} value={q.prompt}
              onChange={e => update({ ...q, prompt: e.target.value })} />
          </label>
          {q.options.map((o, i) => <label key={o.id}>{designer("option")} {i + 1} · {source.options[i].label}
            <input lang={active} required maxLength={160} value={o.label} onChange={e => update({
              ...q, options: q.options.map(option => option.id === o.id ? { ...option, label: e.target.value } : option),
            })} />
          </label>)}
        </div>;
      })}
      {blocks.map((block, i) => <label key={block.id}>
        {blockLabel(block.anchor, i)} · {block.text}
        <textarea lang={active} maxLength={2000} rows={3} placeholder={block.text}
          value={translation.blocks?.[block.id] ?? ""} onChange={event => change({ ...translation,
            blocks: { ...translation.blocks, [block.id]: event.target.value } })}/>
      </label>)}
    </fieldset>}
  </>;
}

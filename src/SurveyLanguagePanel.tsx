import { useState } from "react";
import { useI18n } from "./i18n";
import { designerMessages } from "./designerMessages";
import { collectionMessages } from "./surveyCollectionMessages";
import { surveyMessages } from "./surveyMessages";
import type { SurveyDesign } from "./surveysApi";
import type { Translation, Translations } from "./surveyCollectionApi";
import type { LocaleCode } from "./types";

const languages: LocaleCode[] = ["en", "hy", "ru"];

// Keep text attached to stable IDs when the source questions or options move.
function align(design: SurveyDesign, saved?: Translation): Translation {
  return {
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
  onChange: (next: Translations) => void; onSave: () => void;
  ask: (message: string, action: string, accept: () => void) => void;
};

export function SurveyLanguagePanel({ design, translations, editable, stale, dirty, onChange, onSave, ask }: Props) {
  const { locale } = useI18n();
  const t = collectionMessages(locale);
  const common = surveyMessages(locale);
  const designer = designerMessages(locale);
  const secondary = languages.filter(code => code !== design.survey.defaultLanguage);
  const [active, select] = useState(secondary.find(code => translations[code]) ?? secondary[0]);
  const translation = translations[active];
  const invalid = secondary.filter(code => translations[code] && incomplete(translations[code]));
  const empty = !design.questions.length;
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
        {translation && <button className="small-button secondary-button" onClick={remove}>{t("remove")}</button>}
        <button className="small-button" onClick={onSave} disabled={(!dirty && !stale) || !!invalid.length || (empty && !!Object.keys(translations).length)}>
          {common("saveChanges")}
        </button>
      </div>}
    </div>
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
    </fieldset>}
  </>;
}

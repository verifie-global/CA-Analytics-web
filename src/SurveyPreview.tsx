import { useEffect, useId, useRef, useState } from "react";
import { useI18n } from "./i18n";
import { nextIndex, scale, type Answer, type Question } from "./surveyDesign";
import type { Survey } from "./surveysApi";
import type { LocaleCode } from "./types";
import "./surveyPreview.css";

const messages = {
  preview: ["Survey preview", "Հարցման նախադիտում", "Предпросмотр опроса"],
  close: ["Close preview", "Փակել նախադիտումը", "Закрыть предпросмотр"],
  restart: ["Start over", "Սկսել նորից", "Начать заново"],
  local: ["Preview answers are never sent or saved.", "Նախադիտման պատասխանները չեն ուղարկվում կամ պահպանվում։", "Ответы в режиме предпросмотра не отправляются и не сохраняются."],
  question: ["Question", "Հարց", "Вопрос"],
  required: ["Required", "Պարտադիր", "Обязательно"],
  optional: ["Optional", "Ոչ պարտադիր", "Необязательно"],
  missing: ["Please answer this question to continue.", "Շարունակելու համար պատասխանեք այս հարցին։", "Ответьте на вопрос, чтобы продолжить."],
  yes: ["Yes", "Այո", "Да"],
  no: ["No", "Ոչ", "Нет"],
  select: ["Select all that apply", "Ընտրեք բոլոր համապատասխան տարբերակները", "Выберите все подходящие варианты"],
  back: ["Back", "Հետ", "Назад"],
  next: ["Next", "Հաջորդը", "Далее"],
  skip: ["Skip", "Բաց թողնել", "Пропустить"],
  finish: ["Finish", "Ավարտել", "Завершить"],
  done: ["Thank you for your feedback!", "Շնորհակալություն ձեր կարծիքի համար։", "Спасибо за ваш отзыв!"],
  unlikely: ["Not at all likely", "Բոլորովին հավանական չէ", "Совсем маловероятно"],
  likely: ["Extremely likely", "Շատ հավանական է", "Очень вероятно"],
  unsatisfied: ["Very dissatisfied", "Շատ դժգոհ", "Очень недоволен"],
  satisfied: ["Very satisfied", "Շատ գոհ", "Очень доволен"],
  hard: ["Very difficult", "Շատ դժվար", "Очень сложно"],
  easy: ["Very easy", "Շատ հեշտ", "Очень легко"],
  unfriendly: ["Very unfriendly", "Շատ անբարյացակամ", "Очень недружелюбно"],
  friendly: ["Very friendly", "Շատ բարեհամբույր", "Очень дружелюбно"],
};

const anchors = {
  nps: ["unlikely", "likely"], csat: ["unsatisfied", "satisfied"],
  ces: ["hard", "easy"], friendliness: ["unfriendly", "friendly"],
} as const;

const labels = (locale: LocaleCode) =>
  (key: keyof typeof messages) => messages[key][{ en: 0, hy: 1, ru: 2 }[locale]];

type Step = { index: number; answer: Answer };
type Props = { survey: Survey; questions: Question[]; onClose: () => void };

function AnswerField({ question, answer, change, t, promptId }: {
  question: Question; answer: Answer; change: (value: Answer) => void;
  t: ReturnType<typeof labels>; promptId: string;
}) {
  const { type, options } = question;
  if (type === "text") return <textarea aria-labelledby={promptId} rows={4}
    value={String(answer)} onChange={event => change(event.target.value)} />;

  if (type === "single" || type === "multiple" || type === "yesNo") {
    const choices = type === "yesNo" ? [{ id: "yes", label: t("yes") }, { id: "no", label: t("no") }] : options;
    const selected = Array.isArray(answer) ? answer : [];
    return <div className="sp-options">
      {type === "multiple" && <small>{t("select")}</small>}
      {choices.map(({ id, label }) => <label key={id}>
        {type === "multiple" ?
          <input type="checkbox" checked={selected.includes(id)}
            onChange={e => change(e.target.checked ? [...selected, id] : selected.filter(v => v !== id))} /> :
          <input type="radio" name={promptId} checked={answer === id} onChange={() => change(id)} />}
        {label}
      </label>)}
    </div>;
  }

  const numbers = scale(type);
  const [low, high] = anchors[type];
  return <div>
    <div className="sp-scale" data-count={numbers.length}>
      {numbers.map(value => <label key={value}>
        <input type="radio" name={promptId} checked={answer === String(value)}
          onChange={() => change(String(value))} />
        <span>{value}</span>
      </label>)}
    </div>
    <div className="sp-anchors">
      <small>{numbers[0]} · {t(low)}</small><small>{numbers.at(-1)} · {t(high)}</small>
    </div>
  </div>;
}

export function SurveyPreview({ survey, questions, onClose }: Props) {
  const { locale } = useI18n();
  const staff = labels(locale);
  const t = labels(survey.defaultLanguage);
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [steps, setSteps] = useState<Step[]>([{ index: 0, answer: "" }]);
  const [cursor, setCursor] = useState(0);
  const [missing, setMissing] = useState(false);
  const { index, answer } = steps[cursor];
  const question = questions[index];
  const empty = typeof answer === "string" ? !answer.trim() : !answer.length;
  const destination = question ? nextIndex(questions, index, answer) : questions.length;

  useEffect(() => {
    const el = dialog.current!;
    if (el.showModal) el.showModal();
    else el.open = true;
    return () => el.close?.();
  }, []);

  useEffect(() => {
    heading.current?.focus();
    if (dialog.current) dialog.current.scrollTop = 0;
  }, [cursor]);

  function change(value: Answer) {
    // An earlier answer can change the entire remaining path.
    setSteps([...steps.slice(0, cursor), { index, answer: value }]);
    setMissing(false);
  }

  function advance(skip: boolean) {
    if (question.required && empty) {
      setMissing(true);
      return;
    }
    if (skip) {
      setSteps([...steps.slice(0, cursor), { index, answer: "" },
        { index: nextIndex(questions, index, ""), answer: "" }]);
    } else if (!steps[cursor + 1]) {
      setSteps([...steps, { index: destination, answer: "" }]);
    }
    setCursor(cursor + 1);
    setMissing(false);
  }

  return <dialog ref={dialog} className="modal-card sp-dialog" data-i18n-skip
    aria-labelledby={id} onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="modal-heading">
      <h2 id={id}>{staff("preview")}</h2>
      <button type="button" className="secondary-button sp-close" aria-label={staff("close")} onClick={onClose}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20">
          <path d="M5 5l10 10M5 15L15 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
        </svg>
      </button>
    </header>
    <div className="sp-content" lang={survey.defaultLanguage}>
      <strong>{survey.name}</strong>
      {question && <div className="sp-step">{t("question")} {cursor + 1} · {t(question.required ? "required" : "optional")}</div>}
      <h3 tabIndex={-1} id={id + "-prompt"} ref={heading}>{question ? question.prompt : t("done")}</h3>
      {question && <fieldset key={index} aria-labelledby={id + "-prompt"} aria-invalid={missing}>
        <AnswerField question={question} answer={answer} change={change} t={t} promptId={id + "-prompt"} />
        {missing && <p role="alert">{t("missing")}</p>}
      </fieldset>}
      <div className="sp-actions">
        {cursor > 0 && <button type="button" className="secondary-button sp-back"
          onClick={() => { setCursor(cursor - 1); setMissing(false); }}>{t("back")}</button>}
        {question && !question.required && <button type="button" className="secondary-button"
          onClick={() => advance(true)}>{t("skip")}</button>}
        {question && <button type="button" onClick={() => advance(false)}>
          {t(destination === questions.length ? "finish" : "next")}
        </button>}
      </div>
    </div>
    <footer>
      <small>{staff("local")}</small>
      <button type="button" className="small-button secondary-button" onClick={() => {
        setSteps([{ index: 0, answer: "" }]); setCursor(0); setMissing(false); heading.current?.focus();
      }}>{staff("restart")}</button>
    </footer>
  </dialog>;
}

import { memo, useState, type ReactNode } from "react";
import { nextIndex, scale, type Answer, type Question } from "./surveyDesign";
import type { QuestionStyle, SurveyImage, SurveyImages } from "./surveyAppearance";
import type { LocaleCode } from "./types";
import "./surveyPreview.css";

const messages = {
  preview: ["Survey preview", "Հարցման նախադիտում", "Предпросмотр опроса"],
  close: ["Close preview", "Փակել նախադիտումը", "Закрыть предпросмотр"],
  restart: ["Start over", "Սկսել նորից", "Начать заново"],
  local: ["Preview answers are never sent or saved.", "Նախադիտման պատասխանները չեն ուղարկվում կամ պահպանվում։", "Ответы в режиме предпросмотра не отправляются и не сохраняются."],
  question: ["Question", "Հարց", "Вопрос"],
  progress: ["Survey progress", "Հարցման ընթացք", "Ход опроса"],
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

export const labels = (locale: LocaleCode) =>
  (key: keyof typeof messages) => messages[key][{ en: 0, hy: 1, ru: 2 }[locale]];

type Step = { index: number; answer: Answer };

// Images come only from the current design or the link's frozen snapshot. Never load a supplied URL.
function surveyImageSource(image?: SurveyImage, images?: SurveyImages) {
  const src = image && images && Object.hasOwn(images, image.id) ? images[image.id] : undefined;
  if (typeof src !== "string") return;
  if (/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(src)) return src;
  const prefix = "data:image/webp;base64,";
  if (/^data:image\/webp;base64,UklGR[A-Za-z0-9+/]{11,}={0,2}$/.test(src)) {
    // Inspect only the RIFF signature and WEBP marker, without decoding the full image twice.
    const header = atob(src.slice(prefix.length, prefix.length + 16));
    if (header.startsWith("RIFF") && header.endsWith("WEBP")) return src;
  }
}

export const SurveyPicture = memo(function SurveyPicture({ image, images, className, fallback }: {
  image?: SurveyImage; images?: SurveyImages; className: string; fallback?: ReactNode;
}) {
  const src = surveyImageSource(image, images);
  if (!src || !image) return fallback ?? null;
  return <img className={className} alt={image.alt ?? ""} src={src}
    data-fit={image.fit === "cover" ? "cover" : "contain"} decoding="async" />;
});

function ScoreIcon({ kind, position, marked }: {
  kind: "stars" | "faces"; position: number; marked: boolean;
}) {
  // The expression changes gradually along all three supported rating ranges.
  const smile = 12 + 9 * position;
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="sp-score-icon" width="26" height="26"
    fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
    {kind === "stars"
      ? <path d="M12 2.6l3 6.1 6.7 1-4.85 4.72L18 21.1l-6-3.15L6 21.1l1.15-6.68L2.3 9.7l6.7-1Z"
          fill={marked ? "currentColor" : "none"} />
      : <>
        <circle cx="12" cy="12" r="9.5" />
        <path d={`M8.5 9.5h.1m6.8 0h.1M8.3 15.5 Q12 ${smile} 15.7 15.5`} />
      </>}
  </svg>;
}

export function AnswerField({ question, answer, change, t, promptId, visual, images }: {
  question: Question; answer: Answer; change: (value: Answer) => void;
  t: ReturnType<typeof labels>; promptId: string; visual?: QuestionStyle; images?: SurveyImages;
}) {
  const { type, options } = question;
  if (type === "text") return <textarea aria-labelledby={promptId} rows={4} maxLength={2000}
    value={String(answer)} onChange={event => change(event.target.value)} />;

  if (type === "single" || type === "multiple" || type === "yesNo") {
    const choices = type === "yesNo" ? [{ id: "yes", label: t("yes") }, { id: "no", label: t("no") }] : options;
    const selected = Array.isArray(answer) ? answer : [];
    return <div className="sp-options" data-layout={visual?.layout === "cards" ? "cards" : undefined}>
      {type === "multiple" && <small>{t("select")}</small>}
      {choices.map(({ id, label }) => <label key={id}>
        {type === "multiple" ?
          <input type="checkbox" checked={selected.includes(id)} aria-label={visual?.choices?.[id] ? label : undefined}
            onChange={e => change(e.target.checked ? [...selected, id] : selected.filter(v => v !== id))} /> :
          <input type="radio" name={promptId} checked={answer === id} aria-label={visual?.choices?.[id] ? label : undefined}
            onChange={() => change(id)} />}
        <SurveyPicture image={visual?.choices?.[id]} images={images} className="sp-choice-picture" />
        {label}
      </label>)}
    </div>;
  }

  const numbers = scale(type);
  const [low, high] = anchors[type];
  const skin = visual?.scale === "stars" || visual?.scale === "faces" ? visual.scale : undefined;
  return <div>
    <div className="sp-scale" data-count={numbers.length} data-skin={skin}>
      {numbers.map((value, i) => <label key={value}>
        <input type="radio" name={promptId} checked={answer === String(value)}
          onChange={() => change(String(value))} />
        <span>{skin && <ScoreIcon kind={skin} position={i / (numbers.length - 1)}
          marked={value > 0 && value <= Number(answer)} />}{value}</span>
      </label>)}
    </div>
    <div className="sp-anchors">
      <small>{numbers[0]} · {t(low)}</small><small>{numbers.at(-1)} · {t(high)}</small>
    </div>
  </div>;
}

export function useSurveySteps(questions: Question[]) {
  const [steps, setSteps] = useState<Step[]>([{ index: 0, answer: "" }]);
  const [cursor, setCursor] = useState(0);
  const [missing, setMissing] = useState(false);
  const { index, answer } = steps[cursor];
  const question = questions[index];
  const empty = typeof answer === "string" ? !answer.trim() : !answer.length;
  const destination = question ? nextIndex(questions, index, answer) : questions.length;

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

  function back(to = cursor - 1) {
    setCursor(to);
    setMissing(false);
  }

  function restart() {
    setSteps([{ index: 0, answer: "" }]);
    setCursor(0);
    setMissing(false);
  }

  return { steps, cursor, question, index, answer, missing, destination, change, advance, back, restart };
}

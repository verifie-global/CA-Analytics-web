import { useEffect, useId, useRef, useState } from "react";
import { AnswerField, labels, SurveyPicture, useSurveySteps } from "./SurveySteps";
import { QuestionLead, SurveyBlocks, surveyTheme, type SurveyArtwork } from "./SurveyVisuals";
import { openSurvey, submitSurvey, validSurveyToken, type SurveySnapshot } from "./publicSurveyApi";
import type { Answer, Question } from "./surveyDesign";
import type { LocaleCode } from "./types";
import "./publicSurvey.css";

const languages = { en: "English", hy: "Հայերեն", ru: "Русский" };
const messages = {
  title: ["Customer survey", "Հաճախորդի հարցում", "Опрос клиента"],
  language: ["Language", "Լեզու", "Язык"],
  unavailable: ["This link is unavailable.", "Հղումն անհասանելի է։", "Ссылка недоступна."],
  reason: ["The link may have expired or already been used. Please ask the sender for a new link.",
    "Հղումը կարող է ժամկետանց կամ արդեն օգտագործված լինել։ Խնդրեք ուղարկողին նոր հղում տրամադրել։",
    "Возможно, срок действия ссылки истёк или её уже использовали. Попросите отправителя прислать новую ссылку."],
  failed: ["We couldn’t open the survey.", "Չհաջողվեց բացել հարցումը։", "Не удалось открыть опрос."],
  retry: ["Try again", "Կրկին փորձել", "Попробовать ещё раз"],
  privacy: ["Please leave out passwords, card numbers and account details.",
    "Խնդրում ենք չնշել գաղտնաբառեր, քարտերի համարներ կամ հաշվի տվյալներ։",
    "Не указывайте пароли, номера карт или реквизиты счёта."],
  review: ["Review answers", "Ստուգել պատասխանները", "Проверить ответы"],
  skipped: ["Skipped", "Բաց է թողնված", "Пропущено"],
  edit: ["Edit", "Փոխել", "Изменить"],
  submit: ["Submit answers", "Ուղարկել պատասխանները", "Отправить ответы"],
  sending: ["Submitting…", "Ուղարկվում է…", "Отправляем…"],
  invalid: ["Please check your answers and try again.", "Ստուգեք պատասխանները և կրկին փորձեք։", "Проверьте ответы и попробуйте ещё раз."],
  unconfirmed: ["We couldn’t confirm receipt. Please try submitting again.",
    "Չհաջողվեց հաստատել պատասխանների ստացումը։ Կրկին փորձեք ուղարկել։",
    "Не удалось подтвердить получение ответов. Попробуйте отправить их ещё раз."],
  close: ["Your answers were received. You can close this page.", "Պատասխաններն ընդունվել են։ Կարող եք փակել էջը։", "Ответы получены. Можно закрыть страницу."],
};
const translate = (lang: LocaleCode) =>
  (key: keyof typeof messages) => messages[key][{ en: 0, hy: 1, ru: 2 }[lang]];

function unavailable(error: unknown) {
  return error === 404 || error === 409 || error === 410;
}

function displayAnswer(question: Question, value: Answer, lang: LocaleCode) {
  if (!value.length) return translate(lang)("skipped");
  if (question.type === "yesNo") return labels(lang)(value === "yes" ? "yes" : "no");
  if (!question.options.length) return String(value);
  const values = Array.isArray(value) ? value : [value];
  return values.map(id => question.options.find(o => o.id === id)?.label).join(", ");
}

type FormProps = SurveyArtwork & {
  token: string;
  language: LocaleCode;
  questions: Question[];
  finish: (status: "done" | "unavailable") => void;
  sending: boolean;
  setSending: (value: boolean) => void;
};

function Questionnaire({ token, language, questions, finish, sending, setSending, appearance, images }: FormProps) {
  const t = labels(language);
  const text = translate(language);
  const promptId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [failure, setFailure] = useState<"invalid" | "unconfirmed">();
  const { steps, index, cursor, question, answer, destination, change, advance, missing, back } = useSurveySteps(questions);
  const visited = steps.slice(0, cursor).map(step => ({
    item: questions[step.index],
    value: typeof step.answer === "string" ? step.answer.trim() : step.answer,
  }));

  useEffect(() => {
    // Keep the introduction and images above each prompt visible on forward and back.
    heading.current?.focus({ preventScroll: true });
    document.scrollingElement?.scrollTo?.(0, 0);
    setFailure(undefined);
  }, [cursor]);

  async function submit() {
    if (sending || question) return;
    setSending(true);
    setFailure(undefined);
    try {
      await submitSurvey(token, language, visited.filter(({ value }) => value.length)
        .map(({ item, value }) => ({ questionId: item.id, value })));
      finish("done");
    } catch (error) {
      if (unavailable(error)) finish("unavailable");
      else setFailure(error === 400 ? "invalid" : "unconfirmed");
    } finally {
      setSending(false);
    }
  }

  return <div className="sp-content">
    {question && <QuestionLead appearance={appearance} images={images} questions={questions}
      index={index} cursor={cursor} language={language} />}
    <h2 id={promptId} ref={heading} tabIndex={-1}>{question ? question.prompt : text("review")}</h2>
    {question ? <fieldset key={index} aria-labelledby={promptId} aria-invalid={missing}>
      {question.type === "text" && <p className="ps-hint">{text("privacy")}</p>}
      <AnswerField question={question} answer={answer} change={change} promptId={promptId} t={t}
        visual={appearance?.questions?.[question.id]} images={images} />
      {question.type === "text" && <small className="ps-length">{answer.length} / 2000</small>}
      {missing && <p role="alert">{t("missing")}</p>}
    </fieldset> : <ol className="ps-review">
      {visited.map(({ item, value }, i) => <li key={item.id}>
        <div>
          <small>{i + 1}. {item.prompt}</small>
          <p>{displayAnswer(item, value, language)}</p>
        </div>
        <button className="secondary-button small-button" disabled={sending} aria-label={text("edit") + " " + (i + 1)}
          onClick={() => back(i)}>{text("edit")}</button>
      </li>)}
    </ol>}
    {failure && <p role="alert">{text(failure)}</p>}
    <div className="sp-actions">
      {cursor > 0 && <button className="secondary-button sp-back" disabled={sending} onClick={() => back()}>{t("back")}</button>}
      {question && !question.required && <button className="secondary-button" onClick={() => advance(true)}>{t("skip")}</button>}
      {question ? <button onClick={() => advance(false)}>{destination === questions.length ? text("review") : t("next")}</button> :
        <button disabled={sending} onClick={submit}>{text(sending ? "sending" : "submit")}</button>}
    </div>
  </div>;
}

type State = "loading" | "failed" | "unavailable" | SurveySnapshot | (SurveyArtwork & { submitted: true });

type PublicSurveyProps = {
  token: string;
  initial?: Promise<SurveySnapshot>;
  onOpened?: (token: string) => void;
};

export default function PublicSurvey({ token, initial, onOpened }: PublicSurveyProps) {
  const [state, setState] = useState<State>("loading");
  const [attempt, retry] = useState(0);
  const [sending, setSending] = useState(false);
  const [language, setLanguage] = useState<LocaleCode>(() =>
    navigator.language.startsWith("hy") ? "hy" : navigator.language.startsWith("ru") ? "ru" : "en");
  const text = translate(language);
  const snapshot = typeof state === "object" && "versions" in state ? state : undefined;
  const done = typeof state === "object" && "submitted" in state;
  const { appearance: layout, images } = typeof state === "object" ? state : {};
  const form = snapshot?.versions[language];
  const localized = form?.blocks;
  const appearance = localized && layout?.blocks ? {
    ...layout, blocks: layout.blocks.map(block => localized[block.id]
      ? { ...block, text: localized[block.id] } : block),
  } : layout;
  const available = (Object.keys(languages) as LocaleCode[]).filter(code =>
    snapshot ? snapshot.versions[code] : true);

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = translate(language)("title") + " · SatisfAI";
  }, [language]);

  useEffect(() => {
    if (!validSurveyToken(token)) {
      setState("unavailable");
      return;
    }
    const controller = new AbortController();
    setState("loading");
    const opening = attempt === 0 && initial ? initial : openSurvey(token, controller.signal);
    opening.then(snapshot => {
      if (controller.signal.aborted) return;
      setLanguage(snapshot.defaultLanguage);
      setState(snapshot);
    }).catch(error => {
      if (!controller.signal.aborted) setState(unavailable(error) || error === 400 ? "unavailable" : "failed");
    });
    return () => controller.abort();
  }, [token, attempt, initial]);

  const recorded = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!form || !onOpened || recorded.current === token) return;
    // Don't attribute a background load, prerender, failed link or builder preview to a customer.
    let frame = 0;
    const confirm = () => {
      cancelAnimationFrame(frame);
      if (document.visibilityState !== "visible") return;
      frame = requestAnimationFrame(() => {
        if (document.visibilityState !== "visible" || recorded.current === token) return;
        recorded.current = token;
        onOpened(token);
      });
    };
    document.addEventListener("visibilitychange", confirm);
    confirm();
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", confirm);
    };
  }, [form, token, onOpened]);

  // The first visible content belongs to this survey, including its own branding.
  if (state === "loading") return <main className="public-survey" aria-busy="true" />;

  return <main className={appearance ? "public-survey sp-themed" : "public-survey"}
    style={surveyTheme(appearance)} lang={language} data-i18n-skip>
    <section className="ps-card">
      <header>
        <SurveyPicture image={appearance?.logo} images={images} className="sp-logo" fallback={<strong>SatisfAI</strong>} />
        {!done && available.length > 1 &&
          <select aria-label={text("language")} disabled={sending} value={language}
            onChange={event => setLanguage(event.target.value as LocaleCode)}>
            {available.map(code => <option key={code} value={code} lang={code}>{languages[code]}</option>)}
          </select>}
      </header>
      {form ? <>
        <h1>{form.name}</h1>
        <Questionnaire key={token} token={token} language={language} questions={form.questions}
          appearance={appearance} images={images}
          finish={status => setState(status === "done" ? { submitted: true, appearance, images } : "unavailable")}
          sending={sending} setSending={setSending} />
      </> : <div className="ps-message" role="status">
        {state === "unavailable" && <><h1>{text("unavailable")}</h1><p>{text("reason")}</p></>}
        {state === "failed" && <><h1>{text("failed")}</h1><button onClick={() => retry(attempt + 1)}>{text("retry")}</button></>}
        {done && <>
          <svg aria-hidden="true" width="44" height="44" viewBox="0 0 44 44">
            <circle cx="22" cy="22" r="22" fill="var(--green-soft)" />
            <path d="M12 22l7 7 13-14" stroke="var(--green-ink)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
          </svg>
          <h1>{labels(language)("done")}</h1>
          <SurveyBlocks anchor="done" appearance={appearance} images={images} />
          <p>{text("close")}</p>
        </>}
      </div>}
    </section>
  </main>;
}

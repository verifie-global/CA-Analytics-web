import { useEffect, useId, useRef } from "react";
import { useI18n } from "./i18n";
import type { Question } from "./surveyDesign";
import type { Survey } from "./surveysApi";
import { AnswerField, labels, SurveyPicture, useSurveySteps } from "./SurveySteps";
import { QuestionLead, SurveyBlocks, surveyTheme, type SurveyArtwork } from "./SurveyVisuals";

type Props = SurveyArtwork & { survey: Survey; questions: Question[]; onClose: () => void };

export function SurveyPreview({ survey, questions, onClose, appearance, images }: Props) {
  const { locale } = useI18n();
  const staff = labels(locale);
  const t = labels(survey.defaultLanguage);
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { cursor, question, index, answer, missing, destination, change, advance, back, restart } = useSurveySteps(questions);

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
    <div className={appearance ? "sp-preview-frame sp-themed" : undefined} style={surveyTheme(appearance)}>
    <div className="sp-content" lang={survey.defaultLanguage}>
      <SurveyPicture image={appearance?.logo} images={images} className="sp-logo" />
      <strong>{survey.name}</strong>
      {question && <QuestionLead appearance={appearance} images={images} questions={questions}
        index={index} cursor={cursor} language={survey.defaultLanguage} />}
      <h3 tabIndex={-1} id={id + "-prompt"} ref={heading}>{question ? question.prompt : t("done")}</h3>
      {!question && <SurveyBlocks anchor="done" appearance={appearance} images={images} />}
      {question && <fieldset key={index} aria-labelledby={id + "-prompt"} aria-invalid={missing}>
        <AnswerField question={question} answer={answer} change={change} t={t} promptId={id + "-prompt"}
          visual={appearance?.questions?.[question.id]} images={images} />
        {missing && <p role="alert">{t("missing")}</p>}
      </fieldset>}
      <div className="sp-actions">
        {cursor > 0 && <button type="button" className="secondary-button sp-back"
          onClick={() => back()}>{t("back")}</button>}
        {question && !question.required && <button type="button" className="secondary-button"
          onClick={() => advance(true)}>{t("skip")}</button>}
        {question && <button type="button" onClick={() => advance(false)}>
          {t(destination === questions.length ? "finish" : "next")}
        </button>}
      </div>
    </div>
    </div>
    <footer>
      <small>{staff("local")}</small>
      <button type="button" className="small-button secondary-button" onClick={() => {
        restart(); heading.current?.focus();
      }}>{staff("restart")}</button>
    </footer>
  </dialog>;
}

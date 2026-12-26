import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AppSettings } from "./types";
import { useI18n } from "./i18n";
import { permits } from "./permissions";
import { useStudioConfirm } from "./useStudioConfirm";
import { getDesign, saveDesign, type SurveyDesign } from "./surveysApi";
import { duplicateQuestion, issues, newQuestion, normalizeQuestions, type Question, type QuestionType } from "./surveyDesign";
import { surveyMessages } from "./surveyMessages";
import { designerMessages } from "./designerMessages";
import { DesignIcon, KindPicker, QuestionEditor, Tool } from "./SurveyQuestionEditor";
import { SurveyTemplates } from "./SurveyTemplates";
import { SurveyPreview } from "./SurveyPreview";
import "./surveyDesigner.css";

type Props = {
  settings: AppSettings; id: string; onClose: () => void;
  onDirtyChange?: (dirty: boolean) => void; onDenied: (status: number) => void;
};

export default function SurveyDesigner({ settings, id, onClose, onDirtyChange, onDenied }: Props) {
  const { locale } = useI18n();
  const t = designerMessages(locale);
  const common = surveyMessages(locale);
  const modal = useRef<HTMLDialogElement>(null);
  const editor = useRef<HTMLElement>(null);
  const { dialog, ask, discard } = useStudioConfirm();
  const [snapshot, setSnapshot] = useState<SurveyDesign>();
  const [questions, setQuestions] = useState<Question[]>([]);
  const [index, setIndex] = useState(0);
  const [type, setType] = useState<QuestionType>("nps");
  const [preview, setPreview] = useState(false);
  const [catalog, setCatalog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [warning, setWarning] = useState("");
  const [problem, setProblem] = useState<"error" | "conflict" | "missing">();
  const [revision, setRevision] = useState(0);
  const [drag, setDrag] = useState<number>();
  const [over, setOver] = useState<number>();
  const survey = snapshot?.survey;
  const editable = permits(settings, "surveys", "write") && survey?.status === "draft";
  const dirty = !!snapshot && JSON.stringify(questions) !== JSON.stringify(snapshot.questions);
  const readOnly = !editable || !!problem;
  const invalid = issues(questions);
  const selected = questions[index];
  const showTemplates = !readOnly && (catalog || !questions.length);
  const changed = useRef(onDirtyChange);
  changed.current = onDirtyChange;

  useLayoutEffect(() => {
    if (editor.current) editor.current.scrollTop = 0;
    const active = modal.current?.querySelector<HTMLElement>('.sd-index[aria-current="step"]');
    if (active) active.scrollIntoView?.({ block: "nearest" });
  }, [index, selected?.id, showTemplates]);

  useLayoutEffect(() => {
    const el = modal.current!;
    if (el.showModal) el.showModal();
    else el.open = true;
    return () => el.close?.();
  }, []);
  useEffect(() => {
    changed.current?.(dirty);
    const guard = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    if (dirty) window.addEventListener("beforeunload", guard);
    return () => {
      changed.current?.(false);
      window.removeEventListener("beforeunload", guard);
    };
  }, [dirty]);

  useEffect(() => {
    const controller = new AbortController();
    getDesign(settings, id, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setSnapshot(result);
      setQuestions(result.questions);
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (error?.status === 401 || error?.status === 403) onDenied(error.status);
      else setProblem(error?.status === 404 ? "missing" : "error");
    });
    return () => controller.abort();
  }, [id, settings, revision]);

  function reload() {
    discard(dirty, () => {
      setProblem(undefined);
      setSnapshot(undefined);
      setQuestions([]);
      setIndex(0);
      setCatalog(false);
      setSaved(false);
      setWarning("");
      setRevision(revision + 1);
    });
  }
  function close() { if (!busy) discard(dirty, onClose); }
  function select(to: number) {
    setIndex(to);
    setWarning("");
    setCatalog(false);
  }
  function update(next: Question[], to = index) {
    if (readOnly || busy) return;
    setQuestions(next);
    setSaved(false);
    select(to);
  }
  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= questions.length || !questions[from]) return;
    const next = [...questions];
    next.splice(to, 0, ...next.splice(from, 1));
    if (issues(next).some(x => x.code === "target")) return setWarning(t("invalidMove"));
    update(next, to);
  }
  function add() {
    if (questions.length >= 60) return;
    update([...questions, newQuestion(type)], questions.length);
    requestAnimationFrame(() => editor.current?.querySelector("textarea")?.focus());
  }
  function duplicate() {
    if (questions.length >= 60) return;
    const next = [...questions];
    next.splice(index + 1, 0, duplicateQuestion(selected));
    update(next, index + 1);
  }
  function remove() {
    if (questions.some(q => q.next === selected.id || q.rules.some(r => r.target === selected.id)))
      return setWarning(t("referenced"));
    ask(t("confirmDelete"), t("delete"), () => {
      const next = questions.filter(q => q.id !== selected.id);
      update(next, Math.max(0, Math.min(index, next.length - 1)));
    });
  }
  function apply(items: Question[]) {
    const use = () => update(items, 0);
    if (questions.length) ask(t("replace"), t("apply"), use);
    else use();
  }
  async function save() {
    if (!survey || !dirty || busy || readOnly || invalid.length) return;
    setBusy(true);
    setWarning("");
    try {
      const result = await saveDesign(settings, survey, normalizeQuestions(questions));
      if (!modal.current) return;
      setSnapshot(result);
      setQuestions(result.questions);
      setSaved(true);
    } catch (error) {
      if (!modal.current) return;
      const status = (error as { status?: number })?.status;
      if (status === 401 || status === 403) onDenied(status);
      else if (status === 409 || status === 404) {
        setCatalog(false);
        setProblem(status === 409 ? "conflict" : "missing");
      } else setWarning(status === 400 ? t("invalid") : common("saveError"));
    } finally { setBusy(false); }
  }

  return <dialog ref={modal} className="modal-card sd-dialog" aria-labelledby="sd-heading" data-i18n-skip
    onCancel={event => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      close();
    }}>
    <header className="sd-top">
      <div className="sd-name">
        <span>{t("title")}{survey && " · " + common(survey.defaultLanguage)}</span>
        <h2 id="sd-heading">{survey?.name ?? t("title")}</h2>
      </div>
      <div className="sv-actions">
        {survey && <>
          <span role="status" className="sd-state">{!editable ? t("readOnly") : dirty ? t("unsaved") : saved ? common("saved") : null}</span>
          <button className="secondary-button small-button" disabled={busy || !questions.length || !!invalid.length}
            onClick={() => setPreview(true)}><DesignIcon name="preview" />{t("preview")}</button>
          {editable && !problem && <button className="small-button" onClick={save} disabled={busy || !dirty || !!invalid.length}>
            {common(busy ? "saving" : "saveChanges")}
          </button>}
        </>}
        <Tool icon="remove" run={close} label={common("close")} disabled={busy} />
      </div>
    </header>
    {problem && <div className="sd-notice" role="alert">
      {problem === "error" ? common("error") : t(problem)}
      {problem !== "missing" && <button className="secondary-button small-button" onClick={reload}>
        {problem === "error" ? common("retry") : t("refresh")}
      </button>}
    </div>}
    {!snapshot && !problem && <p className="sd-loading" role="status">{common("loading")}</p>}
    {survey && <fieldset disabled={busy} className="sd-body">
      <aside className="sd-sidebar">
        <div className="sd-row">
          <h3>{t("questions")} <small>{questions.length} / 60</small></h3>
          {!readOnly && questions.length > 0 && <button className="small-button secondary-button"
            onClick={() => setCatalog(!catalog)}>{t(catalog ? "back" : "templates")}</button>}
        </div>
        {!readOnly && <div className="sd-add">
          <KindPicker label={t("newType")} t={t} value={type} onChange={setType} />
          <button className="small-button" disabled={questions.length >= 60} onClick={add}>
            <DesignIcon name="plus" />{t("add")}
          </button>
        </div>}
        {questions.length > 0 && <ol aria-label={t("questions")}>
          {questions.map((q, i) => <li key={q.id} draggable={!readOnly && !busy}
            data-drop={over === i && drag !== i ? "true" : undefined}
            onDragStart={e => {
              if (readOnly || busy) return e.preventDefault();
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", q.id);
              setDrag(i);
            }}
            onDragOver={e => { if (drag != null) { e.preventDefault(); setOver(i); } }}
            onDragEnd={() => { setDrag(undefined); setOver(undefined); }}
            onDrop={e => {
              if (drag == null) return;
              e.preventDefault();
              move(drag, i);
              setDrag(undefined);
              setOver(undefined);
            }}>
            <button className="secondary-button sd-index" onClick={() => select(i)}
              aria-current={!showTemplates && i === index ? "step" : undefined}>
              {!readOnly && <span className="sd-grip" title={t("drag")}><DesignIcon name="handle" /></span>}
              <span className="sd-number" data-invalid={invalid.some(issue => issue.index === i)}>{i + 1}</span>
              <span className="sd-summary">
                <strong>{q.prompt.trim() || t("untitled")}</strong>
                <small>{t(q.type)}{q.required && " *"}</small>
              </span>
              {(q.next !== "next" || !!q.rules.length) && <DesignIcon name="route" />}
            </button>
          </li>)}
        </ol>}
      </aside>
      <section className="sd-work" ref={editor}>
        {warning && <div className="sd-notice" role="alert">{warning}</div>}
        {showTemplates ? <>
          {!questions.length && <p>{t("choose")}</p>}
          <SurveyTemplates settings={settings} survey={survey} apply={apply} onDenied={onDenied} />
        </> : !selected ? <p>{t("empty")}</p> : <>
          <div className="sd-row">
            <h3>{t("questionNumber")} {index + 1}</h3>
            {!readOnly && <div className="sd-tools">
              <Tool icon="up" label={t("moveUp")} run={() => move(index, index - 1)} disabled={!index} />
              <Tool icon="down" label={t("moveDown")} run={() => move(index, index + 1)} disabled={index === questions.length - 1} />
              <Tool icon="copy" label={t("duplicate")} run={duplicate} disabled={questions.length >= 60} />
              <Tool icon="trash" label={t("delete")} run={remove} />
            </div>}
          </div>
          {invalid.length > 0 && <div className="sd-notice" role="alert">
            <button className="secondary-button small-button" onClick={() => select(invalid[0].index)}>
              {t("questionNumber")} {invalid[0].index + 1}
            </button>{t(invalid[0].code)}
          </div>}
          <QuestionEditor questions={questions} index={index} readOnly={readOnly} confirm={ask} warn={setWarning}
            change={q => update(questions.map((item, i) => i === index ? q : item))} />
        </>}
      </section>
    </fieldset>}
    {dialog}
    {preview && survey && <SurveyPreview survey={survey} questions={normalizeQuestions(questions)} onClose={() => setPreview(false)} />}
  </dialog>;
}

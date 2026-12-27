import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AppSettings } from "./types";
import { useI18n } from "./i18n";
import { permits } from "./permissions";
import { useStudioConfirm } from "./useStudioConfirm";
import { getDesign, publishSurvey, saveDesign, type SurveyDesign } from "./surveysApi";
import { PublicationBadge } from "./PublicationBadge";
import { duplicateQuestion, issues, newQuestion, normalizeQuestions, type Question, type QuestionType } from "./surveyDesign";
import { surveyMessages } from "./surveyMessages";
import { designerMessages } from "./designerMessages";
import { DesignIcon, KindPicker, QuestionEditor, Tool } from "./SurveyQuestionEditor";
import { SurveyTemplates } from "./SurveyTemplates";
import { SurveyPreview } from "./SurveyPreview";
import { SurveyAppearanceEditor } from "./SurveyAppearanceEditor";
import { appearanceMessages } from "./surveyAppearanceMessages";
import { duplicateAppearance, imageIds, reconcileAppearance, usedUploads, type SurveyAppearance, type SurveyImages, type SurveyUploads } from "./surveyAppearance";
import "./surveyDesigner.css";

type Props = {
  settings: AppSettings; id: string; onClose: () => void;
  onDirtyChange?: (dirty: boolean) => void; onDenied: (status: number) => void;
};

type Revision = { questions: Question[]; appearance: SurveyAppearance; index: number };

export default function SurveyDesigner({ settings, id, onClose, onDirtyChange, onDenied }: Props) {
  const { locale } = useI18n();
  const t = designerMessages(locale);
  const art = appearanceMessages(locale);
  const common = surveyMessages(locale);
  const modal = useRef<HTMLDialogElement>(null);
  const editor = useRef<HTMLElement>(null);
  const { dialog, ask, discard } = useStudioConfirm();
  const [snapshot, setSnapshot] = useState<SurveyDesign>();
  const [questions, setQuestions] = useState<Question[]>([]);
  const [visual, setVisual] = useState(false);
  const [appearance, setAppearance] = useState<SurveyAppearance>({});
  const [images, setImages] = useState<SurveyImages>({});
  const [uploads, setUploads] = useState<SurveyUploads>({});
  const [past, setPast] = useState<Revision[]>([]);
  const [future, setFuture] = useState<Revision[]>([]);
  const [processingImage, setProcessingImage] = useState(false);
  const [index, setIndex] = useState(0);
  const [type, setType] = useState<QuestionType>("nps");
  const [preview, setPreview] = useState(false);
  const [catalog, setCatalog] = useState(false);
  const [busy, setBusy] = useState<"save" | "publish">();
  const [publicationIssue, setPublicationIssue] = useState<"reviewLanguages" | "publishInvalid" | "publishError">();
  const [saved, setSaved] = useState(false);
  const [warning, setWarning] = useState("");
  const [problem, setProblem] = useState<"error" | "conflict" | "missing">();
  const [revision, setRevision] = useState(0);
  const [drag, setDrag] = useState<number>();
  const [over, setOver] = useState<number>();
  const survey = snapshot?.survey;
  const editable = permits(settings, "surveys", "write") && survey?.status === "draft";
  const styleChanged = JSON.stringify(appearance) !== JSON.stringify(snapshot?.appearance ?? {});
  const dirty = !!snapshot && (styleChanged || JSON.stringify(questions) !== JSON.stringify(snapshot.questions));
  const missingImage = appearance.blocks?.find(b => b.kind === "image" && !b.image);
  const locked = !!busy || processingImage;
  const readOnly = !editable || !!problem;
  const invalid = issues(questions);
  const valid = !invalid.length && !missingImage;
  const canPublish = !readOnly && !locked && !dirty && valid && questions.length > 0 &&
    (survey?.publicationStatus === "draft" || survey?.publicationStatus === "unpublishedChanges");
  const selected = questions[index];
  const showTemplates = !readOnly && (catalog || !questions.length);
  const changed = useRef(onDirtyChange);
  changed.current = onDirtyChange;

  useLayoutEffect(() => {
    if (editor.current) editor.current.scrollTop = 0;
    const active = modal.current?.querySelector<HTMLElement>('.sd-index[aria-current="step"]');
    if (active) active.scrollIntoView?.({ block: "nearest" });
  }, [index, selected?.id, showTemplates, visual]);

  function loadDesign(result: SurveyDesign) {
    setSnapshot(result);
    setQuestions(result.questions);
    setAppearance(result.appearance ?? {});
    setImages(result.images ?? {});
    setUploads({});
    setPast([]);
    setFuture([]);
  }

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
      loadDesign(result);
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
      setVisual(false);
      setIndex(0);
      setCatalog(false);
      setSaved(false);
      setWarning("");
      setPublicationIssue(undefined);
      setRevision(revision + 1);
    });
  }
  function close() { if (!locked) discard(dirty, onClose); }
  function select(to: number) {
    setIndex(to);
    setWarning("");
    setPublicationIssue(undefined);
    setCatalog(false);
  }
  const current = { questions, appearance, index };
  function restore(previous: boolean) {
    if (readOnly || locked) return;
    const list = previous ? past : future;
    const target = list.at(-1);
    if (!target) return;
    (previous ? setPast : setFuture)(list.slice(0, -1));
    (previous ? setFuture : setPast)(stack => [...stack, current]);
    setQuestions(target.questions);
    setAppearance(target.appearance);
    setSaved(false);
    select(target.index);
  }
  function update(next: Question[], to = index, design = reconcileAppearance(appearance, next)) {
    if (readOnly || locked) return;
    if ((design.blocks?.length ?? 0) > 80) return setWarning(art("many"));
    setPast(items => [...items.slice(-39), current]);
    setFuture([]);
    setAppearance(design);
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
    setVisual(false);
    update([...questions, newQuestion(type)], questions.length);
    requestAnimationFrame(() => editor.current?.querySelector("textarea")?.focus());
  }
  function duplicate() {
    if (questions.length >= 60) return;
    const next = [...questions];
    const copy = duplicateQuestion(selected);
    next.splice(index + 1, 0, copy);
    update(next, index + 1, duplicateAppearance(appearance, selected, copy));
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
  async function persist(action: "save" | "publish") {
    if (!survey || !snapshot || locked || readOnly || !valid) return;
    if (action === "save" ? !dirty : !canPublish) return;
    setBusy(action);
    setWarning("");
    setPublicationIssue(undefined);
    try {
      if (action === "publish") {
        const updated = await publishSurvey(settings, survey);
        if (!modal.current) return;
        setSnapshot({ ...snapshot, survey: updated });
        setSaved(false);
        return;
      }
      const pending = usedUploads(appearance, uploads);
      const result = await saveDesign(settings, survey, normalizeQuestions(questions),
        styleChanged ? appearance : undefined, Object.keys(pending).length ? pending : undefined);
      if (!modal.current) return;
      loadDesign(result);
      setSaved(true);
    } catch (error) {
      if (!modal.current) return;
      const { status, code } = (error ?? {}) as { status?: number; code?: string };
      if (status === 401 || status === 403) onDenied(status);
      else if (action === "publish" && status === 409 && code === "translations_stale") {
        setPublicationIssue("reviewLanguages");
      } else if (status === 409 || status === 404) {
        setCatalog(false);
        setProblem(status === 409 ? "conflict" : "missing");
      } else if (action === "publish") setPublicationIssue(status === 400 ? "publishInvalid" : "publishError");
      else setWarning(status === 400 ? t("invalid") : common("saveError"));
    } finally { setBusy(undefined); }
  }

  function confirmPublish() {
    if (!survey || !canPublish) return;
    ask(t("confirmPublish").replace("{version}", String(survey.version)), t("publish"), () => void persist("publish"));
  }

  return <dialog ref={modal} className="modal-card sd-dialog" data-visual={visual && !showTemplates || undefined}
    aria-labelledby="sd-heading" data-i18n-skip
    onCancel={event => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      close();
    }}>
    <header className="sd-top">
      <div className="sd-name">
        <div className="sd-heading-meta">
          <span className="sd-eyebrow">{t("title")}{survey && " · " + common(survey.defaultLanguage)}</span>
          {survey && <div aria-live="polite"><PublicationBadge survey={survey} /></div>}
        </div>
        <h2 id="sd-heading">{survey?.name ?? t("title")}</h2>
        {survey && <span role="status" className="sd-state">
          {!editable ? t("readOnly") : dirty ? t("saveToPublish") : saved ? common("saved") : null}
        </span>}
      </div>
      <div className="sv-actions">
        {survey && <>
          {!readOnly && <>
            <button className="secondary-button small-button" aria-label={art("undo")} title={art("undo")}
              disabled={locked || !past.length} onClick={() => restore(true)}>↶</button>
            <button className="secondary-button small-button" aria-label={art("redo")} title={art("redo")}
              disabled={locked || !future.length} onClick={() => restore(false)}>↷</button>
          </>}
          {questions.length > 0 && <button className="secondary-button small-button" disabled={locked} aria-pressed={visual && !showTemplates}
            onClick={() => { setCatalog(false); setVisual(showTemplates || !visual); }}>
            {art(visual && !showTemplates ? "edit" : "visual")}</button>}
          <button className="secondary-button small-button" disabled={locked || !questions.length || !!invalid.length || !!missingImage}
            onClick={() => setPreview(true)}><DesignIcon name="preview" />{t("preview")}</button>
          {!readOnly && <div className="sd-release">
            <button type="button" className={dirty ? "small-button" : "secondary-button small-button"}
              onClick={() => void persist("save")} disabled={locked || !dirty || !valid}>
              {common(busy === "save" ? "saving" : "saveChanges")}
            </button>
            <button type="button" className={dirty ? "secondary-button small-button" : "small-button"}
              onClick={confirmPublish} disabled={!canPublish}>
              {t(busy === "publish" ? "publishing" : "publish")}
            </button>
          </div>}
        </>}
        <Tool icon="remove" run={close} label={common("close")} disabled={locked} />
      </div>
    </header>
    {publicationIssue && <p className="sd-notice" role="alert">{t(publicationIssue)}</p>}
    {problem && <div className="sd-notice" role="alert">
      {problem === "error" ? common("error") : t(problem)}
      {problem !== "missing" && <button className="secondary-button small-button" onClick={reload}>
        {problem === "error" ? common("retry") : t("refresh")}
      </button>}
    </div>}
    {!snapshot && !problem && <p className="sd-loading" role="status">{common("loading")}</p>}
    {missingImage && <p className="sd-notice" role="alert">
      <strong>{missingImage.anchor === "welcome" || missingImage.anchor === "done" ? art(missingImage.anchor)
        : t("questionNumber") + " " + (questions.findIndex(q => q.id === missingImage.anchor) + 1)}</strong>
      {art("missing")}
    </p>}
    {survey && <fieldset disabled={locked} className="sd-body">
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
          {questions.map((q, i) => <li key={q.id} draggable={!readOnly && !locked}
            data-drop={over === i && drag !== i ? "true" : undefined}
            onDragStart={e => {
              if (readOnly || locked) return e.preventDefault();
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
        </> : !selected ? <p>{t("empty")}</p> : visual ? <>
          {!!invalid.length && <div className="sd-notice" role="alert">
            <button className="secondary-button small-button" onClick={() => { setVisual(false); select(invalid[0].index); }}>
              {t("questionNumber")} {invalid[0].index + 1}
            </button>{t(invalid[0].code)}
          </div>}
          <SurveyAppearanceEditor {...{ survey, questions, index, appearance, images, uploads, readOnly }}
            change={next => update(questions, index, next)} lock={setProcessingImage}
            resetDesign={() => ask(art("confirmReset"), art("resetAll"), () => update(questions, index, {}))}
            addAsset={(id, preview, upload) => {
              // This edit discards redo and retains 40 revisions. Release any older pixels.
              const retained = new Set([...past.slice(-39), current].flatMap(item => [...imageIds(item.appearance)]));
              const keep = ([key]: [string, unknown]) => retained.has(key);
              setImages(existing => ({ ...Object.fromEntries(Object.entries(existing).filter(keep)), [id]: preview }));
              setUploads(existing => ({ ...Object.fromEntries(Object.entries(existing).filter(keep)), [id]: upload }));
            }}/>
        </> : <>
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
    {preview && survey && <SurveyPreview survey={survey} questions={normalizeQuestions(questions)}
      appearance={Object.keys(appearance).length ? appearance : undefined} images={images} onClose={() => setPreview(false)} />}
  </dialog>;
}

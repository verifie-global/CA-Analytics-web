import { useEffect, useState } from "react";
import type { AppSettings, LocaleCode } from "./types";
import { permits } from "./permissions";
import { dashboardText } from "./dashboardText";
import { availableKinds, validateSpec } from "./presentationModel";
import type { Deck, Detail, Library, PresentationSpec, SlideSpec, Template } from "./presentationModel";
import type { PresentationApi } from "./presentationApi";
import { presentationText, type Translate } from "./presentationText";
import { DeckFields, DeliveryFields, SlideFields, SlideList } from "./PresentationFields";
import { PresentationViewer } from "./PresentationViewer";

export type Draft={spec:PresentationSpec; original?:Template; omitted?:string[]};
type Props={
  initial:Draft; t:Translate; settings:AppSettings; locale:LocaleCode; library:Library; api:PresentationApi;
  start:(work:()=>Promise<void>)=>void; saved:(template:Template)=>void; generated:(detail:Detail)=>void; back:()=>void;
};

export function PresentationEditor({initial,t,settings,locale,library,api,start,saved,generated,back}:Props) {
  const [spec,setSpec]=useState(initial.spec);
  const [index,select]=useState(0);
  const [preview,setPreview]=useState<Deck>();
  const [prompt,setPrompt]=useState("");
  const [undo,setUndo]=useState<PresentationSpec>();
  const [omitted,setOmitted]=useState(initial.omitted);
  const dirty=initial.spec!==spec;
  const slide=spec.slides[index];
  const error=validateSpec(spec,settings);

  useEffect(()=>{
    if(!dirty)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[dirty]);

  function change(next:PresentationSpec) {
    setSpec(next);
    setPreview(undefined);
  }
  function updateSlide(patch:Partial<SlideSpec>) {
    change({...spec,slides:spec.slides.map((s,i)=>i===index?{...s,...patch}:s)});
  }
  function plan() {
    if(spec.slides.length&&!window.confirm(t("replace")))return;
    start(async()=>{
      const plan=await api.plan(spec,prompt.trim());
      const label=presentationText(plan.language);
      const next={...plan,slides:plan.slides.map(s=>({...s,title:label(s.kind)}))};
      setUndo(spec);
      setOmitted([]);
      select(0);
      change(library.canManage?next:{...next,schedule:{...next.schedule,cadence:"manual",delivery:"none"}});
    });
  }
  function editComment(value:string) {
    if((slide.comment||value.length>500)&&!window.confirm(t("replaceComment")))return;
    updateSlide({comment:value.slice(0,500),ai:false});
  }

  return <>
    <div className="dp-row dp-between">
      <div className="dp-row">
        <button type="button" className="secondary-button small-button" onClick={()=>{
          if(!dirty||window.confirm(t("discard")))back();
        }}>← {t("templates")}</button>
        <h2>{t("builder")}</h2>
      </div>
      {library.canManage&&<div className="dp-row">
        {initial.original&&<button type="button" className="secondary-button small-button" disabled={!!error}
          onClick={()=>start(async()=>saved(await api.save(spec)))}>{t("saveCopy")}</button>}
        <button type="button" className="secondary-button small-button" disabled={!!error}
          onClick={()=>start(async()=>saved(await api.save(spec,initial.original)))}>{t(initial.original?"saveChanges":"saveTemplate")}</button>
      </div>}
    </div>
    {!library.canManage&&<div className="dp-info">{t("readOnly")}</div>}
    {!!omitted?.length&&<div className="dp-warning">{t("omitted")} · {omitted.map(dashboardText(locale)).join(", ")}</div>}
    {permits(settings,"ask")&&<details className="report-card dp-ai" open={!spec.slides.length||undefined}>
      <summary>✧ {t("plan")}</summary>
      <div className="dp-row">
        <label>{t("describe")}<textarea rows={2} maxLength={1000} value={prompt}
          placeholder={t(slide?.kind==="surveys"?"surveyPlanExample":"planExample")} onChange={e=>setPrompt(e.target.value)}/></label>
        <button type="button" className="small-button" disabled={!prompt.trim()} onClick={plan}>{t("plan")}</button>
      </div>
      <span>{t("chartHelp")}</span>
    </details>}
    {undo&&<div role="status" className="dp-info dp-row dp-between">
      <span>{t("draftReady")}</span>
      <button type="button" className="secondary-button small-button" onClick={()=>{change(undo);select(0);setUndo(undefined)}}>{t("undo")}</button>
    </div>}
    <DeckFields spec={spec} change={change} t={t}/>
    <div className="report-card dp-editor">
      <SlideList {...{spec,t,index,select,change}} kinds={availableKinds(settings)}/>
      {slide&&<div className="dp-stack">
        {preview&&<PresentationViewer deck={preview} index={index} select={select} t={t} editComment={editComment}/>}
        <SlideFields slide={slide} update={updateSlide} settings={settings} t={t}/>
      </div>}
    </div>
    <DeliveryFields {...{spec,change,library,t,locale}}/>
    <div className="dp-row dp-between dp-actions">
      <span role="status">{error?t(error):spec.name+" · "+spec.slides.length+" "+t(spec.slides.length===1?"singleSlide":"slides").toLowerCase()}</span>
      <div className="dp-row">
        <button type="button" disabled={!!error} className="secondary-button" onClick={()=>start(async()=>{
          setPreview(await api.preview(spec));
        })}>{t(preview?"regenerate":"preview")}</button>
        <button type="button" disabled={!!error} onClick={()=>start(async()=>{
          generated(await api.generate(spec,initial.original?.id));
        })}>{t("generateDeck")}</button>
      </div>
    </div>
  </>;
}

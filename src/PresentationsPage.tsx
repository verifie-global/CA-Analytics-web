import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "./i18n";
import { presentationApi } from "./presentationApi";
import { dashboardSpec, hasCallSlides, starterSpec, starters } from "./presentationModel";
import type { AppSettings } from "./types";
import type { Detail, Library, PresentationSource, Template } from "./presentationModel";
import { presentationText } from "./presentationText";
import { PresentationEditor } from "./PresentationEditor";
import type { Draft } from "./PresentationEditor";
import { PresentationViewer } from "./PresentationViewer";
import "./presentations.css";

type Props={settings:AppSettings;onUnauthorized:()=>void;source?:PresentationSource};
const route="/reports/presentations";
export default function PresentationsPage({settings,onUnauthorized,source}:Props) {
  const {locale}=useI18n();
  const t=presentationText(locale);
  const api=useMemo(()=>presentationApi(settings),[settings]);
  const [library,setLibrary]=useState<Library>();
  const [history,setHistory]=useState(false);
  const [draft,setDraft]=useState<Draft|undefined>(()=>source?dashboardSpec(settings,locale,source):undefined);
  const [detail,setDetail]=useState<Detail>();
  const [index,select]=useState(0);
  const [loading,setLoading]=useState(true);
  const [problem,setProblem]=useState("");
  const [message,setMessage]=useState("");
  const [revision,reload]=useState(0);
  const unauthorized=useRef(onUnauthorized);
  unauthorized.current=onUnauthorized;
  const active=useRef(false);
  const errorBox=useRef<HTMLDivElement>(null);
  const date=(value:string)=>new Date(value).toLocaleString(locale,{dateStyle:"medium",timeStyle:"short"});
  function fail(error:unknown) {
    const status=(error as {status?:number})?.status;
    if(status===401)unauthorized.current();
    else setProblem(status===409?t("conflictDeck"):error instanceof Error?error.message:t("unavailable"));
  }
  useEffect(()=>{
    if(problem)errorBox.current?.scrollIntoView?.({block:"nearest"});
  },[problem]);
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    async function load() {
      setProblem("");setLoading(true);
      try {
        const data=await api.library(signal);
        if(signal.aborted)return;
        setLibrary(data);
        const id=new URLSearchParams(window.location.search).get("run");
        if(id){
          const result=await api.detail(id,signal);
          if(!signal.aborted){setHistory(true);setDetail(result);select(0)}
        }
      }catch(e){if(!signal.aborted)fail(e)}
      finally{if(!signal.aborted)setLoading(false)}
    }
    void load();
    return ()=>controller.abort();
  },[api,revision]);

  async function start(work:()=>Promise<void>) {
    if(active.current||loading)return;
    active.current=true;setLoading(true);setProblem("");setMessage("");
    try{await work()}catch(e){fail(e)}
    finally{active.current=false;setLoading(false)}
  }
  function back(){
    setProblem("");setMessage("");
    if(detail){
      if(new URLSearchParams(window.location.search).has("run"))window.history.replaceState({},"",route);
      setDetail(undefined);
      return;
    }
    setDraft(undefined);
  }
  function saved(template:Template) {
    setDraft(undefined);setHistory(false);setMessage(t("done")+" · "+template.spec.name);
    setLibrary(l=>l&&{...l,templates:[template,...l.templates.filter(row=>row.id!==template.id)]});
  }
  function view(item:Detail){
    setDetail(item);select(0);
    setLibrary(l=>l&&{...l,runs:[item.run,...l.runs.filter(r=>r.id!==item.run.id)]});
  }
  function remove(template:Template) {
    if(!window.confirm(t("removeTemplate")+" · "+template.spec.name+"?"))return;
    void start(async()=>{await api.remove(template);setLibrary(l=>l&&{...l,templates:l.templates.filter(a=>a.id!==template.id)})});
  }
  function approve(id:string){
    if(!window.confirm(t("confirmSend")+" "+library?.mailbox+"?"))return;
    void start(async()=>{
      try{await api.approve(id)}
      finally{view(await api.detail(id))}
    });
  }
  return <section className="dp-page" data-i18n-skip aria-busy={loading}>
    {problem&&<div role="alert" className="dp-warning dp-row dp-between" ref={errorBox}>
      <span>{problem}</span><button className="secondary-button small-button" type="button" disabled={loading} onClick={()=>reload(r=>r+1)}>{t("refresh")}</button>
    </div>}
    {message&&<div role="status" className="dp-info">{message}</div>}
    {loading&&<div role="status" className="dp-loading">{t("loading")}</div>}
    {library&&<fieldset disabled={loading} className="dp-stack">
      {draft&&<div hidden={!!detail} className="dp-stack">
        <PresentationEditor {...{settings,library,t,locale,api,start,saved,back}} initial={draft} generated={view}/>
      </div>}
      {detail?<div className="dp-stack dp-viewer">
        <div className="dp-row dp-between">
          <div className="dp-row">
            <button type="button" className="secondary-button small-button" onClick={back}>← {t(draft?"editor":"history")}</button>
            <h2>{detail.deck.name}</h2>
          </div>
          <div className="dp-row">
            {(["pdf","pptx"] as const).map(format=><button key={format} type="button" className="secondary-button small-button"
              onClick={()=>start(()=>api.download(detail.run.id,format))}>{t(format==="pdf"?"downloadPdf":"downloadPptx")}</button>)}
          </div>
        </div>
        <div className="dp-row dp-between">
          <span>{date(detail.run.createdUtc)} · {t(detail.run.status==="failed"?"failedRun":detail.run.status)}</span>
          {library.canManage && detail.run.status==="awaitingApproval" && <div className="dp-row">
            <span>{library.mailbox} · {detail.run.format.toUpperCase()}</span>
            <button type="button" disabled={!library.smtpReady||!library.mailbox} onClick={()=>approve(detail.run.id)}>{t("send")}</button>
          </div>}
        </div>
        <PresentationViewer deck={detail.deck} index={index} select={select} t={t}/>
      </div>:!draft&&<>
        <div className="dp-row dp-between">
          <div className="section-heading"><h1>{t("presentations")}</h1></div>
          <div className="dp-row">
            <button type="button" className="secondary-button small-button" aria-pressed={!history}
              onClick={()=>{setHistory(false);setMessage("")}}>{t("templates")}</button>
            <button type="button" className="secondary-button small-button" aria-pressed={history}
              onClick={()=>{setHistory(true);setMessage("");reload(r=>r+1)}}>{t("history")}</button>
            <button type="button" className="secondary-button small-button" onClick={()=>reload(r=>r+1)}>{t("refresh")}</button>
          </div>
        </div>
        {history?<div className="report-card dp-stack">
          <h3>{t("history")}</h3>
          {!library.runs.length&&<span>{t("noHistory")}</span>}
          {library.runs.map(run=><div className="dp-record dp-row dp-between" key={run.id}>
            <div><strong>{run.name}</strong><div>{run.period} · {date(run.createdUtc)}</div></div>
            <div className="dp-row">
              <span className="dp-chip">{t(run.status==="failed"?"failedRun":run.status)}</span>
              {!["pending","failed","paused"].includes(run.status)&&<button type="button" className="secondary-button small-button"
                onClick={()=>start(async()=>view(await api.detail(run.id)))}>{t("open")}</button>}
            </div>
          </div>)}
        </div>:<>
          <h3>{t("start")}</h3>
          <div className="dp-grid dp-starters">
            {starters.map((key,i)=>{
              const spec=starterSpec(settings,locale,key);
              if(key!=="blankDeck" && !spec.slides.length)return null;
              return <button key={key} type="button" onClick={()=>{setProblem("");setMessage("");setDraft({spec})}}>
                <span className="dp-thumb" aria-hidden="true">
                  {key==="blankDeck"?"+":key==="surveyAnalytics"?<svg viewBox="0 0 90 36" width="96" height="38" fill="none" stroke="currentColor">
                    <circle cx="45" cy="18" r="15" strokeWidth="4" opacity=".3"/>
                    <circle cx="45" cy="18" r="15" strokeWidth="4" strokeDasharray="71 95" transform="rotate(-90 45 18)"/>
                    <path d="M38 18l5 5 9-10" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>:<svg viewBox="0 0 90 36" width="96" height="38" fill="none">
                    <path d="M3 31H87" stroke="currentColor" opacity=".5"/>
                    {Array.from({length:7},(_,j)=><rect key={j} x={5+j*12} y={30-(7+(i*9+j*13)%22)}
                      width="7" height={7+(i*9+j*13)%22} rx="1.5" fill="currentColor" opacity={j===6?1:.6}/>)}
                  </svg>}
                </span>
                <strong>{t(key)}</strong>
                <small>{key==="surveyAnalytics"?"CSAT · "+t("responseRate")+" · NPS · CES":
                  spec.slides.length?t(spec.period)+" · "+spec.slides.length+" "+t("slides").toLowerCase():t("addSlide")}</small>
              </button>;
            })}
          </div>
          <div className="report-card dp-stack">
            <h3>{t("saved")}</h3>
            {!library.templates.length&&<span>{t("noTemplates")}</span>}
            {library.templates.map(template=><div className="dp-record dp-row dp-between" key={template.id}>
              <div>
                <strong>{template.spec.name}</strong>
                <div>{[...(hasCallSlides(template.spec)?[template.spec.department,template.spec.agent]:[]),t(template.spec.period),t(template.spec.schedule.cadence),
                  template.nextUtc?t("nextUtc")+" · "+date(template.nextUtc):"",template.status?t(template.status):""].filter(Boolean).join(" · ")}</div>
              </div>
              <div className="dp-row">
                <button type="button" className="secondary-button small-button" onClick={()=>{
                  setProblem("");setMessage("");setDraft({spec:template.spec,original:template});
                }}>{t(library.canManage?"edit":"open")}</button>
                <button type="button" className="small-button" onClick={()=>start(async()=>view(await api.generate(template.spec,template.id)))}>{t("generateDeck")}</button>
                {library.canManage&&<button type="button" className="secondary-button small-button" onClick={()=>remove(template)}>{t("removeTemplate")}</button>}
              </div>
            </div>)}
          </div>
        </>}
      </>}
    </fieldset>}
  </section>;
}

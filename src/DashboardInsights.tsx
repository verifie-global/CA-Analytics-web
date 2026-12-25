import { useEffect, useRef, useState } from "react";
import { request } from "./api";
import { useI18n } from "./i18n";
import type { AppSettings, CallFilters } from "./types";
import type { Fact, Insights } from "./dashboardModel";
import { drill } from "./dashboardModel";
import { DashboardWidgetTitle } from "./DashboardWidgetTitle";
import { dashboardText } from "./dashboardText";

type Props = {
  kind:"briefing"|"emerging"|"anomalies";
  insights?:Insights;
  settings:AppSettings;
  editing:boolean;
  explore:(label:string,filters:Partial<CallFilters>)=>void;
  onUnauthorized:()=>void;
};
type Briefing = {summary:string; points:{id:number;action:string}[]; generatedAt:string};

function filters(f:Fact):Partial<CallFilters> {
  switch(f.metric){
    case "critical":return {alertSeverity:"critical",alertStatus:"active"};
    case "overdue":return {alertStatus:"overdue"};
    case "contradictions":return {onlyKnowledgeIssues:true};
    case "dailyCalls":return {createdFromUtc:f.day!,createdToUtc:f.day!};
    case "risingTopic":
    case "risingPhrase":return {dashboardMetric:f.metric,dashboardTopic:f.topic!};
    default:return drill(f.metric);
  }
}

// The parent keys this component by query, snapshot and language.
export function DashboardInsights({kind,insights,settings,editing,explore,onUnauthorized}:Props){
  const {locale,formatNumber}=useI18n(), t=dashboardText(locale);
  const [brief,setBrief]=useState<Briefing>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  async function generate(){
    if(!insights?.ticket || active.current || editing)return;
    const controller=new AbortController();
    active.current=controller;
    setBusy(true);
    setError("");
    try{
      const result=await request<Briefing>(settings,
        "/api/companies/"+encodeURIComponent(settings.companyId)+"/dashboard/briefing",{
          method:"POST",headers:{"Content-Type":"application/json"},signal:controller.signal,
          body:JSON.stringify({ticket:insights.ticket,locale})
        });
      if(!result.summary || !result.points?.length || result.points.some(p=>!insights.facts[p.id]))
        throw new Error("Invalid briefing");
      if(!controller.signal.aborted)setBrief(result);
    }catch(e){
      if(controller.signal.aborted)return;
      const status=(e as {status?:number})?.status;
      if(status===401)return onUnauthorized();
      setError(status===409?"staleBrief":status===429?"waitBrief":"failedBrief");
    }finally{
      active.current=null;
      if(!controller.signal.aborted)setBusy(false);
    }
  }

  const fmt=(n:number)=>formatNumber(n,{maximumFractionDigits:1});
  function evidence(f:Fact,index:number,action?:string){
    const label=f.topic || [t(f.metric),f.day].filter(Boolean).join(" · ");
    const rate=!!f.base && f.metric!=="qa" && f.metric!=="satisfaction";
    const show=(value:number,size?:number|null)=>rate && size
      ? fmt(100*value/size)+"% ("+fmt(value)+"/"+fmt(size)+")"
      : fmt(value)+(size?" · "+fmt(size)+" "+t("scored"):"");
    const delta=f.prior==null?null:rate&&f.previousBase?
      100*(f.now/f.base!-f.prior/f.previousBase):f.now-f.prior;
    return <button type="button" className="db-evidence" key={index} disabled={editing}
      onClick={()=>explore(label,filters(f))}>
      <span className="db-fact-head"><strong>{label}</strong>
        {f.metric==="risingPhrase"&&<small>{t("phrase")}</small>}
        {f.topic&&f.prior===0&&<small>{t("newTopic")}</small>}
        <span aria-hidden="true">→</span></span>
      <span className="db-numbers"><b>{show(f.now,f.base)}</b>
        {delta!==null&&Math.abs(delta)>=.05&&<em>{delta>0?"+":""}{fmt(delta)}{rate?" "+t("pp"):""}</em>}
      </span>
      {f.prior!=null&&<span className="db-prior">{f.day?
        t("baseline")+" · "+fmt(f.prior)+" ("+fmt(f.previousBase!)+" "+t("days")+")":
        t("previous")+" · "+show(f.prior,f.previousBase)}</span>}
      {action&&<span className="db-action">{action}</span>}
    </button>;
  }

  if(!insights || !insights.current)return <>
    {kind==="briefing"?<h3>{t(kind)}</h3>:<DashboardWidgetTitle kind={kind} label={t(kind)}/>}
    <p>{t(insights?"noData":"unavailable")}</p>
  </>;
  const {facts,ticket,current,prior,tagged,priorTagged,incomplete}=insights;
  if(kind==="briefing"){
    const highlights=[...facts].sort((a,b)=>Number(b.unusual)-Number(a.unusual)).slice(0,3);
    return <section className="db-brief" aria-busy={busy}>
      <div className="db-heading">
        <h3><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
          <path d="M10 3c1 7 2 8 9 9-7 1-8 2-9 9-1-7-2-8-9-9 7-1 8-2 9-9ZM19 1v7m-3.5-3.5h7"/>
        </svg>{t(kind)}</h3>
        {!brief&&ticket&&<button type="button" className="small-button"
          disabled={editing||busy||error==="staleBrief"} onClick={generate}>
          {t(busy?"generating":"generate")}</button>}
      </div>
      <div aria-live="polite">
        {brief?<p className="db-summary">{brief.summary}</p>:
          <p>{t(current<5?"needFive":ticket?"aiNote":"staleBrief")}</p>}
        {error&&<p role="alert">{t(error)}</p>}
      </div>
      <div className="db-highlights">
        {brief?brief.points.map(p=>evidence(facts[p.id],p.id,p.action)):highlights.map((f,i)=>evidence(f,i))}
      </div>
      {brief&&<p>{t("aiReview")} · {new Date(brief.generatedAt).toLocaleTimeString(locale)}</p>}
    </section>;
  }

  const topics=kind==="emerging";
  const items=facts.filter(f=>topics?!!f.topic:f.unusual);
  const message=topics?((tagged??0)<10||(priorTagged??0)<10?"fewTopics":"noTopics"):
    (current<30||prior<30?"sparse":"noAnomalies");
  return <section className="db-signals">
    <div className="db-heading"><DashboardWidgetTitle kind={kind} label={t(kind)}/>
      {!!items.length&&<span className="db-count">{items.length}</span>}</div>
    <p>{topics?t("tagged")+" · "+fmt(tagged??0)+" · "+t("previous")+" "+fmt(priorTagged??0):
      t("calls")+" · "+fmt(current)+" · "+t("previous")+" "+fmt(prior)}</p>
    {items.length?items.map((f,i)=>evidence(f,i)):<p className="db-quiet">{t(message)}</p>}
    {!topics&&incomplete&&<p>{t("partial")}</p>}
    {topics&&insights.exactOnly&&<p>{t("exactOnly")}</p>}
    <details><summary>{t("rules")}</summary><p>{t(topics?"topicRule":"anomalyRule")}</p></details>
  </section>;
}

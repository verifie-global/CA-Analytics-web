import { useEffect, useRef, useState } from "react";
import { request } from "./api";
import { useI18n } from "./i18n";
import type { AppSettings, CallFilters } from "./types";
import type { ChartSpec, Scope } from "./dashboardModel";
import { dashboardText } from "./dashboardText";

type Context={settings:AppSettings;scope:Scope;onUnauthorized:()=>void};
type Group={name:string;count:number;value:number;dashboardMetric:string};
type Data={from:string;to:string;limited:boolean;rows:Group[]};
type Explore=(label:string,filters:Partial<CallFilters>)=>void;
const path=(s:AppSettings)=>"/api/companies/"+encodeURIComponent(s.companyId)+"/dashboard/";
const post=(body:unknown,signal:AbortSignal)=>({
  method:"POST",headers:{"Content-Type":"application/json"},signal,body:JSON.stringify(body)
});

export function DashboardChart({settings,scope,onUnauthorized,chart,explore,onReady}:
  Context & {chart:ChartSpec;explore?:Explore;onReady?:()=>void}){
  const {locale,formatNumber}=useI18n(), t=dashboardText(locale);
  const fmt=(v:number)=>formatNumber(v,{maximumFractionDigits:2});
  const [data,setData]=useState<Data>();
  const [error,setError]=useState("");
  const body=JSON.stringify({chart,...scope});
  const callbacks=useRef({onUnauthorized,onReady});
  callbacks.current={onUnauthorized,onReady};
  useEffect(()=>{
    const controller=new AbortController();
    setData(undefined);
    setError("");
    request<Data>(settings,path(settings)+"chart-data",post(JSON.parse(body),controller.signal)).then(v=>{
      if(controller.signal.aborted)return;
      setData(v);
      callbacks.current.onReady?.();
    }).catch(e=>{
      if(controller.signal.aborted)return;
      if(e.status===401)callbacks.current.onUnauthorized();
      else setError(e.status===403?"noChartAccess":"unavailable");
    });
    return ()=>controller.abort();
  },[settings,body]);
  const group=chart.groupBy;
  const title=t(chart.metric)+" · "+t(group);
  const conditions=[chart.sentiment!=="any"&&t(chart.sentiment),chart.unresolved&&t("unresolved"),
    chart.topic&&t("topicContains")+" “"+chart.topic+"”"].filter(Boolean).join(" · ");
  const max=Math.max(.001,...data?.rows.map(r=>r.value)??[]);
  function open(r:Group){
    if(!data||!explore)return;
    const f:Partial<CallFilters>={createdFromUtc:data.from,createdToUtc:data.to,dashboardMetric:r.dashboardMetric};
    if(chart.topic)f.dashboardTopic=chart.topic;
    if(chart.sentiment!=="any")f.sentiment=chart.sentiment;
    if(group==="agent")f.dashboardAgent=r.name;
    if(group==="department")f.dashboardDepartment=r.name;
    if(group==="topic")f.dashboardTopic=r.name;
    if(group==="language")f.language=r.name;
    if(group==="sentiment")f.sentiment=r.name;
    if(group==="day")f.createdFromUtc=f.createdToUtc=r.name;
    explore([title,conditions,r.name].filter(Boolean).join(" · "),f);
  }
  return <section className="db-chart">
    <h3>{title}</h3>
    {conditions&&<p>{conditions}</p>}
    {error?<p role="alert">{t(error)}</p>:!data?<p role="status">{t("loading")}</p>:<>
      <p>{data.from} – {data.to} UTC{data.limited?" · "+t("chartTop"):""}</p>
      {!data.rows.length?<p>{t("noData")}</p>:<div className="db-list">
        {data.rows.map(r=>{
          const label=group==="total"?t("total"):!r.name?t("unknownGroup"):group==="sentiment"?t(r.name):r.name;
          const clickable=!!explore&&(group==="total"||!!r.name.trim());
          return <button type="button" key={r.name} className="db-row" disabled={!clickable} onClick={()=>open(r)}>
            <span className="db-label">{label}<span className="db-track">
              <i style={{width:100*r.value/max+"%"}}/></span></span>
            {["qa","satisfaction","minutes","processedMinutes"].includes(chart.metric)&&<small>{fmt(r.count)} {t("calls")}</small>}
            <strong>{fmt(r.value)}</strong>{clickable&&<span aria-hidden="true">›</span>}
          </button>;
        })}
      </div>}
    </>}
  </section>;
}

export function ChartBuilder({settings,scope,onUnauthorized,onClose,onAdd,editing,limit}:
  Context & {onClose:()=>void;onAdd:(chart:ChartSpec,fresh:boolean)=>void;editing:boolean;limit:boolean}){
  const {locale}=useI18n(),t=dashboardText(locale);
  const [prompt,setPrompt]=useState("");
  const [chart,setChart]=useState<ChartSpec>();
  const [ready,setReady]=useState(false);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  function change(text:string){
    setPrompt(text);setChart(undefined);setReady(false);setError("");
  }
  async function preview(){
    if(active.current||!prompt.trim())return;
    const controller=new AbortController();
    active.current=controller;
    setBusy(true);setChart(undefined);setReady(false);setError("");
    try{
      const plan=await request<ChartSpec>(settings,path(settings)+"chart-plan",
        post({prompt:prompt.trim()},controller.signal));
      if(!controller.signal.aborted)setChart(plan);
    }catch(e){
      if(controller.signal.aborted)return;
      const status=(e as {status?:number}).status;
      if(status===401)return onUnauthorized();
      setError(status===403?"noChartAccess":status===429?"waitBrief":status===422?"unsupported":"chartFailed");
    }finally{
      active.current=null;
      if(!controller.signal.aborted)setBusy(false);
    }
  }
  return <section className="report-card db-builder">
    <div className="db-heading"><h3>{t("describeChart")}</h3>
      <button className="secondary-button small-button" onClick={onClose}>{t("cancel")}</button></div>
    <p>{t("chartHelp")}</p>
    <textarea aria-label={t("describeChart")} rows={2} disabled={busy} maxLength={500}
      placeholder={t("exampleChart")} value={prompt} onChange={e=>change(e.target.value)}/>
    <div className="db-controls">{["exampleChart","exampleIssue"].map(k=>
      <button key={k} type="button" className="db-suggestion" disabled={busy} onClick={()=>change(t(k))}>{t(k)}</button>)}
    </div>
    {error&&<p role="alert">{t(error)}</p>}
    {!chart?<button type="button" className="small-button" disabled={busy||!prompt.trim()} onClick={preview}>
      {t(busy?"buildingChart":"previewChart")}</button>:<>
      <DashboardChart chart={chart} settings={settings} scope={scope} onUnauthorized={onUnauthorized}
        onReady={()=>setReady(true)}/>
      <div className="db-controls">
        <button type="button" className="small-button" disabled={limit||!ready} onClick={()=>onAdd(chart,false)}>{t("addChart")}</button>
        {!editing&&<button type="button" className="secondary-button small-button" disabled={!ready}
          onClick={()=>onAdd(chart,true)}>{t("newBoard")}</button>}
        {limit&&<p>{t("chartLimit")}</p>}
      </div>
    </>}
  </section>;
}

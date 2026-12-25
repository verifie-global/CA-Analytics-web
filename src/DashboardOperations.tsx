import { useEffect, useRef, useState } from "react";
import { request } from "./api";
import { useI18n } from "./i18n";
import type { AppSettings } from "./types";
import { allowed, measures, value } from "./dashboardModel";
import type { Board, Day, Metric } from "./dashboardModel";
import { dashboardText } from "./dashboardText";

type Goal={metric:Metric;value:number;atLeast:boolean};
type Shared=Board & {token:string;targets:Goal[]};
type Cadence="daily"|"weekly"|"monthly";
type Schedule={cadence:Cadence;hour:number;minute:number;pdf:boolean;enabled:boolean};
type Delivery={schedule:Schedule;token:string;dueUtc:string|null;lastUtc:string|null;outcome:string|null};
type Operations={
  targets:Goal[];targetToken:string|null;groups:{id:string;name:string}[];canShare:boolean;
  canReport:boolean;mailbox:string|null;smtpReady:boolean;schedules:Delivery[];
  shares:{token:string;groupId:string;name:string}[];shared:Shared[];
};
type Panel="targets"|"schedule"|"share";
const endpoint=(s:AppSettings)=>"/api/companies/"+encodeURIComponent(s.companyId)+"/dashboard/operations";
export const sharedId=(item:Shared)=>"@shared-"+item.token;

export function useOperations(settings:AppSettings,personal:boolean,rev:number,onUnauthorized:()=>void){
  const [ops,setOps]=useState<Operations>();
  const [error,setError]=useState(false);
  const [reload,setReload]=useState(0);
  const unauthorized=useRef(onUnauthorized);
  unauthorized.current=onUnauthorized;
  useEffect(()=>{
    if(!personal)return;
    const ctrl=new AbortController();
    request<Operations>(settings,endpoint(settings),{signal:ctrl.signal,cache:"no-store"}).then(r=>{
      if(ctrl.signal.aborted)return;
      if(!Array.isArray(r.shared)||!Array.isArray(r.targets))throw Error();
      setOps(r);setError(false);
    }).catch(e=>{
      if(ctrl.signal.aborted)return;
      setOps(undefined);setError(true);
      if(e.status===401)unauthorized.current();
    });
    return ()=>ctrl.abort();
  },[settings,personal,rev,reload]);
  return {ops,error,refresh:()=>setReload(n=>n+1)};
}

type Props={settings:AppSettings;ops:Operations;board:Board;shared?:Shared;current:Day|null;
  refresh:()=>void;onUnauthorized:()=>void;enter:()=>void};
type Save=(url:string,method:string,body?:unknown)=>Promise<void>;

export function DashboardOperations({settings,ops,board,shared,current,refresh,onUnauthorized,enter}:Props){
  const {locale,formatNumber}=useI18n(),t=dashboardText(locale);
  const [panel,setPanel]=useState<Panel>();
  const [working,setWorking]=useState(false);
  const [message,setMessage]=useState("");
  const active=shared?.targets??ops.targets;
  const panels:Panel[]=[];
  if(!shared)panels.push("targets");
  if(ops.canReport)panels.push("schedule");
  if(!shared&&(ops.canShare||ops.shares.length))panels.push("share");
  async function save(url:string,method:string,body?:unknown){
    if(working)return;
    setWorking(true);setMessage("");
    try{
      if(method==="GET"){
        const file=await request<Blob>(settings,endpoint(settings)+url,{cache:"no-store"},undefined,r=>r.blob());
        const link=document.createElement("a");
        link.href=URL.createObjectURL(file);link.download="SatisfAI-report.pdf";link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      }else{
        await request(settings,endpoint(settings)+url,{method,headers:{"Content-Type":"application/json"},
          body:body===undefined?undefined:JSON.stringify(body)});
        refresh();setMessage("done");
      }
    }catch(e){
      const code=(e as {status?:number}).status;
      if(code===401)onUnauthorized();
      else if(code===409){refresh();setMessage("conflict")}
      else setMessage(code===422?"smtpOff":"saveError");
    }finally{setWorking(false)}
  }
  return <div className="db-ops">
    <div className="db-nav">
      {shared&&<span>{t("sharedNote")}</span>}
      {panels.map(k=><button type="button" key={k} aria-expanded={panel===k} disabled={working}
        onClick={()=>{setPanel(panel===k?undefined:k);setMessage("")}}>{t(k)}</button>)}
      <button type="button" className="db-tv-entry" disabled={!current||working} onClick={enter}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
          <rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4M7 21h10"/></svg>{t("tv")}</button>
    </div>
    {panel&&<fieldset disabled={working} className="report-card db-config">
      <div className="db-heading"><h3>{t(panel)}</h3>
        <button className="secondary-button small-button" aria-label={t("cancel")} onClick={()=>setPanel(undefined)}>×</button></div>
      {panel==="targets"&&<Targets key={ops.targetToken} settings={settings} ops={ops} save={save}/>}
      {panel==="schedule"&&<Reports ops={ops} save={save}/>}
      {panel==="share"&&!shared&&<Sharing ops={ops} board={board} save={save}/>}
      {message&&<p role={message==="done"?"status":"alert"}>{t(message)}</p>}
    </fieldset>}
    {current&&active.length>0&&<GoalStrip goals={active} current={current} format={n=>formatNumber(n,{maximumFractionDigits:2})}/>}
  </div>;
}

export function GoalStrip({goals,current,format}:{goals:Goal[];current:Day;format:(n:number)=>string}){
  const t=dashboardText(useI18n().locale);
  return <div className="db-goals">{goals.map(g=>{
    const v=value(current,g.metric);
    const status=v===null?"noData":(g.atLeast?v>=g.value:v<=g.value)?"met":"missed";
    const suffix=g.metric==="coverage"?"%":"";
    return <div className="db-goal" key={g.metric} data-state={status}>
      <span>{t(g.metric)}</span><strong>{v==null?"—":format(v)+suffix}</strong>
      <span>{g.atLeast?"≥":"≤"} {format(g.value)}{suffix}</span><small>{t(status)}</small>
    </div>;
  })}</div>;
}

function Targets({settings,ops,save}:{settings:AppSettings;ops:Operations;save:Save}){
  const t=dashboardText(useI18n().locale);
  const [rows,setRows]=useState(ops.targets.map(g=>({...g,value:String(g.value)})));
  const options=measures.filter(k=>allowed(settings,k));
  const next=options.find(k=>!rows.some(g=>g.metric===k));
  const patch=(i:number,edit:Partial<typeof rows[number]>)=>setRows(rows.map((r,j)=>j===i?{...r,...edit}:r));
  return <form onSubmit={e=>{e.preventDefault();void save("/targets","PUT",{
    token:ops.targetToken,targets:rows.map(r=>({...r,value:Number(r.value)}))})}}>
    <p>{t("targetInfo")}</p>
    {rows.map((g,i)=><div className="db-goal-edit" key={i}>
      <select aria-label={t("metric")} value={g.metric} onChange={e=>patch(i,{metric:e.target.value as Metric})}>
        {options.filter(k=>k===g.metric||!rows.some(x=>x.metric===k)).map(k=><option key={k} value={k}>{t(k)}</option>)}</select>
      <select aria-label={t("goalValue")+" · "+t(g.metric)} value={String(g.atLeast)}
        onChange={e=>patch(i,{atLeast:e.target.value==="true"})}>
        <option value="true">≥ {t("minimum")}</option><option value="false">≤ {t("maximum")}</option></select>
      <input aria-label={t("goalValue")} type="number" required min={0}
        max={["satisfaction","friendliness"].includes(g.metric)?10:g.metric==="coverage"?100:1000000000}
        step={["minutes","processedMinutes","qa","coverage","satisfaction","friendliness"].includes(g.metric)?.01:1}
        value={g.value} onChange={e=>patch(i,{value:e.target.value})}/>
      <button className="secondary-button small-button" type="button" aria-label={t("remove")+" "+t(g.metric)}
        onClick={()=>setRows(rows.filter((_,j)=>j!==i))}>×</button>
    </div>)}
    <div className="db-controls">
      <button type="button" className="secondary-button small-button" disabled={!next}
        onClick={()=>next&&setRows([...rows,{metric:next,value:"",atLeast:true}])}>＋ {t("addGoal")}</button>
      <button type="submit" className="small-button">{t("saveGoals")}</button>
    </div>
  </form>;
}

function Reports({ops,save}:{ops:Operations;save:Save}){
  const [cadence,setCadence]=useState<Cadence>("daily");
  const t=dashboardText(useI18n().locale);
  const entry=ops.schedules.find(s=>s.schedule.cadence===cadence);
  return <>
    <p>{t("reportNote")}</p>
    <p>{t("recipient")} · {ops.mailbox??"—"}</p>
    {!ops.smtpReady&&<p role="alert">{t("smtpOff")}</p>}
    <div className="db-controls">{(["daily","weekly","monthly"] as const).map(k=>
      <button className="secondary-button small-button" key={k} aria-pressed={k===cadence} onClick={()=>setCadence(k)}>
        {ops.schedules.find(s=>s.schedule.cadence===k)?.schedule.enabled?"✓ ":""}{t(k)}</button>)}</div>
    <ScheduleEditor key={cadence+entry?.token} entry={entry} cadence={cadence} ready={ops.smtpReady} save={save}/>
  </>;
}

function ScheduleEditor({entry,cadence,ready,save}:{entry?:Delivery;cadence:Cadence;ready:boolean;save:Save}){
  const {locale}=useI18n(),t=dashboardText(locale);
  const initial=entry?.schedule;
  const [time,setTime]=useState(initial?[initial.hour,initial.minute].map(n=>String(n).padStart(2,"0")).join(":"):"05:00");
  const [pdf,setPdf]=useState(initial?.pdf??true);
  const date=(iso:string)=>new Date(iso).toLocaleString(locale,{timeZone:"UTC"})+" UTC";
  function update(enabled:boolean){
    const [hour,minute]=time.split(":").map(Number);
    void save("/schedule","PUT",{token:entry?.token??null,schedule:enabled?{cadence,hour,minute,pdf,enabled}:{...initial,enabled}});
  }
  return <form onSubmit={e=>{e.preventDefault();update(true)}}>
    <div className="db-controls"><label>{t("sendTime")} <input type="time" required value={time} onChange={e=>setTime(e.target.value)}/></label>
      <label><input type="checkbox" checked={pdf} onChange={e=>setPdf(e.target.checked)}/>{t("includePdf")}</label>
      <button className="secondary-button small-button" type="button" onClick={()=>void save("/report.pdf?cadence="+cadence,"GET")}>{t("downloadPdf")}</button>
    </div>
    <p>{entry?.dueUtc?t("nextRun")+" · "+date(entry.dueUtc):t("inactive")}
      {entry?.lastUtc&&" · "+t(entry.outcome==="failed"?"deliveryFailed":entry.outcome??"unconfirmed")+" "+date(entry.lastUtc)}</p>
    <div className="db-controls">
      <button className="small-button" type="submit" disabled={!ready}>{t(initial?.enabled?"saveSchedule":"enableSchedule")}</button>
      {initial?.enabled&&<button type="button" className="secondary-button small-button" onClick={()=>update(false)}>{t("pauseSchedule")}</button>}
    </div>
  </form>;
}

function Sharing({ops,board,save}:{ops:Operations;board:Board;save:Save}){
  const t=dashboardText(useI18n().locale);
  const [groupId,setGroup]=useState("");
  const [name,setName]=useState(board.name);
  const old=ops.shares.find(x=>x.groupId===groupId&&x.name.toLowerCase()===name.trim().toLowerCase());
  return <>
    <p>{t("groupNote")}</p>
    {ops.canShare&&(!ops.groups.length?<p>{t("noGroups")}</p>:<div className="db-controls">
      <input aria-label={t("name")} value={name} maxLength={64} onChange={e=>setName(e.target.value)}/>
      <select aria-label={t("group")} value={groupId} onChange={e=>setGroup(e.target.value)}>
        <option value="">{t("group")}</option>{ops.groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select>
      <button className="small-button" disabled={!groupId||!name.trim()||name.trim().startsWith("@")||!board.tiles.length}
        onClick={()=>void save("/shares","POST",{groupId,board:{...board,name:name.trim()},token:old?.token??null})}>
        {t(old?"updateShare":"share")}</button>
    </div>)}
    {ops.shares.map(item=><div key={item.token} className="db-heading">
      <span>{item.name} · {ops.groups.find(g=>g.id===item.groupId)?.name??"—"}</span>
      <button className="secondary-button small-button" onClick={()=>void save("/shares/"+item.token,"DELETE")}>{t("revoke")}</button>
    </div>)}
  </>;
}

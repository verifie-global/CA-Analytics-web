import { useEffect, useId, useRef, useState } from "react";
import type { AppSettings, CallFilters } from "./types";
import { request } from "./api";
import { useI18n } from "./i18n";
import { PageLoader } from "./PageLoader";
import { isCompanyAdmin, permits } from "./permissions";
import { allowed, drill, isMetric, kinds, lengthOf, measures, periods, presets, range, reorder,
  shift, sum, tile, value, visibleTiles } from "./dashboardModel";
import type { Day, Layouts, Metric, Report, Scope, Tile } from "./dashboardModel";
import { DashboardSurveys } from "./DashboardSurveys";
import { DashboardWidgetTitle } from "./DashboardWidgetTitle";
import { dashboardText } from "./dashboardText";
import { presentationText } from "./presentationText";
import type { PresentationSource } from "./presentationModel";
import { DashboardInsights } from "./DashboardInsights";
import { DashboardChart, ChartBuilder } from "./DashboardChart";
import { DashboardOperations, GoalStrip, sharedId, useOperations } from "./DashboardOperations";
import "./dashboard.css";

type Props={settings:AppSettings; onUnauthorized:()=>void; onExplore:(filters:Partial<CallFilters>)=>void; onChurn:()=>void;
  onPresentation?:(source:PresentationSource)=>void;
  onSurveyAnalytics?:(from:string,to:string)=>void};
type Risk={high:number; limited:boolean; scannedCalls:number};
type Translate=ReturnType<typeof dashboardText>;
type Format=(n:number|null)=>string;
const code=(e:unknown)=>(e as {status?:number})?.status;
const storage=(s:AppSettings)=>JSON.stringify(["dashboard-scope",s.baseUrl,s.companyId,s.userId??"api"]);
function readScope(s:AppSettings):Scope{
  try {
    const saved=JSON.parse(sessionStorage.getItem(storage(s))||"null");
    if(saved?.expires>Date.now() && saved.scope && lengthOf(saved.scope)>=1 && lengthOf(saved.scope)<=90)
      return saved.scope;
  } catch { /* The session may not allow storage. */ }
  return range(90);
}
function MetricIcon({metric}:{metric:Metric}){
  const paths:Record<Metric,string>={
    completed:"M3 13v-2a9 9 0 0 1 18 0v5a4 4 0 0 1-4 4h-3M3 11h4v6H5a2 2 0 0 1-2-2zM21 11h-4v6h4M10 20h4",
    calls:"M4 3h4l2 5-3 2a14 14 0 0 0 7 7l2-3 5 2v4a2 2 0 0 1-2 2C10 21 3 14 2 5a2 2 0 0 1 2-2Z",
    qa:"M12 2l3 6.4 7 1-5 5 1.2 7L12 18l-6.2 3.4L7 14.4l-5-5 7-1Z",
    satisfaction:"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M8 14q4 5 8 0M9 9v1M15 9v1",
    friendliness:"M12 21 3 12C-2 5 7 0 12 7c5-7 14-2 9 5Z",
    unresolved:"M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9l-6 4ZM12 7v4m0 3v.2",
    negative:"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M8 16q4-5 8 0M9 9v1M15 9v1",
    positive:"M5 13l4 4L20 6",
    neutral:"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M8 15h8M9 9v1M15 9v1",
    coverage:"M21 12a9 9 0 1 1-9-9v9ZM16 2v6h6a8 8 0 0 0-6-6Z",
    failed:"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9l6 6m0-6-6 6",
    pending:"M12 2a10 10 0 1 1-10 10M12 6v6l4 2M2 4h5M2 8h4",
    minutes:"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2",
    processedMinutes:"M22 13a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 1h6M8 13l3 3 5-6"
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={paths[metric]}/></svg>;
}

function Chart({current,previous,metric,style,open,t,fmt}:{current:Day[];previous:Day[];metric:Metric;
  style:Tile["style"];open:(d:string)=>void;t:Translate;fmt:Format}){
  const a=current.map(d=>value(d,metric)), b=previous.map(d=>value(d,metric));
  const gradient=useId();
  const peak=Math.max(1,...a.map(v=>v??0),...b.map(v=>v??0));
  const max=Number.isInteger(peak)?Math.ceil(peak/2)*2:peak;
  const x=(i:number)=>((i+.5)*600)/a.length;
  const y=(v:number)=>148-144*v/max;
  const [focus,setFocus]=useState<number|null>(null);
  const at=focus!==null&&focus<a.length?focus:null;
  const show=(n:number|null)=>fmt(n)+(metric==="coverage"&&n!==null?"%":"");
  const dayFormat=new Intl.DateTimeFormat(useI18n().locale,{month:"short",day:"numeric",timeZone:"UTC"});
  const date=(d:string)=>dayFormat.format(new Date(d+"T00:00:00Z"));
  function line(v:(number|null)[]){
    return v.map((n,i)=>n===null?"":(v[i-1]==null?"M":"L")+x(i)+" "+y(n)).join(" ");
  }
  return <>
    <div className="db-legend">
      <span>{at===null?t("current"):date(current[at].day)} <b>{show(at===null?value(sum(current),metric):a[at])}</b></span>
      <span>{at===null?t("previous"):date(previous[at].day)} <b>{show(at===null?value(sum(previous),metric):b[at])}</b></span>
    </div>
    <div className="db-plot">
      <div className="db-scale"><span>{fmt(max)}</span><span>{fmt(max/2)}</span><span>0</span></div>
      <div className="db-lines">
        <svg viewBox="0 0 600 152" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 4H600 M0 76H600 M0 148H600" stroke="var(--line)" />
          <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="var(--blue)" stopOpacity=".16"/><stop offset="1" stopColor="var(--blue)" stopOpacity=".015"/>
          </linearGradient></defs>
          {style!=="bar"&&a.length>1&&a.every(v=>v!==null)&&
            <path d={line(a)+" L"+x(a.length-1)+" 148 L"+x(0)+" 148 Z"} fill={"url(#"+gradient+")"}/>}
          {at!==null&&<path d={"M"+x(at)+" 4V148"} stroke="var(--blue)" strokeDasharray="3 4" opacity=".55"/>}
          {style==="bar"?a.map((n,i)=>n===null?null:
            <rect key={i} x={x(i)-Math.min(32,175/a.length)} width={Math.min(64,350/a.length)} y={y(n)} height={148-y(n)}
              rx={Math.min(4,80/a.length)} fill="var(--blue)" opacity=".78"/>):
            <path d={line(a)} stroke="var(--blue)" strokeWidth="2.6" strokeLinejoin="round" fill="none" vectorEffect="non-scaling-stroke"/>}
          <path d={line(b)} stroke="var(--muted)" strokeWidth="1.8" strokeDasharray="4 4" fill="none" vectorEffect="non-scaling-stroke"/>
          {[a,b].map((series,z)=>series.map((n,i)=>n!==null&&(a.length<=14||at===i||series[i-1]==null&&series[i+1]==null)?
            <ellipse key={i} cx={x(i)} cy={y(n)} rx={i===at?6:3.8} ry={i===at?4.5:3} fill={z?"var(--muted)":"var(--blue)"}/>:null))}
        </svg>
        <div className="db-points" onMouseLeave={()=>setFocus(null)} onBlur={()=>setFocus(null)}>
          {current.map((d,i)=><button type="button" key={d.day}
            aria-label={d.day+" · "+t(metric)+" "+show(a[i])} onFocus={()=>setFocus(i)}
            onMouseEnter={()=>setFocus(i)} onClick={()=>open(d.day)}/>)}
        </div>
      </div>
    </div>
    <div className="db-dates">
      <span>{date(current[0].day)}</span>
      {current.length>2&&<span>{date(current[Math.floor(current.length/2)].day)}</span>}
      {current.length>1&&<span>{date(current[current.length-1].day)}</span>}
    </div>
  </>;
}

export function DashboardPage({settings,onUnauthorized,onExplore,onChurn,onSurveyAnalytics,onPresentation}:Props){
  const {locale,formatNumber}=useI18n(), t=dashboardText(locale);
  const fmt:Format=n=>n==null?"—":formatNumber(n,{maximumFractionDigits:1});
  const endpoint="/api/companies/"+encodeURIComponent(settings.companyId);
  const path=endpoint+"/dashboard", personal=!!settings.userId&&!settings.apiToken;
  const [scope,setScope]=useState(()=>readScope(settings));
  const [custom,setCustom]=useState(()=>![1,7,30,90].some(n=>range(n).from===scope.from&&range(n).to===scope.to));
  const [rev,setRev]=useState(0);
  const [filtersOpen,setFiltersOpen]=useState(false);
  const [tv,setTv]=useState(false);
  const [paused,setPaused]=useState(false);
  const [tick,setTick]=useState(0);
  const screenRef=useRef<HTMLElement>(null);
  const operations=useOperations(settings,personal,rev+tick,onUnauthorized);
  const ops=operations.ops;

  const [result,setResult]=useState<{key:string;data?:Report}>();
  const [prefs,setPrefs]=useState<Layouts>({version:0,selected:"",boards:[]});
  const [loaded,setLoaded]=useState(!personal);
  const [layoutError,setLayoutError]=useState("");
  const [selected,setSelected]=useState(isCompanyAdmin(settings)?"@supervisor":
    permits(settings,"qaReviews")?"@quality":"@personal");
  const [editing,setEditing]=useState<Tile[]|null>(null);
  const [name,setName]=useState("");
  const [busy,setBusy]=useState(false);
  const [deleting,setDeleting]=useState(false);
  const [risk,setRisk]=useState<Risk|null>();
  const [building,setBuilding]=useState(false);
  const [fresh,setFresh]=useState(false);
  const [library,setLibrary]=useState(false);
  const [drag,setDrag]=useState<number|null>(null);
  const unauthorized=useRef(onUnauthorized);
  unauthorized.current=onUnauthorized;
  const key=JSON.stringify([scope,rev,settings.baseUrl,settings.companyId,settings.userId,settings.userRole,settings.permissions]);
  const data=result?.key===key?result.data:undefined;
  const days=lengthOf(scope),valid=days>=1&&days<=90;
  const templates=Object.keys(presets).filter(id=>id==="@retention"?allowed(settings,"churn"):id==="@quality"?allowed(settings,"qa"):id==="@compliance"?allowed(settings,"attention"):true);
  const shared=ops?.shared.find(x=>sharedId(x)===selected);
  const sharedView=selected.startsWith("@shared-");
  const tiles=editing??(sharedView?(shared?visibleTiles(settings,{...prefs,boards:[{name:selected,tiles:shared.tiles}]},selected):[]):visibleTiles(settings,prefs,selected));
  const showRisk=tiles.some(x=>x.kind==="churn");
  const board=fresh?undefined:prefs.boards.find(b=>b.name===selected);
  const metricOptions=measures.filter(k=>allowed(settings,k));

  useEffect(()=>{
    if(!personal)return;
    const controller=new AbortController();
    request<Layouts>(settings,path+"/layouts",{signal:controller.signal}).then(v=>{
      if(controller.signal.aborted)return;
      if (!Array.isArray(v.boards)) throw new Error("Invalid layouts");
      setPrefs(v);
      let choice=v.selected;
      try {
        const back=JSON.parse(sessionStorage.getItem(storage(settings))||"null");
        if(back?.expires>Date.now() && back.selected)choice=back.selected;
      } catch { /* Storage disabled. */ }
      if(typeof choice==="string"&&(choice.startsWith("@shared-")||templates.includes(choice)||v.boards.some(b=>b.name===choice)))setSelected(choice);
      setLoaded(true);
    }).catch(e=>{
      if(controller.signal.aborted)return;
      if(code(e)===401)unauthorized.current();else setLayoutError("unavailable");
    });
    return ()=>controller.abort();
  },[settings,path,personal]);

  useEffect(()=>{
    if(!valid)return;
    const controller=new AbortController();
    const params=new URLSearchParams({from:scope.from,to:scope.to});
    if(scope.department)params.set("department",scope.department);
    if(scope.agent)params.set("agent",scope.agent);
    request<Report>(settings,path,{signal:controller.signal,cache:"no-store"},params).then(data=>{
      if(controller.signal.aborted)return;
      if(!Array.isArray(data.days)||!Array.isArray(data.unresolved)||!Array.isArray(data.agents))throw new Error("No report");
      setResult({key,data});
    }).catch(e=>{
      if(controller.signal.aborted)return;
      if(code(e)===401)unauthorized.current();else setResult({key});
    });
    return ()=>controller.abort();
  },[settings,path,key,scope,valid,tick]);

  function enterTv(){
    setPaused(false);setTv(true);
    const node=screenRef.current;
    if(node?.requestFullscreen)void node.requestFullscreen().catch(()=>{ /* fixed viewport fallback */ });
  }
  function exitTv(){
    setTv(false);
    if(document.fullscreenElement===screenRef.current&&document.exitFullscreen)
      void document.exitFullscreen().catch(()=>{});
  }
  useEffect(()=>{
    if(!tv)return;
    const keyDown=(e:KeyboardEvent)=>{if(e.key==="Escape")exitTv()};
    const fullChange=()=>{if(!document.fullscreenElement)setTv(false)};
    const timer=window.setInterval(()=>{
      if(!custom)setScope(old=>({...old,...range(lengthOf(old)),agent:old.agent,department:old.department}));
      setTick(n=>n+1);
    },60000);
    document.addEventListener("keydown",keyDown);
    document.addEventListener("fullscreenchange",fullChange);
    return ()=>{
      window.clearInterval(timer);
      document.removeEventListener("keydown",keyDown);
      document.removeEventListener("fullscreenchange",fullChange);
    };
  },[tv,custom]);
  useEffect(()=>{
    if(!tv||paused)return;
    const step=window.setInterval(()=>{
      const el=screenRef.current;
      if(!el||el.scrollHeight<=el.clientHeight)return;
      const end=el.scrollTop+el.clientHeight>=el.scrollHeight-2;
      el.scrollTo({top:end?0:el.scrollTop+el.clientHeight*.72,
        behavior:window.matchMedia?.("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});
    },15000);
    return ()=>window.clearInterval(step);
  },[tv,paused]);
  useEffect(()=>{
    if(sharedView&&!shared&&(ops||operations.error)){
      if(tv)exitTv();
      setSelected("@supervisor");setTrends({});
    }
  },[sharedView,shared,ops,operations.error,tv]);

  useEffect(()=>{
    if(!showRisk)return;
    const controller=new AbortController();
    setRisk(undefined);
    request<Risk>(settings,endpoint+"/alerts/churn",{signal:controller.signal,cache:"no-store"},
      new URLSearchParams({days:"30",page:"1",size:"1",band:"high"}))
      .then(v=>{if(!controller.signal.aborted)setRisk(v)})
      .catch(e=>{if(!controller.signal.aborted){if(code(e)===401)unauthorized.current();else setRisk(null)}});
    return ()=>controller.abort();
  },[showRisk,settings,endpoint,rev,tick]);

  const period=data&&valid?periods(data,scope):null;
  const current=sum(period?.now??[]),previous=sum(period?.before??[]);
  function rememberView(){
    try{if(personal)sessionStorage.setItem(storage(settings),JSON.stringify({scope,selected,expires:Date.now()+1800000}))}catch{/* optional */}
  }
  function explore(label:string,extra:Partial<CallFilters>={}){
    rememberView();
    onExplore({createdFromUtc:scope.from,createdToUtc:scope.to,dashboardDepartment:scope.department,
      dashboardAgent:scope.agent,...extra,dashboardLabel:[label,scope.department,scope.agent].filter(Boolean).join(" · ")});
  }
  async function persist(next:Layouts){
    if(busy||!loaded||!personal)return;
    setBusy(true);setLayoutError("");
    try { sessionStorage.removeItem(storage(settings)) } catch { /* optional */ }
    try {
      const saved=await request<Layouts>(settings,path+"/layouts",{method:"PUT",
        headers:{"Content-Type":"application/json"},body:JSON.stringify(next)});
      setPrefs(saved);setSelected(saved.selected);setFresh(false);setBuilding(false);setTrends({});setEditing(null);setLibrary(false);setDeleting(false);
    } catch(e){
      if(code(e)===401)unauthorized.current();
      else setLayoutError(code(e)===409?"conflict":code(e)===400?"invalid":"saveError");
    } finally {setBusy(false)}
  }
  function save(copy:boolean){
    const title=name.trim();
    const boards=prefs.boards.filter(b=>copy||b.name!==selected);
    if(!editing?.length||!title||title.startsWith("@")||boards.length>=12||
      boards.some(b=>b.name.toLowerCase()===title.toLowerCase())){
      setLayoutError("invalid");return;
    }
    void persist({...prefs,selected:title,boards:[...boards,{name:title,tiles:editing}]});
  }
  function change(i:number,patch:Partial<Tile>){
    setEditing(tiles.map((item,j)=>i===j?{...item,...patch}:item));
  }
  function metricCard(k:Metric){
    const n=value(current,k), prior=value(previous,k);
    const delta=n==null||prior==null||!previous.calls?null:Math.round((n-prior)*10)/10;
    const tone=delta&& !["minutes","calls","completed","neutral"].includes(k)?
      (["negative","unresolved","pending","failed"].includes(k)?delta<0:delta>0)?"good":"bad":"";
    const count=k==="qa"?current.qaN:k==="satisfaction"?current.satisfactionN:k==="friendliness"?current.friendlinessN:null;
    const share=["unresolved","negative","positive","neutral","failed","pending"].includes(k);
    const suffix=k==="coverage"?"%":"";
    const context=count!=null?[t("scoredCalls"),fmt(count)]:
      share?[t("shareOfCalls"),current.calls?fmt(100*(n??0)/current.calls)+"%":"—"]:
      k==="coverage"?[t("completed"),fmt(current.completed)+" / "+fmt(current.calls)]:
      k==="processedMinutes"?[t("timedCalls"),fmt(current.timed)+" / "+fmt(current.completed)]:
      k==="minutes"?[t("calls"),fmt(current.calls)]:[t("completed"),fmt(current.completed)];
    const card=<button className="db-kpi" type="button" data-metric={k} disabled={!!editing||n===null}
      onClick={()=>explore(t(k),drill(k))}>
      <span className="db-kpi-label"><span className="db-icon"><MetricIcon metric={k}/></span>{t(k)}</span>
      <span className="db-reading">
        <strong>{k==="processedMinutes"?durationText:fmt(n)}{n!=null&&suffix}
          {n!=null&&(k==="satisfaction"||k==="friendliness")&&<small>/10</small>}</strong>
        <span className="db-context">{delta==null?t("noPrior"):<>
          <span className={"db-change "+tone}>{delta>0?"+":""}{fmt(delta)}{k==="coverage"?" "+t("pp"):""}</span>
          <span>{t("vs")} {fmt(prior)}{suffix}</span>
        </>}</span>
      </span>
      {k!=="completed"&&<span className="db-foot"><span>{context[0]}</span><b>{context[1]}</b></span>}
    </button>;
    if(k!=="completed")return card;
    return <div className="db-completed">
      {card}
      <button type="button" className="db-minutes" disabled={!!editing||!current.timed}
        aria-label={t("processedMinutes")+" "+durationText+" · "+timedText} title={timedText}
        onClick={()=>explore(t("processedMinutes"),drill("processedMinutes"))}>
        <span>{t("processedMinutes")}</span>
        <strong>{durationText}</strong>
        {current.timed!==current.completed&&<small>{timedText}</small>}
      </button>
    </div>;
  }
  function panel(item:Tile,i:number){
    const k=item.kind;
    if(!data||!period)return null;
    if(isMetric(k))return metricCard(k);
    if(k==="customChart")return item.chart?<DashboardChart key={JSON.stringify([key,item.chart,tick])}
      chart={item.chart} settings={settings} scope={scope} onUnauthorized={onUnauthorized}
      explore={editing?undefined:explore}/>:null;
    if(k==="briefing"||k==="emerging"||k==="anomalies")
      return <DashboardInsights key={JSON.stringify([key,data.insights?.ticket,locale])}
        kind={k} insights={data.insights} settings={settings} editing={!!editing}
        explore={explore} onUnauthorized={onUnauthorized}/>;
    if(k==="trend"){
      const metric=item.metric??"calls";
      return <><div className="db-heading"><h3>{t(k)}</h3>
        <select aria-label={t("metric")} value={metric} onChange={e=>{
          const m=e.target.value as Metric;
          if(editing)change(i,{metric:m});else setTrends({...trends,[i]:m});
        }}>{metricOptions.map(m=><option key={m} value={m}>{t(m)}</option>)}</select></div>
        <Chart current={period.now} previous={period.before} metric={metric} style={item.style} t={t} fmt={fmt}
          open={day=>{if(!editing)explore(t(metric),{...drill(metric),createdFromUtc:day,createdToUtc:day})}}/></>;
    }
    if(k==="churn")return <><h3>{t(k)}</h3><p>{t("churnNote")}</p>
      {risk?<><strong className="db-risk">{fmt(risk.high)}</strong><p>{fmt(risk.scannedCalls)} {t("scanned")} {risk.limited?" · "+t("limited"):""}</p>
        <button className="secondary-button small-button" disabled={!!editing} onClick={onChurn}>{t("openRisk")} →</button></>:
        <p>{t(risk===null?"unavailable":"loading")}</p>}</>;
    type Row={label:string;n:number;filter:Partial<CallFilters>;note?:string;tone?:string};
    let rows:Row[]=[];
    if(k==="attention"){
      if(permits(settings,"alerts") && data.critical!=null)rows.push({label:t("critical"),n:data.critical,filter:{alertSeverity:"critical",alertStatus:"active"},tone:"bad"});
      if(permits(settings,"alerts") && data.overdue!=null)rows.push({label:t("overdue"),n:data.overdue,filter:{alertStatus:"overdue"},tone:"warn"});
      if(permits(settings,"knowledgeChecks") && data.contradictions!=null)rows.push({label:t("contradictions"),n:data.contradictions,filter:{onlyKnowledgeIssues:true}});
    }else if(k==="sentiment"||k==="processing"){
      const list:Metric[]=k==="sentiment"?["positive","neutral","negative"]:["completed","pending","failed"];
      rows=list.map((m,index)=>({label:t(m),n:value(current,m)??0,filter:drill(m),tone:["good",k==="sentiment"?"neutral":"muted","bad"][index]}));
    }else if(k==="agents"||k==="coaching"){
      const coaching=k==="coaching";
      const agents=coaching?data.agents.filter(a=>a.scored>=5&&a.qa!=null).sort((a,b)=>a.qa!-b.qa!):data.agents;
      rows=agents.slice(0,5).map(a=>({label:a.name,n:coaching?a.qa!:a.count,
        note:coaching?fmt(a.scored)+" "+t("scored"):a.qa!=null?"QA "+fmt(a.qa):undefined,
        filter:{dashboardAgent:a.name,...(coaching?drill("qa"):{})}}));
    }else{
      const key=k==="departments"?"dashboardDepartment":k==="topics"?"dashboardTopic":"language";
      rows=(data[k]??[]).slice(0,5).map(g=>({label:g.name,n:g.count,filter:{[key]:g.name}}));
    }
    const max=k==="sentiment"||k==="processing"?current.calls:Math.max(1,...rows.map(r=>r.n));
    return <>
      {k==="topics"||k==="coaching"?<DashboardWidgetTitle kind={k} label={t(k)}/>:<h3>{t(k)}</h3>}
      {k==="coaching"&&<p>{t("coachingNote")}</p>}{k==="attention"&&<p>{t("callsWith")}</p>}
      {!rows.length?<p>{t("noData")}</p>:<div className="db-list">{rows.map(r=>
        <button key={r.label} type="button" disabled={!!editing} className={"db-row "+(r.n===0?"muted":r.tone??"")} onClick={()=>explore(r.label,r.filter)}>
          {k==="attention"&&<b>{fmt(r.n)}</b>}
          <span className="db-label">{r.label}{k!=="attention"&&k!=="coaching"&&<span className="db-track"><i style={{width:100*r.n/(max||1)+"%"}}/></span>}</span>
          {r.note&&<small>{r.note}</small>}{k!=="attention"&&<strong>{fmt(r.n)}</strong>}<span aria-hidden="true">›</span>
        </button>)}</div>}</>;
  }
  const [trends,setTrends]=useState<Record<number,Metric>>({});
  const viewTiles=editing??tiles.map((v,i)=>v.kind==="trend"&&trends[i]?{...v,metric:trends[i]}:v);
  const options=(k:"department"|"agent",list:{name:string}[]|undefined)=>
    <select aria-label={t(k==="agent"?"agentFilter":"departments")} value={scope[k]} onChange={e=>setScope({...scope,[k]:e.target.value})}>
      <option value="">{t(k==="agent"?"allAgent":"allDept")}</option>
      {[...new Set([scope[k],...(list??[]).map(x=>x.name)])].filter(Boolean).map(n=><option key={n}>{n}</option>)}
    </select>;
  const processed=data?value(current,"processedMinutes"):null;
  const durationText=processed==null?"—":formatNumber(processed,{maximumFractionDigits:2});
  const timedText=t("timedCalls")+" · "+fmt(current.timed)+"/"+fmt(current.completed);
  const calendar=new Intl.DateTimeFormat(locale,{year:"numeric",month:"short",day:"numeric",timeZone:"UTC"});
  const dateRange=(from:string,to:string)=>calendar.formatRange(new Date(from+"T00:00:00Z"),new Date(to+"T00:00:00Z"));
  const canBuild=allowed(settings,"customChart");
  const title=shared?.name??board?.name??t(selected);
  const goals=shared?.targets??ops?.targets??[];
  const panels=(editing||data?viewTiles:[]).map((item,i)=><article key={i+"-"+item.kind} className={"report-card db-tile"+(isMetric(item.kind)?" db-small":"")+(item.width===12?" db-full":"")+(drag===i?" db-moving":"")}
    style={{gridColumn:"span "+item.width}} onDragOver={e=>{if(editing)e.preventDefault()}}
    onDrop={e=>{e.preventDefault();if(editing&&drag!==null)setEditing(reorder(tiles,drag,i));setDrag(null)}}>
    {editing&&<div className="db-tools">
      <span draggable onDragStart={e=>{e.dataTransfer.setData("text/plain",String(i));setDrag(i)}} onDragEnd={()=>setDrag(null)}>⠿</span>
      <button type="button" aria-label={t("earlier")+" "+t(item.kind)} disabled={i===0} onClick={()=>setEditing(reorder(tiles,i,i-1))}>←</button>
      <button type="button" aria-label={t("later")+" "+t(item.kind)} disabled={i===tiles.length-1} onClick={()=>setEditing(reorder(tiles,i,i+1))}>→</button>
      <select aria-label={t("width")+" "+t(item.kind)} value={item.width} onChange={e=>change(i,{width:Number(e.target.value)})}>
        {[3,4,6,8,12].map(w=><option key={w} value={w}>{Math.round(w/12*100)}%</option>)}
      </select>
      {item.kind==="trend"&&<select aria-label={t("chart")} value={item.style??"line"} onChange={e=>change(i,{style:e.target.value as "line"|"bar"})}>
        <option value="line">{t("line")}</option><option value="bar">{t("bar")}</option></select>}
      <button type="button" aria-label={t("remove")+" "+t(item.kind)} onClick={()=>setEditing(tiles.filter((_,j)=>j!==i))}>×</button>
    </div>}
    {data?panel(item,i):t(item.kind)}
  </article>);
  // This company-wide summary is separate from saved, shared and scheduled call tiles.
  let surveyIndex:number|undefined;
  if(personal && permits(settings,"surveys") && valid && scope.from>="2000-01-01" && scope.to<=range(1).to &&
    (loaded||layoutError) && !tv && !sharedView && !editing && !building){
    const firstChart=board?-1:viewTiles.findIndex(item=>!isMetric(item.kind));
    surveyIndex=firstChart<0?viewTiles.length:firstChart;
    panels.splice(surveyIndex,0,
      <DashboardSurveys key={JSON.stringify([settings.baseUrl,settings.companyId,settings.userId,scope.from,scope.to,rev])}
        settings={settings} from={scope.from} to={scope.to} callFiltered={!!(scope.department||scope.agent)}
        onUnauthorized={onUnauthorized}
        onOpen={onSurveyAnalytics?()=>{rememberView();onSurveyAnalytics(scope.from,scope.to)}:undefined}/>);
  }
  return <section ref={screenRef} className={"layout db-page"+(tv?" db-tv":"")} data-i18n-skip>
    {tv?<div className="db-tv-bar">
      <div><h3>{title}</h3><p>{[scope.from+" – "+scope.to+" UTC",scope.department,scope.agent,
        data&&t("updated")+" "+new Date(data.asOf).toLocaleTimeString(locale)].filter(Boolean).join(" · ")}</p></div>
      <div className="db-controls">
        <button className="secondary-button small-button" onClick={()=>setPaused(!paused)}>{t(paused?"resumeTv":"pauseTv")}</button>
        <button className="small-button" onClick={exitTv}>{t("exitTv")}</button>
      </div>
    </div>:<>
    <header className="dashboard-head">
      <div className="dashboard-head-title">
        <span className="dashboard-head-icon" aria-hidden="true">
          <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 20V9M10 20V4M16 20v-7M22 20H2" />
          </svg>
        </span>
        <h1>{t("dashboard")}</h1>

      </div>
      <div className="db-controls">
        {onPresentation&&!editing&&<button type="button" className="secondary-button small-button"
          disabled={busy||!data||!valid} onClick={()=>{
            rememberView();
            onPresentation({name:title,tiles:viewTiles,scope,surveyIndex});
          }}>{presentationText(locale)("createPresentation")}</button>}
        {canBuild&&!sharedView&&<button className="secondary-button small-button" aria-expanded={building}
          disabled={!loaded||busy||!data} onClick={()=>setBuilding(!building)}>{t("createChart")}</button>}
        <button className="secondary-button small-button" onClick={()=>setRev(rev+1)} disabled={!valid||result?.key!==key}>{t("refresh")}</button>
        {!editing&&!sharedView&&<button className="small-button" disabled={!loaded} onClick={()=>{
          setBuilding(false);setEditing(viewTiles);setName(board?.name??t(selected));setLayoutError("");setLibrary(true);
        }}>{t("customize")}</button>}
      </div>
    </header>
    <div className="report-range db-filters" data-expanded={filtersOpen}>
      <label>{t("preset")}
        <select aria-label={t("preset")} disabled={!!editing||busy||(!loaded&&!layoutError)} value={selected} onChange={e=>{
          setBuilding(false);setSelected(e.target.value);setTrends({});setDeleting(false);if(loaded)setLayoutError("");
        }}>{templates.map(id=><option key={id} value={id}>{t(id)}</option>)}
          {prefs.boards.map(b=><option key={b.name} value={b.name}>{b.name}</option>)}
          {!!ops?.shared.length&&<optgroup label={t("shared")}>{ops.shared.map(item=>
            <option key={item.token} value={sharedId(item)}>{t("shared")} · {item.name}</option>)}</optgroup>}</select>
      </label>
      <label>{t("period")}
        <select aria-label={t("period")} value={custom?"custom":days} onChange={e=>{
          setCustom(e.target.value==="custom");
          if(e.target.value!=="custom")setScope({...range(Number(e.target.value)),agent:scope.agent,department:scope.department});
        }}>
          {[1,7,30,90].map(n=><option key={n} value={n}>{n===1?t("today"):n+" "+t("days")}</option>)}
          <option value="custom">{t("custom")}</option>
        </select>
      </label>
      <div className="db-mobile-scope">
        <button type="button" aria-expanded={filtersOpen} onClick={()=>setFiltersOpen(!filtersOpen)}>
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
            <path d="M3 7h4m6 0h8M3 17h8m6 0h4"/><circle cx="10" cy="7" r="3"/><circle cx="14" cy="17" r="3"/>
          </svg>{t("filters")}<span aria-hidden="true">{filtersOpen?"⌃":"⌄"}</span>
        </button>
        {valid&&!filtersOpen&&<span>{dateRange(scope.from,scope.to)} UTC</span>}
      </div>
      {!filtersOpen&&(scope.department||scope.agent)&&<span className="db-selected-filters">
        {[scope.department&&t("departments")+" · "+scope.department,scope.agent&&t("agentFilter")+" · "+scope.agent].filter(Boolean).join(" / ")}
      </span>}
      <label className="db-extra">{t("departments")}{options("department",data?.departments)}</label>
      <label className="db-extra">{t("agentFilter")}{options("agent",data?.agents)}</label>
      {custom&&(["from","to"] as const).map(k=><label className="db-date-field" key={k}>{t(k)}
        <input type="date" value={scope[k]} aria-label={t(k)} onChange={e=>setScope({...scope,[k]:e.target.value})}/></label>)}
      {valid?<div className="db-sub"><span className="db-period"><strong>{dateRange(scope.from,scope.to)} UTC</strong>
        <span>{t("previous")} · {dateRange(shift(scope.from,-days),shift(scope.from,-1))}</span></span>
        {data&&<span className="db-updated">{t("updated")} {new Date(data.asOf).toLocaleTimeString(locale,{hour:"numeric",minute:"2-digit"})}</span>}</div>:<p role="alert">{t("rangeError")}</p>}
    </div>
    </>}
    {!tv&&!editing&&!building&&ops&&<DashboardOperations key={selected} settings={settings} ops={ops}
      shared={shared} board={{name:title,tiles:viewTiles}} current={data?current:null}
      onUnauthorized={onUnauthorized} refresh={operations.refresh} enter={enterTv}/>}
    {!tv&&!editing&&!building&&!ops&&<div className="db-controls">
      {operations.error&&<p role="status">{t("unavailable")}</p>}
      <button className="secondary-button small-button" disabled={!data} onClick={enterTv}>{t("tv")}</button>
    </div>}
    {tv&&data&&goals.length>0&&<GoalStrip goals={goals} current={current} format={v=>formatNumber(v,{maximumFractionDigits:2})}/>}
    {canBuild&&!sharedView&&building&&valid&&data&&<ChartBuilder key={JSON.stringify([key,selected])} settings={settings}
      scope={scope} onUnauthorized={onUnauthorized} editing={!!editing} onClose={()=>setBuilding(false)}
      limit={tiles.length>=24||tiles.filter(x=>x.kind==="customChart").length>=6}
      onAdd={(chart,create)=>{
        if(!editing){
          setFresh(create);
          setName(create?"":board?.name??t(selected));
        }
        setEditing([{kind:"customChart",width:12,chart},...create?[]:viewTiles]);
        setLayoutError("");setLibrary(false);setBuilding(false);
      }}/>}
    {editing&&<fieldset className="report-card db-editor" disabled={busy}>
      <div className="db-controls">
        <button className="secondary-button small-button" aria-expanded={library} onClick={()=>setLibrary(!library)}>＋ {t("library")}</button>
        {personal?<><input aria-label={t("name")} maxLength={64} value={name} onChange={e=>setName(e.target.value)}/>
          <button className="small-button" onClick={()=>void save(false)}>{t("save")}</button>
          {board&&<><button className="secondary-button small-button" onClick={()=>void save(true)}>{t("saveCopy")}</button>
            <button className="secondary-button small-button" onClick={()=>{
              if(!deleting){setDeleting(true);return}
              void persist({...prefs,selected:"@supervisor",boards:prefs.boards.filter(b=>b.name!==selected)});
            }}>{t(deleting?"confirm":"delete")}</button></>}
        </>:<span>{t("personalOnly")}</span>}
        <button className="secondary-button small-button" onClick={()=>{setEditing(null);setFresh(false);setBuilding(false);setDeleting(false);setLayoutError("")}}>{t("cancel")}</button>
      </div>
      {library&&<div className="db-library">{kinds.filter(k=>k!=="customChart"&&allowed(settings,k)).map(k=>
        <button key={k} className="secondary-button small-button" disabled={tiles.length>=24||(k!=="trend"&&tiles.some(x=>x.kind===k))}
          onClick={()=>setEditing([...tiles,tile(k)])}>＋ {t(k)}</button>)}</div>}
    </fieldset>}
    {layoutError&&<p role="alert">{t(layoutError)}</p>}
    {valid && !data && (result?.key === key
      ? <p role="status">{t("unavailable")}</p>
      : <PageLoader label={t("loading")} />)}
    {valid&&data&&current.calls===0&&<p role="status">{t("noData")}</p>}
    <div className="db-grid" inert={tv}>
      {panels}
    </div>
  </section>;
}

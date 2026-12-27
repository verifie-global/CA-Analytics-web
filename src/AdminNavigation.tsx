import { useEffect, useRef, useState, type ReactNode } from "react";
import type { FinanceQuery } from "./Finance";
import { defaultFinance } from "./Finance";
import type { LedgerQuery } from "./UsageLedger";

export type Translate = (en:string,hy:string,ru:string)=>string;
export type Customer = {id:number;name:string;isActive:boolean};
export type Route = {
  view:string; id?:number; period?:number; mode?:string; plan?:string;
  currency?:string; kind?:string; ledger?:LedgerQuery;
};
export const companyViews = ["subscription","usage","billing","members"];
const catalogViews = ["catalog","services","compare","requests","companies","archive"];
type Permissions = {role:string;companies:Customer[];operators?:unknown[]};

export function navigation(d:Permissions){
  const owner=d.role==="Owner";
  return [
    ["companies",...(owner?["subscriptions",...companyViews]:[])],
    ...(owner?[["catalog"],["monitoring","ledger"],["finance","costs"]]:[]),
    [...(owner&&d.operators?["operators"]:[]),...(owner?["partners"]:[]),"audit"]
  ];
}

export function parseRoute(search:string,d:Permissions):Route{
  const p=new URLSearchParams(search);
  const view=p.get("view")||"companies";
  const id=Number(p.get("company"));
  const month=Number(p.get("month"));
  const period=Number.isInteger(month)&&month>=200001&&month<=220012&&month%100>=1&&month%100<=12?month:undefined;
  const valid=id>1&&d.companies.some(c=>c.id===id);
  if(!navigation(d).flat().includes(view))return {view:"companies"};
  if(companyViews.includes(view)&&!valid)return {view:"companies"};
  if(view==="catalog"){
    const mode=p.get("page")||"catalog";
    return {view,mode:catalogViews.includes(mode)?mode:"catalog",plan:p.get("assign")||undefined};
  }
  if(view==="finance"||view==="costs"){
    const currency=p.get("currency")||"AMD";
    return {view,id:view==="costs"&&valid?id:1,period,currency:/^[A-Z]{3}$/.test(currency)?currency:"AMD",
      kind:view==="costs"&&valid&&p.get("kind")==="actual"?"actual":"rates"};
  }
  if(view==="ledger"&&valid){
    const status=p.get("status")||undefined;
    return {view,id,period,ledger:{id,period,status:status&&["review","rated","excluded","trial","unpriced"].includes(status)?status:undefined}};
  }
  return {view,...(companyViews.includes(view)?{id,period}:{})};
}
export function financeQuery(route:Route):FinanceQuery {
  const base=defaultFinance();
  const period=route.period||base.period;
  return {period:route.view==="finance"||route.kind==="actual"?Math.min(base.period,period):period,
    companyId:route.id||1,currency:route.currency||base.currency,kind:route.kind||"rates"};
}
function address(r:Route){
  const p=new URLSearchParams({view:r.view});
  if(r.id&&r.id>1)p.set("company",String(r.id));
  if(r.period)p.set("month",String(r.period));
  if(r.mode&&r.mode!=="catalog")p.set("page",r.mode);
  if(r.plan)p.set("assign",r.plan);
  if(r.currency)p.set("currency",r.currency);
  if(r.kind==="actual")p.set("kind","actual");
  if(r.ledger?.status)p.set("status",r.ledger.status);
  return window.location.pathname+"?"+p;
}

// Browser entries contain only identifiers and position. Never persist the MFA proof or form values.
export function useAdminHistory(d:Permissions|undefined,expires:string|undefined,t:Translate){
  const [route,set]=useState<Route>({view:"companies"});
  const [warning,warn]=useState(false);
  const dirty=useRef(false);
  const active=useRef("");
  const restore=useRef<number|undefined>(undefined);
  const remember=useRef(new Map<string,Route>());
  const ready=!!d&&!!expires;
  function allow(){
    if(dirty.current&&!window.confirm(t("Discard unsaved changes?","Հրաժարվե՞լ չպահպանված փոփոխություններից։","Отменить несохранённые изменения?")))return false;
    dirty.current=false;
    return true;
  }
  function go(next:Route,replace=false){
    if(!d||!allow())return;
    const url=address(next);
    const safe=parseRoute(url.slice(url.indexOf("?")),d);
    if(safe.view!==next.view)return;
    const current=location.pathname+location.search;
    if(!replace&&current!==url){
      remember.current.set(current,route);
      history.replaceState({...history.state,adminY:window.scrollY},"",current);
      history.pushState({},"",url);
    }else history.replaceState(history.state,"",url);
    active.current=url;
    restore.current=replace?undefined:0;
    set(next);
  }
  useEffect(()=>{
    if(!ready||!d||!expires){
      set({view:"companies"});dirty.current=false;warn(false);remember.current.clear();return;
    }
    const timer=setTimeout(()=>warn(true),Math.max(0,Date.parse(expires)-Date.now()-120000));
    const entry=location.pathname;
    active.current=entry+location.search;
    set(parseRoute(location.search,d));
    const pop=(event:PopStateEvent)=>{
      if(!allow()){
        event.stopImmediatePropagation();
        history.pushState({},"",active.current);
        return;
      }
      if(location.pathname!==entry)return;
      active.current=entry+location.search;
      const next=parseRoute(location.search,d);
      const cached=remember.current.get(active.current);
      restore.current=Number(event.state?.adminY)||0;
      set(cached&&cached.view===next.view&&cached.id===next.id?cached:next);
    };
    const guard=(e:BeforeUnloadEvent)=>{if(dirty.current){e.preventDefault();e.returnValue=true;}};
    const leave=(e:MouseEvent)=>{
      if(!dirty.current||!(e.target instanceof Element))return;
      const el=e.target.closest("button,a");
      if(el&&!el.closest(".pa-workspace")&&!el.closest("dialog")&&!allow()){
        e.preventDefault();e.stopImmediatePropagation();
      }
    };
    window.addEventListener("popstate",pop,true);
    window.addEventListener("beforeunload",guard);
    document.addEventListener("click",leave,true);
    return ()=>{clearTimeout(timer);window.removeEventListener("popstate",pop,true);
      window.removeEventListener("beforeunload",guard);document.removeEventListener("click",leave,true);};
  },[ready,expires]);
  return {route,go,warning,dirty,allow,restore};
}

const icons=[
  "M3 21h18M5 21V5l10-2v18M15 9h5v12M9 8h2m-2 4h2m-2 4h2",
  "M3 4h9l9 9-8 8-10-10z M8 8h.01",
  "M3 12h4l3-8 4 16 3-8h4",
  "M4 20V10m6 10V4m6 16v-7m5 7H2",
  "M12 3l8 3v6c0 5-5 8-8 9-3-1-8-4-8-9V6z M8 12l3 3 5-6"
];
export function AdminNav({d,route,go,t,labels,busy,period,children}:{
  d:Permissions;route:Route;go:(r:Route)=>void;t:Translate;labels:Record<string,string>;busy:boolean;period?:number;children?:ReactNode
}){
  const groups=navigation(d);
  const group=groups.find(g=>g.includes(route.view))||groups[0];
  const titles:Record<string,string>={companies:labels.companies,catalog:t("Pricing","Գնագոյացում","Цены"),
    monitoring:t("Usage","Օգտագործում","Использование"),finance:t("Finance","Ֆինանսներ","Финансы"),
    operators:t("Access & audit","Մուտք և աուդիտ","Доступ и аудит"),partners:labels.partners,audit:labels.audit};
  const title=t("Administration sections","Կառավարման բաժիններ","Разделы администрирования");
  const company=companyViews.includes(route.view)?d.companies.find(c=>c.id===route.id):undefined;
  const tabs=company?companyViews:group[0]==="companies"?group.slice(0,2):group;
  function link(view:string){
    if(companyViews.includes(view))go({view,id:company?.id,period});
    else if(view==="costs"||view==="finance")go({view,period:route.period,currency:route.currency});
    else go({view});
  }
  return <>
    <nav aria-label={title} className="aw-nav">
      {groups.map((g,i)=><button type="button" key={g[0]} disabled={busy} aria-current={group===g?"page":undefined}
        onClick={()=>link(g[0])}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={icons[g[0]==="audit"?4:i]}/></svg>{titles[g[0]]}</button>)}
    </nav>
    <select className="aw-picker" disabled={busy} aria-label={title} value={group[0]} onChange={e=>link(e.target.value)}>
      {groups.map(g=><option key={g[0]} value={g[0]}>{titles[g[0]]}</option>)}
    </select>
    {company&&<div className="aw-context">
      <div className="aw-crumb"><button disabled={busy} onClick={()=>link("companies")}>{labels.companies}</button>
        <span>/</span><b>{company.name} · #{company.id}</b><span>/</span>{labels[route.view]}
        <span className={"pa-badge "+(company.isActive?"active":"suspended")}>{company.isActive?labels.active:labels.suspended}</span>
      </div>
      <select aria-label={t("Switch company","Փոխել ընկերությունը","Сменить компанию")} value={company.id} disabled={busy}
        onChange={e=>go({view:route.view,id:Number(e.target.value),period})}>
        {d.companies.filter(c=>c.id>1).map(c=><option key={c.id} value={c.id}>{c.name} · #{c.id}</option>)}
      </select>
    </div>}
    {(tabs.length>1||children)&&<div className="aw-controls">
      {tabs.length>1&&<div className="aw-local">
        {tabs.map(k=><button key={k} type="button" aria-pressed={route.view===k} disabled={busy} onClick={()=>link(k)}>
          {k==="companies"?t("Directory","Ցանկ","Список"):labels[k]}</button>)}
      </div>}
      {children}
    </div>}
  </>;
}

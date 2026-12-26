import { useEffect, useRef, useState } from "react";
import type { Customer, Translate } from "./AdminNavigation";

type Event = {id:number;actorId?:number;targetId:number;action:string;detail:string;occurredAt:string};
type Page = {items:Event[];more:boolean};
type Props = {
  first:Page;older:(before:number,signal:AbortSignal)=>Promise<Page>;companies:Customer[];
  actors:{id:number;fullName?:string;email:string}[];labels:Record<string,string>;t:Translate;locale:string;
};
const empty={company:"",actor:"",action:"",from:"",to:""};
function localDay(date:Date){
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
}
export function AuditTrail({first,older,companies,actors,labels,t,locale}:Props){
  const [data,set]=useState(first);
  const [q,filter]=useState(empty);
  const [searching,wait]=useState(false);
  const [failed,fail]=useState(false);
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  const company=(id:number)=>(companies.find(c=>c.id===id)?.name||t("Company","Ընկերություն","Компания"))+" · #"+id;
  function actor(id?:number){
    if(!id)return "SatisfAI";
    const person=actors.find(a=>a.id===id);
    return (person?.fullName||person?.email||t("User","Օգտատեր","Пользователь"))+" · #"+id;
  }
  const contains=(label:string,value:string)=>label.toLocaleLowerCase().includes(value.trim().toLocaleLowerCase());
  function matches(a:Event){
    const day=localDay(new Date(a.occurredAt));
    return (!q.company||String(a.targetId)===q.company)&&contains(actor(a.actorId),q.actor)
      &&contains((labels[a.action]||"")+" "+a.action,q.action)&&(!q.from||day>=q.from)&&(!q.to||day<=q.to);
  }
  const visible=data.items.filter(matches);
  const invalid=!!q.from&&!!q.to&&q.from>q.to;
  // The existing API exposes a descending cursor. Search beyond the visible batch, with cancellation.
  async function more(){
    const request=new AbortController();controller.current=request;
    wait(true);fail(false);
    let next=data,found=0;
    try{
      while(next.more&&found<25){
        const last=next.items.at(-1);
        if(!last)break;
        const page=await older(last.id,request.signal);
        if(request.signal.aborted)return;
        const items=page.items.filter(a=>a.id<last.id);
        next={items:next.items.concat(items),more:page.more&&items.length>0};
        found+=items.filter(matches).length;
        set(next);
        if(!Object.values(q).some(Boolean))break;
      }
    }catch{if(!request.signal.aborted)fail(true);}
    finally{if(!request.signal.aborted)wait(false);}
  }
  function change(values:Partial<typeof q>){
    controller.current?.abort();wait(false);fail(false);filter({...q,...values});
  }
  const all=t("All companies","Բոլոր ընկերությունները","Все компании");
  return <section className="aw-audit">
    <div className="pa-row"><h2>{labels.audit}</h2>
      <button onClick={()=>change(empty)}>{t("Reset filters","Մաքրել զտիչները","Очистить фильтры")}</button></div>
    <div className="aw-audit-filters">
      <label>{t("Company","Ընկերություն","Компания")}<select value={q.company} onChange={e=>change({company:e.target.value})}>
        <option value="">{all}</option>{companies.map(c=><option key={c.id} value={c.id}>{company(c.id)}</option>)}
      </select></label>
      <label>{t("User or ID","Օգտատեր կամ ID","Пользователь или ID")}<input type="search" value={q.actor} onChange={e=>change({actor:e.target.value})}/></label>
      <label>{t("Action","Գործողություն","Действие")}<input type="search" value={q.action} onChange={e=>change({action:e.target.value})}/></label>
      <label>{t("From","Սկիզբ","С")}<input type="date" value={q.from} onChange={e=>change({from:e.target.value})}/></label>
      <label>{t("To","Վերջ","По")}<input type="date" min={q.from} value={q.to} onChange={e=>change({to:e.target.value})}/></label>
    </div>
    {invalid&&<p role="alert">{t("End date must follow the start date.","Վերջը չի կարող սկզբից շուտ լինել։","Конец периода не может быть раньше начала.")}</p>}
    <div className="pa-row">
      <small role="status">{t("Matches","Համընկնումներ","Совпадения")} · {visible.length} / {data.items.length} {t("events loaded","բեռնված գործողություն","загруженных событий")}</small>
      {data.more&&<button disabled={invalid} onClick={()=>searching?change({}):void more()}>
        {searching?t("Stop search","Դադարեցնել որոնումը","Остановить поиск"):Object.values(q).some(Boolean)?
          t("Search older events","Որոնել ավելի հին գրառումներում","Искать в старых записях"):t("Load more","Տեսնել ավելին","Загрузить ещё")}
      </button>}
    </div>
    {failed&&<p role="alert">{t("Could not load older events. Try again.","Չհաջողվեց բեռնել։ Փորձեք կրկին։","Не удалось загрузить записи. Повторите попытку.")}</p>}
    {visible.map(a=><div key={a.id} className="pa-row pa-entry"><div><b>{labels[a.action]||a.action}</b> · {company(a.targetId)}<small>{a.detail}</small></div>
      <div>{new Date(a.occurredAt).toLocaleString(locale)}<small>{actor(a.actorId)}</small></div></div>)}
  </section>;
}

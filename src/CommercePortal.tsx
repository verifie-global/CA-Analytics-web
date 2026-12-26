import {useState} from "react";
import type {AppSettings} from "./types";
import {RateSummary,type Prices,type Statement} from "./Commercial";
import {charge,Features,type Offer} from "./ServiceProducts";
import type {Plan,Props} from "./TariffManagement";
import "./commercePortal.css";

type T=(en:string,hy:string,ru:string)=>string;
type Row={id:string;kind:string;state:string;name:string;period:number;createdAt:string;planId:string;companyId:number;revision:number};
export type Extras={portal?:Row[];ucom?:{planId:string;revision:number;name:string;services:Offer[]}[]};
type Portal={currentPrices?:Prices;contract:number;tariff:number;period:number;scheduled?:number;terms:{plan:string;currency:string;number:string;start:string;end?:string;state:string};
  offers:{id:string;name:string;prices:Prices;revision:number}[];history:{changedAt:string;state:string;plan:string;version:number;end?:string}[];requests:Row[]};
const period=(p:number)=>String(p).slice(0,4)+"-"+String(p).slice(4);
const number=(v:number)=>v.toLocaleString(undefined,{maximumFractionDigits:2});
const empty="00000000-0000-0000-0000-000000000000";
const words=(t:T):Record<string,string>=>({
  switch:t("Change tariff","Փոխել սակագինը","Сменить тариф"),renew:t("Extend by one year","Երկարացնել մեկ տարով","Продлить на год"),
  cancel:t("End at month close","Ավարտել ամսվա վերջում","Завершить в конце месяца"),
  withdraw:t("Withdraw","Հետ կանչել","Отозвать"),approve:t("Approve","Հաստատել","Одобрить"),
  reject:t("Reject","Մերժել","Отклонить"),hide:t("Stop sharing","Դադարեցնել ցուցադրումը","Скрыть"),
  share:t("Share offer","Ցուցադրել առաջարկը","Предложить тариф"),
  confirm:t("Confirm","Հաստատել","Подтвердить"),back:t("Back","Հետ","Назад"),
  pending:t("Pending approval","Սպասում է հաստատման","Ожидает одобрения"),approved:t("Approved","Հաստատված","Одобрено"),
  rejected:t("Rejected","Մերժված","Отклонено"),withdrawn:t("Withdrawn","Հետ կանչված","Отозвано"),
  error:t("Unable to complete the request. Refresh and check the current terms.","Չհաջողվեց կատարել հարցումը։ Թարմացրեք պայմանները։","Не удалось выполнить запрос. Обновите условия.")
});
function download(name:string,value:unknown){
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:"application/json"}));
  a.download=name+".json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
export function OwnerOffers({data,t,busy,save,plans}:Props&{plans:Plan[]}){
  const [company,pick]=useState("");
  const [plan,select]=useState("");
  const [next,ask]=useState<{action:string;id:string;companyId:number;revision?:number;title:string}>();
  const l=words(t);
  const c=data.companies.find(c=>c.id===Number(company));
  const visible=data.portal||[];
  const eligible=plans.filter(p=>c && !p.archived && !p.prices.quoteOnly && c.currency===p.currency &&
    (!p.prices.analyticsOnly||c.analyticsOnly)&&!visible.some(x=>x.companyId===c.id&&x.planId===p.planId&&x.state==="visible"));
  const selected=eligible.find(x=>x.planId===plan);
  return <section className="tc-card cp">
    <h3>{t("Plan requests & private offers","Հարցումներ և անհատական առաջարկներ","Заявки и персональные предложения")}</h3>
    <small>{t("Sharing allows comparison only. A plan change needs owner approval and starts next month.","Առաջարկը միայն համեմատելու համար է։ Փոփոխությունը կգործի հաջորդ ամսից՝ հաստատումից հետո։","Предложение доступно для сравнения. Смена тарифа после одобрения со следующего месяца.")}</small>
    <div className="pa-actions">
    <select aria-label={t("Company","Ընկերություն","Компания")} value={company} onChange={e=>{pick(e.target.value);select("");ask(undefined)}}>
      <option value="">{t("Select company","Ընտրել ընկերությունը","Компания")}</option>{data.companies.filter(c=>c.eligible).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
    <select aria-label={l.switch} value={plan} disabled={!c} onChange={e=>{select(e.target.value);ask(undefined)}}>
      <option value="">{t("Select tariff","Ընտրել սակագինը","Тариф")}</option>{eligible.map(p=><option value={p.planId} key={p.planId}>{p.name} · v{p.revision}</option>)}</select>
    <button disabled={!selected||busy} onClick={()=>selected&&c&&ask({action:"share",companyId:c.id,id:selected.planId,revision:selected.revision,title:c.name+" · "+selected.name})}>{l.share}</button></div>
    {visible.map(r=>{
      const title=[data.companies.find(x=>x.id===r.companyId)?.name,l[r.kind],r.name,r.revision?"v"+r.revision:"",r.period?period(r.period):""].filter(Boolean).join(" · ");
      return <div className="pa-row" key={r.id}><b>{title}</b><div className="pa-actions">{(r.state==="visible"?["hide"]:["approve","reject"]).map(action=>
        <button disabled={busy} key={action} onClick={()=>ask({action,id:r.id,companyId:r.companyId,title})}>{l[action]}</button>)}</div></div>;
    })}
    {next&&<div className="pa-hint" role="group">{l[next.action]} · {next.title}
      <div className="pa-actions"><button disabled={busy} onClick={()=>ask(undefined)}>{l.back}</button>
      <button className="pa-primary" disabled={busy} onClick={()=>{save("/portal",{action:next.action,companyId:next.companyId,id:next.id,revision:next.revision});ask(undefined)}}>{l.confirm}</button></div></div>}
  </section>;
}
export function PackageReview({data,t,busy,save}:Props){
  if(data.ucom?.length!==6)return null;
  return <details className="tc-card cp"><summary>{t("Review six Ucom bundles","Ստուգել Ucom-ի 6 փաթեթները","Проверить 6 пакетов Ucom")}</summary>
    <p>{t("Preserves base rates. Creates unassigned versions only. Trials require approval and expire without a charge.","Հիմնական գները մնում են անփոփոխ։ Նոր տարբերակները չեն նշանակվի։ Փորձաշրջանն ավարտվում է առանց վճարի։","Базовые цены сохраняются. Новые версии без назначения. Пробный период по заявке, без автосписания.")}</p>
    {data.ucom.map(p=><details key={p.planId}><summary>{p.name} · v{p.revision+1}</summary><Features offers={p.services} t={t} currency="AMD"/></details>)}
    <button disabled={busy} className="pa-primary" onClick={()=>save("/ucom",data.ucom?.map(({planId,revision})=>({planId,revision})))}>
      {t("Save 6 unassigned versions","Պահպանել 6 տարբերակ առանց նշանակման","Сохранить 6 версий без назначения")}</button></details>;
}

export function CustomerPortal({settings,t,s}:{settings:AppSettings;t:T;s?:Statement}){
  const l=words(t);
  const [data,set]=useState<Portal>();
  const [error,fail]=useState(false),[busy,wait]=useState(false),[none,absent]=useState(false);
  const [minutes,change]=useState(Math.ceil((s?.rated?.audioMs||0)/60000));
  const [intent,ask]=useState<{action:string;id:string;title:string}>();
  const url=settings.baseUrl.replace(/\/+$/,"")+"/api/companies/"+settings.companyId+"/billing/portal";
  async function load(submit=false){
    if(busy)return;
    wait(true);fail(false);
    const headers={Authorization:"Bearer "+settings.accessToken,"Content-Type":"application/json"};
    try{
      if(submit&&intent&&data){
        const response=await fetch(url,{headers,method:"POST",redirect:"error",body:JSON.stringify({
          action:intent.action,id:intent.id,period:data.period,tariff:data.tariff,contract:data.contract})});
        if(!response.ok)throw Error();
      }
      ask(undefined);
      const r=await fetch(url,{headers,cache:"no-store",redirect:"error"});
      if(!r.ok)throw Error();
      absent(r.status===204);set(r.status===204?undefined:await r.json());
    }catch{fail(true);set(undefined);ask(undefined)}finally{wait(false)}
  }
  const pending=data?.requests.find(r=>r.state==="pending");
  const available=data?.terms.state==="active"&&!pending&&!data.scheduled;
  const [voiceCount,setCount]=useState(s?.rated?.sessions||0);
  const [voiceMin,setMin]=useState(Math.ceil((s?.rated?.processingMs||0)/60000));
  const estimate=(p:Prices)=>{
    const voice=p.voiceUnit==="minute"?voiceMin:voiceCount;
    const base=charge(minutes,p.analyticsIncluded,p.analyticsRate,p.analyticsTiers);
    if(p.analyticsOnly)return base+p.activeMonthFee;
    return (base+charge(voice,p.voiceIncluded,p.voiceRate,p.voiceTiers)+(minutes||voice?p.activeMonthFee:0))*(1-p.discount/100);
  };
  const money=(p:Prices)=>number(estimate(p))+" "+data?.terms.currency+" · "+(p.includedVat?t("incl. VAT","ներառյալ ԱԱՀ","с НДС"):t("before tax","առանց հարկի","без налога"));
  return <details className="pa-card cp" onToggle={e=>{if(e.currentTarget.open&&!data&&!busy)void load()}}>
    <summary>{t("Manage subscription & compare tariffs","Կառավարել բաժանորդագրությունը և համեմատել սակագները","Подписка и сравнение тарифов")}</summary>
    {error&&<div role="alert">{l.error}<button onClick={()=>void load()}>{t("Retry","Կրկնել","Повторить")}</button></div>}
    {busy&&<p role="status">{t("Loading…","Բեռնվում է…","Загрузка…")}</p>}
    {none&&<p>{t("No contract yet.","Պայմանագիր դեռ չկա։","Нет договора.")}</p>}
    {data&&<>
      <div className="pa-row"><strong>{data.terms.number} · {data.terms.start} — {data.terms.end||"…"}</strong>
      <button onClick={()=>download("contract-v"+data.contract,data.terms)}>{t("Download contract terms","Ներբեռնել պայմանները","Скачать условия договора")}</button></div>
      <small>{t("Changes require approval. Next billing period","Փոփոխությունները ենթակա են հաստատման։ Հաջորդ ժամանակաշրջան","Изменения по согласованию. Следующий период")} · {period(data.period)}</small>
      {data.scheduled&&<p className="pa-hint">{t("Tariff scheduled","Պլանավորված սակագին","Тариф запланирован")} · {period(data.scheduled)}</p>}
      {data.offers.length>0&&<>
        <label>{t("Estimated audio minutes","Սպասվող րոպեներ","Ожидаемые минуты")}<input type="number" min="0" max="1000000000" value={minutes} onChange={e=>change(Math.max(0,Number(e.target.value)))}/></label>
        {data.offers.some(o=>!o.prices.analyticsOnly)&&<div className="sub-grid">
          <label>{t("Voice minutes","Ձայնային րոպեներ","Голосовые минуты")}<input type="number" min="0" value={voiceMin} onChange={e=>setMin(Math.max(0,Number(e.target.value)))}/></label>
          <label>{t("Billable sessions or outcomes","Վճարովի սեսիաներ կամ արդյունքներ","Платные сессии или результаты")}<input type="number" min="0" value={voiceCount} onChange={e=>setCount(Math.max(0,Number(e.target.value)))}/></label>
        </div>}
        {data.currentPrices&&<p>{t("Current base estimate","Ընթացիկ գնահատում","Расчёт сейчас")} · {money(data.currentPrices)}</p>}
        <div className="cp-compare">{data.offers.map(o=><article key={o.id}><strong>{o.name} · v{o.revision}</strong>
          <RateSummary p={o.prices} t={t} currency={data.terms.currency}/>
          <Features offers={o.prices.bundle} currency={data.terms.currency} t={t}/>
          {<p>{t("Base estimate before add-ons","Գին առանց հավելումների","Сумма без дополнений")} · <b>{money(o.prices)}</b></p>}
          <button disabled={busy||!available} onClick={()=>ask({action:"switch",id:o.id,title:o.name+" · v"+o.revision+" · "+money(o.prices)})}>{l.switch}</button></article>)}</div></>}
      <div className="pa-actions">{pending?<><span>{l.pending} · {l[pending.kind]} · {pending.name}</span><button onClick={()=>ask({action:"withdraw",id:pending.id,title:pending.name})}>{l.withdraw}</button></>:
        available&&(data.terms.end?["renew","cancel"]:["cancel"]).map(action=><button key={action} disabled={busy} onClick={()=>ask({action,id:empty,title:data.terms.number})}>{l[action]}</button>)}</div>
      {intent&&<div className="pa-hint">{l[intent.action]} · {intent.title}
        {intent.action==="switch"&&<p>{t("Current options end at the switch. Request optional services again on the new tariff.","Ընտրովի ծառայությունները պետք է նորից միացնել։","После смены тарифа дополнительные услуги нужно подключить заново.")}</p>}
        <div className="pa-actions"><button onClick={()=>ask(undefined)}>{l.back}</button><button className="pa-primary" disabled={busy} onClick={()=>void load(true)}>{l.confirm}</button></div></div>}
      <details><summary>{t("Subscription history","Բաժանորդագրության պատմություն","История подписки")}</summary>
        {data.requests.map(r=><p key={r.id}>{period(r.period)} · {l[r.kind]} · {r.name} · {l[r.state]}</p>)}
        {data.history.map(c=><p key={c.version}>v{c.version} · {new Date(c.changedAt).toLocaleDateString()} · {c.plan} · {c.state} {c.end}</p>)}</details>
    </>}
  </details>;
}

type Check={currency:string;matches:boolean;month:number;issued:boolean;services:{code:string;name:string;used:number;unit:string;cost?:number;revision:number}[];
  simulation?:{reference:string;accounting:string;fiscal:string;total:number;bank?:{result:string;returned:number;remaining:number;decline:string;retry:string};armSoftDraft:unknown;eInvoiceDraft:unknown}};
export function Settlement({id,initial,settings,proof,t}:{id:number;initial:number;settings:AppSettings;proof:string;t:T}){
  const [month,select]=useState(initial),[result,set]=useState<Check>(),[busy,wait]=useState(false),[error,fail]=useState(false);
  const [operation,choose]=useState("refund"),[amount,change]=useState("");
  const url=settings.baseUrl.replace(/\/+$/,"")+"/api/platform/companies/"+id+"/collections/check";
  async function send(cost?:{code:string;revision:number;cost:number}){
    wait(true);fail(false);
    const post=(body:unknown)=>fetch(url,{method:"POST",cache:"no-store",redirect:"error",
      headers:{Authorization:"Bearer "+settings.accessToken,"Content-Type":"application/json","X-Platform-Proof":proof},body:JSON.stringify(body)});
    try{
      if(cost&&!(await post({action:"cost",period:month,...cost})).ok)throw Error();
      const r=await post({action:"preview",period:month,operation,amount:operation==="refund"?Number(amount):0});
      if(!r.ok)throw Error();
      set(await r.json());
    }catch{fail(true);set(undefined)}finally{wait(false)}
  }
  const sim=result?.simulation;
  return <details className="cp pa-card">
    <summary>{t("Reconciliation & add-on costs","Համադրում և հավելումների ծախսեր","Сверка и затраты на дополнения")}</summary>
    <p className="pa-hint">{t("Simulation only. No money moves and no documents are sent.","Միայն փորձարկում։ Վճարումներ և ուղարկումներ չեն կատարվում։","Только моделирование. Платежи и отправка документов отключены.")}</p>
    <div className="pa-actions">
      <input type="month" disabled={busy} aria-label={t("Billing month","Ամիս","Месяц")} value={period(month)} onChange={e=>{select(Number(e.target.value.replace("-","")));set(undefined)}}/>
      <select disabled={busy} aria-label="EPG" value={operation} onChange={e=>{choose(e.target.value);set(undefined)}}>
        <option value="refund">{t("Refund","Վերադարձ","Возврат")}</option><option value="reverse">{t("Full reversal","Չեղարկում","Полная отмена")}</option></select>
      {operation==="refund"&&<input type="number" disabled={busy} min=".01" step=".01" placeholder={t("Full amount if blank","Լրիվ գումար","По умолчанию вся сумма")} value={amount} onChange={e=>{change(e.target.value);set(undefined)}}/>}
      <button disabled={busy||!month} onClick={()=>void send()}>{t("Run simulation","Ստուգել","Проверить")}</button></div>
    {error&&<p role="alert">{words(t).error}</p>}
    {result&&<>
      {sim?<><div className="pa-row"><b>{sim.reference} · {number(sim.total)} {result.currency}</b>
        <span className="pa-badge">{result.matches?t("Invoice matches","Համընկնում է","Совпадает"):t("Review required","Պահանջվում է ստուգում","Требует проверки")}</span></div>
        {sim.bank&&<p>EPG · {sim.bank.decline} → {sim.bank.retry} → {sim.bank.result} · {number(sim.bank.returned)} AMD</p>}
        <div className="pa-actions"><button onClick={()=>download("SIMULATION-ArmSoft-"+month,sim.armSoftDraft)}>ArmSoft · {sim.accounting} ↓</button>
        <button onClick={()=>download("SIMULATION-eInvoice-"+month,sim.eInvoiceDraft)}>e-Invoice · {sim.fiscal} ↓</button></div></>:
        <small>{t("No billable snapshot for this month.","Այս ամսվա համար հաշիվ չկա։","За месяц нет расчёта.")}</small>}
      {result.services.length>0&&<><h4>{t("Actual monthly cost by service","Փաստացի ամսական ծախս","Фактические расходы за месяц")}</h4>
      <small>{t("Enter incremental costs only. A company-wide actual cost takes precedence.","Մուտքագրեք միայն հավելյալ ծախսերը։ Ընդհանուր փաստացի ծախսն առաջնահերթ է։","Только дополнительные расходы. Общие фактические расходы имеют приоритет.")}</small></>}
      {result.services.map(o=><form className="pa-row" key={month+o.code+o.revision} onSubmit={e=>{
        e.preventDefault();const cost=Number(new FormData(e.currentTarget).get("cost"));
        if(window.confirm(o.name+" · "+number(cost)+" "+result.currency+"?"))void send({code:o.code,cost,revision:o.revision});
      }}><label>{o.name} · {number(o.used)} {o.unit}<input type="number" required step=".01" min="0" name="cost" defaultValue={o.cost??""} placeholder={result.currency}/></label>
        <small>{o.cost!=null&&o.used>0?number(o.cost/o.used)+" "+result.currency+" / "+o.unit:"—"}</small>
        <button disabled={busy}>{t("Save cost","Պահպանել ծախսը","Сохранить расход")}</button></form>)}
    </>}
  </details>;
}

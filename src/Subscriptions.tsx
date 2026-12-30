import { CustomerServices, Features, type Offer, type Bundle } from "./ServiceProducts";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { AppSettings, LocaleCode } from "./types";
import { CustomerAgreement, type CustomerReceipt } from "./CustomerAgreement";
import { AddOnEditor, AddOnSummary, keys, names, type AddOnFees, type AddOnAccess } from "./AddOns";
import "./subscriptions.css";

type Translate = (en:string, hy:string, ru:string) => string;
type Company = CustomerReceipt & { name:string; isActive:boolean };
type Quota = "uploads"|"audioMinutes"|"sessions"|"concurrent"|"deployments"|"sessionSeconds";
type Terms = Record<Quota,number|null> & {
  pbxTrial?:{days:number;audioMinutes:number};
  options?:{tariff:number;codes:string[]};addOns?:AddOnFees|null; plan:string; number:string; legalName:string; billingEmail:string; currency:string; timeZone:string; paymentDays:number;
  start:string; end:string|null; state:string; analytics:boolean; voice:boolean; api:boolean; widget:boolean; historyDays:number;
};
export type Summary = Pick<Terms,"analytics"|"voice"|"plan"|"end"> & {companyId:number; status:string; version:number; addOns?:AddOnAccess|null};
export type Contract = {bundle?:Bundle|null; currentAddOns?:AddOnAccess;
  bundleHistory?:{version:number;startPeriod:number;createdAt:string;actorId:number;currency:string;offers:Offer[]}[];
  companyId:number; status:string; version:number; terms?:Terms;
  usage:{ period:number; uploads:number; audioMs:number; sessions:number; concurrent:number; deployments:number };
  history:{version:number; actorId:number; changedAt:string; terms:Terms}[];
};

function labels(t:Translate):Record<string,string> {
  return {
    payment_due:t("Paused for overdue payment","Դադարեցված է ժամկետանց վճարման պատճառով","Приостановлено из-за задолженности"),
    legacy:t("Existing access","Գործող մուտք","Прежний доступ"), pending:t("Unassigned","Չնշանակված","Не назначена"),
    active:t("Active","Ակտիվ","Активна"), scheduled:t("Scheduled","Պլանավորված","Запланирована"),
    trial:t("Trial","Փորձնական","Пробная"), expired:t("Expired","Ժամկետանց","Истекла"),
    paused:t("Paused","Դադարեցված","Приостановлена"), cancelled:t("Cancelled","Չեղարկված","Отменена"),
    unlimited:t("Unlimited","Անսահմանափակ","Без ограничений"),
    uploads:t("Monthly submissions","Ամսական բեռնումներ","Загрузок в месяц"),
    audioMinutes:t("Monthly audio minutes","Աուդիոյի րոպեներ ամսական","Минут аудио в месяц"),
    sessions:t("Monthly live sessions","Ուղիղ սեսիաներ ամսական","Сессий в месяц"),
    concurrent:t("Concurrent live sessions","Միաժամանակյա սեսիաներ","Одновременные сессии"),
    deployments:t("Active deployments","Ակտիվ գործարկումներ","Активные развёртывания"),
    sessionSeconds:t("Session length in seconds","Սեսիայի տևողությունը՝ վայրկյան","Длительность сессии в секундах"),
    historyDays:t("Visible history in days","Պատմություն՝ օրերով","Видимая история в днях"),
    save:t("Save subscription","Պահպանել բաժանորդագրությունը","Сохранить подписку"),
    back:t("Back","Հետ","Назад"), end:t("End date","Ավարտ","Дата окончания"),
    suspended:t("Company suspended","Ընկերությունը կասեցված է","Компания приостановлена"),
    products:t("Products","Ապրանքներ","Продукты")
  };
}
function products(s?: Pick<Summary,"analytics"|"voice">) {
  return [(!s || s.analytics) && "Call Analytics", (!s || s.voice) && "Voice Agents"].filter(Boolean).join(" · ") || "—";
}

export const noAddOns:AddOnAccess={autoQa:false,knowledgeChecks:false,alerts:false,workflows:false,churn:false};

export function useProducts(settings:AppSettings, enabled:boolean) {
  const partner=!!settings.apiToken;
  const identity=JSON.stringify([settings.companyId,settings.baseUrl,settings.accessToken,partner]);
  const [entry,setEntry]=useState<{identity:string;value:Summary|null}>();
  useEffect(()=>{
    if(!enabled || !settings.accessToken || String(settings.companyId)==="1"){
      setEntry(undefined);
      return;
    }
    let last:AbortController|undefined;
    let closed=false;
    const refresh=async()=>{
      last?.abort();
      const request=last=new AbortController();
      const timer=window.setTimeout(()=>request.abort(),10000);
      let value:Summary|null=null;
      try{
        const url=settings.baseUrl.replace(/\/+$/,"")+"/api/companies/"+encodeURIComponent(settings.companyId)+"/products";
        const res=await fetch(url+(partner?"/reviews":""),{headers:{Authorization:"Bearer "+settings.accessToken},
          cache:"no-store",redirect:"error",signal:request.signal});
        if(res.ok){
          const body=await res.json();
          if(partner && typeof body?.autoQa==="boolean"){
            value={companyId:Number(settings.companyId),version:0,status:"legacy",analytics:true,voice:false,
              end:null,plan:"",addOns:{...noAddOns,autoQa:body.autoQa}};
          }else if(!partner && typeof body?.analytics==="boolean" && typeof body.voice==="boolean" &&
            typeof body.status==="string" && (body.addOns==null || keys.every(k=>typeof body.addOns[k]==="boolean"))){
            value=body;
          }
        }
      }catch{ /* Keep restricted controls off until a successful refresh. */ }
      finally{window.clearTimeout(timer);}
      if(!closed && last===request) setEntry(prev=>prev?.identity===identity && JSON.stringify(prev.value)===JSON.stringify(value)?
        prev:{identity,value});
    };
    const poll=()=>{if(!document.hidden)void refresh();};
    void refresh();
    const interval=window.setInterval(poll,60000);
    window.addEventListener("focus",refresh);
    return ()=>{closed=true;last?.abort();window.clearInterval(interval);window.removeEventListener("focus",refresh);};
  },[enabled,identity,partner]);
  return enabled && entry?.identity===identity ? entry.value : undefined;
}

export function ProductNotice({value,locale}:{value:Summary;locale:string}) {
  const t:Translate=(en,hy,ru)=>locale==="hy"?hy:locale==="ru"?ru:en;
  const l=labels(t);
  return <div className="pa sub-notice"><strong>{l.products} · {l[value.status]}</strong><span>{products(value)}</span>
    {value.addOns && value.analytics && <span>{keys.filter(k=>value.addOns?.[k]).map(k=>names(t)[k]).join(" · ")}</span>}
    {value.end && <span>{l.end} · {value.end}</span>}</div>;
}

export function Subscriptions({ companies, summaries, busy, open, t, filters, onFilter, locale="en" }: {
  locale?:LocaleCode;
  filters?:{query:string;status:string}; onFilter?:(v:{query:string;status:string})=>void;
  companies:Company[]; summaries:Summary[]; busy:boolean; open:(id:number)=>void; t:Translate;
}) {
  const [filter,setFilter]=useState(filters?.query||"");
  const [status,setStatus]=useState(filters?.status||"");
  const l=labels(t);
  const byId=new Map(summaries.map(s=>[s.companyId,s]));
  const rows=companies.filter(c=>c.id>1 && (c.name.toLowerCase().includes(filter.trim().toLowerCase()) || String(c.id)===filter.replace("#","")) &&
    (!status || (byId.get(c.id)?.status || "legacy")===status));
  const search=t("Company name or ID","Անվանում կամ ID","Компания или ID");
  return <div className="sub-list">
    <div className="pa-row"><input type="search" aria-label={search} placeholder={search} value={filter} onChange={e=>{setFilter(e.target.value);onFilter?.({query:e.target.value,status});}}/>
      <select aria-label={t("Status","Կարգավիճակ","Статус")} value={status} onChange={e=>{setStatus(e.target.value);onFilter?.({query:filter,status:e.target.value});}}>
      <option value="">{t("All subscriptions","Բոլոր բաժանորդագրությունները","Все подписки")}</option>
      {["legacy","pending","trial","active","scheduled","paused","cancelled","expired"].map(k=><option value={k} key={k}>{l[k]}</option>)}</select></div>
    {rows.map(c=>{
      const s=byId.get(c.id);
      return <div className="sub-line" key={c.id}>
        <div><b>{c.name}</b><small>#{c.id}{!c.isActive && " · "+l.suspended}</small>
          <CustomerAgreement compact company={c} locale={locale}/>
        </div>
        <div><b>{s && s.status!=="pending" ? s.plan : l[s?.status || "legacy"]}</b><small>{products(s)}</small></div>
        <div><span className={"pa-badge "+(s?.status || "legacy")}>{l[s?.status || "legacy"]}</span>{s?.end && <small>{l.end} · {s.end}</small>}</div>
        <button disabled={busy} onClick={()=>open(c.id)}>{t("Manage","Կառավարել","Управлять")}</button>
      </div>;
    })}
    {!rows.length && <p>{t("No matching customer companies.","Համապատասխան ընկերություններ չկան։","Компании не найдены.")}</p>}
  </div>;
}

const caps:Record<Quota,number>={ uploads:100000000, audioMinutes:1000000000, sessions:100000000, concurrent:100000, deployments:100000, sessionSeconds:1800 };
const quotas=Object.keys(caps) as Quota[];
export function ContractEditor({company,record,busy,t,close,onSave,error}:{
  company:Company;record:Contract;busy:boolean;t:Translate;close:()=>void;onSave:(data:{version:number;terms:Terms})=>void;error:string;
}) {
  const l=labels(t);
  const terms=record.terms;
  const initial=terms?.state==="pending" ? undefined : terms;
  const [state,setState]=useState(initial?.state || "active");
  const pbxTrial=!!terms?.pbxTrial && terms.state==="trial";
  const trialMinutes=t("Total trial minutes","Փորձաշրջանի ընդհանուր րոպեներ","Всего минут за пробный период");
  const [analytics,setAnalytics]=useState(initial?.analytics??true);
  const [currency,setCurrency]=useState(initial?.currency||"AMD");
  const [review,setReview]=useState<Terms>();
  const [voice,setVoice]=useState(initial?.voice??record.status==="legacy");
  const editor=useRef<HTMLDivElement>(null);
  const [changed,mark]=useState(false);
  const jump=(id:string)=>{
    const section=editor.current?.querySelector<HTMLElement>('[data-part="'+id+'"]');
    section?.focus({preventScroll:true});section?.scrollIntoView?.({block:"start"});
  };
  useEffect(()=>{if(review)jump("review");},[review]);
  const [old,setOld]=useState<number>();
  const u=record.usage;
  const usage:Partial<Record<Quota,number>>={uploads:u.uploads,audioMinutes:Math.ceil(u.audioMs/600)/100,sessions:u.sessions,concurrent:u.concurrent,deployments:u.deployments};
  const zone=terms?.timeZone || "Asia/Yerevan";
  const zones=Array.from(new Set(["UTC",zone,"Asia/Yerevan","Europe/Moscow","Asia/Tbilisi","Europe/London","America/New_York",
    ...(typeof Intl.supportedValuesOf==="function"?Intl.supportedValuesOf("timeZone"):[])]));
  const today=new Intl.DateTimeFormat("sv-SE",{timeZone:zone}).format(new Date());
  function prepare(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    const text=(key:string)=>String(data.get(key) || "").trim();
    const limits=Object.fromEntries(quotas.map(key=>[key,text(key)===""?null:Number(text(key))])) as Record<Quota,number|null>;
    const addOns=data.has("managed") ? Object.fromEntries(keys.map(k=>[k,
      data.has("analytics") && text("extra-"+k)!=="" ? Number(text("extra-"+k)) : null])) : undefined;
    setReview({...limits,addOns,plan:text("plan"),number:text("number"),legalName:text("legalName"),billingEmail:text("billingEmail"),
      currency:text("currency"),timeZone:initial?.timeZone || text("timeZone"),paymentDays:Number(text("paymentDays")),
      start:text("start"),end:text("end")||null,state,analytics:data.has("analytics"),voice:data.has("voice"),
      api:data.has("api"),widget:data.has("widget"),historyDays:Number(text("historyDays"))});
  }
  const summary=(p:Terms)=><div className="sub-summary">
    <b>{p.plan} · {p.number} · {l[p.state]}</b><span>{p.legalName} · {p.billingEmail}</span>
    <span>{p.start} → {p.end || "∞"} · {p.timeZone} · {p.currency} · Net {p.paymentDays}</span>
    <span>{products(p)} {p.voice && [p.api && "API",p.widget && "Widget"].filter(Boolean).join(" + ")}</span>
    {record.bundle&&review===p?<CustomerServices bundle={record.bundle} t={t} scope={{analytics:p.analytics,voice:p.voice}}/>:<><AddOnSummary fees={p.addOns} currency={p.currency} t={t}/>{p.addOns&&<div className="aw-disabled"><b>{t("Disabled","Անջատված","Отключены")}</b> · {keys.filter(k=>p.addOns?.[k]==null).map(k=>names(t)[k]).join(", ")||"—"}</div>}</>}
    {[...quotas,"historyDays" as const].map(k=><div key={k} className="pa-row"><span>{k==="audioMinutes" && p.state==="trial" && (p.pbxTrial || (p===review && pbxTrial)) ? trialMinutes : l[k]}</span><b>{p[k] ?? (k==="sessionSeconds"?1800:l.unlimited)}</b></div>)}
  </div>;
  return <div ref={editor} className="sub-editor aw-editor">
    <div className="pa-row"><div><h2>{company.name} · #{company.id}</h2><small>{l[record.status]} · v{record.version} {!company.isActive && " · "+l.suspended}</small></div>
    <button disabled={busy} onClick={close}>← {l.back}</button></div>
    {review && <div className="sub-review" data-part="review" tabIndex={-1}><h3>{t("Review changes","Ստուգեք փոփոխությունները","Проверьте изменения")}</h3>
      {summary(review)}
      <p className="pa-hint">{t("This replaces the current terms immediately. Outside the selected dates, new work is blocked. Existing sessions can finish. No invoices are issued.",
        "Նոր պայմաններն ուժի մեջ կմտնեն անմիջապես։ Նշված ժամկետից դուրս նոր աշխատանքը կարգելափակվի։ Ակտիվ սեսիաները կշարունակվեն։ Հաշիվներ չեն ուղարկվի։",
        "Условия заменят текущие сразу. Вне выбранного периода новые операции блокируются. Начатые сессии продолжатся. Счета не выставляются.")}</p>
      {error && <p role="alert">{error}</p>}
      <div className="pa-actions aw-save"><button disabled={busy} onClick={()=>setReview(undefined)}>{t("Edit","Խմբագրել","Изменить")}</button>
      <button disabled={busy} className="pa-primary" onClick={()=>onSave({version:record.version,terms:review})}>{l.save}</button></div>
    </div>}
    <div hidden={!!review}>
    <div className="aw-jump">
      {Object.entries({terms:t("Contract","Պայմանագիր","Договор"),account:t("Billing account","Վճարային հաշիվ","Платёжный профиль"),products:l.products,
        extras:t("Add-ons","Լրացումներ","Дополнения"),limits:t("Usage limits","Օգտագործման սահմանաչափեր","Лимиты"),log:t("History","Պատմություն","История")})
        .map(([id,label])=><button key={id} type="button" onClick={()=>jump(id)}>{label}</button>)}
    </div>
    {terms?.pbxTrial && terms.state==="pending" && <p className="pa-hint">{t(
      "Call Analytics trial after invitation acceptance","Հրավերն ընդունելուց հետո՝ զանգերի վերլուծության փորձաշրջան","Пробный период аналитики звонков после принятия приглашения"
    )} · {terms.pbxTrial.days} {t("days","օր","дн.")} · {terms.pbxTrial.audioMinutes} {t("minutes","րոպե","мин.")}</p>}
    <p className="sub-period">{t("Usage since assignment","Օգտագործում նշանակումից հետո","Использование с момента назначения")} · {String(u.period).slice(0,4)}-{String(u.period).slice(4)} · {zone}</p>
    <div className="sub-usage">{quotas.filter(k=>k!=="sessionSeconds").map(k=>{
      const value=usage[k] || 0, cap=terms?.[k];
      return <div key={k}><small>{k==="audioMinutes" && pbxTrial ? trialMinutes : l[k]}</small><strong>{value.toLocaleString()}</strong> / {cap?.toLocaleString() ?? "∞"}
        <progress max={100} value={cap==null?0:cap===0?100:Math.min(100,value*100/cap)}/></div>;
    })}</div>
    <form onChange={()=>mark(true)} onSubmit={prepare} onInvalidCapture={e=>{
      if(e.currentTarget.querySelector(":invalid:not(fieldset)")===e.target)(e.target as HTMLElement).scrollIntoView?.({block:"center"});
    }}>
      <fieldset tabIndex={-1} data-part="terms"><legend>{t("Contract and subscription","Պայմանագիր և բաժանորդագրություն","Договор и подписка")}</legend>
      <div className="sub-grid">
        <label>{t("Plan name","Փաթեթ","Тарифный план")}<input name="plan" required maxLength={80} defaultValue={initial?.plan} placeholder="Enterprise"/></label>
        <label>{t("Contract reference","Պայմանագրի համար","Номер договора")}<input name="number" required maxLength={100} defaultValue={initial?.number}/></label>
        <label>{t("Subscription status","Բաժանորդագրության վիճակ","Статус подписки")}<select name="state" value={state} onChange={e=>setState(e.target.value)}>
          {["active","trial","paused","cancelled"].map(k=><option value={k} key={k}>{l[k]}</option>)}</select></label>
        <label>{t("Start date","Սկիզբ","Дата начала")}<input required type="date" name="start" defaultValue={initial?.start || today}/></label>
        <label>{l.end}{state==="trial"?" *":""}<input type="date" name="end" required={state==="trial"} defaultValue={initial?.end || ""}/></label>
        <label>{t("Time zone","Ժամային գոտի","Часовой пояс")}<select disabled={!!initial} name="timeZone" defaultValue={zone}>{zones.map(z=><option key={z}>{z}</option>)}</select></label>
      </div>
      <small>{t("The end date is inclusive. Extend it to renew. Trials require an end date. The time zone is fixed after assignment.",
        "Վերջին օրը ներառված է։ Երկարաձգելու համար փոխեք ամսաթիվը։ Փորձաշրջանի ավարտը պարտադիր է։ Ժամային գոտին ամրագրվում է։",
        "Последний день включён. Для продления измените дату. Пробный период требует даты окончания. Часовой пояс фиксируется.")}</small></fieldset>
      <fieldset tabIndex={-1} data-part="account"><legend>{t("Billing account","Վճարողի տվյալներ","Плательщик")}</legend>
      <div className="sub-grid two">
        <label>{t("Legal name","Իրավաբանական անվանում","Юридическое название")}<input name="legalName" required maxLength={200} defaultValue={initial?.legalName || company.name}/></label>
        <label>{t("Billing email","Ֆինանսական էլ. հասցե","Почта для счетов")}<input name="billingEmail" type="email" required maxLength={254} defaultValue={initial?.billingEmail}/></label>
        <label>{t("Currency","Արժույթ","Валюта")}<select name="currency" value={currency} onChange={e=>setCurrency(e.target.value)}>{["AMD","USD","EUR","RUB","GBP","GEL"].map(c=><option key={c}>{c}</option>)}</select></label>
        <label>{t("Payment terms in days","Վճարման ժամկետը օրերով","Срок оплаты в днях")}<input name="paymentDays" type="number" min={0} max={365} required defaultValue={initial?.paymentDays ?? 30}/></label>
      </div></fieldset>
      <fieldset tabIndex={-1} data-part="products"><legend>{l.products}</legend><div className="sub-switches">
        {(["analytics","voice","api","widget"] as const).map(k=><label key={k}>
          <input type="checkbox" name={k} onChange={k==="analytics"?e=>setAnalytics(e.target.checked):k==="voice"?e=>setVoice(e.target.checked):undefined} defaultChecked={initial?.[k] ?? (record.status==="legacy" || k==="analytics")}/>
          {{analytics:"Call Analytics",voice:"Voice Agents",api:"Agent Studio API",widget:"Web widget"}[k]}</label>)}
      </div><small>{t("The live API and web widget require Voice Agents. Existing user permissions still apply.",
        "API-ն և վիջեթը պահանջում են Voice Agents։ Օգտատերերի իրավունքները մնում են ուժի մեջ։",
        "Для API и виджета нужны Voice Agents. Права пользователей сохраняются.")}</small></fieldset>
      <div data-part="extras" tabIndex={-1}>
        {record.bundle ? <CustomerServices bundle={record.bundle} t={t}
          scope={{analytics:!!terms?.analytics,voice:!!terms?.voice}}
          current={{access:record.currentAddOns,companyActive:company.isActive}}/>
        : <AddOnEditor access={record.currentAddOns} initial={initial?.addOns}
          required={initial?.addOns!=null || record.status==="pending" || terms?.state==="pending"}
          parent={analytics} currency={currency} t={t}/>}
      </div>
      <fieldset tabIndex={-1} data-part="limits"><legend>{t("Usage limits","Օգտագործման սահմանաչափեր","Лимиты использования")}</legend>
        <p>{pbxTrial && state==="trial" ? t("The trial has one audio allowance across all calendar months. It expires without automatic charges.",
          "Ամբողջ փորձաշրջանի համար գործում է րոպեների մեկ ընդհանուր սահմանաչափ։ Փորձաշրջանն ավարտվում է առանց ինքնաշխատ գանձումների։",
          "Лимит минут действует на весь пробный период и не обновляется каждый месяц. По окончании списаний не будет.") : t("Leave a quota empty for unlimited use. Zero blocks new admissions. Monthly counters reset on the first day in the contract time zone.",
          "Դատարկ դաշտը նշանակում է անսահմանափակ, զրոն արգելում է նոր մուտքերը։ Ամսական հաշվիչները զրոյացվում են ամսի 1-ին։",
          "Пустое поле означает отсутствие лимита, ноль блокирует новые операции. Сброс первого числа по часовому поясу договора.")}</p>
        <div className="sub-grid">{quotas.map(k=><label key={k}>{k==="audioMinutes" && pbxTrial && state==="trial" ? trialMinutes : l[k]}<input type="number" min={k==="sessionSeconds"?1:0} max={caps[k]} name={k} defaultValue={terms?.[k]??""} placeholder={k==="sessionSeconds"?"1800":l.unlimited}/></label>)}
          <label>{l.historyDays}<input type="number" min={1} max={30} required name="historyDays" defaultValue={terms?.historyDays??30}/></label>
        </div>
        <small>{t("Submissions include uploaded transcripts and recordings. Minutes use measured audio after trimming. Live sessions cover the API and widget. History visibility is 1–30 days. Data deletion rules stay unchanged.",
          "Հաշվվում են վերբեռնված տեքստերն ու ձայնագրությունները։ Րոպեները հաշվվում են կտրումից հետո։ Սեսիաները ներառում են API-ն ու վիջեթը։ Պատմությունը տեսանելի է 1–30 օր։ Ջնջման կանոնները չեն փոխվում։",
          "Учитываются загрузки текста и записей. Минуты измеряются после обрезки аудио. Сессии включают API и виджет. История видна 1–30 дней. Правила удаления не меняются.")}</small>
      </fieldset>
      <div className="pa-actions aw-save"><small>{company.name} · #{company.id}{changed&&" · "+t("Unsaved changes","Չպահպանված փոփոխություններ","Есть изменения")}</small><button disabled={busy} className="pa-primary">{t("Review changes","Ստուգեք փոփոխությունները","Проверьте изменения")}</button>
        <button type="button" disabled={busy} onClick={close}>{l.back}</button></div>
    </form>
    <h3 tabIndex={-1} data-part="log">{t("Revision history","Փոփոխությունների պատմություն","История изменений")}</h3>
    {record.bundleHistory?.map(b=><details key={b.version} className="sub-history">
      <summary>{t("Tariff","Սակագին","Тариф")} v{b.version} · {String(b.startPeriod).slice(0,4)}-{String(b.startPeriod).slice(4)} · #{b.actorId}</summary>
      <Features offers={b.offers} currency={b.currency} t={t}/></details>)}
    {record.history.map(v=><div key={v.version} className="sub-history">
      <button type="button" onClick={()=>setOld(old===v.version?undefined:v.version)} aria-expanded={old===v.version}>
        v{v.version} · {v.terms.plan} · {l[v.terms.state]} · {new Date(v.changedAt).toLocaleString()} · #{v.actorId}</button>
      {old===v.version && <>{summary(v.terms)}
        {v.terms.options&&<small>{t("Selected options","Ընտրված ծառայություններ","Выбранные дополнения")} · v{v.terms.options.tariff} · {v.terms.options.codes.join(", ")||"—"}</small>}</>}</div>)}
    </div>
  </div>;
}

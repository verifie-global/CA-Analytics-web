import {useState} from "react";
import type {AppSettings} from "./types";
import type {Catalog,Plan,Props} from "./TariffManagement";
import type {Prices} from "./Commercial";
import {accessNames, accessTitle, AccessBadge, type AddOnAccess} from "./AddOns";

type T=(en:string,hy:string,ru:string)=>string;
type Rates={fee:number;included:number;rate:number;vat:number};
type Base=Rates & {code:string;revision:number;name:string;description:string;unit:string};
export type Definition=Base & {currency:string;cost:number;fixedCost:number;active:boolean};
export type Offer=Base & {mode:string;selected:boolean;quantity:number;trialDays?:number;limit?:number|null};
export type Option={tariff:number;used?:number;trialUntil?:string;canTrial?:boolean;offer:Offer;active:boolean;enabled:boolean;status?:string;revision:number};
export type Bundle={tariff:number;currency:string;items:Option[]};
export type Line={code:string;name:string;unit:string;used:number;included:number;fee:number;overage:number;amount:number};
export type Model={currency:string;period:number;audio:number;voice:number;monthly:number};
const units:Record<string,string[]>={autoQa:["minute","call"],knowledgeChecks:["call"],alerts:["alert"],workflows:["execution"],churn:["call"],aiAlerts:["evaluation"],storage:["gb"],history:["month"]};
const labels=(t:T):Record<string,string>=>({...accessNames(t),evaluation:t("evaluation","ստուգում","проверка"),
  allowance:t("Included with allowance","Ներառված սահմանաչափով","Включено с лимитом"),storage:t("Additional storage","Լրացուցիչ պահոց","Дополнительное место"),history:t("Extended history","Ընդլայնված պատմություն","Расширенная история"),
  minute:t("minute","րոպե","минута"),call:t("call","զանգ","звонок"),alert:t("alert","ահազանգ","оповещение"),execution:t("execution","գործարկում","запуск"),
  month:t("month","ամիս","месяц"),gb:"GB",included:t("Included","Ներառված","Включено"),optional:t("Optional","Ընտրովի","По выбору"),
  unavailable:t("Unavailable","Անհասանելի","Недоступно"),active:t("Active","Ակտիվ","Активно"),request:t("Pending approval","Սպասում է հաստատման","Ожидает одобрения"),
  fee:t("Monthly fee","Ամսավճար","В месяц"),rate:t("Overage per unit","Գերազանցման միավորի գին","Сверх лимита за ед."),
  vat:t("VAT included %","Ներառյալ ԱԱՀ %","Включённый НДС %"),quantity:t("Contracted GB","Պայմանագրային ԳԲ","Объём по договору, ГБ"),
  cost:t("Cost per unit","Միավորի ինքնարժեք","Себестоимость ед."),fixedCost:t("Monthly internal cost","Ամսական ներքին ծախս","Внутренние расходы в месяц"),
  save:t("Save add-on","Պահպանել ծառայությունը","Сохранить дополнение"),cancel:t("Cancel","Չեղարկել","Отмена"),
  approve:t("Approve","Հաստատել","Одобрить"),reject:t("Reject","Մերժել","Отклонить"),disable:t("Deactivate","Անջատել","Отключить")});
const parent=(code:string)=>code==="history"?"Voice Agents":"Call Analytics";
const num=(n:number)=>n.toLocaleString(undefined,{maximumFractionDigits:6});
const money=(n:number)=>n.toLocaleString(undefined,{maximumFractionDigits:2});
const latest=(data:Catalog)=>(data.services||[]).filter((d,i,all)=>all.findIndex(x=>x.code===d.code&&x.currency===d.currency)===i);
function price(o:Base,currency:string,t:T){
  const l=labels(t);
  return [num(o.fee)+" "+currency+" / "+l.month,o.rate>0?l.included+" "+num(o.included)+" · "+num(o.rate)+" "+currency+" / "+l[o.unit]:"",
    o.vat?l.vat+" "+o.vat:t("Before tax","Առանց հարկի","Без налога")].filter(Boolean).join(" · ");
}
function field(k:string,label:string,value?:number,prefix=""){
  return <label key={k}>{label}<input name={prefix+k} required type="number" min={k==="quantity"?1:0}
    max={k==="quantity"?1000000:k==="vat"?100:1000000000}
    step={k==="quantity"?1:k==="included"?0.001:k==="rate"||k==="cost"?0.000001:0.01} defaultValue={value??""}/></label>;
}
function rates(t:T,v?:Base,prefix=""){
  const l=labels(t);
  return <>{field("fee",l.fee,v?.fee,prefix)}{v?.unit!=="month"&&<>
    {field("included",l.included+" · "+(l[v?.unit||""]||""),v?.included??0,prefix)}
    {field("rate",l.rate,v?.rate??0,prefix)}</>}</>;
}
function read(f:FormData,prefix=""){
  const n=(k:string)=>Number(f.get(prefix+k));
  return {fee:n("fee"),rate:n("rate"),included:n("included")};
}
export function ServiceLibrary({data,t,busy,save}:Props){
  const l=labels(t);
  const [editing,edit]=useState<Definition|null>();
  const [code,setCode]=useState("autoQa");
  const [currency,setCurrency]=useState("AMD");
  const [unit,setUnit]=useState("minute");
  const list=latest(data);
  const title=t("Create add-on","Ստեղծել ծառայություն","Создать дополнение");
  const existing=list.find(d=>d.currency===currency&&d.code===code);
  const v=editing??undefined;
  const start=(item?:Definition)=>{edit(item??null);setCode(item?.code||"autoQa");setCurrency(item?.currency||"AMD");setUnit(item?.unit||"minute");};
  if(editing!==undefined)return <section className="tc-card sub-editor">
    <div className="pa-row"><h3>{v?v.name+" · v"+(v.revision+1):title}</h3><button onClick={()=>edit(undefined)}>{l.cancel}</button></div>
    <form onSubmit={e=>{
      e.preventDefault();const f=new FormData(e.currentTarget);
      save("/services",{currency,code,unit,revision:v?.revision??0,name:String(f.get("name")).trim(),description:f.get("description"),
        ...read(f),vat:Number(f.get("vat")),cost:Number(f.get("cost")),fixedCost:Number(f.get("fixedCost")),active:f.has("active")});
    }}>
      <div className="sub-grid">
        <label>{t("Service","Ծառայություն","Услуга")}<select value={code} disabled={!!v} onChange={e=>{setCode(e.target.value);setUnit(units[e.target.value][0]);}}>
          {Object.keys(units).map(k=><option value={k} key={k}>{parent(k)} · {l[k]}</option>)}</select></label>
        <label>{t("Currency","Արժույթ","Валюта")}<select disabled={!!v} value={currency} onChange={e=>setCurrency(e.target.value)}>
          {["AMD","USD","EUR","RUB","GBP","GEL"].map(c=><option key={c}>{c}</option>)}</select></label>
        <label>{t("Unit","Միավոր","Единица")}<select value={unit} onChange={e=>setUnit(e.target.value)}>{units[code].map(u=><option key={u} value={u}>{l[u]}</option>)}</select></label>
      </div>
      {!v&&existing?<div className="pa-row"><p>{existing.name} · {existing.currency}</p><button type="button" onClick={()=>start(existing)}>{t("Edit existing","Խմբագրել առկա ծառայությունը","Изменить существующее")}</button></div>:
      <div key={code+currency+(v?.revision||0)} className="svc-stack">
        <div className="sub-grid two"><label>{t("Display name","Անվանում","Название")}<input name="name" required maxLength={64} defaultValue={v?.name||l[code]}/></label>
        <label>{t("Description","Նկարագրություն","Описание")}<input name="description" maxLength={240} defaultValue={v?.description}/></label></div>
        <small>{t("Use zero for a free component. VAT 0 means net prices. Costs are private and exclude tax.",
          "Անվճար բաղադրիչի համար մուտքագրեք 0։ ԱԱՀ 0 նշանակում է գին առանց հարկի։ Ներքին ծախսերը գաղտնի են։",
          "Для бесплатного компонента укажите 0. НДС 0 означает цену без налога. Себестоимость видна только владельцу.")}</small>
        <div className="sub-grid" key={unit}>{rates(t,{...v,unit} as Base)}{field("vat",l.vat,v?.vat??0)}
          {field("fixedCost",l.fixedCost,v?.fixedCost??0)}{field("cost",l.cost,v?.cost??0)}</div>
        <label className="tc-check"><input type="checkbox" name="active" defaultChecked={v?.active??true}/>{l.active}</label>
        <div className="pa-actions"><button disabled={busy} className="pa-primary">{l.save}</button></div>
      </div>}
    </form></section>;
  return <><div className="pa-row"><p>{t("Set default rates here. Each tariff keeps its saved version.",
    "Այստեղ սահմանեք հիմնական գները։ Սակագինը պահում է իր տարբերակը։","Укажите базовые ставки. Каждый тариф сохраняет свою версию.")}</p>
    <button className="pa-primary" onClick={()=>start()}>+ {title}</button></div>
    {Object.keys(units).map(k=><article className="tc-card" key={k}>
      <div className="pa-row"><b>{l[k]}</b><small>{parent(k)} · {l[units[k][0]]}</small></div>
      {k==="history"&&<small>{t("Access up to 30 days of existing history.","Մինչև 30 օրվա հասանելի պատմություն։","Доступ к истории до 30 дней.")}</small>}
      {k==="churn"&&<small>{t("Requires Alerts. Billed per analyzed recording.","Պահանջում է ահազանգեր։ Վճարը՝ վերլուծված ձայնագրության համար։","Нужны оповещения. Оплата за обработанную запись.")}</small>}
      {list.filter(d=>d.code===k).map(d=><div className="pa-row" key={d.currency}><div><strong>{d.name} · v{d.revision}</strong>
        <small>{price(d,d.currency,t)} · {d.active?l.active:l.unavailable}</small>
        <small>{l.fixedCost} {num(d.fixedCost)} · {l.cost} {num(d.cost)}</small></div>
        <button disabled={busy} onClick={()=>start(d)}>{t("Edit","Խմբագրել","Изменить")}</button></div>)}
      {!list.some(d=>d.code===k)&&<div className="pa-row"><small>{t("Unpriced","Գին սահմանված չէ","Цена не задана")}</small><button disabled={busy} onClick={()=>{start();setCode(k);setUnit(units[k][0]);}}>{t("Set price","Սահմանել գին","Задать цену")} · {l[k]}</button></div>}
    </article>)}</>;
}

function defaults(data:Catalog,currency:string,old?:Offer[]):Offer[]{
  return latest(data).filter(d=>d.currency===currency&&d.active).map(d=>{
    const v=old?.find(o=>o.code===d.code && o.revision===d.revision);
    if(v)return v;
    const {code,revision,name,description,unit,fee,rate,included,vat}=d;
    return {code,revision,name,description,unit,fee,rate,included,vat,mode:"unavailable",selected:false,quantity:1};
  });
}

function OfferRow({o,t,prefix,assignment,custom}:{o:Offer;t:T;prefix:string;assignment:boolean;custom:boolean}){
  const l=labels(t);
  const [mode,set]=useState(o.mode);
  const name=prefix+o.code+"-";
  const [selected,choose]=useState(false);
  return <div className="svc-row">
    <div className="pa-row">
      {assignment&&mode==="optional"?<label className="tc-check"><input type="checkbox" name={name+"selected"} checked={selected}
        onChange={e=>choose(e.target.checked)}/>{o.name}</label>:<strong>{o.name}</strong>}
      {assignment?<span className="pa-badge">{l[mode]}</span>:<select name={name+"mode"} aria-label={o.name} value={mode} onChange={e=>set(e.target.value)}>
        {["unavailable","included","optional",...(["gb","month"].includes(o.unit)?[]:["allowance"])].map(m=><option value={m} key={m}>{l[m]}</option>)}</select>}
    </div>
    <small>{parent(o.code)} · {l[o.unit]} · v{o.revision} {o.description&&" · "+o.description}</small>
    {(mode==="optional"||mode==="allowance")&&(custom||!assignment?<div className="sub-grid">
       {mode==="allowance"?<><input name={name+"fee"} type="hidden" value="0"/>{field("included",l.included,o.included,name)}{field("rate",l.rate,o.rate,name)}</>:rates(t,o,name)}
       {!assignment && !["gb","month"].includes(o.unit)&&<>
         {mode==="optional"&&<label>{t("Free trial days","Փորձնական օրեր","Пробных дней")}<input name={name+"trial"} type="number" min="0" max="90" defaultValue={o.trialDays||0}/></label>}
         <label>{t("Monthly cap (optional)","Ամսական սահմանաչափ","Месячный предел")}<input name={name+"cap"} type="number" min=".001" step=".001" defaultValue={o.limit??""}/></label>
       </>}
    </div>:<small>{price(o,"",t)}</small>)}
    {o.code==="storage"&&mode!=="unavailable"&&field("quantity",l.quantity,o.quantity,name)}
  </div>;
}

export function BundleFields({data,t,currency,old,prefix="",custom=false}:{data:Catalog;t:T;currency:string;old?:Offer[];prefix?:string;custom?:boolean}){
  const [enabled,set]=useState(old!=null);
  const rows=prefix?old?.filter(o=>o.mode!=="unavailable")||[]:defaults(data,currency,old);
  if(prefix&&!old)return null;
  const changed=!prefix&&old?.some(o=>o.mode!=="unavailable"&&!rows.some(d=>d.code===o.code&&d.revision===o.revision));
  return <fieldset><legend>{t("Bundled services","Փաթեթի ծառայություններ","Услуги тарифа")}</legend>
    {old==null&&<label className="tc-check"><input type="checkbox" checked={enabled} onChange={e=>set(e.target.checked)}/>
      {t("Manage add-ons through this tariff","Կառավարել ծառայություններն այս սակագնով","Управлять дополнениями через этот тариф")}</label>}
    {enabled&&<><input type="hidden" name={prefix+"bundle"} value="1"/>
      <small>{t("This replaces the contract’s individual add-ons from the effective month. Included services are free. Only selected options are activated. Churn requires Alerts.",
        "Սակագնի ուժի մեջ մտնելիս կփոխարինվեն պայմանագրի առանձին ծառայությունները։ Ներառվածներն անվճար են։ Կմիանան միայն ընտրված տարբերակները։ Հեռացման կանխատեսման համար անհրաժեշտ են ահազանգեր։",
        "С начала действия тарифа он заменит отдельные услуги договора. Включённые услуги бесплатны. Подключатся только выбранные опции. Прогноз оттока требует оповещений.")}</small>
      {changed&&<p role="alert">{t("Catalog versions changed. Re-select updated services. Inactive entries will be removed.",
        "Տարբերակները փոխվել են։ Նորից ընտրեք ծառայությունները։ Ոչ ակտիվները կհեռացվեն։","Версии изменились. Выберите обновлённые услуги заново. Неактивные будут удалены.")}</p>}
      {rows.map(o=><OfferRow key={o.code+o.revision} o={o} t={t} prefix={prefix} assignment={!!prefix} custom={custom}/>)}
      {!rows.length&&<p>{t("No services in this currency. An empty bundle disables all add-ons.",
        "Այս արժույթով ծառայություններ չկան։ Դատարկ փաթեթն անջատում է բոլոր լրացումները։","Нет услуг в этой валюте. Пустой набор отключит все дополнения.")}</p>}
    </>}
  </fieldset>;
}

export function readBundle(form:FormData,data:Catalog,currency:string,old?:Offer[],prefix=""){
  if(!form.has(prefix+"bundle"))return undefined;
  return (prefix?old||[]:defaults(data,currency,old)).map(o=>{
    const key=prefix+o.code+"-";
    return {...o,mode:String(form.get(key+"mode")||o.mode),selected:form.has(key+"selected"),
      ...(form.has(key+"fee")?read(form,key):{}),
      ...(!prefix?{trialDays:Number(form.get(key+"trial")||0),limit:Number(form.get(key+"cap"))||null}:{}),quantity:Number(form.get(key+"quantity")||o.quantity)};
  }).filter(o=>o.mode!=="unavailable"||o.code==="aiAlerts"||!!prefix);
}
export function Features({offers,t,currency}:{offers?:Offer[];t:T;currency:string}){
  if(!offers)return null;
  const l=labels(t);
  return <div className="sub-extras">
    <b>{t("Add-ons","Լրացուցիչ ծառայություններ","Дополнения")}</b>
    {!offers.some(o=>o.mode!=="unavailable")&&<small>{t("No add-ons available","Հավելյալ ծառայություններ չկան","Нет доступных дополнений")}</small>}
    {offers.map(o=><div className="pa-row" key={o.code}><span>{o.name} {o.unit==="gb"&&" · "+o.quantity+" GB"}</span>
      <span>{(o.mode==="optional"||o.mode==="allowance")&&price(o,currency,t)} {o.trialDays? " · "+o.trialDays+" "+t("trial days","փորձնական օր","дней бесплатно"):""} {o.limit?" · max "+o.limit:""} <b className="pa-badge">{l[o.mode]}{o.selected?" · "+l.active:""}</b></span></div>)}
  </div>;
}

export function Decisions({data,busy,t,save}:Props){
  const l=labels(t);
  const [confirm,set]=useState("");
  const items=data.companies.flatMap(c=>(c.options||[]).filter(a=>a.status==="request"||a.status==="trial"||a.active).map(a=>({c,a})));
  return <>{!items.length&&<p>{t("No requests or active options.","Հարցումներ կամ ակտիվ տարբերակներ չկան։","Нет запросов или активных опций.")}</p>}
    {items.map(({c,a})=>{
      const key=c.id+"-"+a.tariff+"-"+a.offer.code;
      return <section className="tc-card" key={key}><div className="pa-row"><b>{c.name} · {a.offer.name}</b>
        <span className="pa-badge">{a.active?l.active:a.status==="trial"?t("Trial","Փորձաշրջան","Пробный период")+" · "+a.offer.trialDays:l.request}</span></div>
        <small>{price(a.offer,c.currency||"",t)} {a.offer.unit==="gb"&&a.offer.quantity+" GB"}</small>
        <div className="pa-actions">{(a.active?["disable"]:["approve","reject"]).map(action=>{
          const pending=confirm===key+action;
          return <button key={action} className={pending?"pa-primary":""} disabled={busy} onClick={()=>pending?
            save("/requests",{action,companyId:c.id,tariff:a.tariff,code:a.offer.code,revision:a.revision}):set(key+action)}>
            {pending?t("Confirm","Հաստատել","Подтвердить")+" · ":""}{l[action]}</button>;
        })}{confirm.startsWith(key)&&<button disabled={busy} onClick={()=>set("")}>{l.cancel}</button>}</div></section>;
    })}</>;
}

export function CustomerServices({bundle,settings,t,refresh,scope,current}:{
  current?:{access?:AddOnAccess;companyActive:boolean};
  scope?:{analytics:boolean;voice:boolean};bundle:Bundle;settings?:AppSettings;t:T;refresh?:()=>Promise<void>}){
  const l=labels(t);
  const [busy,wait]=useState(false);
  const [error,fail]=useState(false);
  async function request(item:Option,action="request"){
    if(!settings)return;
    wait(true);fail(false);
    try{
      const url=settings.baseUrl.replace(/\/+$/,"")+"/api/companies/"+encodeURIComponent(settings.companyId)+"/billing/addons";
      const res=await fetch(url,{method:"POST",cache:"no-store",redirect:"error",headers:{Authorization:"Bearer "+settings.accessToken,"Content-Type":"application/json"},
        body:JSON.stringify({...(action==="request"?{}:{action}),tariff:bundle.tariff,code:item.offer.code,revision:item.revision})});
      if(!res.ok)throw Error();
      await refresh?.();
    }catch{fail(true);}finally{wait(false);}
  }
  if(scope&&!settings){
    const enabled=(code:string)=>code==="history"?scope.voice:scope.analytics;
    const alerts=current?.access?.alerts ?? bundle.items.some(a=>a.offer.code==="alerts"&&a.active&&a.enabled);
    return <section className="sub-extras"><h3>{t("Add-ons","Լրացումներ","Дополнения")} · {t("Tariff","Սակագին","Тариф")} v{bundle.tariff}</h3>
      <small>{t("These settings belong to the assigned tariff. Access also requires an active subscription and user permissions.","Կարգավորումները սահմանվում են սակագնով։ Պահանջվում են նաև ակտիվ բաժանորդագրություն և օգտատիրոջ իրավունքներ։","Настройки заданы тарифом. Для доступа также нужны активная подписка и права пользователя.")}</small>
      <div className="aw-bundle aw-head"><b>{t("Feature","Գործառույթ","Функция")}</b><b>{t("In tariff","Սակագնում","В тарифе")}</b>
        <b>{t("Company setting","Ընկերության կարգավորում","Настройка компании")}</b><b>{current ? accessTitle(t) : t("Product access","Հասանելիություն","Доступ")}</b></div>
      {Object.keys(units).map(code=>{
        const a=bundle.items.find(item=>item.offer.code===code);
        const missing=!enabled(code)?parent(code):code==="churn"&&!alerts?l.alerts:"";
        const on=!!a?.active&&a.enabled&&!missing;
        const saved=code==="storage" || code==="history"
          ? current?.companyActive && on
          : current?.access?.[code as keyof AddOnAccess];
        return <div className="aw-bundle" key={code}><div><b>{a?.offer.name||l[code]}</b>
          {missing&&<small>{t("Requires","Պահանջվում է","Требуется")} {missing}</small>}
          {a?.offer.mode==="optional"&&<small>{price(a.offer,bundle.currency,t)}</small>}</div>
          <span>{a?l[a.offer.mode]:code==="aiAlerts"&&saved?t("With Alerts","Ահազանգերի հետ","Вместе с оповещениями"):l.unavailable}</span>
          <span>{a?.status==="request"?l.request:a?.offer.mode==="included"?t("Use tariff","Ըստ սակագնի","По тарифу"):a?.active?l.active:"—"}</span>
          {current ? <AccessBadge value={saved} t={t}/>
            : <span className={"pa-badge "+(on?"active":"aw-muted")}>{on?t("Enabled","Միացված","Включено"):t("Disabled","Անջատված","Отключено")}</span>}
        </div>;
      })}
    </section>;
  }
  return <section className="sub-extras">
    <h3>{t("Add-ons","Լրացուցիչ ծառայություններ","Дополнения")}</h3>
    {error&&<p role="alert">{t("Request failed. Refresh billing and check the subscription.","Հարցումը ձախողվեց։ Թարմացրեք էջը և ստուգեք բաժանորդագրությունը։","Ошибка запроса. Обновите данные и проверьте подписку.")}</p>}
    {!bundle.items.length&&<small>{l.unavailable}</small>}
    {bundle.items.map(a=><div className="pa-row svc-row" key={a.offer.code}><div><b>{a.offer.name}</b>
      <small>{a.offer.description} {a.offer.mode!=="included"?price(a.offer,bundle.currency,t):l.included} {a.offer.unit==="gb"&&a.offer.quantity+" GB"}</small>
      {a.used!=null&&a.offer.unit!=="gb"&&a.offer.unit!=="month"&&<small>{t("Used","Օգտագործված","Использовано")} · {num(a.used)} {l[a.offer.unit]} {a.offer.limit?" / "+a.offer.limit:""}</small>}
      {a.active&&a.trialUntil&&new Date(a.trialUntil)>new Date()&&<small>{t("Free until","Անվճար մինչև","Бесплатно до")} {new Date(a.trialUntil).toLocaleDateString()} · {t("No automatic renewal","Առանց ավտոմատ երկարացման","Без автопродления")}</small>}</div>
      <div className="pa-actions">
      {a.active||!a.enabled||a.status==="request"||a.status==="trial"||!settings?<b className="pa-badge">{!a.enabled?l.unavailable:a.active?l.active:l.request}</b>:
        <><button type="button" disabled={busy} onClick={()=>void request(a)}>{t("Request activation","Պահանջել ակտիվացում","Запросить подключение")}</button>
        {a.canTrial&&<button type="button" disabled={busy} onClick={()=>void request(a,"trial")}>{t("Request free trial","Փորձել անվճար","Запросить пробный период")} · {a.offer.trialDays} {t("days","օր","дн.")}</button>}</>}
      {settings&&a.offer.mode==="optional"&&(a.active||a.status==="request"||a.status==="trial")&&<button disabled={busy} onClick={()=>{
        if(!a.active||window.confirm(l.disable+" · "+a.offer.name+"?"))void request(a,a.active?"stop":"withdraw");
      }}>{a.active?l.disable:l.cancel}</button>}</div>
    </div>)}
    {!!settings&&<small>{t("Activation requires approval. No charge is made when you send a request.",
      "Ակտիվացումը պահանջում է հաստատում։ Հարցումն ուղարկելիս գումար չի գանձվում։","Нужно одобрение. При отправке запроса оплата не списывается.")}</small>}
  </section>;
}

export function charge(n:number,limit:number,rate:number,tiers?:Prices["analyticsTiers"]){
  const units=Math.max(0,n-limit);
  let cost=0,at=0;
  for(const tier of tiers||[]){
    const end=Math.min(units,tier.after);
    cost+=(end-at)*rate;at=end;rate=tier.rate;
  }
  return Math.round((cost+(units-at)*rate)*100)/100;
}
export function estimate(p:Prices,currency:string,data:Catalog,audio:number,voice:number,sessions:number,calls:number,executions:number,alerts:number,scenario:Record<string,number>={}){
  const model=data.models?.find(m=>m.currency===currency);
  const v=p.analyticsOnly?0:p.voiceUnit==="minute"?voice:sessions;
  const audioBill=charge(audio,p.analyticsIncluded,p.analyticsRate,p.analyticsTiers);
  const base=(audioBill+charge(v,p.voiceIncluded,p.voiceRate,p.voiceTiers)+
    (audio||v||p.analyticsOnly?p.activeMonthFee:0))*(1-p.discount/100)/(1+(p.includedVat||0)/100);
  const baseCost=model?model.monthly+model.audio*audio+(p.analyticsOnly?0:model.voice*voice):null;
  let extras=0,extraCost=0,unknown=false;
  for(const o of p.bundle||[]){
    if(o.mode==="unavailable" || o.mode==="optional"&&!o.selected)continue;
    const n=scenario[o.code]??({minute:audio,call:calls,evaluation:alerts,execution:executions,alert:alerts,gb:o.quantity,month:1} as Record<string,number>)[o.unit];
    const d=data.services?.find(d=>d.currency===currency&&d.code===o.code&&d.revision===o.revision);
    if(!d)unknown=true;
    else extraCost+=d.fixedCost+d.cost*n;
    if(o.mode!=="included")extras+=(o.fee+Math.max(0,Math.min(o.limit??n,n)-o.included)*o.rate)/(1+o.vat/100);
  }
  const revenue=base+extras;
  const profit=unknown||baseCost===null||p.quoteOnly?null:revenue-baseCost-extraCost;
  return {baseCost,extraCost:unknown?null:extraCost,revenue,profit,margin:profit!==null&&revenue?100*profit/revenue:null};
}
export function Projection({p,data,currency,t,usage}:{p:Prices;data:Catalog;currency:string;t:T;usage?:number[]}){
  const [audio,voice,sessions,calls,executions,alerts]=usage||[p.analyticsIncluded,p.voiceUnit==="minute"?p.voiceIncluded:0,
    p.voiceUnit==="minute"?0:p.voiceIncluded,Math.ceil(p.analyticsIncluded/3),0,0];
  const [scenario,adjust]=useState<Record<string,number>>({});
  const [chosen,select]=useState<string[]>([]);
  const test={...p,bundle:p.bundle?.map(o=>({...o,selected:o.selected||chosen.includes(o.code)}))};
  const out=estimate(test,currency,data,audio,voice,sessions,calls,executions,alerts,scenario);
  const metrics=[t("Base cost","Հիմնական ծախս","Базовые расходы"),t("Add-on cost","Լրացուցիչ ծախս","Расходы на услуги"),
    t("Net revenue","Եկամուտ առանց հարկի","Выручка без налога"),t("Profit","Շահույթ","Прибыль"),t("Margin","Մարժա","Маржа")];
  const figures=[out.baseCost,out.extraCost,p.quoteOnly?null:out.revenue,out.profit,out.margin];
  return <div className="svc-stack"><small>{t("Monthly estimate before tax","Ամսական գնահատում առանց հարկի","Оценка за месяц без налога")} · {currency}
    {!usage&&" · "+audio+" "+labels(t).minute+" · "+calls+" "+labels(t).call+" · "+voice+" AI min · "+sessions+" "+p.voiceUnit}</small>
    {!usage&&!!p.bundle?.length&&<details><summary>{t("Model service usage","Մոդելավորել ծավալը","Сценарий потребления")}</summary>
      <div className="sub-grid">{test.bundle?.filter(o=>o.mode!=="unavailable").map(o=><div key={o.code}>
        {o.mode==="optional"&&!p.bundle?.find(x=>x.code===o.code)?.selected&&<label className="tc-check"><input type="checkbox" checked={o.selected} onChange={e=>select(e.target.checked?[...chosen,o.code]:chosen.filter(k=>k!==o.code))}/>{o.name}</label>}
        {(o.selected||o.mode!=="optional")&&<label>{o.name} · {labels(t)[o.unit]}<input type="number" min="0" step="any" value={scenario[o.code]??({minute:audio,call:calls,execution:executions,alert:alerts,evaluation:alerts,gb:o.quantity,month:1} as Record<string,number>)[o.unit]} onChange={e=>adjust({...scenario,[o.code]:Math.max(0,Number(e.target.value))})}/></label>}</div>)}</div></details>}
    {test.bundle?.some(o=>o.mode!=="unavailable"&&(o.selected||o.mode!=="optional")&&data.services?.some(d=>d.code===o.code&&d.revision===o.revision&&d.currency===currency&&!d.cost&&!d.fixedCost))&&<small className="svc-warn">{t("Zero-cost inputs may overstate margin.","Զրոյական ծախսը կարող է ուռճացնել մարժան։","Нулевые затраты могут завысить маржу.")}</small>}
    <div className="svc-metrics">{figures.map((x,i)=><div key={i}><small>{metrics[i]}</small><strong>{x==null?"—":money(x)+(i===4?"%":"")}</strong></div>)}</div>
    {p.quoteOnly?<small>{t("Quotation required","Պահանջվում է գնառաջարկ","Цена по запросу")}</small>:out.profit==null?
    <small>{t("Cost model missing. Check Cost Management.","Ծախսերի մոդելը բացակայում է։ Ստուգեք ծախսերի կառավարումը։","Нет модели затрат. Проверьте управление расходами.")}</small>:
      (out.profit<0||out.margin!=null&&out.margin<30)&&<small className="svc-warn">{t("Estimated margin below 30% or a loss","Մարժան 30%-ից ցածր է կամ կա վնաս","Маржа ниже 30% или убыток")}</small>}
  </div>;
}
export function Comparison({plans,data,t}:{plans:Plan[];data:Catalog;t:T}){
  const active=plans.filter(p=>!p.archived);
  const [currency,selectCurrency]=useState(active[0]?.currency||"AMD");
  const options=active.filter(p=>p.currency===currency);
  const [selected,choose]=useState(options.slice(0,3).map(p=>p.planId));
  const [usage,set]=useState([1000,0,0,334,0,0]);
  const [diff,only]=useState(false);
  const l=labels(t);
  const titles=[t("Audio minutes","Աուդիո րոպեներ","Аудиоминуты"),t("AI minutes","AI րոպեներ","Минуты ИИ"),
    t("Sessions / outcomes","Սեանսներ / արդյունքներ","Сеансы / результаты"),t("Calls","Զանգեր","Звонки"),l.workflows,l.alerts];
  const picked=options.filter(p=>selected.includes(p.planId));
  const [audio,voice,sessions,calls,runs,alerts]=usage;
  const estimates=picked.map(p=>estimate(p.prices,currency,data,audio,voice,sessions,calls,runs,alerts));
  const missing=t("No cost data","Ծախսերի տվյալներ չկան","Нет данных о расходах");
  const quote=t("Quotation required","Ըստ առաջարկի","По запросу");
  const rows:[string,string[]][]=[
    [l.fee,picked.map(p=>p.prices.quoteOnly?quote:money(p.prices.activeMonthFee))],
    [titles[0]+" · "+l.included,picked.map(p=>num(p.prices.analyticsIncluded))],
    [l.rate+" · "+l.minute,picked.map(p=>p.prices.quoteOnly?quote:num(p.prices.analyticsRate))],
    ["Voice Agents",picked.map(({prices:p})=>p.analyticsOnly?l.unavailable:p.quoteOnly?quote:num(p.voiceIncluded)+" + "+num(p.voiceRate)+" / "+p.voiceUnit)],
    ...Object.keys(units).filter(k=>picked.some(p=>p.prices.bundle?.some(o=>o.code===k))).map((k):[string,string[]]=>[l[k],picked.map(p=>{
      const o=p.prices.bundle?.find(o=>o.code===k);
      return o?l[o.mode]+(o.mode!=="included"?" · "+price(o,currency,t):""):l.unavailable;
    })]),
    [t("Base cost","Հիմնական ծախս","Базовая себестоимость"),estimates.map(x=>x.baseCost==null?missing:money(x.baseCost))],
    [t("Add-on cost","Լրացումների ծախս","Себестоимость дополнений"),estimates.map(x=>x.extraCost==null?missing:money(x.extraCost))],
    [t("Profit","Շահույթ","Прибыль"),estimates.map((x,i)=>picked[i].prices.quoteOnly?quote:x.profit==null?missing:money(x.profit))],
    [t("Margin","Մարժա","Маржа"),estimates.map(x=>x.margin==null?"—":money(x.margin)+"%")],
    [t("Monthly estimate before tax","Ամսական գնահատում առանց հարկի","Оценка за месяц без налогов"),estimates.map((x,i)=>picked[i].prices.quoteOnly?quote:money(x.revenue))]
  ];
  if(!active.length)return <p className="pa-hint">{t("No active tariffs.","Գործող սակագներ չկան։","Нет активных тарифов.")}</p>;
  return <section className="aw-compare">
    <div className="pa-row"><h2>{t("Compare up to three tariffs","Համեմատեք մինչև երեք սակագին","Сравните до трёх тарифов")}</h2>
      <select aria-label={t("Currency","Արժույթ","Валюта")} value={currency} onChange={e=>{
        selectCurrency(e.target.value);choose(active.filter(p=>p.currency===e.target.value).slice(0,3).map(p=>p.planId));
      }}>{[...new Set(active.map(p=>p.currency))].map(k=><option key={k}>{k}</option>)}</select></div>
    <div className="aw-plans">{options.map(p=><label className="tc-check" key={p.planId}>
      <input type="checkbox" checked={selected.includes(p.planId)} disabled={selected.length>=3&&!selected.includes(p.planId)}
        onChange={e=>choose(e.target.checked?[...selected,p.planId]:selected.filter(id=>id!==p.planId))}/>{p.name}</label>)}</div>
    <details className="sub-editor"><summary>{t("Adjust usage","Փոխել օգտագործումը","Изменить объёмы")} · {num(audio)} {titles[0]} · {num(calls)} {titles[3]}</summary>
      <div className="sub-grid">{usage.map((n,i)=><label key={i}>{titles[i]}
        <input type="number" min="0" max="1000000000" value={n} onChange={e=>set(usage.map((x,j)=>i===j?Math.min(1e9,Math.max(0,Math.floor(Number(e.target.value)))):x))}/></label>)}</div>
    </details>
    <div className="pa-row"><small>{t("Before tax. Optional services are excluded.","Առանց հարկի և ընտրովի ծառայությունների։","Без налога и дополнительных опций.")} · {currency}</small>
      <label className="tc-check"><input type="checkbox" checked={diff} onChange={e=>only(e.target.checked)}/>{t("Differences only","Միայն տարբերությունները","Только различия")}</label></div>
    {!!picked.length&&<div className="aw-matrix" tabIndex={0}><table><thead><tr><th>{currency}</th>{picked.map(p=><th key={p.planId} scope="col">{p.name}</th>)}</tr></thead>
      <tbody>{rows.map(([title,values],i)=>diff&&picked.length>1&&new Set(values).size===1&&i<rows.length-1?null:
        <tr key={title}><th scope="row">{title}</th>{values.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody></table></div>}
  </section>;
}

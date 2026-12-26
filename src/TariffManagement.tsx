import {BundleFields,Comparison,Decisions,Features,Projection,readBundle,ServiceLibrary,type Definition,type Model,type Option} from "./ServiceProducts";
import {useState, type FormEvent} from "react";
import {month,PriceFields,RateSummary,readPrices,type Prices} from "./Commercial";
import "./tariffs.css";

type T=(en:string,hy:string,ru:string)=>string;
import {OwnerOffers,PackageReview,type Extras} from "./CommercePortal";
export type Plan={planId:string;revision:number;name:string;category:string;currency:string;prices:Prices;archived:boolean;createdAt:string};
type Assignment={version:number;startPeriod:number;createdAt:string;prices:Prices;currency:string;planId?:string;revision?:number;customized?:boolean};
type Company={analytics?:boolean;voice?:boolean;options?:Option[]|null;analyticsOnly?:boolean;id:number;name:string;currency?:string;isActive:boolean;eligible:boolean;current:number;next:number;
  version:number;contractVersion:number;history:Assignment[]};
export type Catalog=Extras & {services?:Definition[];models?:Model[];plans:Plan[];companies:Company[]};
export type Props={data:Catalog;t:T;busy:boolean;save:(path:string,body:unknown)=>void;usage:(id:number)=>void;subscribe:(id:number,plan?:string)=>void;initialPage?:string;initialAssignment?:string;navigate?:(mode:string)=>void};
type Editor={mode:"new"|"edit"|"copy"|"archive"|"assign";plan?:Plan};
type Draft={name:string;category:string;currency:string;prices:Prices};
type Target={companyId:number;version:number;contractVersion:number;startPeriod:number;overrides?:Prices};
const categories=["Standard","Business","Enterprise","Custom"];
const latest=(c:Company)=>c.history.find(a=>a.startPeriod<=c.current);
const scheduled=(c:Company)=>c.history.find(a=>a.startPeriod>c.current);

function labels(t:T){
  return {
    title:t("Tariff Management","Սակագների կառավարում","Управление тарифами"),
    create:t("Create tariff","Ստեղծել սակագին","Создать тариф"),save:t("Save tariff","Պահպանել սակագինը","Сохранить тариф"),
    assign:t("Assign to companies","Նշանակել ընկերություններին","Назначить компаниям"),
    assigned:t("Company tariffs","Ընկերությունների սակագներ","Тарифы компаний"),
    edit:t("Edit","Խմբագրել","Изменить"),copy:t("Duplicate","Պատճենել","Создать копию"),
    archive:t("Archive","Արխիվացնել","Архивировать"),archived:t("Archived","Արխիվ","Архив"),
    history:t("Version history","Տարբերակների պատմություն","История версий"),
    active:t("Current","Ընթացիկ","Текущий"),next:t("Scheduled","Պլանավորված","Запланирован"),
    cancel:t("Cancel","Չեղարկել","Отмена"),back:t("Back","Հետ","Назад"),
    review:t("Review changes","Ստուգել փոփոխությունները","Проверить изменения"),
    company:t("Company","Ընկերություն","Компания"),
    subscription:t("Subscription","Բաժանորդագրություն","Подписка"),
    custom:t("Custom pricing","Անհատական գներ","Индивидуальные цены"),
    effective:t("Effective from","Ուժի մեջ է","Действует с"),
    now:t("Now · future usage only","Հիմա · հետագա օգտագործում","Сейчас · только будущее использование"),
    replace:t("Replaces the scheduled tariff","Փոխարինում է նախատեսված սակագինը","Заменит запланированный тариф"),
    none:t("No tariff","Առանց սակագնի","Без тарифа")
  };
}

function PlanForm({t,busy,save,close,editor,catalog}:{catalog:Catalog;editor:Editor;close:()=>void}&Pick<Props,"t"|"busy"|"save">){
  const {mode,plan}=editor;
  const l=labels(t);
  const [draft,review]=useState<Draft>();
  const edit=mode==="edit";
  const [currency,setCurrency]=useState(plan?.currency||"AMD");
  function prepare(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const data=new FormData(e.currentTarget);
    const get=(key:string)=>String(data.get(key)).trim();
    review({name:get("name"),category:get("category"),currency:get("currency"),prices:{...readPrices(data),bundle:readBundle(data,catalog,currency,plan?.currency===currency?plan.prices.bundle:undefined)}});
  }
  return <section className="sub-editor cm-form">
    <div className="pa-row"><h2>{edit?l.edit+" · v"+(plan!.revision+1):mode==="copy"?l.copy:l.create}</h2>
      <button disabled={busy} onClick={close}>{l.cancel}</button></div>
    <p>{t("Saving creates a catalog version. Existing company prices stay in place until you assign a new version.",
      "Պահպանումը ստեղծում է նոր տարբերակ։ Գործող գները մնում են մինչև նոր տարբերակի նշանակումը։",
      "Сохранение создаёт версию в каталоге. Цены компаний сохраняются до назначения новой версии.")}</p>
    <div hidden={!!draft}>
      <form onSubmit={prepare}>
        <div className="sub-grid">
          <label>{t("Tariff name","Սակագնի անուն","Название тарифа")}<input required maxLength={80} name="name"
            defaultValue={mode==="copy"?(plan!.name.slice(0,65)+" "+t("copy","պատճեն","копия")):plan?.name}/></label>
          <label>{t("Plan type","Տեսակ","Тип плана")}<select name="category" defaultValue={plan?.category||"Standard"}>
            {categories.map(c=><option key={c}>{c}</option>)}</select></label>
          <label>{t("Currency","Արժույթ","Валюта")}<select name="currency" value={currency} onChange={e=>setCurrency(e.target.value)}>
            {["AMD","USD","EUR","RUB","GBP","GEL"].map(c=><option key={c}>{c}</option>)}</select></label>
        </div>
        <PriceFields last={plan?.prices} t={t} catalog/>
        <BundleFields key={currency} data={catalog} currency={currency} t={t} old={plan?.currency===currency?plan?.prices.bundle:undefined}/>
        <div className="pa-actions"><button className="pa-primary">{l.review}</button></div>
      </form>
    </div>
    {draft && <><h3>{draft.name} · {draft.category} · {draft.currency}</h3>
      <RateSummary p={draft.prices} currency={draft.currency} t={t}/>
      <Features offers={draft.prices.bundle} t={t} currency={currency}/>
      <Projection p={draft.prices} currency={currency} t={t} data={catalog}/>
      <div className="pa-actions"><button disabled={busy} onClick={()=>review(undefined)}>{l.back}</button>
        <button disabled={busy} className="pa-primary" onClick={()=>save("",{action:"save",planId:edit?plan!.planId:null,
          revision:edit?plan!.revision:0,...draft})}>{l.save}</button></div></>}
  </section>;
}

function source(a:Assignment|undefined,data:Catalog,t:T){
  if(!a)return labels(t).none;
  const plan=data.plans.find(p=>p.planId===a.planId && p.revision===a.revision);
  return (plan?plan.name+" · v"+plan.revision:t("Company rate","Անհատական սակագին","Тариф компании"))+
    (a.customized?" · "+labels(t).custom:"");
}

function Assign({plan,close,data,busy,t,save,subscribe}:Props&{plan:Plan;close:()=>void}){
  const l=labels(t);
  const [selected,choose]=useState<number[]>([]);
  const [custom,override]=useState<number[]>([]);
  const [targets,review]=useState<Target[]>();
  const [search,filter]=useState("");
  function toggle(ids:number[],id:number){return ids.includes(id)?ids.filter(x=>x!==id):[...ids,id];}
  function prepare(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const form=new FormData(e.currentTarget);
    review(data.companies.filter(c=>selected.includes(c.id)).map(c=>({companyId:c.id,version:c.version,
      contractVersion:c.contractVersion,startPeriod:Number(form.get("start"+c.id)),
      overrides:custom.includes(c.id)||plan.prices.bundle?{...(custom.includes(c.id)?readPrices(form,c.id+"-"):plan.prices),
        bundle:readBundle(form,data,plan.currency,plan.prices.bundle,c.id+"-")}:undefined})));
  }
  return <section className="sub-editor cm-form">
    <div className="pa-row"><h2>{l.assign}</h2><button disabled={busy} onClick={close}>{l.cancel}</button></div>
    <h3>{plan.name} · v{plan.revision} · {plan.currency}</h3>
    <RateSummary t={t} p={plan.prices} currency={plan.currency}/>
    <div hidden={!!targets}>
      <form onSubmit={prepare}>
        <p>{t("Select up to 100 companies with matching contract currency. The first tariff can start now. Changes start next month.",
          "Ընտրեք մինչև 100 ընկերություն՝ նույն արժույթով։ Առաջին սակագինը կարող է գործել հիմա, փոփոխությունները՝ հաջորդ ամսից։",
          "Выберите до 100 компаний с той же валютой договора. Первый тариф можно включить сразу, изменения действуют со следующего месяца.")}</p>
        <input type="search" placeholder={l.company} aria-label={l.company} value={search} onChange={e=>filter(e.target.value)}/>
        {data.companies.filter(c=>selected.includes(c.id)||matches(c.name+" "+c.id,search)).map(c=>{
          const on=selected.includes(c.id),special=custom.includes(c.id);
          const reason=!c.isActive?t("Suspended","Կասեցված","Приостановлена"):!c.eligible?
            t("Subscription required","Պահանջվում է բաժանորդագրություն","Нужна подписка"):c.currency!==plan.currency?
            t("Currency mismatch","Արժույթը չի համընկնում","Другая валюта")+" · "+c.currency:plan.prices.analyticsOnly&&!c.analyticsOnly?
            t("Requires a Call Analytics only subscription","Պահանջվում է միայն Call Analytics բաժանորդագրություն","Требуется подписка только на Call Analytics"):
            plan.prices.bundle?.some(o=>o.mode!=="unavailable"&&!(o.code==="history"?c.voice:c.analytics))?
            t("Parent product required","Պահանջվում է հիմնական ապրանքը","Нужен основной продукт"):"";
          return <div className="tc-destination" key={c.id}>
            <div className="pa-row">
              <label className="tc-check"><input type="checkbox" disabled={!!reason||(!on&&selected.length>=100)} checked={on}
                onChange={()=>{choose(toggle(selected,c.id));if(on)override(custom.filter(x=>x!==c.id));}}/> {c.name} · #{c.id}</label>
              <small>{reason || source(latest(c),data,t)}</small>
              {c.isActive&&!c.eligible&&<button type="button" disabled={busy} onClick={()=>subscribe(c.id,plan.planId)}>
                {t("Set up subscription","Կարգավորել բաժանորդագրությունը","Настроить подписку")}</button>}
            </div>
            {on && <><div className="pa-row">
              <label>{l.effective}<select name={"start"+c.id} defaultValue={c.next}>
                <option value={c.next}>{month(c.next)}</option>{!c.version&&<option value={c.current}>{l.now}</option>}</select></label>
              <label className="tc-check"><input type="checkbox" checked={special} onChange={()=>override(toggle(custom,c.id))}/>{l.custom}</label>
            </div>
            {scheduled(c)&&<p className="pa-hint">{l.replace} · {source(scheduled(c),data,t)}</p>}
            {special&&<PriceFields last={plan.prices} prefix={c.id+"-"} t={t}/>}
            <BundleFields data={data} t={t} currency={plan.currency} old={plan.prices.bundle} prefix={c.id+"-"} custom={special}/></>}
          </div>;
        })}
        <div className="pa-actions"><button disabled={!selected.length||busy} className="pa-primary">{l.review} · {selected.length}</button></div>
      </form>
    </div>
    {targets&&<>
      {targets.map(a=>{
        const c=data.companies.find(v=>v.id===a.companyId)!;
        return <div key={c.id} className="tc-destination">
          <b>{c.name} · #{c.id} · {a.startPeriod===c.current?l.now:month(a.startPeriod)}</b>
          <small>{l.active} · {source(latest(c),data,t)}{scheduled(c)?" · "+l.replace+" · "+source(scheduled(c),data,t):""}</small>
          {a.overrides&&<>{custom.includes(c.id)&&<b>{l.custom}</b>}<RateSummary p={a.overrides} t={t} currency={plan.currency}/>
          <Features offers={a.overrides.bundle} t={t} currency={plan.currency}/>
          <Projection p={a.overrides} data={data} currency={plan.currency} t={t}/></>}
        </div>;
      })}
      <div className="pa-actions"><button disabled={busy} onClick={()=>review(undefined)}>{l.back}</button>
        <button className="pa-primary" disabled={busy} onClick={()=>save("/"+plan.planId+"/assign",{revision:plan.revision,targets})}>
          {t("Confirm assignment","Հաստատել նշանակումը","Подтвердить назначение")} · {targets.length}</button></div>
    </>}
  </section>;
}
function matches(value:string,q:string){return value.toLowerCase().includes(q.trim().toLowerCase());}

export function TariffManagement(props:Props){
  const {t,data,busy,save,usage,subscribe}=props;
  const l=labels(t);
  const [editor,open]=useState<Editor|undefined>(()=>{
    const plan=data.plans.find(p=>p.planId===props.initialAssignment);
    return plan&&!plan.archived&&!plan.prices.quoteOnly?{mode:"assign",plan}:undefined;
  });
  const [search,filter]=useState("");
  const [mode,localMode]=useState(props.initialPage||"catalog");
  const setMode=(next:string)=>props.navigate?props.navigate(next):localMode(next);
  const plans=data.plans.filter((p,i)=>data.plans.findIndex(x=>x.planId===p.planId)===i)
    .sort((a,b)=>a.name.localeCompare(b.name));
  const shown=plans.filter(p=>p.archived===(mode==="archive")&&matches(p.name+" "+p.category+" "+p.currency,search));
  const close=()=>props.initialAssignment&&props.navigate?props.navigate("catalog"):open(undefined);
  const selected=editor?.plan;
  if(editor?.mode==="assign"&&selected)return <div className="cm tc"><Assign {...props} plan={selected} close={close}/></div>;
  if(editor?.mode==="archive"&&selected)return <div className="cm tc"><section className="tc-card">
    <h2>{l.archive} · {selected.name}</h2><p>{t("This stops new assignments. Current and scheduled prices stay in place.",
      "Նոր նշանակումները կդադարեցվեն։ Գործող և պլանավորված գները կպահպանվեն։",
      "Новые назначения будут закрыты. Текущие и запланированные цены сохранятся.")}</p>
    <div className="pa-actions"><button disabled={busy} onClick={close}>{l.cancel}</button>
      <button className="pa-primary" disabled={busy} onClick={()=>save("",{action:"archive",planId:selected.planId,revision:selected.revision})}>
        {t("Confirm archive","Հաստատել արխիվացումը","Подтвердить архивацию")}</button></div></section></div>;
  if(editor)return <div className="cm tc"><PlanForm catalog={data} t={t} busy={busy} save={save} editor={editor} close={close}/></div>;
  const pending=data.companies.reduce((n,c)=>n+(c.options||[]).filter(a=>a.status==="request"||a.status==="trial").length,data.portal?.filter(r=>r.state==="pending").length||0);
  const sections=[["catalog",t("Tariffs","Սակագներ","Тарифы")],["services",t("Add-ons","Լրացուցիչ ծառայություններ","Дополнения")],
    ["compare",t("Tariff Comparison","Սակագների համեմատություն","Сравнение тарифов")],
    ["requests",t("Activation requests","Ակտիվացման հարցումներ","Запросы на подключение")+" · "+pending]];
  const nav=<div className="aw-local">{sections.map(([key,title])=><button key={key} aria-pressed={mode===key||(key==="catalog"&&["archive","companies"].includes(mode))}
    disabled={busy} onClick={()=>{setMode(key);filter("");}}>{title}</button>)}</div>;
  if(mode==="services"||mode==="compare"||mode==="requests")return <div className="cm tc">{nav}
    {mode==="services"?<ServiceLibrary key={data.services?.length} {...props}/>:mode==="compare"?<Comparison plans={plans} data={data} t={t}/>:<><OwnerOffers {...props} plans={plans}/><Decisions {...props}/></>}</div>;
  const list=data.companies.filter(c=>matches(c.name+" "+c.id+" "+source(latest(c),data,t)+" "+source(scheduled(c),data,t),search));
  return <div className="cm tc">{nav}
    {mode==="catalog"&&<PackageReview {...props}/>}
    <div className="pa-row">
      <div><h2>{t("Tariff catalog","Սակագների ցանկ","Каталог тарифов")}</h2>
        <p>{t("Create a plan once and assign it to multiple companies.","Ստեղծեք սակագին և նշանակեք մի քանի ընկերության։","Создайте один тариф для нескольких компаний.")}</p></div>
      <button className="pa-primary" disabled={busy} onClick={()=>open({mode:"new"})}>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8h12M8 2v12" stroke="currentColor" strokeWidth="1.7"/></svg>{l.create}</button>
    </div>
    <div className="pa-row"><div className="pa-actions">
      {[["catalog",t("Plans","Սակագներ","Тарифы"),plans.filter(p=>!p.archived).length],["companies",l.assigned,data.companies.length],
        ["archive",l.archived,plans.filter(p=>p.archived).length]].map(([id,label,count])=>
        <button key={id} aria-pressed={mode===id} disabled={busy} onClick={()=>{setMode(String(id));filter("");}}>{label} · {count}</button>)}
    </div>
    <input type="search" value={search} placeholder={t("Search","Փնտրել","Поиск")} aria-label={t("Search tariffs","Փնտրել սակագին","Поиск тарифа")}
      onChange={e=>filter(e.target.value)}/></div>
    {(mode==="companies"?!list.length:!shown.length)&&<p className="pa-hint">{!plans.length&&mode==="catalog"?
      t("Start with Standard, Business, Enterprise or Custom. Existing prices are under Company tariffs.",
        "Սկսեք Standard, Business, Enterprise կամ Custom տարբերակից։ Գործող գները՝ «Ընկերությունների սակագներ» բաժնում։",
        "Выберите Standard, Business, Enterprise или Custom. Действующие цены доступны в разделе «Тарифы компаний»."):
      t("No matching records.","Գրառում չկա։","Нет записей.")}</p>}
    {mode==="companies"?list.map(c=><article key={c.id} className="tc-card">
      <div className="pa-row"><b>{c.name} · #{c.id} {c.currency&&" · "+c.currency}</b>
        <div className="pa-actions">
          <button disabled={busy} onClick={()=>subscribe(c.id)}>{l.subscription}</button>
          <button disabled={busy} onClick={()=>usage(c.id)}>{t("View usage","Դիտել օգտագործումը","Использование")}</button>
        </div></div>
      <div className="tc-pair"><div><small>{l.active}</small>{source(latest(c),data,t)}</div>
        {scheduled(c)&&<div><small>{l.next} · {month(c.next)}</small>{source(scheduled(c),data,t)}</div>}</div>
      {!!c.history.length&&<details><summary>{l.history} · {c.history.length}</summary>
        {c.history.map(a=><div className="tc-revision" key={a.version}>
          <b>v{a.version} · {month(a.startPeriod)} · {source(a,data,t)}</b>
          <small>{new Date(a.createdAt).toLocaleString()}</small>
          <RateSummary p={a.prices} t={t} currency={a.currency}/><Features offers={a.prices.bundle} t={t} currency={a.currency}/></div>)}</details>}
    </article>):!!shown.length&&<div className="aw-catalog">
      <div className="aw-catalog-row aw-head">
        <span>{t("Tariff","Սակագին","Тариф")}</span><span>{t("Monthly fee","Ամսավճար","Абонплата")}</span>
        <span>{t("Add-ons","Լրացումներ","Дополнения")}</span><span>{t("Companies","Ընկերություններ","Компании")}</span>
        <span>{t("Actions","Գործողություններ","Действия")}</span>
      </div>
      {shown.map(p=>{
      const versions=data.plans.filter(x=>x.planId===p.planId);
      const assigned=data.companies.filter(c=>latest(c)?.planId===p.planId||scheduled(c)?.planId===p.planId);
      const action=(key:"edit"|"archive"|"copy"|"assign")=><button className={key==="assign"?"pa-primary":""}
        disabled={busy} onClick={()=>open({mode:key,plan:p})}>{l[key]}</button>;
      return <article className="aw-plan" key={p.planId}>
        <div className="aw-catalog-row"><div><b>{p.name}</b> <span className="pa-badge aw-muted">{p.category}</span>
          <small>{p.currency} · v{p.revision} · {new Date(p.createdAt).toLocaleDateString()}</small></div>
          <span>{p.prices.quoteOnly?t("Quote","Ըստ առաջարկի","По запросу"):p.prices.activeMonthFee.toLocaleString()+" "+p.currency}</span>
          <span>{p.prices.bundle?.filter(o=>o.mode==="included").length??0} {t("included","ներառված","включено")}</span>
          <span data-label={t("Companies","Ընկերություններ","Компании")}>{assigned.length||t("Unassigned","Չնշանակված","Не назначен")}</span>
          <div className="pa-actions">{!p.archived&&action("edit")}{action("copy")}{!p.archived&&<>{action("archive")}{!p.prices.quoteOnly&&action("assign")}</>}</div></div>
        <details className="aw-plan-details"><summary>{t("Rates & add-ons","Գներ և լրացումներ","Ставки и дополнения")}</summary>
        <RateSummary p={p.prices} currency={p.currency} t={t}/>
        <Features offers={p.prices.bundle} t={t} currency={p.currency}/></details>
        <div className="tc-pair">
          <details><summary>{l.history} · {versions.length}</summary>
            {versions.map(v=><div className="tc-revision" key={v.revision}>
              <b>v{v.revision} · {v.name} · {v.category} · {v.currency}{v.archived&&" · "+l.archived}</b>
              <small>{new Date(v.createdAt).toLocaleString()}</small>
              <RateSummary p={v.prices} currency={v.currency} t={t}/><Features offers={v.prices.bundle} t={t} currency={v.currency}/></div>)}</details>
          <details><summary>{l.assigned} · {assigned.length}</summary>
            {assigned.map(c=><div key={c.id} className="tc-revision">
              <b>{c.name} · #{c.id}</b>
              {latest(c)?.planId===p.planId&&<small>{l.active} · {source(latest(c),data,t)}</small>}
              {scheduled(c)?.planId===p.planId&&<small>{l.next} · {month(c.next)} · {source(scheduled(c),data,t)}</small>}</div>)}</details>
        </div>
      </article>;
    })}</div>}
  </div>;
}

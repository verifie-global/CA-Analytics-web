import {useState,type FormEvent} from "react";
import {month} from "./Commercial";
import {AddOnCosts,type AddOnPanel} from "./AddOnCosts";
import "./finance.css";

type T=(en:string,hy:string,ru:string)=>string;
type Values={analytics:number;voice:number;fixed:number;total:number};
type Row={companyId:number;name:string;source:string;number?:string;analytics:number;voice:number;fees:number;revenue:number;
  forecast:number|null;costs:Values|null;costSource:string|null;costPeriod:number|null;costRevision:number|null;
  profit:number|null;margin:number|null;audioMinutes:number;voiceMinutes:number;sessions:number;review:number;unpriced:number};
export type FinanceReport={period:number;currency:string;asOf:string;rows:Row[];unscopedCompanies:number;
  open:{companyId:number;name:string;number:string;due:string;balance:number;overdue:boolean}[];
  renewals:{companyId:number;name:string;plan:string;end:string;days:number}[];trend:{period:number;revenue:number}[];
  outstanding:number;overdue:number;invoiced:number;provisional:number;revenue:number;fees:number;analytics:number;voice:number;
  forecast:number|null;missing:number;actual:number;costs:number|null;profit:number|null;grossMargin:number|null};
type Line={code:string;analytics:number;voice:number;fixed:number};
type Version={companyId:number;period:number;revision:number;label:string;lines:Line[];createdAt:string;actorId:number};
export type CostView={addons?:AddOnPanel|null;companyId:number;currency:string;period:number;kind:string;revision:number;codes:string[];
  effective:Version|null;versions:Version[]};
export type FinanceQuery={companyId:number;currency:string;period:number;kind:string};
type Result={cost:Values|null;plans:{name:string;revision:number;voiceUnit:string;totalCost?:number|null;revenue:number;profit:number|null;margin:number|null}[]};
type Base={t:T;busy:boolean;query:FinanceQuery;change:(q:FinanceQuery)=>void};
const display=(n?:number|null,places=2)=>n==null?"—":n.toLocaleString(undefined,{maximumFractionDigits:places});
const pct=(n:number|null)=>n==null?"—":display(n)+"%";
const tone=(n:number|null)=>n==null?"":n<0?"fn-loss":n>0?"fn-positive":"";
export function defaultFinance():FinanceQuery{
  const now=new Date();
  return {period:now.getFullYear()*100+now.getMonth()+1,currency:"AMD",companyId:1,kind:"rates"};
}

function labels(t:T):Record<string,string>{
  return {
    title:t("Financial Overview","Ֆինանսական ակնարկ","Финансовый обзор"),
    manage:t("Cost Management","Ծախսերի կառավարում","Управление затратами"),
    company:t("Company","Ընկերություն","Компания"),currency:t("Currency","Արժույթ","Валюта"),
    month:t("Service month","Ծառայության ամիս","Месяц услуг"),
    revenue:t("Net revenue","Զուտ հասույթ","Чистая выручка"),cost:t("Cost","Ծախս","Затраты"),
    profit:t("Gross profit","Համախառն շահույթ","Валовая прибыль"),margin:t("Gross margin","Մարժա","Маржа"),
    forecast:t("Month-end forecast","Ամսվա կանխատեսում","Прогноз на месяц"),
    fees:t("Active-month fees","Ակտիվ ամսվա վճարներ","Плата за активный месяц"),
    issued:t("Invoiced","Հաշվարկված","Выставлено"),draft:t("Draft","Սևագիր","Черновик"),
    metered:t("Metered","Չափված","По объёму"),unpriced:t("Unpriced","Առանց սակագնի","Без тарифа"),
    provisional:t("Provisional","Նախնական","Предварительно"),
    outstanding:t("Outstanding","Չվճարված","К оплате"),overdue:t("Overdue","Ժամկետանց","Просрочено"),
    actual:t("Actual expenses","Փաստացի ծախսեր","Фактические расходы"),
    rates:t("Estimated costs","Գնահատված ծախսեր","Оценка затрат"),
    default:t("Default rates","Հիմնական գներ","Базовые ставки"),
    override:t("Company rates","Ընկերության գներ","Ставки компании"),
    missing:t("Cost data needed","Լրացրեք ծախսերը","Нужны данные о затратах"),
    review:t("Review","Ստուգել","Проверить"),back:t("Back","Հետ","Назад"),
    save:t("Save costs","Պահպանել ծախսերը","Сохранить затраты"),
    fixed:t("Monthly fixed","Ամսական ֆիքսված","В месяц"),
    model:t("Cost basis","Հաշվարկի հիմք","Основа расчёта"),
    empty:t("No records for this selection.","Տվյալներ չկան։","Нет данных по выбранным условиям."),
    compare:t("Compare tariffs","Համեմատել սակագները","Сравнить тарифы"),
    stt:t("Speech recognition","Խոսքի ճանաչում","Распознавание речи"),
    diarization:t("Diarization","Խոսնակների տարանջատում","Диаризация"),
    redaction:t("PII redaction","Տվյալների քողարկում","Обезличивание"),
    llm:t("Language models","Լեզվային մոդելներ","Языковые модели"),
    tts:t("Speech synthesis","Խոսքի սինթեզ","Синтез речи"),gpu:"GPU",
    infrastructure:t("Infrastructure","Ենթակառուցվածք","Инфраструктура"),
    storage:t("Storage","Պահեստավորում","Хранение"),telephony:t("Telephony","Հեռախոսակապ","Телефония")
  };
}

function Filters({t,busy,query:q,change,companies}:Base&{companies?:{id:number;name:string}[]}){
  const l=labels(t);
  const [input,set]=useState(month(q.period));
  return <div className="fn-filters">
    <label>{l.month}<input type="month" min="2000-01" max={companies&&q.kind==="rates"?"2200-12":month(defaultFinance().period)}
      value={input} disabled={busy} onBlur={()=>set(month(q.period))} onChange={e=>{
        const n=Number(e.target.value.replace("-",""));set(e.target.value);
        if(e.target.validity.valid&&n>=200001&&n!==q.period)change({...q,period:n});
      }}/></label>
    <label>{l.currency}<select value={q.currency} disabled={busy} onChange={e=>change({...q,currency:e.target.value})}>
      {["AMD","USD","EUR","RUB","GBP","GEL"].map(c=><option key={c}>{c}</option>)}</select></label>
    {companies&&<>
      <label>{l.company}<select value={q.companyId} disabled={busy} onChange={e=>{
        const id=Number(e.target.value);change({...q,companyId:id,kind:id===1?"rates":q.kind});}}>
        <option value={1}>{l.default}</option>{companies.filter(c=>c.id>1).map(c=><option key={c.id} value={c.id}>{c.name} · #{c.id}</option>)}
      </select></label>
      <label>{l.model}<select value={q.kind} disabled={busy} onChange={e=>change({...q,kind:e.target.value})}>
        <option value="rates">{l.rates}</option><option disabled={q.companyId===1||q.period>defaultFinance().period} value="actual">{l.actual}</option>
      </select></label>
    </>}
  </div>;
}

function Tile({title,value,note,style=""}:{title:string;value:string;note:string;style?:string}){
  return <div className={"fn-tile "+style}><small>{title}</small><strong>{value}</strong><small>{note}</small></div>;
}

export function FinancialOverview(props:Base&{report:FinanceReport;exportFile:()=>void;costs:(id:number)=>void;bill:(id:number,allMonths?:boolean)=>void}){
  const {report:r,t,busy}=props,l=labels(t);
  const [query,filter]=useState("");
  const [sort,order]=useState("profit");
  const [selected,expand]=useState<number>();
  const high=Math.max(...r.trend.map(p=>p.revenue),1);
  const rows=r.rows.filter(c=>(c.name+" "+c.companyId).toLowerCase().includes(query.trim().toLowerCase())).sort((a,b)=>{
    if(sort==="sales")return b.revenue-a.revenue;
    if(a.profit==null||b.profit==null)return Number(a.profit==null)-Number(b.profit==null);
    return sort==="loss"?a.profit-b.profit:b.profit-a.profit;
  });
  const problems=r.rows.reduce((n,c)=>n+c.review+c.unpriced,0);
  const openCost=(id:number)=><button disabled={busy} onClick={()=>props.costs(id)}>{l.manage}</button>;
  const net=t("Before tax, after credits","Մինչև հարկերը, ճշգրտումներից հետո","Без налога, после корректировок");
  return <div className="fn">
    <div className="pa-row"><h2>{l.title} · {r.currency}</h2>
      <div className="pa-actions"><button disabled={busy} onClick={props.exportFile}>↓ Excel</button>{openCost(1)}</div></div>
    <div className="pa-row"><Filters {...props}/><small>{t("All companies","Բոլոր ընկերությունները","Все компании")} · {new Date(r.asOf).toLocaleString()}</small></div>
    <div className="fn-grid">
      <Tile title={l.revenue} value={display(r.revenue)} note={net} style="fn-accent"/>
      <Tile title={l.cost} value={display(r.costs)} note={l.actual+" · "+r.actual+" / "+r.rows.length}/>
      <Tile title={l.profit} value={display(r.profit)} note={l.margin+" · "+pct(r.grossMargin)} style={tone(r.profit)}/>
      <Tile title={l.forecast} value={display(r.forecast)} note={t("At current usage pace","Ըստ ընթացիկ տեմպի","По текущему темпу")}/>
    </div>
    {!r.rows.length&&<p className="pa-hint">{t("No company data for this month and currency. Costs and margin are unavailable.","Այս ամսվա և արժույթի համար տվյալներ չկան։ Ծախսերն ու մարժան հասանելի չեն։","Нет данных для этого месяца и валюты. Расходы и маржа недоступны.")}</p>}
    {r.rows.length>0&&r.grossMargin==null&&r.profit!=null&&r.revenue===0&&<small>{t("Margin is undefined when revenue is zero.","Զրոյական հասույթի դեպքում մարժան չի հաշվարկվում։","При нулевой выручке маржа не рассчитывается.")}</small>}
    <div className="fn-inline">
      <span>{l.issued} <b>{display(r.invoiced)}</b></span>
      <span>{l.provisional} <b>{display(r.provisional)}</b></span>
      <span>{l.fees} (MRR*) <b>{display(r.fees)}</b></span>
    </div>
    <small>{t("Revenue includes unissued estimates. *Fees depend on rated activity. The forecast projects measured units across calendar days and reapplies tiers and allowances.",
      "Հասույթը ներառում է նախնական հաշվարկը։ *Վճարները կախված են օգտագործումից։ Կանխատեսումը կիրառում է սակագները ամսվա գնահատված ծավալի նկատմամբ։",
      "Выручка включает предварительные суммы. *Плата зависит от активности. Прогноз по календарным дням учитывает ступени и лимиты.")}</small>
    {(r.missing>0||r.unscopedCompanies>0||problems>0)&&<div className="pa-hint">
      {r.missing>0&&<div>{l.missing} · {r.missing} — {t("Portfolio profit is hidden until costs are complete.","Ընդհանուր շահույթը կցուցադրվի ծախսերը լրացնելուց հետո։","Прибыль по портфелю появится после заполнения затрат.")}</div>}
      {problems>0&&<div>{t("Unpriced or flagged events","Չգնահատված կամ ստուգման ենթակա դեպքեր","Без ставки или требуют проверки")} · {problems}</div>}
      {r.unscopedCompanies>0&&<div>{t("Companies excluded without a currency","Առանց արժույթի բացառված ընկերություններ","Исключены компании без валюты")} · {r.unscopedCompanies}</div>}
    </div>}
    <div className="fn-pair">
      <section><h3>{t("Net invoiced by service month","Հաշիվներն ըստ ամսվա","Выставлено по месяцам")}</h3>
        <div className="fn-trend">{r.trend.map(p=><div key={p.period} title={month(p.period)+" · "+display(p.revenue)+" "+r.currency}>
          <b>{display(p.revenue)}</b><div><i style={{height:100*p.revenue/high+"%"}}/></div><small>{month(p.period).slice(2)}</small>
        </div>)}</div></section>
      <section><h3>{t("Revenue by product","Հասույթն ըստ ծառայության","Выручка по продуктам")}</h3>
        {([["Call Analytics",r.analytics],["Voice Agents",r.voice],[l.fees,r.fees]] as const).map(([name,v])=>
          <div className="fn-bar" key={name}><div className="pa-row"><span>{name}</span><b>{display(v)}</b></div>
            <div><i style={{width:(r.revenue>0?100*v/r.revenue:0)+"%"}}/></div></div>)}</section>
    </div>
    <section>
      <div className="pa-row"><h3>{t("Company profitability","Շահութաբերությունն ըստ ընկերության","Прибыльность компаний")}</h3>
        <div className="pa-actions"><input type="search" aria-label={l.company} placeholder={l.company} value={query} onChange={e=>filter(e.target.value)}/>
          <select aria-label={t("Sort","Տեսակավորում","Сортировка")} value={sort} onChange={e=>order(e.target.value)}>
            <option value="profit">{t("Highest profit","Առավելագույն շահույթ","Больше прибыли")}</option>
            <option value="loss">{t("Lowest profit","Նվազագույն շահույթ","Меньше прибыли")}</option>
            <option value="sales">{l.revenue}</option></select></div></div>
      {rows.length===0&&<p className="pa-hint">{l.empty}</p>}
      {!!rows.length&&<div className="fn-list">
        <div className="fn-row fn-head">{[l.company,l.revenue,l.cost,l.profit,l.margin].map(x=><span key={x}>{x}</span>)}</div>
        {rows.map(c=><article key={c.companyId}>
          <button className="fn-row" aria-expanded={selected===c.companyId} onClick={()=>expand(selected===c.companyId?undefined:c.companyId)}>
            <span><b>{selected===c.companyId?"−":"+"} {c.name}</b><small>{l[c.source]} · #{c.companyId}</small></span>
            <span><small>{l.revenue}</small>{display(c.revenue)}</span>
            <span><small>{l.cost}</small>{display(c.costs?.total)}<em>{!c.costs?l.missing:c.costSource==="actual"?l.actual:l.rates}</em></span>
            <strong className={tone(c.profit)}><small>{l.profit}</small>{display(c.profit)}</strong>
            <span className={tone(c.margin)}><small>{l.margin}</small>{pct(c.margin)}</span>
          </button>
          {selected===c.companyId&&<div className="fn-detail">
            <div className="fn-inline"><b>{c.number||l[c.source]}</b><span>Call Analytics · {display(c.audioMinutes,4)} min</span>
              <span>Voice Agents · {display(c.voiceMinutes,4)} AI min · {c.sessions} {t("sessions","սեսիա","сессий")}</span>
              <span>{l.review} · {c.review}</span><span>{l.unpriced} · {c.unpriced}</span></div>
            <div className="fn-inline"><span>{l.revenue}</span><b>Call Analytics {display(c.analytics)}</b><b>Voice Agents {display(c.voice)}</b><b>{l.fees} {display(c.fees)}</b></div>
            {c.costs&&<><div className="fn-inline"><span>{l.cost}</span><b>Call Analytics {display(c.costs.analytics)}</b>
              <b>Voice Agents {display(c.costs.voice)}</b><b>{l.fixed} {display(c.costs.fixed)}</b></div>
              <small>{l[c.costSource==="company"?"override":c.costSource!]} · {month(c.costPeriod!)} · v{c.costRevision}</small></>}
            <div className="pa-row"><b>{l.forecast} · {display(c.forecast)}</b><div className="pa-actions">
              {openCost(c.companyId)}<button disabled={busy} onClick={()=>props.bill(c.companyId)}>{t("Invoices","Հաշիվներ","Счета")}</button></div></div>
          </div>}
        </article>)}
      </div>}
    </section>
    <div className="fn-pair">
      <section><h3>{t("Open invoices","Չվճարված հաշիվներ","Открытые счета")}</h3>
        <small>{t("All months, including tax","Բոլոր ամիսները՝ ներառյալ հարկերը","За все месяцы с налогом")}</small>
        <div className="fn-inline"><span>{l.outstanding} <b>{display(r.outstanding)}</b></span>
          <span>{l.overdue} <b className={r.overdue?"fn-loss":""}>{display(r.overdue)}</b></span></div>
        {!r.open.length&&<p>{l.empty}</p>}
        {r.open.map(x=><div className="pa-row fn-item" key={x.number}>
          <button disabled={busy} onClick={()=>props.bill(x.companyId,true)}>{x.name} · {x.number}</button>
          <span className={x.overdue?"fn-loss":""}>{display(x.balance)}<small>{x.due}</small></span></div>)}
      </section>
      <section><h3>{t("Renewals in the next 90 days","Առաջիկա 90 օրում ավարտվող պայմանագրեր","Продления в ближайшие 90 дней")}</h3>
        <small>{t("Current contracts and trials","Գործող և փորձնական պայմանագրեր","Договоры и пробные периоды")}</small>
        {!r.renewals.length&&<p>{l.empty}</p>}
        {r.renewals.map(c=><div key={c.companyId} className="pa-row fn-item">
          <b>{c.name}<small>{c.plan}</small></b><span>{c.end}<small>{c.days} {t("days left","օր է մնացել","дн. осталось")}</small></span></div>)}
      </section>
    </div>
  </div>;
}

function Comparison({t,busy,compare}:{t:T;busy:boolean;compare:(v:object,done:(r:Result)=>void)=>void}){
  const l=labels(t);
  const [sim,set]=useState<Result>();
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const data=new FormData(e.currentTarget);
    compare({audioMinutes:Number(data.get("audio")),voiceMinutes:Number(data.get("voice")),sessions:Number(data.get("sessions")),outcomes:Number(data.get("outcomes")),
      calls:Number(data.get("calls")),alerts:Number(data.get("alerts")),executions:Number(data.get("executions"))},set);
  }
  return <section>
    <h3>{l.compare}</h3>
    <p>{t("Use saved rates to test the latest catalog plans. No assignments or invoices are created.",
      "Համեմատեք սակագները պահպանված ծախսերով։ Նշանակումներ կամ հաշիվներ չեն ստեղծվում։",
      "Сравните последние тарифы по сохранённым ставкам. Без назначений и выставления счетов.")}</p>
    <small>{t("Use billable minutes after rounding and linked discounts. Estimates use the entered minutes for costs.",
      "Մուտքագրեք վճարվող րոպեները կլորացումից և զեղչից հետո։ Ծախսերը հաշվվում են մուտքագրված րոպեներով։",
      "Укажите минуты после округления и скидок. Затраты оцениваются по введённым минутам.")}</small>
    <form onSubmit={submit} onChange={()=>set(undefined)} className="fn-sim">
      {([["audio",t("Audio minutes","Աուդիո րոպեներ","Минуты аудио")],["voice",t("AI processing minutes","AI մշակման րոպեներ","Минуты обработки ИИ")],["sessions",t("Engaged sessions","Ակտիվ սեսիաներ","Сессии с ответом")],["outcomes",t("Successful actions","Հաջող գործողություններ","Успешные действия")],["calls",t("Checked calls","Ստուգված զանգեր","Проверенные звонки")],["alerts",t("Alerts","Ահազանգեր","Оповещения")],["executions",t("Workflow executions","Հոսքերի գործարկումներ","Запуски процессов")]]).map(([k,v])=>
        <label key={k}>{v}<input type="number" name={k} min={0} max={1000000000} step={1} defaultValue={0} required disabled={busy}/></label>)}
      <button disabled={busy} className="pa-primary">{t("Calculate","Հաշվել","Рассчитать")}</button>
    </form>
    {sim&&<>{!sim.cost&&<p className="pa-hint">{l.missing}</p>}
      {!sim.plans.length&&<p>{l.empty}</p>}
      {sim.plans.map(p=><div className="fn-item fn-inline" key={p.name}>
        <b>{p.name} · v{p.revision} · {p.voiceUnit==="outcome"?t("Action","Գործողություն","Действие"):p.voiceUnit==="session"?t("Session","Սեսիա","Сессия"):"AI min"}</b>
        <span>{l.revenue} <b>{display(p.revenue)}</b></span><span>{l.cost} <b>{display(p.totalCost===undefined?sim.cost?.total:p.totalCost)}</b></span>
        <span>{l.profit} <b className={tone(p.profit)}>{display(p.profit)}</b></span><span>{l.margin} <b>{pct(p.margin)}</b></span></div>)}</>}
  </section>;
}

function ReadLines({lines,t}:{lines:Line[];t:T}){
  const l=labels(t);
  return <div className="fn-lines"><div><b>{l.cost}</b><b>Call Analytics</b><b>Voice Agents</b><b>{l.fixed}</b></div>
    {lines.map(v=><div key={v.code}><span>{l[v.code]}</span><span>{display(v.analytics,6)}</span>
      <span>{display(v.voice,6)}</span><span>{display(v.fixed)}</span></div>)}</div>;
}

export function CostManagement(props:Base&{view:CostView;companies:{id:number;name:string}[];saved:boolean;
  saveAddon:(v:object)=>void;save:(v:object)=>void;compare:(v:object,done:(r:Result)=>void)=>void;overview:()=>void}){
  const {t,view:v,busy,save}=props,l=labels(t);
  const actual=v.kind==="actual";
  const last=v.versions[0]||(!actual?v.effective:null);
  const [draft,set]=useState<{label:string;lines:Line[]}>();
  const scope=v.companyId===1?l.default:props.companies.find(c=>c.id===v.companyId)?.name+" · #"+v.companyId;
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const f=new FormData(e.currentTarget);
    set({label:String(f.get("label")).trim(),lines:v.codes.map(code=>({code,analytics:Number(f.get(code+"analytics")),
      voice:Number(f.get(code+"voice")),fixed:Number(f.get(code+"fixed"))}))});
  }
  const units=actual?[t("Analytics total","Վերլուծության գումար","Аналитика за месяц"),t("Voice total","Ձայնային ծառայության գումար","Голос за месяц"),l.fixed]:
    [t("Per audio min","Աուդիո րոպեի գին","За минуту аудио"),t("Per AI min","AI րոպեի գին","За минуту ИИ"),l.fixed];
  return <div className="fn">
    <div className="pa-row"><h2>{l.manage} · {v.currency}</h2><button disabled={busy} onClick={props.overview}>{l.title}</button></div>
    <Filters {...props} companies={props.companies}/>
    {props.saved&&<p role="status" className="pa-hint">{t("Cost version saved.","Ծախսերը պահպանված են։","Версия затрат сохранена.")}</p>}
    {v.companyId===1?<div className="pa-hint">{t("Select a customer to view add-on costs and model usage.",
      "Հավելումների ծախսերն ու մոդելների օգտագործումը տեսնելու համար ընտրեք ընկերություն։",
      "Выберите компанию для просмотра расходов по дополнениям и использования моделей.")}</div>:
      v.addons?<AddOnCosts t={t} currency={v.currency} panel={v.addons} busy={busy} save={props.saveAddon}/>:
      <small>{t("Add-on costs require a customer contract, its currency and a current or past month.",
        "Ընտրեք պայմանագիր ունեցող ընկերություն, պայմանագրի արժույթը և ընթացիկ կամ անցած ամիսը։",
        "Расходы доступны для компании с договором в валюте договора за текущий или прошедший месяц.")}</small>}
    <section>
      <div className="pa-row"><h3>{scope} · {month(v.period)}</h3>
        <span className="pa-badge">{actual?l.actual:v.companyId===1?l.default:l.override}</span></div>
      <p>{actual?t("Enter verified monthly expenses before tax, once per category. The whole month replaces the estimate for this company only.",
        "Մուտքագրեք հաստատված ամսական ծախսերը՝ առանց հարկերի։ Տվյալ ամսվա գնահատականը կփոխարինվի միայն այս ընկերության համար։",
        "Введите подтверждённые расходы за месяц без налогов. Они полностью заменят оценку за месяц для этой компании."):
        t("Rates apply from this month until replaced. Multiply by all measured minutes, including trials and included units. Fixed amounts apply per company each month. Company rates take priority over defaults.",
        "Գները գործում են ընտրված ամսից մինչև փոխարինումը, բոլոր չափված րոպեների համար։ Ֆիքսված արժեքը յուրաքանչյուր ընկերության համար է։ Ընկերության գները գերակայում են։",
        "Ставки действуют с выбранного месяца до замены для всех измеренных минут, включая пробные и включённые. Фиксированные затраты учитываются на компанию. Индивидуальные ставки приоритетны.")}</p>
      <small>{t("Telephony has no connected-call meter yet. Use allocated expenses. Cost edits affect internal reports only.",
        "Հեռախոսային ժամանակը դեռ չի չափվում։ Նշեք բաշխված ծախսը։ Փոփոխությունները միայն ներքին հաշվետվությունների համար են։",
        "Время телефонного соединения пока не измеряется. Введите распределённые затраты. Изменения влияют только на внутренние отчёты.")}</small>
      {!last&&!actual&&<small>{t("No effective rates. Review costs before saving.","Գործող գներ չկան։ Պահպանելուց առաջ ստուգեք ծախսերը։","Нет действующих ставок. Проверьте расходы перед сохранением.")}</small>}
      {last&&<div className="pa-hint">{actual?l.actual:last.companyId===1?l.default:l.override} · {month(last.period)} · v{last.revision} · {last.label}</div>}
      <div hidden={!!draft}>
        <form onSubmit={submit}>
          <label>{t("Source or provider reference","Աղբյուր կամ մատակարար","Источник или поставщик")}<input required maxLength={100} name="label" defaultValue={v.versions[0]?.label||""}/></label>
          <div className="fn-lines"><div><b>{l.cost}</b>{units.map(u=><b key={u}>{u}</b>)}</div>
            {v.codes.map(code=>{
              const values=last?.lines.find(x=>x.code===code);
              return <div key={code}><b>{l[code]}</b>
                {(["analytics","voice","fixed"] as const).map((k,i)=>
                  <input type="number" min={0} max={1000000000} step={actual||k==="fixed"?0.01:0.000001} required key={k}
                    aria-label={l[code]+" · "+units[i]} name={code+k} defaultValue={values?.[k]??0}/>)}</div>;
            })}
          </div>
          <div className="pa-row"><small>{t("Zero means no cost. Enter each expense only once.","Զրոն նշանակում է ծախսի բացակայություն։ Յուրաքանչյուր ծախս նշեք մեկ անգամ։","Ноль означает отсутствие затрат. Не дублируйте расходы.")}</small>
            <button disabled={busy} className="pa-primary">{l.review}</button></div>
        </form>
      </div>
      {draft&&<><b>{draft.label} · v{v.revision+1} · {v.currency}</b>
        <ReadLines lines={draft.lines} t={t}/>
        <div className="pa-actions"><button disabled={busy} onClick={()=>set(undefined)}>{l.back}</button>
          <button className="pa-primary" disabled={busy} onClick={()=>save({...props.query,...draft,revision:v.revision})}>{l.save}</button></div></>}
      {v.versions.length>0&&<details><summary>{t("Version history","Տարբերակների պատմություն","История версий")} · {v.versions.length}</summary>
        {v.versions.map(x=><details className="fn-item" key={x.revision}><summary>v{x.revision} · {x.label} · #{x.actorId} · {new Date(x.createdAt).toLocaleString()}</summary>
          <ReadLines lines={x.lines} t={t}/></details>)}</details>}
    </section>
    {!actual&&<Comparison t={t} busy={busy} compare={props.compare}/>}
  </div>;
}

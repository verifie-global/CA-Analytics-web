import {useState, type FormEvent} from "react";
import type {Statement} from "./Commercial";
import "./usageMonitor.css";

type Translate = (en:string,hy:string,ru:string)=>string;
type Gauge = {code:string;used:number;limit:number;level:number};
export type Monitor = {revision:number;amount:number|null;pause:boolean;graceDays:number;pauseOn:string|null;
  paused:boolean;forecast:number|null;gauges:Gauge[];spikes:string[]};
export type MonitoredCompany = {id:number;name:string;period:number;currency?:string;monitor:Monitor|null;
  status:string;isActive:boolean;review:number;audio:number;voice:number;spend:number|null};
type Common = {t:Translate;busy:boolean};
const num=(n:number)=>n.toLocaleString(undefined,{maximumFractionDigits:2});
const cost=(n?:number|null,c?:string)=>n==null?"—":num(n)+" "+(c??"");
const projected=(m:Monitor)=>m.amount!=null && m.forecast!=null && m.forecast>=m.amount;

function words(t:Translate):Record<string,string>{
  return {
    analytics:t("Included audio minutes","Ներառված աուդիո րոպեներ","Включённые аудиоминуты"),
    voice:t("Included AI minutes","Ներառված AI րոպեներ","Включённые минуты ИИ"),
    outcomes:t("Included actions","Ներառված գործողություններ","Включённые действия"),
    engaged:t("Included engaged sessions","Ներառված ներգրավված սեսիաներ","Включённые сессии с диалогом"),
    uploads:t("Submitted calls","Ներկայացված զանգեր","Отправленные звонки"),
    audio:t("Submitted audio minutes","Ներկայացված աուդիո րոպեներ","Загруженные аудиоминуты"),
    sessions:t("Started sessions","Սկսված սեսիաներ","Начатые сессии"),
    spend:t("Monthly budget","Ամսական բյուջե","Месячный бюджет"),
    forecast:t("Projected charges","Կանխատեսվող վճար","Прогноз начислений"),
    risk:t("Projected to reach budget","Սպասվում է բյուջեի սահմանին հասնել","Прогноз достижения бюджета"),
    paused:t("New work paused","Նոր հարցումները կասեցված են","Новые запросы приостановлены"),
    pauseOn:t("Pause from","Կասեցնել սկսած","Приостановка с"),
    spike:t("Usage spike","Օգտագործման կտրուկ աճ","Скачок использования"),
    review:t("Check usage","Ստուգել օգտագործումը","Проверить расход"),
    details:t("Tariffs & usage","Սակագներ և օգտագործում","Тарифы и использование"),
    noTariff:t("No tariff","Առանց սակագնի","Без тарифа"),
    title:t("Usage monitoring","Օգտագործման մշտադիտարկում","Мониторинг использования"),
    budget:t("Budget alerts","Բյուջեի ծանուցումներ","Оповещения о бюджете"),
    thresholds:t("Warnings appear here at 70%, 90% and 100%. Estimates exclude tax.",
      "Զգուշացումները ցուցադրվում են 70%, 90% և 100% շեմերին։ Գումարները չեն ներառում հարկերը։",
      "Предупреждения появляются здесь при 70%, 90% и 100%. Суммы без налогов."),
    analyticsSpike:t("Audio minutes","Աուդիո րոպեներ","Аудиоминуты"),
    voiceSpike:t("AI minutes","AI րոպեներ","Минуты ИИ"),
    engagedSpike:t("Engaged sessions","Ներգրավված սեսիաներ","Сессии с диалогом"),
    suspended:t("Suspended","Կասեցված","Приостановлено")
  };
}

function Attention({m,t}:{m:Monitor;t:Translate}) {
  const l=words(t);
  return <div className="um-signals" role="status">
    {m.paused?<b>{l.paused}</b>:m.pauseOn?<b>{l.pauseOn} · {m.pauseOn}</b>:projected(m)?<b>{l.risk}</b>:null}
    {m.spikes.map(code=><b key={code}>{l.spike} · {l[code+"Spike"]}</b>)}
  </div>;
}

function warnings(m:Monitor){
  return m.gauges.filter(g=>g.level>0).sort((a,b)=>b.level-a.level);
}
function score(r:MonitoredCompany){
  const m=r.monitor;
  return Math.max(r.review?1:0,m?.paused?110:0,m?.spikes.length?95:0,m&&projected(m)?80:0,m?warnings(m)[0]?.level??0:0);
}

export function Monitoring({rows,t,busy,open,ledger}:Common & {ledger?:(id:number,period:number,review:boolean)=>void;rows:MonitoredCompany[];open:(id:number)=>void}){
  const l=words(t),[filter,set]=useState(""),[issues,only]=useState(false);
  const list=rows.filter(r=>(!issues||score(r)>0)&&(r.name+" #"+r.id).toLowerCase().includes(filter.trim().toLowerCase()))
    .sort((a,b)=>score(b)-score(a)||a.name.localeCompare(b.name));
  return <div className="fn um">
    <div className="pa-row"><div><h2>{l.title}</h2><p>{l.thresholds}</p></div>
      <button disabled={busy} aria-pressed={issues} onClick={()=>only(!issues)}>
        {t("Needs attention","Ուշադրություն է պահանջվում","Требуют внимания")} · {rows.filter(score).length}</button></div>
    <div className="pa-row">
      <input type="search" aria-label={t("Search companies","Որոնել ընկերություններ","Поиск компаний")}
        value={filter} onChange={e=>set(e.target.value)} placeholder={t("Company or ID","Ընկերություն կամ ID","Компания или ID")}/>
      <small>{t("Current service month in each company’s time zone. Refresh to update.",
        "Ընթացիկ ամիսը՝ ընկերության ժամային գոտով։ Թարմացրեք տվյալները։","Текущий месяц по времени компании. Обновите для пересчёта.")}</small>
    </div>
    {list.length===0&&<p className="pa-hint">{t("No matching companies.","Համապատասխան ընկերություն չկա։","Компании не найдены.")}</p>}
    {list.map(r=><section key={r.id}>
      <div className="pa-row"><div><h3>{r.name} · #{r.id}</h3>
        <small>{String(r.period).slice(0,4)}-{String(r.period).slice(4)}{!r.isActive&&" · "+l.suspended}</small></div>
        <div className="pa-actions"><button disabled={busy} onClick={()=>open(r.id)}>{l.details}</button>
        {ledger&&<button disabled={busy} onClick={()=>ledger(r.id,r.period,r.review>0)}>{r.review?t("Review events","Ստուգել դեպքերը","Проверить события"):t("Usage ledger","Օգտագործման մատյան","Журнал использования")}</button>}</div></div>
      <div className="um-grid">{[ [l.analyticsSpike,num(r.audio)],[l.voiceSpike,num(r.voice)],
        [t("Rated charges","Հաշվարկված վճար","Начислено"),r.spend==null?l.noTariff:cost(r.spend,r.currency)],
        [l.forecast,cost(r.monitor?.forecast,r.currency)],[l.spend,cost(r.monitor?.amount,r.currency)] ].map(([label,value])=>
          <div key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
      {r.review>0&&<b className="um-alert">{l.review} · {r.review}</b>}
      {r.monitor&&<><Attention m={r.monitor} t={t}/><div className="um-signals">{warnings(r.monitor).map(g=>
        <span key={g.code} data-level={g.level}>{l[g.code]} · {g.limit===0?t("No allowance","Չի թույլատրվում","Нет доступного лимита"):g.level+"%+"}</span>)}</div></>}
    </section>)}
  </div>;
}

export function BudgetPanel({s,m,t,busy,save}:Common & {s:Statement;m:Monitor;save?:(data:unknown)=>void}){
  const l=words(t),[edit,set]=useState(false),[value,amount]=useState(m.amount?.toString()??""),
    [pause,stop]=useState(m.pause),[days,grace]=useState(String(m.graceDays)),[review,confirm]=useState(false);
  const limit=value===""?null:Number(value);
  function cancel(){set(false);confirm(false);amount(m.amount?.toString()??"");stop(m.pause);grace(String(m.graceDays))}
  function submit(e:FormEvent){
    e.preventDefault();
    if(!review){confirm(true);return}
    save?.({revision:m.revision,contractVersion:s.contractVersion,tariffVersion:s.tariff?.version,
      period:s.period,currency:s.currency,amount:limit,pause:limit!=null&&pause,graceDays:limit!=null&&pause?Number(days):0});
  }
  const advisory=t("Warnings only","Միայն զգուշացումներ","Только предупреждения");
  const hard=t("Pause new uploads and voice sessions","Կասեցնել նոր վերբեռնումներն ու ձայնային սեսիաները","Приостановить новые загрузки и голосовые сессии");
  const off=t("No spending limit","Առանց ծախսի սահմանաչափի","Без лимита расходов");
  const graceLabel=t("Grace period in local calendar days","Արտոնյալ օրերի քանակ","Льготный период в календарных днях");
  return <section className="um um-panel">
    <div className="pa-row"><div><h3>{l.budget}</h3><p>{l.thresholds}</p></div>
      {save&&s.tariff&&!edit&&<button disabled={busy} onClick={()=>set(true)}>{t("Edit budget","Փոխել բյուջեն","Изменить бюджет")}</button>}</div>
    <div className="um-summary"><span>{l.spend} · <b>{m.amount==null?off:cost(m.amount,s.currency)}</b></span>
      <span>{l.forecast} · <b>{cost(m.forecast,s.currency)}</b></span></div>
    {m.amount!=null&&<small>{m.pause?hard+" · "+graceLabel+" · "+m.graceDays:advisory}</small>}
    <Attention m={m} t={t}/>
    {m.spikes.length>0&&<small>{t("Today is at least 3× the previous seven days’ average.",
      "Այսօրվա ցուցանիշը առնվազն 3 անգամ գերազանցում է նախորդ 7 օրերի միջինը։","Сегодня не менее чем в 3 раза выше среднего за предыдущие 7 дней.")}</small>}
    <div className="um-grid">{m.gauges.map(g=><div key={g.code} data-level={g.level}>
      <small>{l[g.code]}</small><strong>{num(g.used)} / {num(g.limit)}{g.code==="spend"?" "+s.currency:""}</strong>
      {g.limit>0&&<progress aria-label={l[g.code]} max={g.limit} value={Math.min(g.used,g.limit)}/>}
      {g.level>0&&<b>{g.limit===0?t("No allowance","Չի թույլատրվում","Нет доступного лимита"):g.level+"%+"}</b>}
    </div>)}</div>
    {edit&&save&&<form onSubmit={submit}>
      <p>{t("The monthly limit repeats until changed. Clear the amount to turn it off.",
        "Սահմանաչափը կրկնվում է ամեն ամիս։ Անջատելու համար ջնջեք գումարը։","Лимит повторяется ежемесячно. Очистите сумму для отключения.")}</p>
      {!review?<div className="um-fields">
        <label>{l.spend} · {s.currency}<input type="number" step=".01" min=".01" max="1000000000000"
          value={value} onChange={e=>amount(e.target.value)}/></label>
        <label>{t("At 100%","100%-ի դեպքում","При 100%")}<select disabled={!value} value={value&&pause?"pause":"warn"} onChange={e=>stop(e.target.value==="pause")}>
          <option value="warn">{advisory}</option><option value="pause">{hard}</option></select></label>
        {value&&pause&&<label>{graceLabel}<input type="number" required min={0} max={31} value={days} onChange={e=>grace(e.target.value)}/></label>}
      </div>:<strong>{limit==null?off:cost(limit,s.currency)+" · "+(pause?hard+" · "+graceLabel+" · "+days:advisory)}</strong>}
      {pause&&value&&<p className="pa-hint">{t("Applies after rated charges reach the limit and grace ends. In-flight work can finish and exceed the budget. Resets next month.",
        "Գործում է շեմին հասնելուց և արտոնյալ ժամկետի ավարտից հետո։ Ընթացիկ աշխատանքը կարող է գերազանցել բյուջեն։ Վերականգնվում է հաջորդ ամիս։",
        "Действует после достижения лимита и окончания льготного периода. Текущие задачи могут превысить бюджет. Сброс в начале месяца.")}</p>}
      <div className="pa-actions">
        <button type="button" disabled={busy} onClick={cancel}>{t("Cancel","Չեղարկել","Отмена")}</button>
        {review&&<button type="button" disabled={busy} onClick={()=>confirm(false)}>{t("Back","Հետ","Назад")}</button>}
        <button type="submit" className="pa-primary" disabled={busy}>{review?t("Save budget","Պահպանել բյուջեն","Сохранить бюджет"):t("Review budget","Ստուգել բյուջեն","Проверить бюджет")}</button>
      </div>
    </form>}
  </section>;
}

import { useState, type FormEvent } from "react";
import type { AppSettings } from "./types";
import "./commercial.css";
import {BudgetPanel, type Monitor} from "./UsageMonitor";

type T = (en:string, hy:string, ru:string)=>string;
export type Step = {after:number;rate:number};
export type Prices = {analyticsTiers?:Step[]|null;voiceTiers?:Step[]|null;analyticsRate:number;analyticsIncluded:number;voiceUnit:"minute"|"session";voiceRate:number;
  voiceIncluded:number;discount:number;activeMonthFee:number};
type Card = {version:number;contractVersion:number;startPeriod:number;currency:string;createdAt:string;prices:Prices};
type Units = {audioMs:number;processingMs:number;sessions:number};
type Row = Units & {day:string;status:string;channel:string;events:number;tariffVersion:number;contractVersion:number};
export type Statement = {monitor?:Monitor|null;companyId:number;period:number;current:number;next:number;timeZone:string;currency?:string;
  contractVersion:number;plan:string;canPrice:boolean;version:number;tariff?:Card;history?:Card[];rated:Units;
  amounts?:{audio:number;voice:number;fee:number;discount:number;total:number};rows:Row[]};
type Person = {id:string|number;email:string;fullName:string;role:string;isActive?:boolean;expiresAt?:string;groupId?:string};
export type Members = {invitations:Person[];users:Person[];groups:{id:string;name:string}[]};
type Shared = {t:T;busy:boolean};
export function month(n:number){return String(n).slice(0,4)+"-"+String(n).slice(4);}
const num=(n:number)=>n.toLocaleString(undefined,{maximumFractionDigits:6});
const money=(n:number)=>n.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
const minutes=(ms:number)=>num(ms/60000);
function words(t:T) {
  return {
    unit:t("Voice unit","Ձայնային միավոր","Единица тарификации"),
    minute:t("AI processing minute","AI մշակման րոպե","Минута обработки ИИ"),
    session:t("Engaged session","Ակտիվ սեսիա","Сессия с ответом"),
    analyticsRate:t("Rate per audio minute","Մեկ աուդիո րոպեի գին","Цена минуты аудио"),
    analyticsIncluded:t("Included audio minutes","Ներառված աուդիո րոպեներ","Включённые минуты аудио"),
    voiceRate:t("Rate per voice unit","Ձայնային միավորի գին","Цена за единицу"),
    voiceIncluded:t("Included voice units","Ներառված ձայնային միավորներ","Включённые единицы"),
    activeMonthFee:t("Fee per active month","Ակտիվ ամսվա վճար","Плата за активный месяц"),
    discount:t("Discount (%)","Զեղչ (%)","Скидка (%)"),
    effective:t("Effective from","Ուժի մեջ է","Начало действия"),
    audio:t("Audio minutes","Աուդիո րոպեներ","Минуты аудио"),
    sessions:t("Engaged sessions","Ակտիվ սեսիաներ","Сессии с ответом"),
    processing:t("AI processing minutes","AI մշակման րոպեներ","Минуты обработки ИИ"),
    total:t("Estimated total","Նախնական գումար","Предварительный итог"),
    tariff:t("Tariff","Սակագին","Тариф"),cancel:t("Cancel","Չեղարկել","Отмена"),
    status:t("Status","Կարգավիճակ","Статус"),channel:t("Channel","Ալիք","Канал"),
    day:t("Date","Ամսաթիվ","Дата"), period:t("Month","Ամիս","Месяц"),
    review:t("Review changes","Ստուգել փոփոխությունները","Проверить изменения")
  };
}

export function RateSummary({p,t,currency}:{p:Prices;t:T;currency:string}) {
  const l=words(t);
  return <div className="cm-prices">
    <div><strong>Call Analytics</strong><span>{l.analyticsIncluded} · {num(p.analyticsIncluded)}</span>
      <span>{l.analyticsRate} · {num(p.analyticsRate)} {currency}</span><TierList steps={p.analyticsTiers} t={t} currency={currency}/></div>
    <div><strong>Voice Agents · {l[p.voiceUnit]}</strong><span>{l.voiceIncluded} · {num(p.voiceIncluded)}</span>
      <span>{l.voiceRate} · {num(p.voiceRate)} {currency}</span><TierList steps={p.voiceTiers} t={t} currency={currency}/></div>
    <div><strong>{l.activeMonthFee} · {num(p.activeMonthFee)} {currency}</strong>
      <span>{l.discount} · {num(p.discount)}</span></div>
  </div>;
}

export function readPrices(data:FormData,prefix=""):Prices {
  const n=(k:string)=>Number(data.get(prefix+k));
  function tiers(key:string){
    const rates=data.getAll(prefix+key+"Rate");
    const steps=data.getAll(prefix+key+"After").map((v,i)=>({after:Number(v),rate:Number(rates[i])}));
    return steps.length?steps:undefined;
  }
  return {analyticsRate:n("analyticsRate"),analyticsIncluded:n("analyticsIncluded"),voiceUnit:data.get(prefix+"voiceUnit")==="minute"?"minute":"session",
    voiceRate:n("voiceRate"),voiceIncluded:n("voiceIncluded"),discount:n("discount"),activeMonthFee:n("activeMonthFee"),
    analyticsTiers:tiers("analyticsTiers"),voiceTiers:tiers("voiceTiers")};
}

function Tiers({list,t,name,unit}:{list?:Step[]|null;t:T;name:string;unit:string}){
  const [rows,update]=useState(()=> (list||[]).map((s,i)=>({...s,id:i})));
  const [next,advance]=useState(rows.length);
  return <div className="tc-tiers">
    {rows.length>0 && <small>{t("After the included allowance, each new rate applies only to units above its threshold.",
      "Ներառված քանակից հետո նոր գինը կիրառվում է միայն շեմը գերազանցող միավորների համար։",
      "После включённого объёма каждая ставка применяется только к единицам сверх порога.")}</small>}
    {rows.map((r,i)=><div className="tc-step" key={r.id}>
      <label>{t("After","Շեմ","Сверх")} · {unit}<input required type="number" name={name+"After"} min={i?rows[i-1].after+1:1}
        step={1} max={1000000000} defaultValue={r.after||""} onChange={e=>update(rows.map(a=>a===r?{...a,after:Number(e.target.value)}:a))}/></label>
      <label>{t("New unit rate","Նոր միավորի գին","Новая ставка")}<input required type="number" name={name+"Rate"} min={0}
        max={1000000000} step={0.000001} defaultValue={r.rate<0?"":r.rate}/></label>
      <button type="button" onClick={()=>update(rows.filter(a=>a!==r))}>{t("Remove","Հեռացնել","Убрать")}</button>
    </div>)}
    {rows.length<5 && <button type="button" onClick={()=>{update([...rows,{after:0,rate:-1,id:next}]);advance(next+1);}}>
      + {t("Add volume tier","Ավելացնել ծավալային շեմ","Добавить ступень")} · {unit}</button>}
  </div>;
}

export function TierList({steps,t,currency}:{steps?:Step[]|null;t:T;currency:string}){
  if(!steps?.length)return null;
  return <div className="tc-rates">{t("After allowance","Ներառված քանակից հետո","Сверх включённого объёма")}
    {steps.map(s=><span key={s.after}>&gt; {num(s.after)} · {num(s.rate)} {currency}</span>)}</div>;
}

export function PriceFields({last,t,prefix=""}:{last?:Prices;t:T;prefix?:string}) {
  const l=words(t);
  const [unit,setUnit]=useState(last?.voiceUnit || "session");
  function input(k:Exclude<keyof Prices,"voiceUnit"|"analyticsTiers"|"voiceTiers">) {
    const integer=k.endsWith("Included");
    return <label>{l[k]}<input required name={prefix+k} type="number" min={0}
      max={k==="discount"?100:1000000000} step={integer?1:k==="discount"?0.01:0.000001}
      defaultValue={last?.[k] ?? (k.endsWith("Rate")?"":0)}/></label>;
  }
  return <>
      <fieldset><legend>Call Analytics</legend><div className="sub-grid two">{input("analyticsIncluded")}{input("analyticsRate")}</div>
        <Tiers list={last?.analyticsTiers} t={t} unit={l.audio} name={prefix+"analyticsTiers"}/></fieldset>
      <fieldset><legend>Voice Agents</legend><div className="sub-grid">
        <label>{l.unit}<select name={prefix+"voiceUnit"} value={unit} onChange={e=>setUnit(e.target.value as Prices["voiceUnit"])}>
        <option value="session">{l.session}</option><option value="minute">{l.minute}</option></select></label>
        {input("voiceIncluded")}{input("voiceRate")}</div>
        <small>{t("API and widget only. Count the first successful user turn once per session, or the measured server processing time for successful turns. Excludes idle time and phone simulations.",
          "Միայն API և վիջեթ։ Հաշվվում է առաջին հաջող պատասխանը մեկ անգամ կամ հաջող պատասխանների մշակման ժամանակը։ Սպասումն ու թեստային զանգերը բացառվում են։",
          "Только API и виджет. Учитывается первая успешная реплика за сессию или время обработки успешных реплик на сервере. Простой и имитации звонков исключены.")}</small>
        <Tiers list={last?.voiceTiers} t={t} unit={l[unit]} name={prefix+"voiceTiers"}/></fieldset>
      <div className="sub-grid two">{input("activeMonthFee")}{input("discount")}
      </div>
  </>;
}

export function TariffForm({s,busy,t,save,close}:Shared & {s:Statement;save:(v:unknown)=>void;close:()=>void}) {
  const last=s.history?.[0]?.prices;
  const l=words(t);
  const [draft,setDraft]=useState<{prices:Prices;startPeriod:number}>();
  function review(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data=new FormData(e.currentTarget);
    setDraft({startPeriod:Number(data.get("startPeriod")),prices:readPrices(data)});
  }
  return <div className="sub-editor cm-form">
    <h3>{l.tariff} · v{s.version+1} · {s.currency}</h3>
    <p>{t("Each month, included units are used first. The fee applies only in months with rated usage. The discount applies to the subtotal. No invoices or payments are created.",
      "Սկզբում օգտագործվում են ամսական ներառված միավորները։ Վճարը գործում է միայն սակագնով հաշվարկված օգտագործման ամիսներին։ Զեղչը կիրառվում է ընդհանուր գումարին։ Հաշիվ կամ վճարում չի ստեղծվում։",
      "Сначала расходуются включённые единицы. Абонентская плата действует только в месяцах с тарифицируемой активностью. Скидка применяется ко всей сумме. Счета и платежи не создаются.")}</p>
    <div hidden={!!draft}><form onSubmit={review}>
      <PriceFields last={last} t={t}/>
      <div>
        <label>{l.effective}<select name="startPeriod" defaultValue={s.next}>
          <option value={s.next}>{month(s.next)}</option>
          {s.version===0 && <option value={s.current}>{t("Now · future usage only","Հիմա · միայն հետագա օգտագործումը","Сейчас · только будущие операции")}</option>}
        </select></label></div>
      <div className="pa-actions"><button type="button" onClick={close}>{l.cancel}</button><button className="pa-primary">{l.review}</button></div>
    </form></div>
    {draft && <><RateSummary p={draft.prices} t={t} currency={s.currency!}/>
      <p className="pa-hint">{l.effective} · {draft.startPeriod===s.current?t("Now","Հիմա","Сейчас"):month(draft.startPeriod)} · {s.timeZone}
        {s.history?.[0]?.startPeriod===s.next && t(" · Replaces the scheduled tariff"," · Փոխարինում է պլանավորված սակագինը"," · Заменяет запланированный тариф")}</p>
      <div className="pa-actions"><button disabled={busy} onClick={()=>setDraft(undefined)}>{t("Edit","Խմբագրել","Изменить")}</button>
        <button disabled={busy} className="pa-primary" onClick={()=>save({...draft,version:s.version,contractVersion:s.contractVersion})}>
          {t("Save tariff","Պահպանել սակագինը","Сохранить тариф")}</button></div></>}
  </div>;
}

function exportUsage(s:Statement) {
  // Only numeric values, dates and server-defined enums. Never export customer content.
  const rows=["day,channel,status,contract_version,tariff_version,events,audio_ms,engaged_sessions,processing_ms",
    ...s.rows.map(r=>[r.day,r.channel,r.status,r.contractVersion,r.tariffVersion,r.events,r.audioMs,r.sessions,r.processingMs].join(","))];
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([rows.join("\r\n")],{type:"text/csv;charset=utf-8"}));
  a.download="usage-"+s.companyId+"-"+s.period+".csv";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

export function Usage({s,t,busy,load,save,budget}:Shared & {s:Statement;budget?:(data:unknown)=>void;load:(n:number)=>void;save?:(v:unknown)=>void}) {
  const [editing,setEditing]=useState(false);
  const l=words(t);
  const status:Record<string,string>={review:t("Missing duration","Տևողությունը բացակայում է","Нет длительности"),
    unpriced:t("No tariff","Առանց սակագնի","Без тарифа"),trial:t("Trial","Փորձնական","Пробный период"),
    excluded:t("Excluded","Բացառված","Исключено"),rated:t("Rated","Հաշվարկված","Тарифицировано")};
  const a=s.amounts;
  const cost=(v?:number)=>v==null?"—":money(v)+" "+s.currency;
  const sum=(key:keyof Units)=>s.rows.reduce((v,row)=>v+row[key],0);
  const pending=s.rows.reduce((n,row)=>n+(row.status==="review"?row.events:0),0);
  const p=s.tariff?.prices;
  const allowance=(n:number,max:number)=><><small>{num(n)} / {num(max)} {t("included","ներառված","включено")}</small>
    {max>0 && <progress max={max} value={Math.min(n,max)}/>}</>;
  if(editing && save) return <TariffForm s={s} t={t} busy={busy} save={save} close={()=>setEditing(false)}/>;
  return <div className="cm">
    <div className="pa-row"><div><h2>{t("Usage and costs","Օգտագործում և ծախսեր","Использование и расходы")}</h2>
      <small>{s.timeZone} · {s.tariff?"v"+s.tariff.version:status.unpriced}</small></div>
      <div className="pa-actions">
        <input aria-label={l.period} type="month" value={month(s.period)} min="2000-01" max={month(s.next)}
          disabled={busy} onChange={e=>{const value=Number(e.target.value.replace("-",""));if(value>=200001 && value<=s.next)load(value);}}/>
        <button disabled={busy || !s.rows.length} onClick={()=>exportUsage(s)}>↓ CSV</button>
        {save && s.canPrice && <button className="pa-primary" disabled={busy} onClick={()=>setEditing(true)}>
          {s.version?t("Schedule tariff","Պլանավորել սակագին","Запланировать тариф"):t("Set tariff","Սահմանել սակագին","Задать тариф")}</button>}
      </div>
    </div>
    {save && !s.canPrice && <p className="pa-hint">{t("Assign a subscription before setting a tariff.","Նախ նշանակեք բաժանորդագրություն։","Сначала назначьте подписку.")}</p>}
    {pending>0 && <p role="alert">{status.review} · {pending} · {status.excluded}</p>}
    <div className="cm-stats">
      <div><span>Call Analytics</span><strong>{minutes(sum("audioMs"))}</strong><small>{l.audio}</small>
        {p && allowance(s.rated.audioMs/60000,p.analyticsIncluded)}</div>
      <div><span>Voice Agents</span><strong>{num(sum("sessions"))}</strong><small>{l.sessions}</small>
        {p?.voiceUnit==="session" && allowance(s.rated.sessions,p.voiceIncluded)}</div>
      <div><span>Voice Agents</span><strong>{minutes(sum("processingMs"))}</strong><small>{l.processing}</small>
        {p?.voiceUnit==="minute" && allowance(s.rated.processingMs/60000,p.voiceIncluded)}</div>
      <div><span>{l.total}</span><strong>{cost(a?.total)}</strong><small>{t("Estimate before tax","Առանց հարկի","Оценка до налога")}</small></div>
    </div>
    {s.monitor && s.period===s.current && <BudgetPanel key={s.companyId+"-"+s.period+"-"+s.monitor.revision}
      s={s} m={s.monitor} t={t} busy={busy} save={budget}/>}
    {p && a && <><RateSummary p={p} t={t} currency={s.tariff!.currency}/>
      <div className="cm-math"><span>Call Analytics <b>{cost(a.audio)}</b></span><span>Voice Agents <b>{cost(a.voice)}</b></span>
      <span>{l.activeMonthFee} <b>{cost(a.fee)}</b></span><span>{l.discount} <b>−{cost(a.discount)}</b></span></div></>}
    <p>{t("Totals include all measured usage. Only rated rows contribute to cost. Audio is measured on completion. AI time covers successful API and widget turns, excluding idle time and phone simulations.",
      "Ցուցադրված է բոլոր չափված օգտագործումը։ Արժեքին մասնակցում են միայն հաշվարկված տողերը։ Ձայնը չափվում է ավարտին, AI-ի ժամանակը՝ API-ի և վիջեթի հաջող հարցումների համար՝ առանց սպասման և փորձնական զանգերի։",
      "Показано всё использование. В стоимость входят только тарифицированные строки. Аудио учитывается при завершении. Время ИИ включает обработку успешных реплик API и виджета, без простоя и симуляций звонков.")}</p>
    {s.history && s.history.length>0 && <details className="cm-history"><summary>{t("Tariff history","Սակագների պատմություն","История тарифов")} · {s.history.length}</summary>
      {s.history.map(c=><div key={c.version}><b>v{c.version} · {l.effective} {month(c.startPeriod)}</b> · {new Date(c.createdAt).toLocaleString()}
        <RateSummary p={c.prices} t={t} currency={c.currency}/></div>)}</details>}
    {s.rows.length===0?<p className="pa-hint">{t("No usage recorded for this month.","Այս ամսվա օգտագործում չկա։","За этот месяц нет данных.")}</p>:
      <div className="pa-scroll"><table><thead><tr>{[l.day,l.channel,l.status,l.tariff,l.audio,l.sessions,l.processing].map(k=><th key={k}>{k}</th>)}</tr></thead>
        <tbody>{s.rows.map((r,i)=><tr key={i}><td>{r.day}</td><td>{r.channel==="analytics"?"Call Analytics":r.channel==="api"?"API":"Widget"}</td>
          <td>{status[r.status]}</td><td>{r.tariffVersion?"v"+r.tariffVersion:"—"}</td><td>{minutes(r.audioMs)}</td><td>{r.sessions}</td><td>{minutes(r.processingMs)}</td></tr>)}</tbody>
      </table></div>}
  </div>;
}

export function CustomerUsage({settings,locale}:{settings:AppSettings;locale:string}) {
  const [s,set]=useState<Statement>();
  const [error,fail]=useState(false);
  const [busy,wait]=useState(false);
  const t:T=(en,hy,ru)=>locale==="hy"?hy:locale==="ru"?ru:en;
  async function load(period?:number) {
    wait(true);fail(false);
    try {
      const res=await fetch(settings.baseUrl.replace(/\/+$/,"")+"/api/companies/"+encodeURIComponent(settings.companyId)+"/usage"+(period?"?period="+period:""),
        {headers:{Authorization:"Bearer "+settings.accessToken},redirect:"error",cache:"no-store"});
      if(!res.ok)throw Error();
      set(await res.json());
    } catch {fail(true);} finally {wait(false);}
  }
  return <section className="pa"><div className="pa-card">
    <button disabled={busy} onClick={()=>void load(s?.period)}>{s?t("Refresh usage","Թարմացնել","Обновить"):t("View usage and costs","Օգտագործում և ծախսեր","Использование и расходы")}</button>
    {error && <p role="alert">{t("Unable to load usage.","Տվյալները հասանելի չեն։","Не удалось загрузить данные.")}</p>}
    {s && <Usage s={s} t={t} busy={busy} load={load}/>}
  </div></section>;
}

export function MemberPanel({data,busy,t,active,create,revoke}: Shared & {data:Members;active:boolean;
  create:(v:unknown)=>void;revoke:(id:string)=>void}) {
  const [admin,setAdmin]=useState(false);
  const [draft,setDraft]=useState<{email:string;fullName:string;role:string;locale:string;groupId:string|null}>();
  const user=t("Standard user","Օգտատեր","Пользователь");
  const manager=t("Company admin","Ընկերության ադմինիստրատոր","Администратор компании");
  const group=t("Access group","Մուտքի խումբ","Группа доступа");
  const name=t("Full name","Անուն ազգանուն","Имя и фамилия");
  const empty=t("No group · assign later","Առանց խմբի · նշանակել ավելի ուշ","Без группы · назначить позже");
  function review(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d=new FormData(e.currentTarget);
    const get=(k:string)=>String(d.get(k)||"").trim();
    setDraft({email:get("email"),fullName:get("fullName"),locale:get("locale"),role:admin?"Admin":"User",groupId:get("groupId")||null});
  }
  return <div className="cm sub-editor">
    {active && <><h3>{t("Invite a company user","Հրավիրել օգտատիրոջ","Пригласить пользователя")}</h3>
      <div hidden={!!draft}><form onSubmit={review}>
        <div className="sub-grid">
          <label>{name}<input required name="fullName" maxLength={200} autoComplete="off"/></label>
          <label>Email<input required type="email" name="email" maxLength={254} autoComplete="off"/></label>
          <label>{t("Language","Լեզու","Язык")}<select name="locale"><option value="en">English</option><option value="hy">Հայերեն</option><option value="ru">Русский</option></select></label>
          <label>{t("Role","Դեր","Роль")}<select value={admin?"Admin":"User"} onChange={e=>setAdmin(e.target.value==="Admin")}>
            <option value="User">{user}</option><option value="Admin">{manager}</option></select></label>
          {!admin && <label>{group}<select name="groupId"><option value="">{empty}</option>{data.groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
        </div>
        <small>{admin?t("Full control of this company only.","Միայն այս ընկերության ամբողջական կառավարում։","Полное управление только этой компанией."):
          t("Choose a group for permissions. Assign agents in User Management after activation.",
            "Ընտրեք հասանելիության խումբ։ Ակտիվացումից հետո նշանակեք օպերատորներին։","Выберите группу прав. После активации назначьте операторов в управлении пользователями.")}</small>
        <div className="pa-actions"><button disabled={busy} className="pa-primary">{t("Review invitation","Ստուգել հրավերը","Проверить приглашение")}</button></div>
      </form></div>
      {draft && <><div className="pa-hint"><b>{draft.fullName} · {draft.email}</b><p>{admin?manager:user+" · "+(data.groups.find(g=>g.id===draft.groupId)?.name || empty)}</p>
        {t("Share the single-use link privately. The recipient sets their password within 24 hours. No email is sent automatically.",
          "Հղումը փոխանցեք անձնական եղանակով։ Օգտատերը սահմանում է գաղտնաբառը 24 ժամում։ Նամակ ինքնաշխատ չի ուղարկվի։",
          "Передайте одноразовую ссылку лично. Получатель создаст пароль в течение 24 часов. Письмо автоматически не отправляется.")}</div>
        <div className="pa-actions"><button disabled={busy} onClick={()=>setDraft(undefined)}>{t("Edit","Խմբագրել","Изменить")}</button>
          <button disabled={busy} className="pa-primary" onClick={()=>create(draft)}>{t("Create invitation","Ստեղծել հրավեր","Создать приглашение")}</button></div></>}
    </>}
    <h3>{t("Invitations","Հրավերներ","Приглашения")} · {data.invitations.length}</h3>
    {data.invitations.map(i=><div className="cm-person" key={i.id}>
      <div><b>{i.fullName}</b><small>{i.email}</small></div>
      <div>{i.role==="Admin"?manager:user}<small>{Date.parse(i.expiresAt!)<=Date.now()?t("Expired","Ժամկետանց","Истекло"):t("Expires","Ավարտ","Истекает")} · {new Date(i.expiresAt!).toLocaleString()}</small></div>
      <button className="pa-danger" disabled={busy} onClick={()=>revoke(String(i.id))}>{t("Revoke","Չեղարկել","Отозвать")}</button>
    </div>)}
    <h3>{t("Company users","Ընկերության օգտատերեր","Пользователи компании")} · {data.users.length}</h3>
    {data.users.map(u=><div className="cm-person" key={u.id}><div><b>{u.fullName}</b><small>{u.email}</small></div>
      <span>{u.role==="Admin"?manager:user}</span><span className={"pa-badge "+(u.isActive?"active":"suspended")}>
        {u.isActive?t("Active","Ակտիվ","Активен"):t("Inactive","Անգործուն","Неактивен")}</span></div>)}
  </div>;
}

import { addOnRows, type AddOnFees } from "./AddOns";
import { useState, type FormEvent } from "react";
import "./commercial.css";
import {BudgetPanel, type Monitor} from "./UsageMonitor";

type T = (en:string, hy:string, ru:string)=>string;
export type Step = {after:number;rate:number};
export type Prices = {bundle?:import("./ServiceProducts").Offer[];analyticsOnly?:boolean;quoteOnly?:boolean;includedVat?:number;analyticsTiers?:Step[]|null;voiceTiers?:Step[]|null;analyticsRate:number;analyticsIncluded:number;voiceUnit:"minute"|"session"|"outcome";
  audioStep?:number;voiceStep?:number;audioMinimum?:number;voiceMinimum?:number;
  linkedAnalytics?:"separate"|"included"|"discount";linkedDiscount?:number;voiceRate:number;
  voiceIncluded:number;discount:number;activeMonthFee:number};
type Card = {version:number;contractVersion:number;startPeriod:number;currency:string;createdAt:string;prices:Prices};
type Units = {audioMs:number;processingMs:number;sessions:number};
type Row = Units & {rawAudio?:number;rawVoice?:number;rawSessions?:number;day:string;status:string;channel:string;events:number;tariffVersion:number;contractVersion:number};
export type Statement = {monitor?:Monitor|null;companyId:number;period:number;current:number;next:number;timeZone:string;currency?:string;
  contractVersion:number;plan:string;canPrice:boolean;version:number;tariff?:Card;history?:Card[];rated:Units;
  amounts?:{services?:import("./ServiceProducts").Line[];addOns?:AddOnFees|null;gross?:number;audio:number;voice:number;fee:number;discount:number;total:number};rows:Row[]};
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
    outcome:t("Successful action","Հաջող գործողություն","Успешное действие"),
    separate:t("Separate billing","Առանձին վճարում","Отдельная оплата"),
    included:t("Included","Ներառված է","Включено"),
    linked:t("Analytics on Voice Agent calls","Ձայնային գործակալի զանգերի վերլուծություն","Аналитика звонков голосового агента"),
    step:t("Billing increment (s)","Հաշվարկի քայլ (վրկ)","Шаг тарификации (с)"),
    exact:t("Exact time","Ճշգրիտ ժամանակ","Точное время"),
    minimum:t("Minimum (s)","Նվազագույն (վրկ)","Минимум (с)"),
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
  const timing=(step=0,min=0)=>(step||min)?<span>{l.step} · {step||l.exact} · {l.minimum} · {min}</span>:null;
  if(p.analyticsOnly) return <div className="cm-prices">
    <div><strong>Call Analytics</strong>
      <span>{num(p.analyticsIncluded)}{p.quoteOnly?"+":""} {l.audio}</span>
      <span>{t("Exact duration","Փաստացի տևողություն","Фактическая длительность")}</span></div>
    {p.quoteOnly ? <div><strong>{t("By quotation","Ըստ առաջարկի","По запросу")}</strong>
      <span>{t("Set prices before assigning.","Նախ սահմանեք գները։","Укажите цены перед назначением.")}</span></div>
    : <div><strong>{t("Monthly fee","Ամսավճար","Абонентская плата")} · {num(p.activeMonthFee)} {currency}</strong>
      {p.analyticsIncluded>0 && <span>{t("Per minute at full usage","Մեկ րոպեն ամբողջ ծավալն օգտագործելիս","За минуту при полном использовании")} · {money(p.activeMonthFee/p.analyticsIncluded)} {currency}</span>}
      <span>{p.analyticsIncluded?t("Extra minute","Լրացուցիչ րոպե","Минута сверх пакета"):l.analyticsRate} · {num(p.analyticsRate)} {currency}</span></div>}
    <div><strong>{t("VAT included","Ներառյալ ԱԱՀ","Включая НДС")} · {p.includedVat}%</strong>
      {p.activeMonthFee>0 && <span>{t("Fixed even without usage","Ֆիքսված է նաև առանց օգտագործման","Начисляется даже без использования")}</span>}</div>
  </div>;
  return <div className="cm-prices">
    <div><strong>Call Analytics</strong><span>{l.analyticsIncluded} · {num(p.analyticsIncluded)}</span>
      <span>{l.analyticsRate} · {num(p.analyticsRate)} {currency}</span>{timing(p.audioStep,p.audioMinimum)}
      <span>{l.linked} · {p.linkedAnalytics==="discount"?"−"+p.linkedDiscount+"%":l[p.linkedAnalytics??"separate"]}</span>
      <TierList steps={p.analyticsTiers} t={t} currency={currency}/></div>
    <div><strong>Voice Agents · {l[p.voiceUnit]}</strong><span>{l.voiceIncluded} · {num(p.voiceIncluded)}</span>
      <span>{l.voiceRate} · {num(p.voiceRate)} {currency}</span>{timing(p.voiceStep,p.voiceMinimum)}<TierList steps={p.voiceTiers} t={t} currency={currency}/></div>
    <div><strong>{l.activeMonthFee} · {num(p.activeMonthFee)} {currency}</strong>
      <span>{l.discount} · {num(p.discount)}</span></div>
  </div>;
}

export function readPrices(data:FormData,prefix=""):Prices {
  const n=(k:string)=>Number(data.get(prefix+k));
  const model=data.get(prefix+"model");
  if(model==="analytics"||model==="quote") return {
    analyticsOnly:true,quoteOnly:model==="quote",includedVat:n("includedVat"),
    analyticsIncluded:n("analyticsIncluded"),analyticsRate:n("analyticsRate"),activeMonthFee:n("activeMonthFee"),
    voiceUnit:"session",voiceIncluded:0,voiceRate:0,discount:0
  };
  function tiers(key:string){
    const rates=data.getAll(prefix+key+"Rate");
    const steps=data.getAll(prefix+key+"After").map((v,i)=>({after:Number(v),rate:Number(rates[i])}));
    return steps.length?steps:undefined;
  }
  return {analyticsRate:n("analyticsRate"),analyticsIncluded:n("analyticsIncluded"),voiceUnit:data.get(prefix+"voiceUnit") as Prices["voiceUnit"],
    audioStep:n("audioStep"),voiceStep:n("voiceStep"),audioMinimum:n("audioMinimum"),voiceMinimum:n("voiceMinimum"),
    linkedAnalytics:data.get(prefix+"linkedAnalytics") as Prices["linkedAnalytics"],linkedDiscount:n("linkedDiscount"),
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

export function PriceFields({last,t,prefix="",catalog=false}:{last?:Prices;t:T;prefix?:string;catalog?:boolean}) {
  const [model,choose]=useState(last?.quoteOnly?"quote":last?.analyticsOnly?"analytics":"combined");
  const l=words(t);
  const [unit,setUnit]=useState(last?.voiceUnit || "session");
  const [link,setLink]=useState(last?.linkedAnalytics??"separate");
  function timing(kind:"audio"|"voice"){
    return <div className="sub-grid two">
      <label>{l.step}<select name={prefix+kind+"Step"} defaultValue={last?.[kind==="audio"?"audioStep":"voiceStep"]??0}>
        <option value="0">{l.exact}</option>{[1,6,15,30,60].map(n=><option key={n} value={n}>{n}</option>)}</select></label>
      <label>{l.minimum}<input required name={prefix+kind+"Minimum"} type="number" min="0" max="3600" step="1"
        defaultValue={last?.[kind==="audio"?"audioMinimum":"voiceMinimum"]??0}/></label>
    </div>
  }
  function input(k:"analyticsRate"|"analyticsIncluded"|"voiceRate"|"voiceIncluded"|"discount"|"activeMonthFee") {
    const integer=k.endsWith("Included");
    return <label>{l[k]}<input required name={prefix+k} type="number" min={0}
      max={k==="discount"?100:1000000000} step={integer?1:k==="discount"?0.01:0.000001}
      defaultValue={last?.[k] ?? (k.endsWith("Rate")?"":0)}/></label>;
  }
  return <>
      <label>{t("Pricing model","Գնագոյացման մոդել","Модель расчёта")}
        <select name={prefix+"model"} value={model} onChange={e=>choose(e.target.value)}>
          <option value="combined">Call Analytics + Voice Agents</option>
          <option value="analytics">Call Analytics · {t("Fixed or pay as you go","Ֆիքսված կամ ըստ օգտագործման","Пакет или по факту")}</option>
          {catalog && <option value="quote">Call Analytics · {t("By quotation","Ըստ առաջարկի","По запросу")}</option>}
        </select>
      </label>
      {model!=="combined"?<fieldset key="analytics"><legend>Call Analytics</legend>
        <div className="sub-grid two">
          <label>{model==="quote"?t("Starting minutes","Նվազագույն րոպեներ","Минимум минут"):l.analyticsIncluded}
            <input name={prefix+"analyticsIncluded"} type="number" min="0" max="1000000000" required defaultValue={last?.analyticsIncluded??0}/></label>
          <label>{t("Included VAT (%)","Ներառված ԱԱՀ (%)","Включённый НДС (%)")}
            <input name={prefix+"includedVat"} type="number" step=".01" min="0" max="100" required defaultValue={last?.includedVat??20}/></label>
          {model==="analytics" && <>
            <label>{t("Monthly fee","Ամսավճար","Абонентская плата")}
              <input name={prefix+"activeMonthFee"} type="number" step=".01" min="0" max="1000000000" required defaultValue={last?.activeMonthFee??0}/></label>
            <label>{l.analyticsRate}
              <input name={prefix+"analyticsRate"} type="number" step=".000001" min=".000001" max="1000000000" required defaultValue={last?.analyticsRate||""}/></label>
          </>}
        </div>
        <small>{t("Prices include VAT. The fixed fee applies even without usage. Extra minutes use exact duration. For pay as you go, enter zero for both fee and allowance.",
        "Գները ներառում են ԱԱՀ։ Ամսավճարը գործում է նաև առանց օգտագործման։ Հավելյալ րոպեները հաշվվում են փաստացի տևողությամբ։ Ըստ օգտագործման վճարելու համար մուտքագրեք զրո ամսավճար և զրո ներառված րոպե։",
        "Цены включают НДС. Абонентская плата взимается и без использования. Сверх пакета учитывается точная длительность. Для оплаты по факту укажите нулевую плату и ноль включённых минут.")}</small>
      </fieldset>:<>
      <small>{t("Fees apply only in months with rated usage. Discounts apply before tax.","Վճարը գործում է միայն հաշվարկված օգտագործման ամիսներին։ Զեղչը կիրառվում է մինչև հարկումը։","Плата начисляется в месяцы с тарифицируемой активностью. Скидка применяется до налога.")}</small>
      <fieldset><legend>Call Analytics</legend><div className="sub-grid two">{input("analyticsIncluded")}{input("analyticsRate")}</div>
        {timing("audio")}
        <div className="sub-grid two"><label>{l.linked}<select name={prefix+"linkedAnalytics"} value={link}
          onChange={e=>setLink(e.target.value as typeof link)}>
          <option value="separate">{l.separate}</option><option value="included">{l.included}</option>
          <option value="discount">{t("Discounted units","Զեղչված միավորներ","Скидка на объём")}</option>
        </select></label>
        {link==="discount"&&<label>{t("Linked discount (%)","Կապված զանգի զեղչ (%)","Скидка за связь (%)")}
          <input name={prefix+"linkedDiscount"} required type="number" min="0.01" step="0.01" max="99.99" defaultValue={last?.linkedDiscount||50}/></label>}</div>
        {link!=="separate"&&<small>{t("Recordings wait for owner review in Usage Ledger. Link a session or confirm standalone audio. Discounts reduce rounded minutes before allowances.",
          "Ձայնագրությունները սպասում են հաստատման օգտագործման մատյանում։ Կապեք սեսիան կամ հաստատեք առանձին ձայնագրությունը։ Զեղչը նվազեցնում է կլորացված րոպեները մինչև ներառված ծավալի կիրառումը։",
          "Записи ждут проверки владельцем в журнале. Свяжите с сессией или подтвердите отдельную запись. Скидка уменьшает округлённые минуты до учёта пакета.")}</small>}
        <Tiers list={last?.analyticsTiers} t={t} unit={l.audio} name={prefix+"analyticsTiers"}/></fieldset>
      <fieldset><legend>Voice Agents</legend><div className="sub-grid">
        <label>{l.unit}<select name={prefix+"voiceUnit"} value={unit} onChange={e=>setUnit(e.target.value as Prices["voiceUnit"])}>
        <option value="session">{l.session}</option><option value="minute">{l.minute}</option><option value="outcome">{l.outcome}</option></select></label>
        {input("voiceIncluded")}{input("voiceRate")}</div>
        {unit==="minute"&&<>{timing("voice")}<small>{t("Round up once per session per month, after applying the minimum. Audio rounds per recording.",
          "Կլորացումը կատարվում է դեպի վեր՝ մեկ անգամ յուրաքանչյուր սեսիայի համար ամսական, նվազագույնը կիրառելուց հետո։ Աուդիոն հաշվվում է ըստ ձայնագրության։",
          "Округление вверх после минимума один раз за сессию в месяц. Аудио округляется по записи.")}</small></>}
        {unit==="outcome"?<small>{t("One unit per confirmed successful workflow write. Read-only lookups, failed actions and simulations do not count.",
          "Մեկ միավոր՝ յուրաքանչյուր հաստատված հաջող գրանցման համար։ Հարցումները, սխալներն ու փորձարկումները չեն հաշվվում։",
          "Одна единица за успешную запись в процессе. Запросы на чтение, ошибки и симуляции не учитываются.")}</small>:<small>{t("API and widget only. Count the first successful user turn once per session, or the measured server processing time for successful turns. Excludes idle time and phone simulations.",
          "Միայն API և վիջեթ։ Հաշվվում է առաջին հաջող պատասխանը մեկ անգամ կամ հաջող պատասխանների մշակման ժամանակը։ Սպասումն ու թեստային զանգերը բացառվում են։",
          "Только API и виджет. Учитывается первая успешная реплика за сессию или время обработки успешных реплик на сервере. Простой и имитации звонков исключены.")}</small>}
        <Tiers list={last?.voiceTiers} t={t} unit={l[unit]} name={prefix+"voiceTiers"}/></fieldset>
      <div className="sub-grid two">{input("activeMonthFee")}{input("discount")}
      </div></>}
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
  const rows=["day,channel,status,contract_version,tariff_version,events,audio_ms,"+(s.tariff?.prices.voiceUnit==="outcome"?"outcomes":"engaged_sessions")+",processing_ms,raw_audio_ms,raw_sessions,raw_processing_ms",
    ...s.rows.map(r=>[r.day,r.channel,r.status,r.contractVersion,r.tariffVersion,r.events,r.audioMs,r.sessions,r.processingMs,r.rawAudio??r.audioMs,r.rawSessions??r.sessions,r.rawVoice??r.processingMs].join(","))];
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([rows.join("\r\n")],{type:"text/csv;charset=utf-8"}));
  a.download="usage-"+s.companyId+"-"+s.period+".csv";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

export function Usage({s,t,busy,load,save,budget,ratesShown,setup}:Shared & {setup?:()=>void;s:Statement;ratesShown?:boolean;budget?:(data:unknown)=>void;load:(n:number)=>void;save?:(v:unknown)=>void}) {
  const [editing,setEditing]=useState(false);
  const l=words(t);
  const status:Record<string,string>={review:t("Needs review","Ստուգման կարիք ունի","Требует проверки"),
    unpriced:t("No tariff","Առանց սակագնի","Без тарифа"),trial:t("Trial","Փորձնական","Пробный период"),
    excluded:t("Excluded","Բացառված","Исключено"),rated:t("Rated","Հաշվարկված","Тарифицировано")};
  const a=s.amounts;
  const cost=(v?:number)=>v==null?"—":money(v)+" "+s.currency;
  const sum=(key:keyof Units)=>s.rows.reduce((v,row)=>v+(row[key==="audioMs"?"rawAudio":key==="processingMs"?"rawVoice":"rawSessions"]??row[key]),0);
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
        {save && s.history?.[0]?.prices.bundle && <small>{t("Edit bundles in Tariff Management","Փաթեթները խմբագրեք սակագների բաժնում","Изменяйте наборы в управлении тарифами")}</small>}
        {save && s.canPrice && !s.history?.[0]?.prices.bundle && <button className="pa-primary" disabled={busy} onClick={()=>setEditing(true)}>
          {s.version?t("Schedule tariff","Պլանավորել սակագին","Запланировать тариф"):t("Set tariff","Սահմանել սակագին","Задать тариф")}</button>}
      </div>
    </div>
    {save && !s.canPrice && <p className="pa-hint">{setup&&<button disabled={busy} onClick={setup}>{t("Set up subscription","Կարգավորել բաժանորդագրությունը","Настроить подписку")}</button>} {t("Assign a subscription before setting a tariff.","Նախ նշանակեք բաժանորդագրություն։","Сначала назначьте подписку.")}</p>}
    {pending>0 && <p role="alert">{status.review} · {pending} · {status.excluded}</p>}
    <div className="cm-stats">
      <div><span>Call Analytics</span><strong>{minutes(sum("audioMs"))}</strong><small>{l.audio}</small>
        {p && allowance(s.rated.audioMs/60000,p.analyticsIncluded)}</div>
      <div><span>Voice Agents</span><strong>{num(sum("sessions"))}</strong><small>{l.sessions}</small>
        {p?.voiceUnit==="outcome" && <small>{l.outcome} · {s.rated.sessions}</small>}
        {p && p.voiceUnit!=="minute" && allowance(s.rated.sessions,p.voiceIncluded)}</div>
      <div><span>Voice Agents</span><strong>{minutes(sum("processingMs"))}</strong><small>{l.processing}</small>
        {p?.voiceUnit==="minute" && allowance(s.rated.processingMs/60000,p.voiceIncluded)}</div>
      <div><span>{l.total}</span><strong>{cost(a?.gross??a?.total)}</strong><small>{a?.gross!=null?t("Estimate including VAT","Ներառյալ ԱԱՀ","Оценка с НДС"):t("Estimate before tax","Առանց հարկի","Оценка до налога")}</small></div>
    </div>
    {s.monitor && s.period===s.current && <BudgetPanel key={s.companyId+"-"+s.period+"-"+s.monitor.revision}
      s={s} m={s.monitor} t={t} busy={busy} save={budget}/>}
    {p && a && <>{!ratesShown && <RateSummary p={p} t={t} currency={s.tariff!.currency}/>}
      <div className="cm-math"><span>Call Analytics <b>{cost(a.audio)}</b></span><span>Voice Agents <b>{cost(a.voice)}</b></span>
      <span>{p.analyticsOnly?t("Monthly fee before tax","Ամսավճար առանց հարկի","Плата без налога"):l.activeMonthFee} <b>{cost(a.fee)}</b></span>{a.services?.map(x=><span key={x.code}>{x.name} · {x.used} {x.unit} <b>{cost(x.amount)}</b></span>)}{addOnRows(a.addOns,t,cost).map(([key,v])=><span key={key}>{key} <b>{v}</b></span>)}
      <span>{l.discount} <b>−{cost(a.discount)}</b></span></div></>}
    <p>{t("Totals include all measured usage. Only rated rows contribute to cost. Audio is measured on completion. AI time covers successful API and widget turns, excluding idle time and phone simulations.",
      "Ցուցադրված է բոլոր չափված օգտագործումը։ Արժեքին մասնակցում են միայն հաշվարկված տողերը։ Ձայնը չափվում է ավարտին, AI-ի ժամանակը՝ API-ի և վիջեթի հաջող հարցումների համար՝ առանց սպասման և փորձնական զանգերի։",
      "Показано всё использование. В стоимость входят только тарифицированные строки. Аудио учитывается при завершении. Время ИИ включает обработку успешных реплик API и виджета, без простоя и симуляций звонков.")}</p>
    {s.history && s.history.length>0 && <details className="cm-history"><summary>{t("Tariff history","Սակագների պատմություն","История тарифов")} · {s.history.length}</summary>
      {s.history.map(c=><div key={c.version}><b>v{c.version} · {l.effective} {month(c.startPeriod)}</b> · {new Date(c.createdAt).toLocaleString()}
        <RateSummary p={c.prices} t={t} currency={c.currency}/></div>)}</details>}
    {s.rows.length===0?<p className="pa-hint">{t("No usage recorded for this month.","Այս ամսվա օգտագործում չկա։","За этот месяц нет данных.")}</p>:
      <div className="pa-scroll"><table><thead><tr>{[l.day,l.channel,l.status,l.tariff,l.audio,p?.voiceUnit==="outcome"?l.outcome:l.sessions,l.processing].map(k=><th key={k}>{k}</th>)}</tr></thead>
        <tbody>{s.rows.map((r,i)=><tr key={i}><td>{r.day}</td><td>{r.channel==="analytics"?"Call Analytics":r.channel==="api"?"API":"Widget"}</td>
          <td>{status[r.status]}</td><td>{r.tariffVersion?"v"+r.tariffVersion:"—"}</td><td>{minutes(r.audioMs)}</td><td>{r.sessions}</td><td>{minutes(r.processingMs)}</td></tr>)}</tbody>
      </table></div>}
  </div>;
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

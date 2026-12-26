import {useState, type FormEvent} from "react";
import {month, type Prices} from "./Commercial";
import "./usageLedger.css";

type T=(en:string,hy:string,ru:string)=>string;
type Money={revenue:number;cost:number|null};
type Line=Money & {source:string;agentId?:string;channel:string;at:string;status:string;version:number;revision:number;
  events:number;actualMs:number;billableMs:number;units:number;linkedVoice?:string;profit:number|null;margin:number|null;editable:boolean};
export type Ledger=Money & {period:number;agents:string[];lines:Line[];currency?:string;version?:number;prices?:Prices;
  plan?:{name:string;revision:number};events:number;review:number;locked:boolean;draft:boolean;more:boolean;model?:string;costRevision?:number};
export type LedgerQuery={id:number;period?:number;agent?:string;status?:string;channel?:string;page?:number};
export type LedgerDetail={details:{source:string;occurredAt:string;contractVersion:number;tariffVersion:number;audioMs:number;processingMs:number;
  billAudio?:number;billVoice?:number;billCount?:number;sessions:number;status:string;rating?:string}[];
  history:{actorId:number;action:string;revision:number;reason:string;changedAt:string;source:string;beforeJson:string;afterJson:string}[]};
type Props={t:T;companies:{id:number;name:string}[];busy:boolean;query?:LedgerQuery;data?:Ledger;
  load:(q:LedgerQuery)=>void;inspect:(source:string,done:(d:LedgerDetail)=>void)=>void;
  amend:(input:object)=>void;download:()=>void;saved?:boolean};
const num=(v:number|null|undefined)=>v==null?"—":v.toLocaleString(undefined,{maximumFractionDigits:2});
const seconds=(ms:number)=>Number((ms/1000).toFixed(3))+" s";
function labels(t:T):Record<string,string>{
  return {
    included:t("Included","Ներառված է","Включено"),
    rated:t("Rated","Հաշվարկված","Тарифицировано"),review:t("Needs review","Պետք է ստուգել","На проверке"),
    excluded:t("Excluded","Բացառված","Исключено"),trial:t("Trial","Փորձնական","Пробный"),
    unpriced:t("No tariff","Առանց սակագնի","Без тарифа"),analytics:"Call Analytics",api:"API",widget:t("Widget","Վիջեթ","Виджет"),
    event:t("Event","Իրադարձություն","Событие"),status:t("Status","Կարգավիճակ","Статус"),
    actual:t("Measured","Չափված","Измерено"),bill:t("Billable","Վճարվող","К оплате"),
    revenue:t("Revenue","Հասույթ","Выручка"),cost:t("Cost","Ծախս","Затраты"),
    profit:t("Profit","Շահույթ","Прибыль"),margin:t("Margin","Մարժա","Маржа"),
    dispute:t("Dispute charge","Վիճարկել վճարը","Оспорить начисление"),
    exclude:t("Exclude from billing","Բացառել հաշվարկից","Исключить из расчёта"),
    restore:t("Restore original rules","Վերականգնել սկզբնական կանոնները","Вернуть исходные правила"),
    correct:t("Correct audio duration","Ճշտել ձայնագրության տևողությունը","Исправить длительность аудио"),
    link:t("Link Voice Agent session","Կապել ձայնային սեսիան","Связать с сессией агента"),
    standalone:t("Confirm separate recording","Հաստատել առանձին ձայնագրությունը","Подтвердить отдельную запись"),
    outcome:t("actions","գործողություն","действий"),session:t("sessions","սեսիա","сессий"),
    close:t("Close","Փակել","Закрыть"),details:t("Details","Մանրամասներ","Детали"),
    reason:t("Reason","Պատճառ","Причина"),tariff:t("Tariff","Սակագին","Тариф")
  };
}

export function UsageLedger({t,companies,busy,query:q,data:d,load,inspect,amend,download,saved}:Props){
  const l=labels(t);
  const [selected,select]=useState<{x:Line;detail:LedgerDetail}>();
  const change=(next:Partial<LedgerQuery>)=>q&&load({...q,page:0,...next});
  const options=(keys:string[])=>keys.map(k=><option key={k} value={k}>{l[k]}</option>);
  const unit=d?.prices?.voiceUnit;
  const amount=(n:number|null)=>num(n)+(n!=null&&d?.currency?" "+d.currency:"");
  return <section className="cm ul-ledger">
    <div className="pa-row"><h2>{t("Usage ledger","Օգտագործման մատյան","Журнал использования")}</h2>
      <button disabled={busy||!d?.lines.length} onClick={download}>↓ Excel</button></div>
    <div className="ul-filters">
      <select aria-label={t("Company","Ընկերություն","Компания")} value={q?.id??""} disabled={busy}
        onChange={e=>load({id:Number(e.target.value),period:q?.period})}>
        <option value="" disabled>{t("Select company","Ընտրել ընկերություն","Выберите компанию")}</option>
        {companies.filter(c=>c.id>1).map(c=><option key={c.id} value={c.id}>{c.name} · #{c.id}</option>)}
      </select>
      {q&&d&&<>
        <input type="month" aria-label={t("Month","Ամիս","Месяц")} disabled={busy} min="2000-01" max="2200-12"
          value={month(d.period)} onChange={e=>{if(e.target.validity.valid&&e.target.value)load({id:q.id,period:Number(e.target.value.replace("-",""))})}}/>
        <select aria-label={t("Agent","Գործակալ","Агент")} value={q.agent??""} disabled={busy} onChange={e=>change({agent:e.target.value})}>
          <option value="">{t("All agents","Բոլոր գործակալները","Все агенты")}</option>
          {d.agents.map(a=><option key={a} value={a}>{a}</option>)}
        </select>
        <select aria-label={t("Channel","Ալիք","Канал")} value={q.channel??""} disabled={busy} onChange={e=>change({channel:e.target.value})}>
          <option value="">{t("All channels","Բոլոր ալիքները","Все каналы")}</option>{options(["analytics","api","widget"])}
        </select>
        <select aria-label={l.status} value={q.status??""} disabled={busy} onChange={e=>change({status:e.target.value})}>
          <option value="">{t("All statuses","Բոլոր կարգավիճակները","Все статусы")}</option>{options(["review","rated","excluded","unpriced","trial"])}
        </select>
      </>}
    </div>
    {d&&q&&<>
      {saved&&<p role="status" className="pa-hint">{t("Ledger updated.","Մատյանը թարմացվել է։","Журнал обновлён.")}</p>}
      <div className="pa-row"><strong>{t("Full month","Ամբողջ ամիս","Весь месяц")} · {month(d.period)}</strong>
        <small>{d.plan&&d.plan.name+" · v"+d.plan.revision+" · "}{d.version?l.tariff+" v"+d.version:l.unpriced}
        {d.model&&" · "+(d.model==="actual"?t("Actual costs","Փաստացի ծախսեր","Фактические затраты"):t("Estimated costs","Հաշվարկային ծախսեր","Оценка затрат"))+" v"+d.costRevision}</small></div>
      <div className="cm-stats">
        <div><span>{t("Metered events","Չափված իրադարձություններ","Учтённые события")}</span><strong>{num(d.events)}</strong><small>{l.review} · {d.review}</small></div>
        <div><span>{l.revenue}</span><strong>{amount(d.revenue)}</strong></div>
        <div><span>{l.cost}</span><strong>{amount(d.cost)}</strong></div>
        <div><span>{l.profit}</span><strong>{amount(d.cost==null?null:d.revenue-d.cost)}</strong></div>
      </div>
      <small>{t("Monthly revenue before tax is shared by billable units, variable costs by measured time, and fees and fixed costs by event. Row totals can differ by rounding. Filters apply to the list and Excel.",
        "Հասույթն առանց հարկի բաշխվում է ըստ վճարվող միավորների, փոփոխական ծախսերը՝ ըստ չափված ժամանակի, իսկ ֆիքսված գումարները՝ ըստ իրադարձությունների։ Հնարավոր է կլորացման տարբերություն։ Զտիչները գործում են ցուցակի և Excel-ի համար։",
        "Выручка без налога распределена по оплачиваемым единицам, переменные затраты по времени, фиксированные суммы по событиям. Возможны расхождения при округлении. Фильтры действуют на список и Excel.")}</small>
      {d.locked&&<p className="pa-hint">{t("Issued invoice. Use a credit note for corrections.","Հաշիվը թողարկված է։ Ուղղումների համար կիրառեք վարկային փաստաթուղթ։","Счёт выставлен. Для исправлений используйте кредит-ноту.")}</p>}
      {d.draft&&<p className="pa-hint">{t("Refresh the invoice draft after corrections.","Ուղղումներից հետո թարմացրեք հաշվի սևագիրը։","После исправлений обновите черновик счёта.")}</p>}
      {!d.lines.length?<p>{t("No matching activity.","Տվյալներ չկան։","Нет подходящих событий.")}</p>:
        <div className="ul-list">{d.lines.map(x=><article className="ul-row" key={x.source+x.version+x.status}>
          <div className="pa-row"><div><b>{l[x.channel]??x.channel} · {new Date(x.at).toLocaleString()}</b>
            <small>{x.source} · {x.events} × {l.event} {x.version?" · v"+x.version:""}</small></div>
            <div className="pa-actions"><span className={"ul-state "+x.status}>{l[x.status]}</span>
            <button disabled={busy} onClick={()=>inspect(x.source,detail=>{select({x,detail})})}>{l.details}</button></div></div>
          <div className="ul-figures">{[[l.actual,seconds(x.actualMs)],[l.bill,x.channel!=="analytics"&&unit&&unit!=="minute"?x.units+" "+l[unit]:seconds(x.billableMs)],
            [l.revenue,num(x.revenue)],[l.cost,num(x.cost)],[l.profit,num(x.profit)],[l.margin,x.margin==null?"—":num(x.margin)+"%"]].map(([k,v])=>
            <div key={k}><small>{k}</small><b>{v}</b></div>)}</div>
          {selected?.x===x&&<Details {...selected} t={t} busy={busy} amend={amend} close={()=>select(undefined)} prices={d.prices}/>}
        </article>)}</div>}
      <div className="pa-row"><button disabled={busy||!q.page} onClick={()=>change({page:(q.page??0)-1})}>← {t("Previous","Նախորդ","Назад")}</button>
        <span>{(q.page??0)+1}</span><button disabled={busy||!d.more} onClick={()=>change({page:(q.page??0)+1})}>{t("Next","Հաջորդ","Далее")} →</button></div>
    </>}
  </section>
}

function Details({x,detail,t,amend,prices,busy,close}:{x:Line;detail:LedgerDetail;prices?:Prices;close:()=>void}&Pick<Props,"t"|"busy"|"amend">){
  const l=labels(t);
  const [action,set]=useState("");
  const [pending,confirm]=useState<{action:string;reason:string;linkedVoice?:string;durationMs?:number}>();
  const missing=x.channel==="analytics"&&x.actualMs===0;
  const actions=missing?["exclude"]:["dispute","exclude","restore"];
  if(x.channel==="analytics"&&!missing){
    actions.push("link");
    actions.push(prices?.linkedAnalytics&&prices.linkedAnalytics!=="separate"?"standalone":"correct");
  }
  function review(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const f=new FormData(e.currentTarget);
    confirm({action,reason:String(f.get("reason")).trim(),
      linkedVoice:action==="link"?String(f.get("link")).trim():undefined,
      durationMs:action==="correct"?Math.round(Number(f.get("duration"))*1000):undefined});
  }
  return <section className="ul-detail">
    <div className="pa-row"><b>{l.details} · {l.tariff} v{x.version}</b>
      <button disabled={busy} onClick={close}>{l.close}</button></div>
    {x.agentId&&<small>{t("Agent","Գործակալ","Агент")} · {x.agentId}</small>}
    {x.linkedVoice&&<small>{l.link} · {x.linkedVoice}</small>}
    <div className="ul-history">
      {detail.details.map(e=><div key={e.source}><strong>{e.source} · {l[e.rating??e.status]}</strong>
        <small>{new Date(e.occurredAt).toLocaleString()} · {t("Contract","Պայմանագիր","Договор")} v{e.contractVersion} · {l.tariff} v{e.tariffVersion}</small>
        <small>{l.actual} · {seconds(e.audioMs+e.processingMs)} · {l.bill} · {(e.rating??e.status)!=="rated"?"—":
          x.channel!=="analytics"&&prices&&prices.voiceUnit!=="minute"?(e.billCount??e.sessions)+" "+l[prices.voiceUnit]:
            seconds((e.billAudio??e.audioMs)+(e.billVoice??e.processingMs))}</small>
      </div>)}
    </div>
    {detail.history.length>0&&<details><summary>{t("Correction history","Ուղղումների պատմություն","История корректировок")}</summary>
      <div className="ul-history">{detail.history.map(h=><div key={h.source+"/"+h.revision}>
        <b>{l[h.action]} · #{h.actorId} · {new Date(h.changedAt).toLocaleString()}</b>
        <div>{h.reason}</div><small>{h.source} · v{h.revision}</small>
        <small>{h.beforeJson} → {h.afterJson}</small>
      </div>)}</div></details>}
    {x.editable&&prices&&<form onSubmit={review} className="ul-update">
      <fieldset disabled={busy||!!pending}>
        <legend>{t("Billing correction","Հաշվարկի ուղղում","Корректировка начисления")}</legend>
        <label>{t("Action","Գործողություն","Действие")}
          <select required value={action} onChange={e=>set(e.target.value)}>
            <option value="">—</option>{actions.map(a=><option key={a} value={a}>{l[a]}</option>)}
          </select>
        </label>
        {action==="link"&&<label>{t("Session ID from this month’s ledger","Այս ամսվա մատյանի սեսիայի ID","ID сессии из журнала за месяц")}
          <input name="link" required placeholder="live/…" pattern="live/[0-9a-f]{32}"/>
          <small>{prices.linkedAnalytics==="included"?l.included:prices.linkedAnalytics==="discount"?"−"+prices.linkedDiscount+"%":t("Separate billing","Առանձին վճարում","Отдельная оплата")}</small></label>}
        {action==="correct"&&<label>{t("Correct duration in seconds","Ճշգրիտ տևողությունը վայրկյաններով","Верная длительность в секундах")}
          <input name="duration" type="number" min="0.001" max="86400" step="0.001" required/></label>}
        {action&&<label>{l.reason}<input name="reason" required minLength={4} maxLength={220}/></label>}
      </fieldset>
      {!pending?<button type="submit" disabled={busy||!action}>{t("Review correction","Ստուգել ուղղումը","Проверить корректировку")}</button>:
        <div className="pa-hint"><b>{l[pending.action]} · {x.source}</b>
          <p>{pending.reason} {pending.linkedVoice} {pending.durationMs&&seconds(pending.durationMs)}</p>
          <p>{t("This replaces the previous rating. It changes the monthly calculation and records your reason. Original measurements stay unchanged.",
            "Նախորդ հաշվարկը կփոխարինվի։ Ամսվա հաշվարկը կփոխվի, պատճառը կգրանցվի։ Բնօրինակ չափումները կպահպանվեն։",
            "Заменит прошлую оценку, изменит расчёт за месяц и сохранит причину. Исходные замеры сохранятся.")}</p>
          <div className="pa-actions">
            <button disabled={busy} type="button" onClick={()=>confirm(undefined)}>{t("Back","Հետ","Назад")}</button>
            <button disabled={busy||pending.reason.length<4} className="pa-primary" type="button"
              onClick={()=>amend({...pending,source:x.source,revision:x.revision,events:x.events})}>
              {t("Apply correction","Կիրառել ուղղումը","Применить корректировку")}</button>
          </div>
        </div>}
    </form>}
  </section>
}

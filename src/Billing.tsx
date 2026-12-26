import { useState, type FormEvent } from "react";
import type { AppSettings } from "./types";
import { month, TierList, type Step } from "./Commercial";
import "./billing.css";
import {Payments,type CollectionsView} from "./Payments";

type T = (en:string,hy:string,ru:string)=>string;
type Profile = {seller:string;address:string;sellerTaxId:string;customerTaxId:string;paymentInstructions:string;taxPercent:number;automatic:boolean};
type Entry = {sequence:number;kind:string;amount:number;tax:number;posted:string;reference?:string};
type Bill = {period:number;version:number;number?:string;issued?:string;due?:string;status:string;balance:number;
  data:{seller:Profile;customer:string;email:string;contract:string;days:number;zone:string;currency:string;tariffVersion:number;
    audioMs:number;processingMs:number;sessions:number;prices:{analyticsTiers?:Step[];voiceTiers?:Step[];voiceUnit:string;analyticsIncluded:number;voiceIncluded:number;
      voiceRate:number;analyticsRate:number;discount:number};
    amounts:{audio:number;voice:number;fee:number;discount:number;total:number};tax:number;total:number};
  payments:Entry[];deliveries:{kind:string;status:string;updatedAt:string}[]};
export type BillingView = {collections?:CollectionsView;companyId:number;today:string;closed:number;current:number;eligible:boolean;revision:number;
  details?:Profile;nextPeriod?:number;lastError?:string;invoices:Bill[]};
type Command = {period?:number;body:Record<string,unknown>};
type Props = {refresh?:()=>Promise<void>;view:BillingView;t:T;settings:AppSettings;busy:boolean;proof?:string;submit?:(command:Command)=>void};
const amount = (v:number)=>v.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
const units = (v:number)=>v.toLocaleString(undefined,{maximumFractionDigits:6});

function words(t:T):Record<string,string> {
  return {
    invoices:t("Invoices","Հաշիվներ","Счета"),billing:t("Billing & invoices","Վճարումներ և հաշիվներ","Расчёты и счета"),
    settings:t("Billing settings","Վճարումների կարգավորումներ","Настройки счетов"),
    seller:t("Seller legal name","Վաճառողի անվանում","Юридическое название продавца"),
    address:t("Seller address","Վաճառողի հասցե","Адрес продавца"),
    sellerTaxId:t("Seller tax ID","Վաճառողի ՀՎՀՀ","ИНН продавца"),
    customerTaxId:t("Customer tax ID","Գնորդի ՀՎՀՀ","ИНН покупателя"),
    paymentInstructions:t("Payment instructions","Վճարման ցուցումներ","Инструкции по оплате"),
    taxPercent:t("Tax rate (%)","Հարկի դրույքաչափ (%)","Ставка налога (%)"),
    draft:t("Draft","Սևագիր","Черновик"), issued:t("Issued","Դուրս գրված","Выставлен"),
    paid:t("Paid","Վճարված","Оплачен"),credited:t("Credited","Հաշվանցված","Зачтён"),
    partial:t("Partially paid","Մասամբ վճարված","Частично оплачен"),overdue:t("Overdue","Ժամկետանց","Просрочен"),
    open:t("Outstanding","Չվճարված","К оплате"),received:t("Payments received","Ստացված վճարումներ","Поступления"),
    issue:t("Issue invoice","Դուրս գրել հաշիվ","Выставить счёт"),
    reminder:t("Send overdue reminder","Հիշեցնել պարտքի մասին","Напомнить о просрочке"),
    invoice:t("Email invoice","Ուղարկել հաշիվը","Отправить счёт"),
    credit:t("Credit note","Ճշգրտման փաստաթուղթ","Кредит-нота"),
    payment:t("Record payment","Գրանցել վճարում","Внести платёж"),
    reason:t("Credit reason","Ճշգրտման պատճառ","Причина корректировки"),
    reference:t("Payment reference","Վճարման համար","Номер платежа"),
    date:t("Date received","Ստացման օր","Дата поступления"),
    total:t("Total","Ընդամենը","Итого"),tax:t("Tax","Հարկ","Налог"),subtotal:t("Subtotal","Ենթագումար","До налога"),
    fee:t("Active month fee","Ամսական վճար","Плата за месяц"),
    discount:t("Discount","Զեղչ","Скидка"),due:t("Due","Վճարման ժամկետ","Срок оплаты"),
    amount:t("Amount","Գումար","Сумма"),balance:t("Balance due","Վճարման ենթակա","Остаток"),
    cancel:t("Cancel","Չեղարկել","Отмена"),save:t("Save settings","Պահպանել","Сохранить"),
    create:t("Generate draft","Ստեղծել սևագիր","Создать черновик"),
    refresh:t("Rebuild draft","Վերահաշվել սևագիրը","Пересчитать черновик"),
    month:t("Service month","Ծառայության ամիս","Месяц услуг"),
    confirm:t("Confirm","Հաստատել","Подтвердить"),
    queued:t("Queued","Հերթում","В очереди"),sending:t("Sending","Ուղարկվում է","Отправляется"),
    sent:t("Sent to mail server","Ուղարկվել է սերվերին","Передано почтовому серверу"),
    blocked:t("Blocked","Արգելափակված","Заблокировано"),
    uncertain:t("Check delivery manually","Ստուգեք առաքումը","Проверьте доставку вручную")
  };
}

function Settings({view,t,submit,busy}:Props) {
  const l=words(t), p=view.details;
  function save(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data=new FormData(e.currentTarget);
    const get=(key:string)=>String(data.get(key)||"").trim();
    submit?.({body:{revision:view.revision,details:{
      seller:get("seller"),address:get("address"),sellerTaxId:get("sellerTaxId"),customerTaxId:get("customerTaxId"),
      paymentInstructions:get("paymentInstructions"),taxPercent:Number(get("taxPercent")),automatic:data.has("automatic")
    }}});
  }
  function field(k:Exclude<keyof Profile,"taxPercent"|"automatic">,max:number,required=false) {
    return <label>{l[k]}<input required={required} maxLength={max} name={k} defaultValue={p?.[k]||""}/></label>;
  }
  return <details className="bi-settings sub-editor" key={view.revision} open={!p}>
    <summary>{l.settings}{p && " · "+p.seller+" · "+p.taxPercent+"%"}</summary>
    <form onSubmit={save}>
      <div className="sub-grid two">{field("seller",120,true)}{field("address",180,true)}
        {field("sellerTaxId",48)}{field("customerTaxId",48)}
        <label>{l.taxPercent}<input required name="taxPercent" type="number" min="0" max="100" step="0.01" defaultValue={p?.taxPercent??""}/></label>
        {field("paymentInstructions",220)}
      </div>
      <label className="bi-toggle"><input type="checkbox" name="automatic" defaultChecked={p?.automatic}/>
        {t("Generate monthly drafts automatically","Ամեն ամիս ինքնաշխատ ստեղծել սևագիր","Автоматически создавать ежемесячные черновики")}</label>
      <small>{t("Starts with the current service month. Drafts are prepared on the second day of the following month in the contract time zone. Only an owner can issue or email an invoice.",
        "Սկսվում է ընթացիկ ամսից։ Սևագրերը պատրաստվում են հաջորդ ամսվա 2-ին՝ պայմանագրի ժամային գոտով։ Միայն սեփականատերը կարող է դուրս գրել կամ ուղարկել հաշիվը։",
        "Начиная с текущего месяца. Черновик создаётся второго числа следующего месяца по часовому поясу договора. Только владелец может выставить или отправить счёт.")}</small>
      <div className="pa-actions"><button className="pa-primary" disabled={busy}>{l.save}</button></div>
    </form>
  </details>;
}

function Totals({view,t}:Props) {
  const l=words(t);
  const due=view.invoices.filter(b=>b.number);
  const totals=(sum:(b:Bill)=>number)=>Array.from(new Set(due.map(b=>b.data.currency))).map(c=>
    <b key={c}>{amount(due.filter(b=>b.data.currency===c).reduce((a,b)=>a+sum(b),0))} {c}</b>);
  return <div className="cm-stats bi-stats">
    <div><span>{l.invoices}</span><strong>{due.length}</strong></div>
    <div><span>{l.received}</span>{due.length?totals(b=>b.payments.reduce((a,e)=>a+(e.kind==="payment"?e.amount:0),0)):"—"}</div>
    <div><span>{l.overdue}</span>{due.length?totals(b=>b.status==="overdue"?b.balance:0):"—"}</div>
    <div><span>{l.open}</span>{due.length?totals(b=>b.balance):"—"}</div>
  </div>;
}

function DocumentView({bill:b,...props}:Props & {bill:Bill}) {
  const {view,t,busy,settings,proof,submit}=props;
  const l=words(t), d=b.data;
  const [action,choose]=useState("");
  const [downloadError,setDownloadError]=useState(false);
  const [loading,wait]=useState(false);
  const pay=action==="payment",credit=action==="credit";
  const email=action==="invoice" || action==="reminder";
  const value=(n:number)=>amount(n)+" "+d.currency;
  const stamp=b.number || l.draft+" "+month(b.period);
  const voice=d.prices.voiceUnit!=="minute";
  async function download(file:string) {
    setDownloadError(false);wait(true);
    const path=(proof?"/api/platform/companies/":"/api/companies/")+view.companyId+"/billing/"+b.period+"/"+file;
    try {
      const res=await fetch(settings.baseUrl.replace(/\/+$/,"")+path,{headers:{Authorization:"Bearer "+settings.accessToken,
        ...(proof?{"X-Platform-Proof":proof}:{})},redirect:"error",cache:"no-store"});
      if (!res.ok) throw Error();
      const anchor=document.createElement("a");
      anchor.href=URL.createObjectURL(await res.blob());
      anchor.download=(b.number || "Draft-"+b.period)+"-"+file;
      anchor.click();
      setTimeout(()=>URL.revokeObjectURL(anchor.href),1500);
    } catch {setDownloadError(true);} finally {wait(false);}
  }
  function confirm(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data=new FormData(e.currentTarget);
    const body:Record<string,unknown>={action,version:b.version};
    if(pay||credit) {
      body.amount=Number(data.get("amount"));body.reference=String(data.get("reference")||"").trim();
      if(pay) body.date=data.get("date");
    }
    if(email) body.recipient=d.email;
    submit?.({period:b.period,body});
  }
  const control=(k:string)=><button key={k} disabled={busy} className={k==="issue"||k==="payment"?"pa-primary":""}
    onClick={()=>choose(k)}>{k==="draft"?l.refresh:l[k]}</button>;
  const lines=[
    ["Call Analytics",units(d.audioMs/60000)+" min",units(d.prices.analyticsIncluded),units(d.prices.analyticsRate),amount(d.amounts.audio)],
    ["Voice Agents",units(voice?d.sessions:d.processingMs/60000)+(d.prices.voiceUnit==="outcome"?" "+t("actions","գործողություն","действий"):voice?" "+t("sessions","սեսիա","сессий"):" AI min"),
      units(d.prices.voiceIncluded),units(d.prices.voiceRate),amount(d.amounts.voice)]
  ];
  return <section className="bi-document">
    <div className="pa-row"><div><h3>{stamp}</h3><small>{d.customer} · {d.contract} · {t("Tariff","Սակագին","Тариф")} v{d.tariffVersion}</small></div>
      <div className="pa-actions">
        <button disabled={loading} onClick={()=>void download("invoice.pdf")}>↓ PDF</button>
        <button disabled={loading} onClick={()=>void download("usage.csv")}>↓ CSV</button>
      </div></div>
    {downloadError && <p role="alert">{t("Could not download. Refresh and retry.","Ներբեռնումը չհաջողվեց։ Թարմացրեք էջը։","Не удалось скачать. Обновите страницу.")}</p>}
    <div className="bi-party"><div><small>{l.seller}</small><b>{d.seller.seller}</b><span>{d.seller.address}</span>
      {d.seller.sellerTaxId && <span>{l.sellerTaxId} · {d.seller.sellerTaxId}</span>}</div>
      <div><small>{t("Bill to","Գնորդ","Покупатель")}</small><b>{d.customer}</b><span>{d.email}</span>
      {d.seller.customerTaxId && <span>{l.customerTaxId} · {d.seller.customerTaxId}</span>}</div>
      <div><small>{l.month}</small><b>{month(b.period)} · {d.currency}</b>
        {b.number?<span>{l.issued} {b.issued} · {l.due} {b.due}</span>:<span>{t("Due in days","Օրերի քանակ","Срок в днях")} · {d.days}</span>}</div></div>
    <div className="bi-grid bi-columns"><span>{t("Product","Ծառայություն","Продукт")}</span>
      <span>{t("Used","Օգտագործված","Объём")}</span><span>{t("Included","Ներառված","Включено")}</span>
      <span>{t("Rate","Գին","Цена")}</span><span>{l.amount}</span></div>
    {lines.map(row=><div className="bi-grid" key={row[0]}>{row.map((v,i)=><span key={i}>{v}</span>)}</div>)}
    {!!d.prices.analyticsTiers?.length && <div><b>Call Analytics</b><TierList t={t} currency={d.currency} steps={d.prices.analyticsTiers}/></div>}
    {!!d.prices.voiceTiers?.length && <div><b>Voice Agents</b><TierList t={t} currency={d.currency} steps={d.prices.voiceTiers}/></div>}
    <div className="bi-summary"><div>{d.seller.paymentInstructions && <><b>{l.paymentInstructions}</b><p>{d.seller.paymentInstructions}</p></>}</div>
      <div>{[[l.fee,value(d.amounts.fee)],[l.discount+" ("+d.prices.discount+"%)","−"+value(d.amounts.discount)],
        [l.subtotal,value(d.amounts.total)],[l.tax+" ("+d.seller.taxPercent+"%)",value(d.tax)],[l.total,value(d.total)]].map(([key,v])=>
          <div className="pa-row" key={key}><span>{key}</span><strong>{v}</strong></div>)}</div></div>
    {b.payments.map(e=><div key={e.sequence} className="bi-entry"><div><b>{e.kind==="payment"?t("Payment","Վճարում","Платёж"):l.credit}</b>
      <small>{e.posted}{e.reference && " · "+e.reference}</small></div>
      {e.kind==="credit" && <button disabled={loading} onClick={()=>void download("credit-"+e.sequence+".pdf")}>↓ PDF</button>}
      <strong>−{value(e.amount)}</strong></div>)}
    {b.number && <div className="pa-row bi-balance"><b>{l.balance}</b><strong>{value(b.balance)}</strong></div>}
    {b.deliveries.map(m=><small key={m.kind}>{l[m.kind]} · {l[m.status]} · {new Date(m.updatedAt).toLocaleString()}</small>)}
    {submit && !action && <div className="pa-actions">{!b.number?<>{control("draft")}{control("issue")}</>:b.balance>0 && <>
      {control("payment")}{control("credit")}
      {!b.deliveries.some(x=>x.kind==="invoice") && control("invoice")}
      {b.status==="overdue" && !b.deliveries.some(x=>x.kind==="reminder") && control("reminder")}</>}</div>}
    {submit && action && <form className="bi-action" onSubmit={confirm}>
      <strong>{action==="draft"?l.refresh:l[action]} · {stamp}</strong>
      {(pay||credit) && <><div className="bi-fields">
        <label>{l.amount} · {d.currency}<input type="number" name="amount" min="0.01" step="0.01" max={b.balance} required/></label>
        <label>{pay?l.reference:l.reason}<input name="reference" maxLength={100} required/></label>
        {pay && <label>{l.date}<input name="date" type="date" min={b.issued} max={view.today} defaultValue={view.today} required/></label>}</div>
        <p>{pay?t("Record funds already received. No money will be transferred.","Գրանցեք ստացված գումարը։ Փոխանցում չի կատարվի։","Укажите полученный платёж. Деньги не переводятся."):
          t("The credit amount includes tax. This creates a permanent credit note.","Գումարը ներառում է հարկը։ Ստեղծվում է մշտական ճշգրտման փաստաթուղթ։","Сумма включает налог. Будет создана неизменяемая кредит-нота.")}</p></>}
      {action==="issue" && <p>{value(d.total)} · {t("Assign a final number and release the invoice to this company. This cannot be undone. Email is separate.",
        "Հաշիվը կստանա վերջնական համար և հասանելի կլինի ընկերությանը։ Գործողությունն անշրջելի է։ Նամակն առանձին է ուղարկվում։",
        "Счёт получит номер и станет доступен компании. Действие необратимо. Отправка по почте отдельно.")}</p>}
      {action==="draft" && <p>{t("Replace the draft using current settings and reconciled usage?",
        "Վերահաշվե՞լ սևագիրը ընթացիկ կարգավորումներով և օգտագործմամբ։","Заменить черновик с учётом актуальных настроек и использования?")}</p>}
      {email && <p>{t("Send the invoice PDF and balance to","Ուղարկել PDF հաշիվն ու մնացորդը","Отправить PDF и остаток на адрес")} <b>{d.email}</b> · {value(b.balance)}</p>}
      <div className="pa-actions"><button disabled={busy} type="button" onClick={()=>choose("")}>{l.cancel}</button>
        <button disabled={busy} className="pa-primary">{l.confirm}</button></div>
    </form>}
  </section>;
}

export function Invoices(props:Props) {
  const {view:v,t,submit,busy}=props;
  const [selected,select]=useState<number>();
  const [filter,filterBy]=useState("");
  const [period,setPeriod]=useState(v.closed);
  const l=words(t);
  const rows=v.invoices.filter(x=>!filter || filter===x.status);
  const existing=v.invoices.some(x=>x.period===period);
  return <div className="bi cm">
    <Totals {...props}/>
    {v.collections&&<Payments {...props}/>}
    {submit && (!v.eligible?<p className="pa-hint">{t("Assign a subscription first.","Նշանակեք բաժանորդագրություն։","Сначала назначьте подписку.")}</p>:<>
      <Settings {...props}/>
      {v.details && <>
        <div className="pa-row bi-close">
          <div><b>{v.nextPeriod?t("Monthly drafts enabled","Ամսական սևագրերը միացված են","Автоматические черновики включены"):
            t("Manual drafts","Ձեռքով ստեղծում","Ручное создание")}</b>
            {v.nextPeriod && <small>{t("Next service month","Հաջորդ ամիս","Следующий месяц услуг")} · {month(v.nextPeriod)}</small>}
            <small>{t("Closed through","Փակ է մինչև","Закрыто по")} {month(v.closed)}</small>
          </div>
          <form onSubmit={e=>{e.preventDefault();if(!existing && period>0)submit({period,body:{action:"draft",version:0}});}}>
            <input type="month" required aria-label={l.month} max={month(v.closed)} min="2000-01" value={period?month(period):""}
              onChange={e=>setPeriod(Number(e.target.value.replace("-","")))}/>
            <button disabled={busy || existing || !period} className="pa-primary">{l.create}</button>
          </form>
        </div>
        {v.lastError && <p role="alert">{t("Automatic close paused. Review usage and contract details for",
          "Ստուգեք օգտագործումը և պայմանագիրը՝","Автозакрытие приостановлено. Проверьте использование и договор за")} {v.nextPeriod && month(v.nextPeriod)}</p>}
      </>}
    </>)}
    <div className="pa-row"><h3>{l.invoices}</h3>
      <select aria-label={t("Invoice status","Հաշվի վիճակ","Статус счёта")} value={filter} onChange={e=>filterBy(e.target.value)}>
        <option value="">{t("All statuses","Բոլոր վիճակները","Все статусы")}</option>
        {[...(submit?["draft"]:[]),"issued","partial","overdue","paid","credited"].map(k=><option key={k} value={k}>{l[k]}</option>)}
      </select>
    </div>
    {rows.length===0 && <p className="pa-hint">{t("No invoices to show.","Ցուցադրվող հաշիվ չկա։","Нет счетов для отображения.")}</p>}
    {rows.map(b=><article key={b.period} className="bi-item">
      <button type="button" className="bi-row" aria-expanded={selected===b.period} disabled={busy} onClick={()=>select(selected===b.period?undefined:b.period)}>
        <span><b>{b.number || l.draft+" · v"+b.version}</b><small>{month(b.period)}</small></span>
        <span className={"bi-state "+b.status}>{l[b.status]}</span>
        <span>{b.due?l.due+" "+b.due:""}</span>
        <span>{amount(b.data.total)} {b.data.currency}</span>
        <span aria-hidden="true">{selected===b.period?"−":"+"}</span>
      </button>
      {selected===b.period && <DocumentView key={b.version} {...props} bill={b}/>}
    </article>)}
  </div>;
}

export function CustomerInvoices({settings,locale}:{settings:AppSettings;locale:string}) {
  const t:T=(en,hy,ru)=>locale==="hy"?hy:locale==="ru"?ru:en;
  const [view,set]=useState<BillingView>();
  const [error,fail]=useState(false);
  const [busy,wait]=useState(false);
  async function load() {
    wait(true);fail(false);
    try {
      const res=await fetch(settings.baseUrl.replace(/\/+$/,"")+"/api/companies/"+encodeURIComponent(settings.companyId)+"/billing",
        {headers:{Authorization:"Bearer "+settings.accessToken},redirect:"error",cache:"no-store"});
      if(!res.ok)throw Error();
      set(await res.json());
    } catch {fail(true);set(undefined);} finally {wait(false);}
  }
  return <section className="pa"><div className="pa-card">
    <button disabled={busy} onClick={()=>void load()}>{view?t("Refresh invoices","Թարմացնել հաշիվները","Обновить счета"):t("View invoices","Դիտել հաշիվները","Мои счета")}</button>
    {error && <p role="alert">{t("Unable to load invoices.","Հաշիվներն անհասանելի են։","Не удалось загрузить счета.")}</p>}
    {view && <Invoices view={view} t={t} busy={busy} settings={settings} refresh={load}/>}
  </div></section>;
}

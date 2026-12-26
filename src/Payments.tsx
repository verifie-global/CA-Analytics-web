import {useState,type FormEvent} from "react";
import type {AppSettings} from "./types";
import type {BillingView} from "./Billing";
import "./payments.css";

type T=(en:string,hy:string,ru:string)=>string;
type Policy={revision:number;autoIssue:boolean;deliver:boolean;remind:boolean;applyWallet:boolean;graceDays?:number};
type Tx={id:string;period:number;kind:string;state:string;amount:number;createdAt:string;sandbox:boolean};
export type CollectionsView={mode:"off"|"live"|"sandbox";verify:boolean;recurring:boolean;attached:boolean;lastFour?:string;
  revision:number;limit?:number;wallet:number;suspended:boolean;automation:boolean;policy?:Policy;orders:Tx[];
  moves:{at:string;amount:number;period?:number;reference?:string}[];receipts:{period:number;reference:string}[]};
type Match={invoice:string;reference:string;amount:number;currency:string;date:string;status?:string};
type Preview={digest:string;count:number;report:Match[]};
type Request={action:string;[key:string]:unknown};
type Props={view:BillingView;t:T;settings:AppSettings;proof?:string;busy:boolean;refresh?:()=>Promise<void>};
const money=(n:number)=>n.toLocaleString(undefined,{maximumFractionDigits:2})+" AMD";
const title="reference,invoice,currency,date,amount";
export function statement(csv:string):Match[]{
  const [header,...lines]=csv.trim().split(/\r?\n/);
  if(header.trim().toLowerCase()!==title||!lines.length||lines.length>250)throw Error();
  return lines.map(line=>{
    const fields=line.split(",").map(x=>x.trim());
    const [reference,invoice,currency,date,value]=fields;
    if(fields.length!==5||!reference||!invoice||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d+(\.\d{1,2})?$/.test(value)||Number(value)<=0)throw Error();
    return {reference,invoice,currency,date,amount:Number(value)};
  });
}
function labels(t:T):Record<string,string>{
  return {
    pay:t("Pay by card","Վճարել քարտով","Оплатить картой"),
    save:t("Pay and attach card","Վճարել և կցել քարտը","Оплатить и привязать карту"),
    attach:t("Attach card","Կցել քարտ","Привязать карту"),
    remove:t("Remove card","Հեռացնել քարտը","Отвязать карту"),
    enable:t("Enable monthly autopay","Միացնել ամսական ավտովճարումը","Включить автоплатёж"),
    disable:t("Turn off autopay","Անջատել ավտովճարումը","Отключить автоплатёж"),
    monthly:t("Monthly autopay","Ամսական ավտովճարում","Ежемесячный автоплатёж"),
    limit:t("Monthly cap (AMD)","Ամսական սահմանաչափ (AMD)","Лимит в месяц (AMD)"),
    opening:t("Registering","Գրանցվում է","Регистрация"),pending:t("Pending bank confirmation","Սպասում է բանկի հաստատմանը","Ожидает подтверждения банка"),
    challenge:t("Bank authentication required","Պահանջվում է բանկի նույնականացում","Нужна проверка банка"),
    paid:t("Confirmed","Հաստատված","Подтверждено"),tested:t("Test completed","Թեստն ավարտված է","Тест завершён"),
    declined:t("Declined or cancelled","Մերժված կամ չեղարկված","Отклонено или отменено"),
    review:t("Needs review","Ստուգման կարիք ունի","На проверке"),check:t("Check status","Ստուգել կարգավիճակը","Проверить статус"),
    matched:t("Matched","Համընկել է","Совпадает"),unmatched:t("Unmatched","Չհամընկավ","Нет совпадения"),
    duplicate:t("Duplicate","Կրկնություն","Дубликат"),confirm:t("Confirm","Հաստատել","Подтвердить"),
    cancel:t("Cancel","Չեղարկել","Отмена"),wallet:t("Prepaid balance","Կանխավճարի մնացորդ","Авансовый баланс"),
    reference:t("Bank reference","Բանկային հղում","Номер операции"),
    amount:t("Amount (AMD)","Գումար (AMD)","Сумма (AMD)"),
    deposit:t("Record received prepayment","Գրանցել ստացված կանխավճարը","Учесть полученный аванс"),
    apply:t("Apply prepaid funds","Օգտագործել կանխավճարը","Зачесть аванс"),
    receipt:t("Record external invoice ID","Գրանցել արտաքին հաշվի համարը","Указать номер внешнего счёта"),
    policy:t("Save collection rules","Պահպանել գանձման կանոնները","Сохранить правила"),
    match:t("Post exact matches","Գրանցել ճշգրիտ համընկնումները","Провести точные совпадения"),
    autoIssue:t("Issue verified monthly drafts","Թողարկել ստուգված սևագրերը","Выставлять проверенные счета"),
    deliver:t("Email issued invoices","Ուղարկել հաշիվները էլ․ փոստով","Отправлять счета по почте"),
    remind:t("Send one overdue reminder","Ուղարկել մեկ հիշեցում ուշացման դեպքում","Одно напоминание о просрочке"),
    applyWallet:t("Use prepaid funds first","Նախ օգտագործել կանխավճարը","Сначала списывать аванс"),
    grace:t("Pause new work after overdue days","Նոր աշխատանքը դադարեցնել ուշացման օրերից հետո","Приостановить новые операции через дней просрочки"),
    off:t("Off","Անջատված","Отключено"),sandbox:t("Test mode","Թեստային ռեժիմ","Тестовый режим"),
    live:t("Live","Գործող","Рабочий режим")
  };
}

export function Payments({view:v,t,settings,proof,busy,refresh}:Props){
  const c=v.collections!;
  const l=labels(t), owner=!!proof;
  const [pending,set]=useState<{request:Request;summary:string}>();
  const [preview,show]=useState<{rows:Match[];result:Preview}>();
  const [waiting,wait]=useState(false), [error,fail]=useState(""), [saved,done]=useState(false);
  const disabled=busy||waiting||!!pending;
  const base=settings.baseUrl.replace(/\/+$/,"")+(owner?"/api/platform/companies/":"/api/companies/")+v.companyId+(owner?"/collections":"/billing/cards");
  const bills=v.invoices.filter(b=>b.number&&b.balance>0&&b.data.currency==="AMD");
  const generic=t("Check the details and refresh. If you started a payment, check its status before trying again.",
    "Ստուգեք տվյալները և թարմացրեք։ Վճարումը կրկնելուց առաջ ստուգեք դրա կարգավիճակը։","Проверьте данные и обновите страницу. Перед повторной оплатой проверьте статус.");
  function review(request:Request,summary=""){
    fail("");done(false);set({request,summary});
  }
  async function send(request?:Request,period?:number){
    wait(true);fail("");done(false);
    try{
      const res=await fetch(base+(request?"":"/export"+(period?"?period="+period:"")),{
        method:request?"POST":"GET",redirect:"error",cache:"no-store",
        headers:{Authorization:"Bearer "+settings.accessToken,...(proof?{"X-Platform-Proof":proof}:{}),...(request?{"Content-Type":"application/json"}:{})},
        body:request?JSON.stringify(owner?request:{...request,revision:c.revision}):undefined
      });
      if(!res.ok)throw Error();
      if(!request){
        const a=document.createElement("a");
        a.href=URL.createObjectURL(await res.blob());a.download="SatisfAI-"+v.companyId+(period?"-"+period+".json":"-accounting.xlsx");
        a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);return;
      }
      const result=res.status===204?{}:await res.json();
      if(request.action==="preview"){show({rows:request.rows as Match[],result});return;}
      if(result.redirect){
        const url=new URL(result.redirect);
        if(url.protocol!=="https:"||url.host!==(c.mode==="live"?"epg.arca.am":"testepg.arca.am")||url.username||url.password)throw Error();
        window.location.assign(url.href);return;
      }
      set(undefined);show(undefined);done(true);await refresh?.();
    }catch{set(undefined);fail(generic);}
    finally{wait(false)}
  }
  function form(e:FormEvent<HTMLFormElement>,action:string){
    e.preventDefault();
    const d=new FormData(e.currentTarget);
    const amount=Number(d.get("amount")),reference=String(d.get("reference")||"");
    if(action==="enable"){review({action,amount,consent:"monthly-v1"},l.limit+" · "+money(amount));return}
    if(action==="policy"){
      const selected=["autoIssue","deliver","remind","applyWallet"].filter(k=>d.has(k));
      const graceDays=d.get("grace")?Number(d.get("grace")):null;
      review({action,revision:c.policy?.revision??0,autoIssue:d.has("autoIssue"),deliver:d.has("deliver"),
        remind:d.has("remind"),applyWallet:d.has("applyWallet"),graceDays},
        [...selected.map(k=>l[k]),l.grace+" · "+(graceDays||l.off)].join(" · "));return;
    }
    review({action,amount,reference,period:Number(d.get("period"))},reference+(amount?" · "+money(amount):" · "+String(d.get("period"))));
  }
  const active=c.orders.filter(o=>["opening","pending","review","challenge"].includes(o.state));
  return <section className="pay-box">
    <div className="pa-row"><h3>{t("Payments & collections","Վճարումներ և գանձումներ","Платежи и поступления")}</h3>
      <span className="pay-mode">ArCa EPG · {l[c.mode]}</span></div>
    <div className="pay-summary">
      <div><small>{l.wallet}</small><strong>{money(c.wallet)}</strong></div>
      <div><small>{t("Bank card","Բանկային քարտ","Банковская карта")}</small><strong>{c.attached?"•••• "+(c.lastFour||"••••"):"—"}</strong></div>
      <div><small>{l.monthly}</small><strong>{c.limit?money(c.limit):l.off}</strong></div>
    </div>
    {c.suspended&&<p role="alert">{t("New uploads and sessions are paused until overdue balances are cleared.",
      "Նոր վերբեռնումներն ու սեսիաները դադարեցվել են մինչև պարտքի մարումը։","Новые загрузки и сессии приостановлены до погашения долга.")}</p>}
    {!owner&&!c.attached&&(c.mode==="off"||(!c.verify&&!bills.length))&&
      <button type="button" disabled aria-describedby="card-unavailable">{l.attach}</button>}
    {c.mode==="off"&&<p className="pa-hint" id="card-unavailable">{t(
      "Card payments are disabled. You can attach a card once SatisfAI enables ArCa EPG. Bank transfers remain available.",
      "Քարտով վճարումն անջատված է։ Կարող եք քարտ կցել, երբ SatisfAI-ն ակտիվացնի ArCa EPG-ն։ Բանկային փոխանցումները հասանելի են։",
      "Оплата картой отключена. Привязать карту можно будет после подключения ArCa EPG со стороны SatisfAI. Банковские переводы доступны.")}</p>}
    {c.mode==="sandbox"&&<p className="pa-hint">{t("Test cards only. Test payments do not settle invoices.","Միայն թեստային քարտեր։ Փորձնական վճարումները չեն մարում հաշիվները։","Только тестовые карты. Тестовые платежи не погашают счета.")}</p>}
    {!owner&&c.mode!=="off"&&<>
      <small>{t("Enter card details only on the bank’s page. Saving a card leaves autopay off.","Քարտի տվյալները լրացրեք միայն բանկի էջում։ Քարտը կցելիս ավտովճարումը չի միանում։","Вводите данные карты только на странице банка. Привязка не включает автоплатёж.")}</small>
      {!c.attached&&c.verify&&<button disabled={disabled||active.some(o=>o.kind==="attach"||o.kind==="save")}
        onClick={()=>review({action:"attach",consent:"binding-v1"},money(0))}>{l.attach}</button>}
      {!c.attached&&!c.verify&&<small id="card-unavailable">{t("Attach a card when paying an AMD invoice.","Կցեք քարտը դրամային հաշիվ վճարելիս։","Привязать карту можно при оплате счёта в AMD.")}</small>}
      {c.attached&&<div className="pa-actions">
        {c.limit?<button disabled={disabled} onClick={()=>review({action:"disable"},"•••• "+c.lastFour)}>{l.disable}</button>:
          c.recurring&&<form onSubmit={e=>form(e,"enable")}><label>{l.limit}<input type="number" name="amount" min=".01" max="1000000000" step=".01" required/></label>
            <button disabled={disabled}>{l.enable}</button></form>}
        <button disabled={disabled} onClick={()=>review({action:"remove"},"•••• "+c.lastFour)}>{l.remove}</button>
      </div>}
      {bills.map(b=><div className="pa-row" key={b.period}><b>{b.number} · {money(b.balance)}</b>
        <div className="pa-actions">{(c.attached?["pay"]:["pay","save"]).map(action=>
          <button key={action} disabled={disabled||active.some(o=>o.period===b.period)} onClick={()=>review({action,period:b.period,
            version:b.version,amount:b.balance,consent:action==="save"?"binding-v1":undefined},b.number+" · "+money(b.balance))}>{l[action]}</button>)}</div></div>)}
    </>}
    {owner&&<>
      <details><summary>{t("Collection rules","Գանձման կանոններ","Правила оплаты")}</summary>
        {!c.automation&&<p className="pa-hint">{t("Automation is disabled on the server.","Ավտոմատացումն անջատված է սերվերում։","Автоматизация отключена на сервере.")}</p>}
        <form key={c.policy?.revision||0} onSubmit={e=>form(e,"policy")}>
          {(["autoIssue","deliver","remind","applyWallet"] as const).map(k=><label key={k} className="pay-option">
            <input disabled={!c.automation} name={k} type="checkbox" defaultChecked={!!c.policy?.[k]}/>{l[k]}</label>)}
          <label>{l.grace}<input type="number" name="grace" min="1" max="90" placeholder={l.off} disabled={!c.automation} defaultValue={c.policy?.graceDays??""}/></label>
          <button disabled={disabled||!c.automation}>{l.policy}</button>
        </form>
        <small>{t("Rules apply to new drafts. The overdue hold covers existing unpaid invoices too. Leave days blank to keep service active.",
          "Կանոնները գործում են նոր սևագրերի համար։ Դադարեցումը վերաբերում է նաև առկա ժամկետանց հաշիվներին։ Չդադարեցնելու համար օրերը թողեք դատարկ։",
          "Правила применяются к новым черновикам. Блокировка затрагивает и старые долги. Оставьте дни пустыми для работы без блокировки.")}</small>
      </details>
      <details><summary>{l.wallet} · AMD</summary>
        <form onSubmit={e=>form(e,"deposit")}>
          <label>{l.reference}<input name="reference" required minLength={3} maxLength={80}/></label>
          <label>{l.amount}<input type="number" step=".01" min=".01" max="1000000000" name="amount" required/></label>
          <button disabled={disabled}>{l.deposit}</button>
        </form>
        {c.wallet>0&&bills.map(b=><div key={b.period} className="pa-row"><b>{b.number} · {money(b.balance)}</b>
          <button disabled={disabled} onClick={()=>review({action:"apply",period:b.period,amount:Math.min(c.wallet,b.balance),
            revision:b.version},b.number+" · "+money(Math.min(c.wallet,b.balance)))}>{l.apply}</button></div>)}
      </details>
      <details><summary>{t("Bank statement matching","Բանկային քաղվածքի համադրում","Сверка выписки")}</summary>
        <p>{t("CSV · up to 250 rows. Only unique references matching an issued invoice, currency and full outstanding balance can be posted.",
          "CSV · մինչև 250 տող։ Հաշիվը, արժույթը և մնացորդը պետք է համընկնեն, գործարքի համարը պետք է եզակի լինի։",
          "CSV · до 250 строк. Учитываются уникальные операции с совпадением счёта, валюты и полного остатка.")}</p>
        <code>{title}</code>
        <input type="file" accept=".csv,text/csv" aria-label="CSV" disabled={disabled} onChange={async e=>{
          show(undefined);const f=e.target.files?.[0];e.target.value="";
          if(!f)return;
          try{if(f.size>100000)throw Error();await send({action:"preview",rows:statement(await f.text())})}
          catch{fail(t("Check CSV columns, ISO dates and amounts.","Ստուգեք CSV սյունակները, ամսաթվերն ու գումարները։","Проверьте столбцы CSV, даты ISO и суммы."))}
        }}/>
        {preview&&<><div className="pay-scroll">{preview.result.report.map((r,i)=><div className="pa-row" key={i}>
          <span>{r.date} · {r.reference} · {r.invoice} · {r.amount} {r.currency}</span><b>{l[r.status||"review"]}</b></div>)}</div>
          <button disabled={disabled||!preview.result.count} onClick={()=>review({action:"match",rows:preview.rows,digest:preview.result.digest},
            String(preview.result.count))}>{l.match} · {preview.result.count}</button></>}
      </details>
      <details><summary>{t("Accounting & electronic invoices","Հաշվապահություն և էլեկտրոնային հաշիվներ","Бухгалтерия и электронные счета")}</summary>
        <button disabled={disabled} onClick={()=>void send()}>↓ Excel · {t("Billing journal","Վճարումների մատյան","Журнал расчётов")}</button>
        <small>{t("Download invoice data for your accounting system. Record the external ID after submission. No tax filing is sent here.",
          "Ներբեռնեք հաշվի տվյալները և գրանցեք արտաքին համարը ներկայացնելուց հետո։ Այստեղից հարկային տվյալներ չեն ուղարկվում։",
          "Выгрузите данные и укажите внешний номер после отправки. Здесь данные в налоговую не отправляются.")}</small>
        {v.invoices.filter(b=>b.number).map(b=>{
          const receipt=c.receipts.find(r=>r.period===b.period);
          return <div key={b.period} className="pa-row">
            <button disabled={disabled} onClick={()=>void send(undefined,b.period)}>↓ JSON · {b.number}</button>
            {receipt?<b>{receipt.reference}</b>:<form onSubmit={e=>form(e,"receipt")}>
              <input type="hidden" name="period" value={b.period}/>
              <label>{t("External ID","Արտաքին համար","Внешний номер")}<input name="reference" minLength={3} maxLength={80} required/></label>
              <button disabled={disabled}>{l.receipt}</button></form>}
          </div>
        })}
      </details>
    </>}
    {!!c.orders.length&&<details open={!!active.length}><summary>{t("Payment activity","Վճարումների պատմություն","История платежей")}</summary>
      <div className="pay-scroll">{c.orders.map(o=><div className="pa-row" key={o.id}>
        <span>{new Date(o.createdAt).toLocaleDateString()} · {o.period||l.attach} · {money(o.amount)}
          <small>{l[o.kind]} · {o.sandbox?l.sandbox:l.live} · {o.id.replaceAll("-","")}</small></span>
        <b>{l[o.state]}</b>
        {!owner&&c.mode!=="off"&&active.includes(o)&&<button disabled={disabled} onClick={()=>void send({action:"check",order:o.id})}>{l.check}</button>}
      </div>)}</div></details>}
    {!!c.moves.length&&<details><summary>{t("Prepaid activity","Կանխավճարի շարժ","Движение аванса")}</summary>
      {c.moves.map((m,i)=><div key={i} className="pa-row"><span>{new Date(m.at).toLocaleDateString()} · {m.period||m.reference}</span><b>{money(m.amount)}</b></div>)}</details>}
    {pending&&<div className="pay-confirm" role="group">
      <strong>{l[pending.request.action]} · {pending.summary}</strong>
      {pending.request.action==="remove"&&<p>{t("This turns off future autopay and asks the bank to unlink the card.","Ավտովճարումը կանջատվի, և բանկին կուղարկվի քարտը հեռացնելու հարցում։","Автоплатёж будет отключён, в банк поступит запрос на отвязку карты.")}</p>}
      {pending.request.action==="enable"&&<p>{t("I authorize one automatic card charge per month for new AMD invoices on the due date or within two days, up to this cap. I can disable it here before collection.",
        "Թույլատրում եմ ամսական մեկ ավտոմատ գանձում նոր դրամային հաշիվների համար՝ վճարման օրը կամ հաջորդ երկու օրերին՝ նշված սահմանաչափով։ Մինչև գանձումը կարող եմ անջատել այն այստեղ։",
        "Разрешаю одно списание в месяц по новым счетам в AMD в пределах лимита в день платежа или в следующие два дня. До списания могу отключить его здесь.")}</p>}
      {["attach","save"].includes(pending.request.action)&&<p>{t("I authorize the bank to save this card for future use. Monthly autopay requires separate consent.",
        "Թույլատրում եմ բանկին կցել քարտը հետագա օգտագործման համար։ Ավտովճարման համար անհրաժեշտ է առանձին համաձայնություն։",
        "Разрешаю банку привязать карту. Для автоплатежа нужно отдельное согласие.")}</p>}
      <div className="pa-actions"><button disabled={waiting} onClick={()=>set(undefined)}>{l.cancel}</button>
        <button disabled={waiting||busy} className="pa-primary" onClick={()=>void send(pending.request)}>{l.confirm}</button></div>
    </div>}
    {saved&&<small role="status">{t("Updated. Check payment activity for the bank result.","Թարմացված է։ Ստուգեք բանկի պատասխանը վճարումների պատմությունում։","Обновлено. Проверьте результат банка в истории.")}</small>}
    {error&&<p role="alert">{error}</p>}
  </section>
}

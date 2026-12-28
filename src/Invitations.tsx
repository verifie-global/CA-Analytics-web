import {useEffect,useState} from "react";
import {request} from "./api";
import type {AppSettings} from "./types";
import {useI18n} from "./i18n";
import {groupMessages} from "./groupMessages";

type Person={email:string;fullName:string};
type Row=Person & {id:string;revision:string;state:string;groupId:string|null;groupName:string;created:string;accepted?:string;expires:string;requested:boolean;inviter:string;history:string};
type Directory={rows:Row[];groups:{id:string;name:string}[];company:string;domains:string};
type Props={settings:AppSettings;composing:boolean;close:(sent:boolean)=>void};
const accountOnly = "account-only";
export function Invitations({settings,composing,close}:Props){
  const {locale}=useI18n();
  const t=(en:string,hy:string,ru:string)=>locale==="hy"?hy:locale==="ru"?ru:en;
  const [data,show]=useState<Directory>(),[busy,wait]=useState(false),[message,status]=useState("");
  const [groupDraft,edit]=useState<{row:Row;groupId:string}>();
  const now=Date.now();
  const stateOf=(row:Row)=>row.state==="pending"&&Date.parse(row.expires)<=now?"expired":row.state;
  const editing=groupDraft&&stateOf(groupDraft.row)==="pending"?groupDraft:undefined;
  const [list,people]=useState<Person[]>([]),[preview,view]=useState<{subject:string;html:string}>();
  const [draft,set]=useState({email:"",fullName:"",locale:String(locale),groupId:"",note:"",hours:72,requireMfa:false});
  const [bulk,mode]=useState(false),[progress,count]=useState(0);
  const path="/api/companies/"+settings.companyId+"/invitations";
  const fail=t("Unable to process invitation. Reload and retry.","Չհաջողվեց մշակել հրավերը։ Թարմացրեք և կրկնեք։","Не удалось обработать приглашение. Обновите страницу.");
  const errors:Record<string,string>={
    stale:t("The invitation or group changed. Review the latest details before trying again.",
      "Հրավերը կամ խումբը փոխվել է։ Ստուգեք տվյալները և կրկին փորձեք։",
      "Приглашение или группа изменились. Проверьте актуальные данные и повторите попытку."),
    domain:t("Domain not allowed","Տիրույթն արգելված է","Домен запрещён"),
    duplicate:t("User or invitation already exists","Օգտատերը կամ հրավերն արդեն կա","Пользователь или приглашение уже существует"),
    delivery:t("Delivery failed. Check SMTP settings.","Ստուգեք SMTP կարգավորումները։","Ошибка отправки. Проверьте SMTP."),
    throttled:t("Send limit reached. Try later.","Սահմանաչափը լրացել է։","Лимит отправки. Повторите позже."),
    key:t("MFA unavailable","MFA-ն անհասանելի է","MFA недоступна"),
    file:t("Check headers, names, duplicates and email addresses.","Ստուգեք վերնագրերը, անունները և հասցեները։","Проверьте заголовки, имена, дубликаты и адреса.")
  };
  function reason(e:unknown){return errors[(e as {code?:string}).code??""]||fail}
  async function load(){edit(undefined);try{show(await request<Directory>(settings,path,{cache:"no-store"}))}catch{status(fail)}}
  async function refresh(){wait(true);status("");await load();wait(false)}
  useEffect(()=>{void load()},[path]);
  useEffect(()=>{
    if(!composing||busy)return;
    const escape=(event:KeyboardEvent)=>{
      if(event.key==="Escape" && !event.defaultPrevented){event.preventDefault();close(false)}
    };
    document.addEventListener("keydown",escape);
    return ()=>document.removeEventListener("keydown",escape);
  },[composing,busy,close]);
  useEffect(()=>{view(undefined)},[draft,list,bulk]);
  useEffect(()=>{if(composing){edit(undefined);status("");mode(false);people([]);set(d=>({...d,fullName:"",email:"",note:"",groupId:"",requireMfa:false,hours:72}))}},[composing]);
  const post=<T,>(suffix:string,input:unknown)=>request<T>(settings,path+suffix,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input)});
  const targets=bulk?list:[{email:draft.email,fullName:draft.fullName}];
  const validGroup = (id:string) => id === accountOnly || data?.groups.some(group => group.id === id);
  const canIssue = !busy && !!data && targets.length > 0 && validGroup(draft.groupId);
  async function issue(test:boolean){
    if(!canIssue)return;
    wait(true);status("");count(0);
    const payload=(p:Person)=>({...draft,...p,groupId:draft.groupId === accountOnly ? null : draft.groupId});
    try{
      if(test){view(await post<{subject:string;html:string}>("/issue/preview",payload(targets[0])));return}
      const failed:string[]=[];
      for(const [n,p] of targets.entries()){
        try{await post("/issue/send",payload(p))}
        catch(e){failed.push(p.email+" · "+reason(e))}
        count(n+1);
      }
      await load();
      status([t("Sent","Ուղարկված","Отправлено")+" "+(targets.length-failed.length)+" / "+targets.length,...failed].join("\n"));
      if(!failed.length || bulk)close(true);
    }catch(e){status(reason(e))}finally{wait(false);count(0)}
  }
  const revoke=t("Revoke","Չեղարկել","Отозвать");
  const resend=t("Resend","Կրկին ուղարկել","Отправить снова");
  async function change(row:Row,action:string){
    if(!window.confirm((action==="revoke"?revoke:resend)+" · "+row.email+"?"))return;
    wait(true);status("");
    try{await post("/"+row.id+"/"+action,{})}catch(e){status(reason(e))}
    finally{await load();wait(false)}
  }
  const fmt=(value:string)=>new Date(value).toLocaleString(locale,{dateStyle:"medium",timeStyle:"short"});
  const labels:Record<string,string>={pending:t("Pending","Սպասող","Ожидает"),accepted:t("Accepted","Ընդունված","Принято"),revoked:t("Revoked","Չեղարկված","Отозвано"),failed:t("Delivery failed","Առաքումը ձախողվեց","Ошибка доставки"),expired:t("Expired","Ժամկետանց","Истекло")};
  const group=t("Access group","Մուտքի խումբ","Группа доступа"),expiry=t("Expires","Վավեր է մինչև","Срок действия");
  const noGroups = data?.groups.length === 0;
  const explainAccess = noGroups || draft.groupId === accountOnly;
  const {text} = groupMessages(locale);
  const groupOptions = <>
    {data?.groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
    <option value={accountOnly}>{t("No group · Account only","Առանց խմբի · Միայն հաշիվը","Без группы · Только профиль")}</option>
  </>;
  async function saveGroup(){
    if(busy || !editing || !validGroup(editing.groupId))return;
    const {row,groupId}=editing;
    if(groupId===(row.groupId??accountOnly))return;
    wait(true);status("");
    try{
      const updated=await request<Row>(settings,path+"/"+row.id+"/group",{
        method:"PUT",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({revision:row.revision,groupId:groupId===accountOnly?null:groupId})
      });
      show(current=>current && {...current,rows:current.rows.map(item=>item.id===row.id?updated:item)});
      edit(undefined);
      status(text("saved")+" · "+row.email);
    }catch(e){
      status(reason(e));
      if((e as {code?:string}).code==="stale")await load();
    }finally{wait(false)}
  }
  function groupCell(row:Row,pending:boolean){
    if(!pending)return row.groupName||"—";
    const current=row.groupId??accountOnly;
    const selected=data?.groups.find(g=>g.id===row.groupId);
    const action=row.groupId?t("Change group","Փոխել խումբը","Изменить группу"):t("Set group","Ընտրել խումբ","Назначить группу");
    if(editing?.row.id!==row.id)return <div className="iv-group">
      <span>{selected?.name||row.groupName||text("accountOnly")}</span>
      {noGroups&&!row.groupId?<small>{text("empty")}</small>:
        <button type="button" className="secondary-button" disabled={busy || !!editing}
          aria-label={action+" · "+row.email}
          onClick={()=>{status("");edit({row,groupId:current})}}>{action}</button>}
    </div>;
    return <form className="iv-group iv-group-edit" onSubmit={e=>{e.preventDefault();void saveGroup()}}
      onKeyDown={e=>{if(e.key==="Escape"&&!busy){e.preventDefault();edit(undefined)}}}>
      <select autoFocus aria-label={group+" · "+row.email} value={editing.groupId} disabled={busy}
        onChange={e=>edit({...editing,groupId:e.target.value})}>
        {row.groupId&&!selected&&<option disabled value={row.groupId}>{row.groupName} · {t("Unavailable","Անհասանելի","Недоступна")}</option>}
        {groupOptions}
      </select>
      <small>{t("The original link stays valid. No email will be sent.",
        "Սկզբնական հղումը կմնա վավեր։ Նամակ չի ուղարկվի։",
        "Ссылка останется действительной. Новое письмо не отправится.")}</small>
      <div>
        <button disabled={busy||editing.groupId===current||!validGroup(editing.groupId)}>{t("Save","Պահպանել","Сохранить")}</button>
        <button type="button" className="secondary-button" disabled={busy} onClick={()=>edit(undefined)}>{text("cancel")}</button>
      </div>
    </form>;
  }
  const notice=message&&<div role="status" className="iv-notice">{message}</div>;
  return <div className="iv" data-i18n-skip>
    {!composing&&<>{notice}
      <div className="iv-line"><span>{t("Invitation history","Հրավերների պատմություն","История приглашений")} · {data?.rows.length??"…"}</span><button className="secondary-button" disabled={busy} onClick={()=>void refresh()}>↻ {t("Refresh","Թարմացնել","Обновить")}</button></div>
      {!data?"…":!data.rows.length?<p>{t("No invitations yet","Դեռ հրավերներ չկան","Приглашений пока нет")}</p>:
      <div className="iv-scroll"><table><thead><tr><th>{t("Recipient","Ստացող","Получатель")}</th><th>{group}</th><th>{t("Invited by","Հրավիրող","Отправитель")}</th><th>{expiry}</th><th>{t("Status","Կարգավիճակ","Статус")}</th><th>{t("Actions","Գործողություններ","Действия")}</th></tr></thead>
        <tbody>{data.rows.map(row=>{
          const state=stateOf(row);
          return <tr key={row.id}><td><b>{row.fullName}</b><small>{row.email}</small></td><td>{groupCell(row,state==="pending")}</td>
          <td>{row.inviter}<small>{fmt(row.created)}</small></td><td>{fmt(row.expires)}</td>
          <td><span className={"iv-state "+state}>{labels[state]}</span>{row.accepted&&<small>{fmt(row.accepted)}</small>}
            {state==="expired"&&row.requested&&<small>{t("Renewal requested","Նոր հրավեր է պահանջվել","Запрошено повторно")}</small>}</td>
          <td>{state!=="accepted"&&<><button disabled={busy||!!editing} onClick={()=>void change(row,"resend")}>{state==="failed"?t("Retry","Կրկնել","Повторить"):state==="revoked"?t("Reinvite","Կրկին հրավիրել","Пригласить снова"):resend}</button>
          {state!=="revoked"&&<button className="secondary-button" disabled={busy||!!editing} onClick={()=>void change(row,"revoke")}>{revoke}</button>}</>}
          <details><summary>{t("Details","Մանրամասներ","Подробнее")}</summary><pre>{row.history}</pre></details></td></tr>
        })}</tbody></table></div>}</>}
    {composing&&<div className="modal-backdrop"><section className="modal-card iv-card" role="dialog" aria-modal="true" aria-labelledby="iv-title">
      <div className="modal-heading iv-heading"><h2 id="iv-title">{t("Invite to","Հրավիրել","Пригласить в")} {data?.company||settings.companyName||settings.companyId}</h2>
        <button type="button" className="modal-close" aria-label={t("Close","Փակել","Закрыть")} disabled={busy} onClick={()=>close(false)}>
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15"/></svg>
        </button></div>
      <div className="iv-tabs"><button disabled={busy} aria-pressed={!bulk} onClick={()=>mode(false)}>{t("One person","Մեկ անձ","Один человек")}</button><button disabled={busy} aria-pressed={bulk} onClick={()=>mode(true)}>Excel / CSV</button></div>
      <form onSubmit={e=>{e.preventDefault();void issue(false)}}>
        <fieldset disabled={busy||!data} className="iv-fields">
          {bulk?<div className="wide">
            <label>Excel (.xlsx) / CSV · 100 {t("people max","անձ առավելագույնը","человек максимум")} · 512 KB
            <input type="file" accept=".csv,.xlsx" onChange={async e=>{
              const file=e.target.files?.[0];people([]);status("");if(!file)return;
              wait(true);
              try{
                if(file.size>524288)throw {code:"file"};
                people(await request<Person[]>(settings,path+"/import",{method:"POST",headers:{"Content-Type":/\.csv$/i.test(file.name)?"text/csv":"application/octet-stream"},body:file}));
              }catch(e){status(reason(e))}finally{wait(false)}
            }}/></label>
            <a download="invites.csv" href="data:text/csv;charset=utf-8,email%2CfullName%0D%0A">{t("Download template","Ներբեռնել ձևանմուշը","Скачать шаблон")} · email, fullName</a>
            <div className="iv-roster">{list.map(p=><div key={p.email}>{p.fullName} · {p.email}</div>)}</div>
          </div>:<>
          <label>{t("Full name","Անուն ազգանուն","Имя и фамилия")}<input required maxLength={200} value={draft.fullName} onChange={e=>set({...draft,fullName:e.target.value})}/></label>
          <label>{t("Email","Էլ. հասցե","Эл. почта")}<input type="email" required maxLength={254} value={draft.email} onChange={e=>set({...draft,email:e.target.value})}/></label></>}
          {data?.domains&&<small className="wide">{t("Allowed domains","Թույլատրելի տիրույթներ","Разрешённые домены")} · {data.domains}</small>}
          <label>{group}
            <select required value={draft.groupId} aria-describedby={explainAccess ? "iv-group-help" : undefined}
              onChange={e=>set({...draft,groupId:e.target.value})}>
              <option value="" disabled>{t("Choose access","Ընտրեք մուտքի իրավունքը","Выберите доступ")}</option>
              {groupOptions}
            </select>
          </label>
          <label>{t("Language","Լեզու","Язык")}<select value={draft.locale} onChange={e=>set({...draft,locale:e.target.value})}><option value="en">English</option><option value="hy">Հայերեն</option><option value="ru">Русский</option></select></label>
          {explainAccess && <small id="iv-group-help" className="wide" role="status">
            {noGroups && text("empty") + " "}
            {t("Without a group, invitees can only manage their account. After activation, add them to a group under",
              "Առանց խմբի հրավիրված օգտատերերը կարող են կառավարել միայն իրենց հաշիվը։ Ակտիվացումից հետո նրանց ավելացրեք խմբում՝",
              "Без группы приглашённым доступен только их профиль. После активации добавьте их в группу в разделе")}
            {" "}{text("management")} → {text("title")}
          </small>}
          <label>{expiry}<select value={draft.hours} onChange={e=>set({...draft,hours:Number(e.target.value)})}>{[24,48,72,168].map(n=><option key={n} value={n}>{n} {t("hours","ժամ","ч.")}</option>)}</select></label>
          <label className="iv-check"><input type="checkbox" checked={draft.requireMfa} onChange={e=>set({...draft,requireMfa:e.target.checked})}/>{t("Require MFA","Պարտադիր MFA","Обязательная MFA")}</label>
          <label className="wide">{t("Personal message (optional)","Անձնական ուղերձ (ըստ ցանկության)","Сообщение (необязательно)")}<textarea maxLength={500} rows={2} value={draft.note} onChange={e=>set({...draft,note:e.target.value})}/></label>
        </fieldset>
        {notice}
        {preview&&<><b>{preview.subject}</b><iframe sandbox="" title={preview.subject} srcDoc={preview.html}/></>}
        <div className="iv-line iv-footer">
          <button type="button" className="secondary-button" disabled={busy} onClick={()=>close(false)}>{t("Cancel","Չեղարկել","Отмена")}</button>
          <button type="button" className="secondary-button" disabled={!canIssue} onClick={e=>{if(e.currentTarget.form?.reportValidity())void issue(true)}}>{t("Preview email","Նախադիտել","Предпросмотр")}</button>
        <button disabled={!canIssue}>{busy?progress+" / "+targets.length:t("Send invitation","Ուղարկել հրավեր","Пригласить")+(bulk?" · "+targets.length:"")}</button></div>
      </form>
    </section></div>}
  </div>
}

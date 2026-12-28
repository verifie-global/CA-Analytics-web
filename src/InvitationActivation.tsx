import {useEffect,useState} from "react";
import {AuthenticatorSetup} from "./AuthenticatorSetup";

type Setup={company:string;email:string;locale:string;key?:string;enrollment?:string;logo:string;color:string};
export function InvitationActivation({token}:{token:string}){
  const [setup,setSetup]=useState<Setup>(),[locale,language]=useState("en"),[busy,setBusy]=useState(false);
  const [error,setError]=useState(""),[password,setPassword]=useState(""),[code,setCode]=useState(""),[show,toggle]=useState(false);
  const [done,finish]=useState<number>();
  const t=(en:string,hy:string,ru:string)=>locale==="hy"?hy:locale==="ru"?ru:en;
  async function call(action:string,body={},signal?:AbortSignal){
    const response=await fetch("https://ca.satisfai.cx/api/join/"+action,{method:"POST",headers:{"Content-Type":"application/json"},
      signal,redirect:"error",cache:"no-store",body:JSON.stringify({token,...body})});
    const result=await response.json();
    if(!response.ok)throw Error(result.code);
    return result;
  }
  useEffect(()=>{
    const controller=new AbortController();
    call("open",{},controller.signal).then(data=>{setSetup(data);language(data.locale)}).catch(e=>{if(!controller.signal.aborted)setError(e.message||"expired")});
    return ()=>controller.abort();
  },[token]);
  const expired=t("This link is unavailable. Ask your administrator for a new invitation.","Հղումն անհասանելի է։ Դիմեք ադմինիստրատորին նոր հրավերի համար։","Ссылка недоступна. Попросите администратора отправить новое приглашение.");
  return <main className="iv-entry" data-i18n-skip><section className="iv-card" style={{borderTopColor:setup?.color}}>
    <div className="iv-line"><strong style={{color:setup?.color}}>SatisfAI</strong>
      <select aria-label="Language" value={locale} onChange={e=>language(e.target.value)}><option value="en">English</option><option value="hy">Հայերեն</option><option value="ru">Русский</option></select></div>
    {setup?.logo && <img src={setup.logo} alt="" referrerPolicy="no-referrer"/>}
    <h1>{done?t("Welcome","Բարի գալուստ","Добро пожаловать"):t("Activate account","Ակտիվացնել հաշիվը","Активация учётной записи")}</h1>
    {setup && <p>{setup.company} · {setup.email}</p>}
    {done?<><p>{t("Your account is ready. Sign in with company ID","Ձեր հաշիվը պատրաստ է։ Մուտք գործեք ընկերության համարով","Ваша учётная запись готова. Код компании для входа")} <b>{done}</b></p>
      <a href={`/?signIn=${done}`}>{t("Sign in","Մուտք","Войти")} →</a></>:setup?<form onSubmit={async e=>{
        e.preventDefault();if(busy)return;setBusy(true);setError("");
        try{const result=await call("accept",{password,code,locale,enrollment:setup.enrollment});finish(result.companyId);setPassword("");setCode("")}
        catch(e){setError((e as Error).message||"expired")}finally{setBusy(false)}
      }}>
      <label>{t("Create password · 12+ characters","Գաղտնաբառ · նվազագույնը 12 նիշ","Пароль · от 12 символов")}
        <input required autoComplete="new-password" type={show?"text":"password"} minLength={12} maxLength={256} value={password} onChange={e=>setPassword(e.target.value)}/></label>
      <meter aria-label="Password strength" min={0} max={4} value={Number(password.length>=8)+Number(password.length>=12)+Number(password.length>=16)+Number(/\d/.test(password)&&/[^\w]/.test(password))}/>
      <label className="iv-check"><input type="checkbox" checked={show} onChange={()=>toggle(!show)}/>{t("Show password","Ցույց տալ գաղտնաբառը","Показать пароль")}</label>
      {setup.key && <><AuthenticatorSetup signin secret={setup.key} userId={setup.email} t={t}/>
        <label>{t("Authenticator code","Authenticator կոդ","Код Authenticator")}<input autoComplete="one-time-code" required inputMode="numeric" pattern="[0-9]{6}" value={code} onChange={e=>setCode(e.target.value)}/></label></>}
      <button disabled={busy}>{t("Activate account","Ակտիվացնել հաշիվը","Активировать")} →</button>
    </form>:!error?"…":null}
    {error==="renew"?<button disabled={busy} onClick={async()=>{setBusy(true);try{await call("request");setError("requested")}catch{setError("expired")}finally{setBusy(false)}}}>{t("Link expired · Request a new invitation","Ժամկետն ավարտվել է · Խնդրել նոր հրավեր","Срок истёк · Запросить приглашение")}</button>:
    error && <p role="alert">{error==="requested"?t("Request recorded for your administrator.","Հարցումը գրանցված է։","Запрос зарегистрирован."):error==="invalid_mfa"?t("Check the Authenticator code.","Ստուգեք կոդը։","Проверьте код."):error==="password"?t("Choose a stronger password.","Ընտրեք բարդ գաղտնաբառ։","Выберите более сложный пароль."):expired}</p>}
  </section></main>
}

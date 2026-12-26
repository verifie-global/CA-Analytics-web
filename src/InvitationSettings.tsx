import {useState} from "react";
import type {AppSettings} from "./types";
import {useI18n} from "./i18n";
import {request} from "./api";

type Brand={domains:string;logo:string;color:string;reminders:boolean;copy:Record<string,string>|null};
export function InvitationSettings({settings}:{settings:AppSettings}){
  const {locale}=useI18n();
  const t=(en:string,hy:string,ru:string)=>locale==="hy"?hy:locale==="ru"?ru:en;
  const [brand,set]=useState<Brand>(),[version,rev]=useState(0),[lang,language]=useState<string>(locale);
  const [kind,choose]=useState("invite"),[msg,status]=useState(""),[busy,wait]=useState(false);
  const path="/api/companies/"+settings.companyId+"/invitations/policy";
  const key=lang+"-"+kind;
  async function run(save=false){
    wait(true);status("");
    try{
      const result=await request<{version:number;brand:Brand}>(settings,path,save?{
        method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({version,brand:{...brand,domains:brand?.domains.split(",").map(d=>d.trim().toLowerCase()).filter(Boolean).join(",")}})
      }:{cache:"no-store"});
      rev(result.version);
      if(save)status(t("Saved","Պահպանված է","Сохранено"));else set(result.brand);
    }catch{status(t("Check the domains and HTTPS logo URL, then reload if needed.","Ստուգեք տիրույթները և HTTPS հղումը։","Проверьте домены и HTTPS-ссылку, затем обновите страницу."))}
    finally{wait(false)}
  }
  return <details className="iv-prefs" onToggle={e=>{if(e.currentTarget.open&&!brand&&!busy)void run()}}>
    <summary>{t("Invitation emails & allowed domains","Հրավերների նամակներ և թույլատրելի տիրույթներ","Письма-приглашения и разрешённые домены")}</summary>
    {brand&&<div className="iv-fields">
      <label className="wide">{t("Allowed email domains · comma-separated, blank allows all","Թույլատրելի տիրույթներ · բաժանեք ստորակետերով, դատարկ՝ բոլորը","Домены через запятую · пусто для всех")}<input placeholder="example.com, example.am" value={brand.domains} onChange={e=>set({...brand,domains:e.target.value})}/></label>
      <label>{t("Company logo URL","Լոգոյի հղում","Ссылка на логотип")}<input type="url" placeholder="https://" value={brand.logo} onChange={e=>set({...brand,logo:e.target.value})}/></label>
      <label>{t("Brand color","Գույն","Цвет")}<input type="color" value={brand.color} onChange={e=>set({...brand,color:e.target.value})}/></label>
      <label>{t("Email","Նամակ","Письмо")}<select value={kind} onChange={e=>choose(e.target.value)}><option value="invite">{t("Invitation","Հրավեր","Приглашение")}</option><option value="reminder">{t("Reminder","Հիշեցում","Напоминание")}</option><option value="welcome">{t("Welcome","Ողջույն","Приветствие")}</option></select></label>
      <label>{t("Language","Լեզու","Язык")}<select value={lang} onChange={e=>language(e.target.value)}><option value="en">English</option><option value="hy">Հայերեն</option><option value="ru">Русский</option></select></label>
      <label className="wide">{t("Message below greeting · blank uses default","Ուղերձ ողջույնից հետո · դատարկ՝ լռելյայն","Текст после приветствия · пусто для стандартного текста")}<textarea rows={4} maxLength={800} value={brand.copy?.[key]??""} onChange={e=>set({...brand,copy:{...brand.copy,[key]:e.target.value}})}/></label>
      <label className="wide iv-check"><input type="checkbox" checked={brand.reminders} onChange={e=>set({...brand,reminders:e.target.checked})}/>{t("Send one reminder before expiry","Հիշեցնել մեկ անգամ մինչև ժամկետի ավարտը","Напомнить один раз до истечения срока")}</label>
      <button type="button" disabled={busy} onClick={()=>void run(true)}>{t("Save changes","Պահպանել","Сохранить")}</button>
    </div>}
    <p role="status">{busy?"…":msg}</p>
  </details>
}
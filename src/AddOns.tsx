import { useState } from "react";

type T = (en:string,hy:string,ru:string)=>string;
export const keys = ["autoQa","knowledgeChecks","alerts","workflows"] as const;
type Key = typeof keys[number];
export type AddOnFees = Partial<Record<Key,number|null>>;
export type AddOnAccess = Record<Key,boolean> & {churn?:boolean;aiAlerts?:boolean};

export function names(t:T) {
  return {
    autoQa:t("Automatic QA","Որակի ավտոմատ գնահատում","Автооценка качества"),
    knowledgeChecks:t("Knowledge checks","Գիտելիքների ստուգում","Проверка знаний"),
    alerts:t("Alerts","Ահազանգեր","Оповещения"),
    workflows:t("Workflows","Աշխատանքային հոսքեր","Рабочие процессы")
  };
}

export function addOnRows(fees:AddOnFees | null | undefined,t:T,format:(amount:number)=>string) {
  return keys.flatMap(k=>{
    const fee=fees?.[k];
    if (fee==null) return [];
    return [[names(t)[k],fee===0?t("Included","Ներառված է","Включено"):format(fee)]];
  });
}

export function AddOnSummary({fees,currency,t}:{fees?:AddOnFees|null;currency:string;t:T}) {
  if (!fees) return null;
  const lines=addOnRows(fees,t,n=>n.toLocaleString()+" "+currency);
  return <div className="sub-extras">
    <b>{t("Call Analytics add-ons","Call Analytics-ի լրացուցիչ ծառայություններ","Дополнения Call Analytics")}</b>
    <small>{lines.length?t("Monthly rates before tax","Ամսավճարներ առանց հարկի","В месяц до налога"):t("No add-ons selected","Ծառայություններ ընտրված չեն","Дополнения не выбраны")}</small>
    {lines.map(([name,price])=><div key={name} className="pa-row"><span>{name}</span><strong>{price}</strong></div>)}
  </div>;
}

export function AddOnEditor({initial,required,parent,currency,t}:{
  initial?:AddOnFees|null; required:boolean; parent:boolean; currency:string; t:T;
}) {
  const [managed,setManaged]=useState(required);
  const [active,setActive]=useState(keys.filter(k=>initial?.[k]!=null));
  const label=names(t);
  const monthly=t("Monthly fee","Ամսավճար","Плата за месяц");
  return <fieldset>
    <legend>{t("Call Analytics add-ons","Call Analytics-ի լրացուցիչ ծառայություններ","Дополнения Call Analytics")}</legend>
    {managed && <input type="hidden" name="managed" value="1"/>}
    {!required && <div className="sub-switches"><label><input type="checkbox" checked={managed} disabled={!parent}
      onChange={e=>setManaged(e.target.checked)}/>{t("Manage add-ons separately","Կառավարել ծառայություններն առանձին","Управлять дополнениями отдельно")}</label></div>}
    {!managed && <small>{t("Current access stays unchanged. Separate management becomes permanent when saved.",
      "Գործող հասանելիությունը պահպանվում է։ Պահպանելուց հետո առանձին կառավարումը դառնում է մշտական։",
      "Текущий доступ сохраняется. После сохранения раздельное управление станет постоянным.")}</small>}
    {!parent && <small>{t("Enable Call Analytics to select services. Saving without it clears managed add-ons.",
      "Ծառայությունների համար միացրեք Call Analytics-ը։ Առանց դրա պահպանելիս ընտրված ծառայությունները կհեռացվեն։",
      "Включите Call Analytics для выбора услуг. При сохранении без него выбранные дополнения будут удалены.")}</small>}
    <div hidden={!parent || !managed}>
      <p>{t("Only selected services will be available. Enter 0 to include a service. Paid services require an assigned tariff. Monthly fees exclude tax and are prorated by active day. Trials are free.",
        "Հասանելի կլինեն միայն ընտրված ծառայությունները։ Անվճար ներառելու համար նշեք 0։ Վճարովի ծառայության համար անհրաժեշտ է սակագին։ Ամսավճարն առանց հարկի է և հաշվարկվում է ըստ ակտիվ օրերի։ Փորձաշրջանն անվճար է։",
        "Будут доступны только выбранные услуги. Укажите 0 для бесплатного включения. Для платных услуг нужен назначенный тариф. Плата указана без налога и рассчитывается по активным дням. Пробный период бесплатный.")}</p>
      <div className="sub-options">{keys.map(k=>{
        const checked=active.includes(k);
        return <div key={k}>
          <div className="sub-switches"><label><input type="checkbox" checked={checked} disabled={!managed || !parent}
            onChange={e=>setActive(e.target.checked?[...active,k]:active.filter(a=>a!==k))}/>{label[k]}</label></div>
          <small className={checked?"aw-on":""}>{checked?t("Enabled","Միացված","Включено"):t("Disabled","Անջատված","Отключено")}</small>
          <label>{monthly} · {currency}
            <input aria-label={label[k]+" · "+monthly} type="number" name={"extra-"+k} min="0" step="0.01" max="1000000000"
              disabled={!parent || !managed || !checked} required={checked} defaultValue={initial?.[k]??""}/>
          </label>
        </div>;
      })}</div>
    </div>
  </fieldset>;
}

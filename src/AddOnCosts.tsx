import { useState, type FormEvent } from "react";

type Translate=(en:string,hy:string,ru:string)=>string;
type Source={provider:string;model:string;responses:number;withCost:number;input:number;output:number;withTokens:number;credits:number};
type Evidence={supplier:number;infrastructure:number;other:number;reference:string;creditRate?:number|null;credits:number;responses:number;units:number};
type Version={revision:number;actorId:number;createdAt:string;cost:number;evidence?:Evidence|null};
type Row={code:string;name:string;unit:string;units:number;responses:number;credits:number;sources:Source[];
  revenue?:number|null;estimate?:number|null;actual?:number|null;unitCost?:number|null;changed:boolean;history:Version[]};
export type AddOnPanel={companyActual:boolean;rows:Row[]};
type Props={t:Translate;busy:boolean;currency:string;panel:AddOnPanel;save:(v:object)=>void};

const fmt=(v?:number|null,places=2)=>v==null?"—":v.toLocaleString(undefined,{maximumFractionDigits:places});
function Expense({row:r,t,busy,currency,save}:Omit<Props,"panel">&{row:Row}){
  const last=r.history[0], prior=last?.evidence;
  const covered=r.sources.reduce((n,x)=>n+x.withCost,0);
  const available=covered>0&&covered===r.responses;
  const [useCredits,toggle]=useState(available&&prior?.creditRate!=null);
  const [review,setReview]=useState<{total:number;data:Evidence}>();
  const labels={supplier:t("Supplier cost","Մատակարարի ծախս","Расходы поставщика"),
    infrastructure:t("Infrastructure","Ենթակառուցվածք","Инфраструктура"),other:t("Other costs","Այլ ծախսեր","Прочие расходы")};
  const parts=["supplier","infrastructure","other"] as const;
  function preview(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const f=new FormData(e.currentTarget);
    const creditRate=useCredits?Number(f.get("creditRate")):null;
    const data={creditRate,supplier:useCredits?0:Number(f.get("supplier")),infrastructure:Number(f.get("infrastructure")),
      other:Number(f.get("other")),reference:String(f.get("reference")).trim(),credits:r.credits,responses:r.responses,units:r.units};
    const supplier=creditRate==null?data.supplier:Math.round(r.credits*creditRate*100+1e-8)/100;
    setReview({data,total:supplier+data.infrastructure+data.other});
  }
  return <div className="ac-detail">
    <div className="fn-inline">
      <small>{t("Direct charges before credits","Ուղղակի վճարներ մինչև ճշգրտումը","Начислено до корректировок")} · {fmt(r.revenue)} {currency}</small>
      <small>{t("Estimated cost","Գնահատված ծախս","Оценка затрат")} · {fmt(r.estimate)} {currency}</small>
    </div>
    {r.changed&&<div className="pa-hint">{t("Usage changed after confirmation. Review and save an updated total.",
      "Հաստատումից հետո սպառումը փոխվել է։ Ստուգեք և թարմացրեք գումարը։","Потребление изменилось. Проверьте и обновите сумму.")}</div>}
    {r.sources.length>0&&<div className="ac-sources">
      <b>{t("Model responses","Մոդելի պատասխաններ","Ответы моделей")} · {r.responses}</b>
      {r.sources.map(s=><div key={s.provider+"/"+s.model}>
        <span>{s.provider} · {s.model} × {s.responses}</span>
        <span>{t("Tokens in / out","Մուտքային / ելքային թոքեններ","Токены вход / выход")} · {s.withTokens?fmt(s.input)+" / "+fmt(s.output):"—"} ({s.withTokens}/{s.responses})</span>
        <span>{t("Credits","Կրեդիտներ","Кредиты")} · {s.withCost?fmt(s.credits,12):"—"} ({s.withCost}/{s.responses})</span>
      </div>)}
      {!available&&<small>{t("Some responses lack costs. Use your supplier statement.","Որոշ պատասխանների ծախսերը բացակայում են։ Օգտվեք մատակարարի քաղվածքից։","Часть расходов неизвестна. Используйте выписку поставщика.")}</small>}
    </div>}
    <form onSubmit={preview} className="ac-entry" onChange={()=>setReview(undefined)}>
      {available&&<label className="ac-switch"><input type="checkbox" checked={useCredits} disabled={busy}
        onChange={e=>toggle(e.target.checked)}/>{t("Convert reported OpenRouter credits","Փոխարկել OpenRouter կրեդիտները","Пересчитать кредиты OpenRouter")} · {fmt(r.credits,12)}</label>}
      <div className="ac-fields">
        {useCredits&&<label>{currency} / OpenRouter credit<input type="number" name="creditRate" required min=".000001" max="1000000" step=".000001"
          disabled={busy} defaultValue={prior?.creditRate??""}/></label>}
        {parts.filter(k=>k!=="supplier"||!useCredits).map(k=><label key={k}>{labels[k]} · {currency}
          <input type="number" name={k} min="0" max="1000000000" step=".01" disabled={busy} required
            defaultValue={k==="supplier"&&prior?.creditRate!=null?"":prior?.[k]??(k==="supplier"?"":0)}/></label>)}
        <label>{t("Source reference","Աղբյուրի հղում","Ссылка на источник")}
          <input name="reference" maxLength={100} required pattern={".*\\S.*"} disabled={busy} placeholder="INV-001"/></label>
      </div>
      <small>{t("Enter this month's full incremental expense before tax. Exclude shared costs already counted elsewhere. Use 0 only for a verified zero.",
        "Նշեք ամսվա ամբողջ լրացուցիչ ծախսն առանց հարկերի։ Մի կրկնեք ընդհանուր ծախսերը։ 0՝ միայն հաստատված դեպքում։",
        "Укажите все дополнительные расходы за месяц без налогов. Исключите ранее учтённые затраты. Ноль требует подтверждения.")}</small>
      <div className="pa-actions">
        {!review?<button type="submit" disabled={busy}>{t("Review cost","Ստուգել ծախսը","Проверить сумму")}</button>:<>
          <b>{r.name} · {fmt(review.total)} {currency} · {review.data.reference}</b>
          <button type="button" disabled={busy} onClick={()=>setReview(undefined)}>{t("Back","Հետ","Назад")}</button>
          <button type="button" disabled={busy||!review.data.reference||review.total>1e9} className="pa-primary"
            onClick={()=>save({...review.data,code:r.code,revision:last?.revision??0})}>{t("Confirm expense","Հաստատել ծախսը","Подтвердить расход")}</button>
        </>}
      </div>
    </form>
    {!!last&&<details><summary>{t("Cost history","Ծախսերի պատմություն","История расходов")} · {r.history.length}</summary>
      {r.history.map(v=><div className="ac-version" key={v.revision}>
        <b>v{v.revision} · {fmt(v.cost)} {currency} · {v.evidence?.reference??t("Manual entry","Ձեռքով մուտքագրում","Вручную")}</b>
        {v.evidence&&<small>{parts.map(k=>labels[k]+" "+fmt(v.evidence![k])).join(" · ")}
          {v.evidence.creditRate!=null&&" · "+fmt(v.evidence.credits,12)+" × "+fmt(v.evidence.creditRate,6)}</small>}
        <small>#{v.actorId} · {new Date(v.createdAt).toLocaleString()}</small>
      </div>)}</details>}
  </div>;
}

export function AddOnCosts({panel,t,currency,...props}:Props){
  const [open,setOpen]=useState("");
  const verified=panel.rows.filter(r=>r.actual!=null&&!r.changed);
  const sum=verified.reduce((total,r)=>total+r.actual!,0);
  const headers=[t("Add-on","Հավելում","Дополнение"),t("Usage","Սպառում","Потребление"),
    t("Actual cost","Փաստացի ծախս","Факт"),t("Cost per unit","Միավորի ծախս","За единицу")];
  return <section className="ac-panel">
    <div className="pa-row"><h3>{t("Add-on costs","Հավելումների ծախսեր","Расходы по дополнениям")}</h3>
      <span className="pa-badge">{t("Confirmed","Հաստատված","Подтверждено")} · {verified.length} · {verified.length?fmt(sum):"—"} {currency}</span>
    </div>
    <small>{t("Select a service to reconcile usage with supplier expenses. This does not change customer prices.",
      "Ընտրեք ծառայությունը՝ սպառումը և ծախսերը համադրելու համար։ Հաճախորդի գները չեն փոխվի։",
      "Выберите услугу для сверки потребления и расходов. Цены клиента не изменятся.")}</small>
    {panel.companyActual&&<div className="pa-hint">{t("Company actuals already cover this month. These entries show the breakdown only.",
      "Ամսվա փաստացի ծախսերն արդեն մուտքագրված են։ Այստեղ երևում են միայն մանրամասները։",
      "Общие расходы компании уже учтены за месяц. Здесь только детализация.")}</div>}
    <div><div className="ac-row ac-head">{headers.map(h=><b key={h}>{h}</b>)}</div>
      {panel.rows.map(r=><div key={r.code} className="ac-item">
        <button type="button" className="ac-row" aria-expanded={open===r.code} disabled={props.busy} onClick={()=>setOpen(open===r.code?"":r.code)}>
          <b>{r.name}</b><span><small>{headers[1]}</small>{fmt(r.units,6)} {r.unit}</span>
          <span><small>{headers[2]}</small>{r.changed?t("Review","Ստուգել","Проверить"):r.actual==null?t("Unconfirmed","Չհաստատված","Не подтверждено"):fmt(r.actual)}</span>
          <span><small>{headers[3]}</small>{r.changed?"—":fmt(r.unitCost,6)}</span><i aria-hidden="true">{open===r.code?"−":"+"}</i>
        </button>
        {open===r.code&&<Expense key={r.code+"-"+r.history[0]?.revision} row={r} currency={currency} t={t} {...props}/>}
      </div>)}</div>
  </section>;
}

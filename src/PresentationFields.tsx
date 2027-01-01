import { useId } from "react";
import type { AppSettings, LocaleCode } from "./types";
import type { Library, PresentationSpec, Schedule, SlideKind, SlideSpec } from "./presentationModel";
import { availableMetrics, changePeriod, hasCallSlides, moveSlide, newSlide, surveyMetrics } from "./presentationModel";
import { presentationText } from "./presentationText";
import type { Translate } from "./presentationText";
import { permits } from "./permissions";

type SetSpec=(spec:PresentationSpec)=>void;
type Fields={spec:PresentationSpec; change:SetSpec; t:Translate};
const periods=["yesterday","lastWeek","lastMonth","last7","last30","custom"] as const;
export function DeckFields({spec,change,t}:Fields) {
  const surveys=spec.slides.some(s=>s.kind==="surveys");
  function translate(language:LocaleCode) {
    const old=presentationText(spec.language), next=presentationText(language);
    const slides=spec.slides.map(s=>s.title===old(s.kind)?{...s,title:next(s.kind)}:s);
    change({...spec,language,slides});
  }
  return <div className="report-card dp-stack">
    <div className="dp-grid">
      <label>{t("nameDeck")}<input value={spec.name} maxLength={80} onChange={e=>change({...spec,name:e.target.value})}/></label>
      <label>{t("period")}<select value={spec.period} onChange={e=>change(changePeriod(spec,e.target.value as PresentationSpec["period"]))}>
        {periods.map(p=><option key={p} value={p}>{t(p)}</option>)}</select></label>
      {spec.period==="custom" && (["from","to"] as const).map(key=><label key={key}>{t(key)}
        <input type="date" value={spec[key]} onChange={e=>change({...spec,[key]:e.target.value})}/></label>)}
      {(!surveys||hasCallSlides(spec))&&<>
        <label>{t("departmentFilter")}<input maxLength={128} value={spec.department} placeholder={t("allDept")} onChange={e=>change({...spec,department:e.target.value})}/></label>
        <label>{t("agentFilter")}<input maxLength={256} value={spec.agent} placeholder={t("allAgent")} onChange={e=>change({...spec,agent:e.target.value})}/></label>
      </>}
    </div>
    {surveys&&<div className="dp-info"><strong>{t("surveyScope")}</strong> · <span>{t("surveyAll")}</span></div>}
    <div className="dp-row dp-between">
      <label className="dp-check"><input type="checkbox" checked={spec.compare} onChange={e=>change({...spec,compare:e.target.checked})}/>{t("compare")}</label>
      <span>{t("timeZone")} · {spec.schedule.timeZone}</span>
    </div>
    <details>
      <summary>{t("options")} · {spec.language.toUpperCase()}</summary>
      <div className="dp-grid">
        <label>{t("brand")}<input maxLength={80} value={spec.brand} onChange={e=>change({...spec,brand:e.target.value})}/></label>
        <label>{t("deckLanguage")}<select value={spec.language} onChange={e=>translate(e.target.value as LocaleCode)}>
          <option value="en">English</option><option value="hy">Հայերեն</option><option value="ru">Русский</option>
        </select></label>
        <label>{t("accent")}<input type="color" value={spec.accent} onChange={e=>change({...spec,accent:e.target.value})}/></label>
      </div>
    </details>
  </div>;
}

const zones=typeof Intl.supportedValuesOf==="function"?Intl.supportedValuesOf("timeZone"):[];
export function DeliveryFields({spec,change,library,t,locale}:Fields&{library:Library;locale:LocaleCode}) {
  const s=spec.schedule,manual=s.cadence==="manual",zoneId=useId();
  const patch=(props:Partial<Schedule>)=>change({...spec,schedule:{...s,...props}});
  const weekday=new Intl.DateTimeFormat(locale,{weekday:"long",timeZone:"UTC"});
  const ready=library.smtpReady&&!!library.mailbox;
  return <section className="report-card dp-stack">
    <h3>{t("scheduleDeck")}</h3>
    <div className="dp-grid">
      {library.canManage && <label>{t("recurrence")}<select value={s.cadence} disabled={spec.period==="custom"}
        onChange={e=>patch({cadence:e.target.value as Schedule["cadence"],day:1,...(e.target.value==="manual"&&s.delivery==="auto"?{delivery:"approval" as const}:{})})}>
        {["manual","daily","weekly","monthly"].map(k=><option key={k} value={k}>{t(k)}</option>)}
      </select></label>}
      {s.cadence==="weekly"&&<label>{t("dayOfWeek")}<select value={s.day} onChange={e=>patch({day:Number(e.target.value)})}>
        {Array.from({length:7},(_,i)=><option key={i} value={i+1}>{weekday.format(Date.UTC(2024,0,1+i))}</option>)}
      </select></label>}
      {s.cadence==="monthly"&&<label>{t("dayOfMonth")}<select value={s.day} onChange={e=>patch({day:Number(e.target.value)})}>
        <option value={0}>{t("firstMonday")}</option>
        {Array.from({length:28},(_,i)=><option key={i+1}>{i+1}</option>)}
      </select></label>}
      {!manual&&<label>{t("time")}<input type="time" value={s.time} onChange={e=>patch({time:e.target.value})}/></label>}
      <label>{t("timeZone")}<input list={zoneId} value={s.timeZone} maxLength={100} onChange={e=>patch({timeZone:e.target.value})}/>
        <datalist id={zoneId}><option value="UTC"/>{zones.map(zone=><option key={zone} value={zone}/>)}</datalist></label>
      {library.canManage&&<label>{t("delivery")}<select value={s.delivery} onChange={e=>patch({delivery:e.target.value as Schedule["delivery"]})}>
        <option value="none">{t("none")}</option><option disabled={!ready} value="approval">{t("approval")}</option>
        {!manual&&<option disabled={!ready} value="auto">{t("auto")}</option>}
      </select></label>}
      {s.delivery!=="none" && <label>{t("format")}<select value={s.format} onChange={e=>patch({format:e.target.value as Schedule["format"]})}>
        <option value="pdf">PDF</option><option value="pptx">PowerPoint</option><option value="online">{t("online")}</option>
      </select></label>}
    </div>
    {spec.period==="custom"&&library.canManage&&<span>{t("relativeRequired")}</span>}
    {library.canManage&&!ready&&<span>{t("smtpOff")}</span>}
    {s.delivery!=="none"&&<><strong>{t("recipient")} · {library.mailbox}</strong><span>{t("manualWarning")}</span></>}
  </section>;
}

export function SlideList({spec,change,t,index,select,kinds}:Fields&{index:number;select:(n:number)=>void;kinds:SlideKind[]}) {
  const slides=spec.slides;
  function add(kind:SlideKind) {
    change({...spec,slides:[...slides,newSlide(kind,spec.language)]});
    select(slides.length);
  }
  function move(from:number,to:number){
    if(from===to||from<0||from>=slides.length)return;
    change({...spec,slides:moveSlide(slides,from,to)});
    select(to);
  }
  return <div className="dp-stack">
    <div className="dp-row dp-between"><h3>{t("slides")}</h3><span>{slides.length} / 12</span></div>
    <ol className="dp-list">
      {slides.map((s,i)=><li key={i} draggable onDragStart={e=>e.dataTransfer.setData("application/x-slide-index",String(i))}
        onDragOver={e=>e.preventDefault()} onDrop={e=>{
          e.preventDefault();
          const raw=e.dataTransfer.getData("application/x-slide-index");
          if(raw && Number.isInteger(Number(raw)))move(Number(raw),i);
        }}>
        <button type="button" aria-pressed={index===i} onClick={()=>select(i)}>
          <span>{String(i+1).padStart(2,"0")}</span>{s.title||t(s.kind)}
        </button>
      </li>)}
    </ol>
    {slides.length>0&&<div className="dp-row">
      <button type="button" className="secondary-button small-button" disabled={!index} aria-label={t("earlier")} onClick={()=>move(index,index-1)}>↑</button>
      <button type="button" className="secondary-button small-button" disabled={index===slides.length-1} aria-label={t("later")} onClick={()=>move(index,index+1)}>↓</button>
      <button type="button" className="secondary-button small-button" onClick={()=>{
        change({...spec,slides:slides.filter((_,i)=>i!==index)});select(Math.max(0,Math.min(index,slides.length-2)));
      }}>{t("remove")}</button>
    </div>}
    <select disabled={slides.length>=12} aria-label={t("addSlide")} value="" onChange={e=>add(e.target.value as SlideKind)}>
      <option disabled value="">＋ {t("addSlide")}</option>
      {kinds.map(k=><option key={k} value={k}>{t(k)}</option>)}
    </select>
  </div>;
}

export function SlideFields({slide,update,settings,t}:{slide:SlideSpec;update:(patch:Partial<SlideSpec>)=>void;settings:AppSettings;t:Translate}) {
  const survey=slide.kind==="surveys";
  const metrics=survey?surveyMetrics:availableMetrics(settings);
  const limit=survey?surveyMetrics.length:4;
  const hasAi=permits(settings,"ask");
  return <div className="dp-stack">
    <label>{t("slideTitle")}<input maxLength={80} value={slide.title} onChange={e=>update({title:e.target.value})}/></label>
    {(slide.kind==="overview" || survey) && <div>
      <strong>{t("metrics")} · {slide.metrics.length} / {limit}</strong>
      <div className="dp-grid dp-metrics">
      {metrics.map(metric=><label key={metric} className="dp-check">
        <input type="checkbox" checked={slide.metrics.includes(metric)}
          disabled={slide.metrics.includes(metric)?slide.metrics.length===1:slide.metrics.length>=limit}
          onChange={e=>update({metrics:e.target.checked?[...slide.metrics,metric]:slide.metrics.filter(m=>m!==metric)})}/>{t(metric)}
      </label>)}
      </div>
    </div>}
    {survey&&<details>
      <summary>{t("surveyDefinitions")}</summary>
      <p>{t("surveyDates")} {t("responseRateHelp")}</p>
      <p>{t("surveyScores")}</p>
    </details>}
    {slide.kind==="trend" && <label>{t("metric")}<select value={slide.metrics[0]} onChange={e=>update({metrics:[e.target.value as typeof metrics[number]]})}>
      {metrics.map(m=><option key={m} value={m}>{t(m)}</option>)}
    </select></label>}
    {(hasAi||slide.ai)&&slide.kind!=="notes" && <label className="dp-check">
      <input type="checkbox" checked={slide.ai} onChange={e=>update({ai:e.target.checked})}/>{t("ai")}
    </label>}
    <label>{t("commentary")}<textarea rows={2} maxLength={500} value={slide.comment} onChange={e=>update({comment:e.target.value})}/></label>
  </div>;
}

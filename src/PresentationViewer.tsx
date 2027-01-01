import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";
import type { Deck } from "./presentationModel";
import type { Translate } from "./presentationText";
import { presentationText } from "./presentationText";

export function PresentationViewer({deck, index, select, t, editComment}:{
  deck:Deck; index:number; select:(index:number)=>void; t:Translate;
  editComment?:(value:string)=>void;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const slide=deck.slides[index];
  const words=presentationText(deck.language);
  const total=deck.slides.length;
  function advance(delta:number) {
    if(index+delta>=0 && index+delta<total)select(index+delta);
  }
  const navigation=<div className="dp-row">
    <button type="button" className="secondary-button small-button" aria-label={t("prev")} disabled={!index} onClick={()=>advance(-1)}>←</button>
    <span aria-live="polite">{index+1} / {total}</span>
    <button type="button" className="secondary-button small-button" aria-label={t("next")} disabled={index===total-1} onClick={()=>advance(1)}>→</button>
  </div>;
  useEffect(()=>{
    const current=dialog.current;
    return ()=>current?.close?.();
  },[]);
  if(!slide)return null;
  const showPrior=!!deck.comparison && slide.rows.some(row=>row.previous);
  const content=<article className="dp-slide" lang={deck.language} style={{"--deck-accent":deck.accent} as CSSProperties}>
    <div className="dp-slide-label"><b>{deck.brand||deck.name}</b><span>{slide.period||deck.period}</span></div>
    <h3>{slide.title}</h3>
    {slide.rows.length>0 && <div className={"dp-figures "+(slide.kind==="overview"?"dp-kpis":"dp-table")}>
      {slide.kind!=="overview" && <div className="dp-figure dp-table-head">
        <span/><span>{words("current")}</span>{showPrior&&<span>{words("previous")}</span>}
      </div>}
      {slide.rows.map((row,i)=><div key={i} className="dp-figure">
        <span>{row.label}</span>
        <strong>{row.value}</strong>
        {showPrior&&<small>{row.previous||"—"}</small>}
        {row.bar!==null&&<span aria-hidden="true" className="dp-meter"><i style={{width:Math.max(0,Math.min(1,row.bar))*100+"%"}}/></span>}
      </div>)}
    </div>}
    {!slide.rows.length && slide.kind!=="notes" && <span>{words("noData")}</span>}
    {showPrior&&<div className="dp-comparison">{words("previous")} · {deck.comparison}</div>}
    {slide.narrative&&<div className="dp-narrative"><strong>AI</strong> {slide.narrative}</div>}
    {slide.comment&&<div className="dp-comment">{slide.comment}</div>}
    <footer><span>{deck.name}</span><span>{index+1} / {total}</span></footer>
  </article>;
  return <>
    <div className="dp-stage">{content}</div>
    <div className="dp-row dp-between">
      {navigation}
      {editComment&&slide.narrative&&<button type="button" className="secondary-button small-button"
        onClick={()=>editComment(slide.narrative)}>{t("editAi")}</button>}
      <button type="button" className="secondary-button small-button" onClick={()=>dialog.current?.showModal()}>{t("present")}</button>
    </div>
    {deck.warning&&<div role="status" className="dp-warning">{deck.warning}</div>}
    <dialog ref={dialog} className="dp-presentation" aria-label={deck.name}
      onKeyDown={event=>{
        if(event.key==="ArrowRight")advance(1);
        if(event.key==="ArrowLeft")advance(-1);
      }}>
      <div className="dp-stage">{content}</div>
      <div className="dp-row dp-between">{navigation}
        <button type="button" className="small-button" onClick={()=>dialog.current?.close()}>{t("exit")}</button>
      </div>
    </dialog>
  </>;
}

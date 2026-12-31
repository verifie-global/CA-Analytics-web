import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";
import type { AppSettings } from "./types";
import { callStudio, StudioError, type AgentDraft, type StudioLanguage } from "./agentStudioApi";
import { prepareReference } from "./studioReference";
import { voiceLabels } from "./studioVoiceLabels";
import "./studioVoiceLibrary.css";

type Speaker={ id:string; name:string; durationMs:number; createdAt:string };
type Recording=Awaited<ReturnType<typeof prepareReference>>;
type Props={ session:AppSettings; draft:AgentDraft; change:(fields:Partial<AgentDraft>)=>void; writable:boolean };
const samples={en:"Hello! How can I help you today?",ru:"Здравствуйте. Чем я могу вам помочь?",hy:"Բարև ձեզ։ Ինչպե՞ս կարող եմ օգնել։"};
const languages={hy:"Հայերեն",en:"English",ru:"Русский"};
const post=(body:unknown):RequestInit=>({method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});

export function StudioVoiceLibrary({session,draft,change,writable}:Props) {
  const index={en:0,ru:1,hy:2}[useI18n().locale];
  const t=(key:keyof typeof voiceLabels)=>voiceLabels[key][index];
  const [list,setList]=useState<Speaker[]>(), [attempt,retry]=useState(0);
  const [adding,add]=useState(false), [working,busy]=useState(false), [recording,record]=useState(false);
  const [name,setName]=useState(""), [transcript,write]=useState(""), [consent,allow]=useState(false);
  const [clip,setClip]=useState<Recording>(), [audio,play]=useState<string>();
  const [language,lang]=useState<StudioLanguage>(draft.defaultLanguage);
  const [text,edit]=useState(samples[draft.defaultLanguage]);
  const [error,fail]=useState<keyof typeof voiceLabels>();
  const [removing,remove]=useState(false);
  const machine=useRef<MediaRecorder|null>(null);
  const current=useRef<AbortController|null>(null);
  const company=Number(session.companyId);
  const selected=list?.find(x=>x.id===draft.voiceId);
  const approved=draft.processingMode==="approvedExternal";
  const locked=working||recording;
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    setList(undefined);fail(undefined);
    if(!approved){setList([]);return ()=>controller.abort();}
    callStudio<Speaker[]>(session,company,"voices",{signal}).then(rows=>{
      if(!Array.isArray(rows)||rows.some(row=>!row || typeof row.name!=="string" || typeof row.id!=="string" || !Number.isFinite(row.durationMs)))
        throw Error("Invalid library response");
      if(!signal.aborted)setList(rows);
    }).catch(()=>{if(!signal.aborted)fail("error");});
    return ()=>{controller.abort();current.current?.abort();machine.current?.stream.getTracks().forEach(track=>track.stop());};
  },[company,session.baseUrl,session.accessToken,attempt,approved]);
  useEffect(()=>()=>{ if(clip) URL.revokeObjectURL(clip.url); },[clip]);
  useEffect(()=>()=>{ if(audio) URL.revokeObjectURL(audio); },[audio]);
  useEffect(()=>{play(undefined);remove(false);},[draft.voiceId,draft.voiceEngine,language,text]);
  function start(){
    current.current?.abort();
    const controller=new AbortController();current.current=controller;
    fail(undefined);busy(true);return controller.signal;
  }
  function problem(e:unknown){
    fail(e instanceof StudioError && e.code==="voice_in_use"?"inUse":
      e instanceof StudioError && e.code==="voice_limit"?"limit":
      e instanceof StudioError && e.code==="invalid_reference"?"audio":"error");
  }
  function reset(){
    current.current?.abort();busy(false);setClip(undefined);write("");allow(false);
    setName("");fail(undefined);add(false);
  }
  async function prepare(file:Blob) {
    const signal=start();setClip(undefined);write("");allow(false);
    try{
      const item=await prepareReference(file);
      if(signal.aborted)URL.revokeObjectURL(item.url);else setClip(item);
    }catch{ if(!signal.aborted)fail("audio"); }
    finally{if(!signal.aborted)busy(false);}
  }
  async function capture(){
    if(machine.current){if(machine.current.state==="recording")machine.current.stop();return;}
    const signal=start();
    let stream:MediaStream|undefined;
    try{
      stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if(signal.aborted){stream.getTracks().forEach(t=>t.stop());return;}
      const recorder=new MediaRecorder(stream);machine.current=recorder;
      const parts:Blob[]=[];
      recorder.ondataavailable=e=>parts.push(e.data);
      recorder.onstop=()=>{
        clearTimeout(timer);recorder.stream.getTracks().forEach(t=>t.stop());machine.current=null;
        if(!signal.aborted){record(false);void prepare(new Blob(parts,{type:recorder.mimeType}));}
      };
      recorder.start();busy(false);record(true);
      const timer=window.setTimeout(()=>{if(recorder.state==="recording")recorder.stop();},10000);
    }catch{
      stream?.getTracks().forEach(t=>t.stop());machine.current=null;
      if(!signal.aborted){fail("mic");busy(false);record(false);}
    }
  }
  async function run(action:"save"|"preview"|"remove"|"transcript"){
    const signal=start();
    try{
      if(action==="preview" && selected){
        play(undefined);
        const blob=await callStudio(session,company,"voices/"+selected.id+"/preview",
          {...post({engine:draft.voiceEngine,language,text}),signal},r=>r.blob());
        if(!signal.aborted)play(URL.createObjectURL(blob));
      }else if(action==="remove" && selected){
        await callStudio(session,company,"voices/"+selected.id,{method:"DELETE",signal});
        if(!signal.aborted){setList(list?.filter(x=>x.id!==selected.id));change({voiceId:null});}
      }else if(clip && consent && action==="transcript"){
        const result=await callStudio<{text:string}>(session,company,"voices/transcript",
          {...post({wav:clip.wav,consent,language}),signal});
        if(!signal.aborted)write(result.text);
      }else if(clip && consent && action==="save"){
        const item=await callStudio<Speaker>(session,company,"voices",
          {...post({pcm:clip.pcm,consent,transcript,name}),signal});
        if(!signal.aborted){setList([item,...(list??[])]);change({voiceId:item.id});reset();}
      }
    }catch(e){if(!signal.aborted)problem(e);}
    finally{if(!signal.aborted){busy(false);remove(false);}}
  }
  const languagePicker=<label>{t("language")}<select value={language} disabled={locked}
    onChange={e=>{const code=e.target.value as StudioLanguage;lang(code);edit(samples[code]);}}>
    {Object.entries(languages).map(([id,label])=><option key={id} value={id}>{label}</option>)}
  </select></label>;
  return <section className="as-voice-settings as-library" aria-label={t("title")}>
    <div className="as-row"><h3>{t("title")}</h3><small>{t("private")}</small>
      {writable && approved && !adding && list && <button type="button" disabled={locked}
        onClick={()=>{add(true);remove(false);play(undefined);fail(undefined);}}>{t("add")}</button>}
    </div>
    {!adding && <>
      <label>{t("voice")}<select value={draft.voiceId??""} disabled={!approved || !writable || locked || !list}
        onChange={e=>{fail(undefined);change({voiceId:e.target.value||null});}}>
        <option value="">{t("system")}</option>
        {draft.voiceId && !selected && <option value={draft.voiceId} disabled>{list?t("unavailable"):t("pending")}</option>}
        {list?.map(x=><option key={x.id} value={x.id} disabled={!approved}>{x.name} · {(x.durationMs/1000).toFixed(1)} s</option>)}
      </select></label>
      <p className="as-hint">{t(approved?"help":"local")}</p>
      {selected && approved && writable && <>
        <div className="as-pair">{languagePicker}<label>{t("sample")}
          <textarea value={text} maxLength={180} rows={2} disabled={working} onChange={e=>edit(e.target.value)}/>
        </label></div>
        {audio && <audio controls src={audio}/>}
        <div className="as-actions">
          <button type="button" disabled={locked||!text.trim()} onClick={()=>void run("preview")}>{t("preview")}</button>
          {!removing && <button type="button" className="vl-remove" disabled={locked} onClick={()=>remove(true)}>{t("remove")}</button>}
        </div>
        {removing && <div className="as-actions"><span>{t("confirm")}</span>
          <button type="button" disabled={locked} onClick={()=>remove(false)}>{t("cancel")}</button>
          <button type="button" disabled={locked} className="vl-remove" onClick={()=>void run("remove")}>{t("remove")}</button></div>}
      </>}
    </>}
    {adding && approved && <div className="vl-add">
      <p className="as-hint">{t("instruction")}</p>
      <div className="as-pair"><label>{t("name")}<input value={name} disabled={locked}
        maxLength={64} autoComplete="off" onChange={e=>setName(e.target.value)}/></label>{languagePicker}</div>
      <div className="as-actions">
        <label>{t("file")}<input type="file" accept="audio/*,.mp3,.m4a,.wav" disabled={locked}
          onChange={e=>{const file=e.target.files?.[0];if(file)void prepare(file);e.target.value="";}}/></label>
        <button type="button" disabled={working} aria-pressed={recording} onClick={()=>void capture()}>{t(recording?"stop":"record")}</button>
      </div>
      {clip && <>
        <audio controls src={clip.url}/>
        <label className="as-check"><input type="checkbox" checked={consent} disabled={locked} onChange={e=>allow(e.target.checked)}/>{t("consent")}</label>
        <label>{t("transcript")}<textarea value={transcript} disabled={locked} maxLength={450} rows={3} onChange={e=>write(e.target.value)}/></label>
        <div><button type="button" disabled={locked||!consent} onClick={()=>void run("transcript")}>{t("recognize")}</button></div>
      </>}
      <div className="as-actions">
        <button type="button" disabled={recording||working} onClick={reset}>{t("cancel")}</button>
        <button type="button" className="as-primary" disabled={locked||!clip||!consent||!name.trim()||transcript.trim().length<2||transcript.length>450}
          onClick={()=>void run("save")}>{t("save")}</button>
      </div>
    </div>}
    {working && <p aria-live="polite" className="as-hint">{t("pending")}</p>}
    {error && <div role="alert" className="as-actions">{t(error)}{!list&&<button type="button" onClick={()=>retry(attempt+1)}>{t("retry")}</button>}</div>}
  </section>;
}

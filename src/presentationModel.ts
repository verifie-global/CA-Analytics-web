import { allowed, isMetric, measures, range } from "./dashboardModel";
import type { Board, Metric, Scope, Tile } from "./dashboardModel";
import { permits } from "./permissions";
import type { AppSettings, LocaleCode } from "./types";
import { presentationText } from "./presentationText";

export type PresentationSource = Board & { scope: Scope; surveyIndex?:number };
export const slideKinds = ["overview","trend","surveys","sentiment","topics","agents","coaching","attention","departments","quality","languages","processing","notes"] as const;
export type SlideKind = typeof slideKinds[number];
const defaultSurveyMetrics = ["issued","submitted","responseRate","csat","nps","ces"] as const;
export const surveyMetrics = [...defaultSurveyMetrics,"friendliness"] as const;
type SlideMetric = Metric | typeof surveyMetrics[number];
export type SlideSpec = { kind:SlideKind; title:string; metrics:SlideMetric[]; ai:boolean; comment:string };
export type Schedule = {
  cadence:"manual"|"daily"|"weekly"|"monthly"; day:number; time:string; timeZone:string;
  delivery:"none"|"auto"|"approval"; format:"pdf"|"pptx"|"online";
};
export type PresentationSpec = {
  name:string; brand:string; accent:string; language:LocaleCode; department:string; agent:string;
  period:"yesterday"|"lastWeek"|"lastMonth"|"last7"|"last30"|"custom";
  from:string; to:string; compare:boolean; slides:SlideSpec[]; schedule:Schedule;
};
export type Template = {id:string; version:string; spec:PresentationSpec; nextUtc:string|null; updatedUtc:string; status:string};
export type Run = {id:string; templateId:string|null; name:string; createdUtc:string; status:string; period:string; format:string};
export type Library = {templates:Template[]; runs:Run[]; canManage:boolean; mailbox:string|null; smtpReady:boolean};
export type SlideData = {
  kind:SlideKind; title:string; rows:{label:string;value:string;previous:string;bar:number|null}[];
  narrative:string; comment:string; period?:string;
};
export type Deck = Pick<PresentationSpec,"name"|"brand"|"accent"|"language"> & {
  period:string; comparison:string; warning:string; slides:SlideData[];
};
export type Detail = {run:Run;deck:Deck};
export const starters = ["briefingDeck","executiveDeck","agentsDeck","qualityDeck","experienceDeck","surveyAnalytics","blankDeck"] as const;
export type Starter = typeof starters[number];

export function availableKinds(settings:AppSettings) {
  return slideKinds.filter(k => {
    if (k==="quality" || k==="coaching") return permits(settings,"qaReviews");
    if (k==="topics") return permits(settings,"calls.details");
    if (k==="surveys") return permits(settings,"surveys");
    return true;
  });
}
export const availableMetrics = (settings:AppSettings) => measures.filter(m=>allowed(settings,m));
export const hasCallSlides = (spec:PresentationSpec) => spec.slides.some(s=>s.kind!=="surveys"&&s.kind!=="notes");

export function newSlide(kind:SlideKind, language:LocaleCode, metrics?:SlideMetric[]):SlideSpec {
  const defaults:SlideMetric[] = kind==="surveys" ? [...defaultSurveyMetrics]
    : kind==="overview" ? ["calls","satisfaction","unresolved"] : kind==="trend" ? ["calls"] : [];
  return {kind, title:presentationText(language)(kind), metrics:metrics??defaults, ai:false, comment:""};
}

const outlines:Record<Starter,[PresentationSpec["period"],Metric[],SlideKind[]]> = {
  briefingDeck:["yesterday",["calls","qa","satisfaction","unresolved"],["sentiment","attention","coaching"]],
  executiveDeck:["lastMonth",["calls","minutes","satisfaction","coverage"],["trend","departments","topics","sentiment"]],
  agentsDeck:["lastWeek",["completed","qa","friendliness"],["agents","coaching","trend"]],
  qualityDeck:["lastWeek",["qa","negative","unresolved"],["quality","coaching","attention","processing"]],
  experienceDeck:["lastMonth",["satisfaction","negative","unresolved"],["sentiment","topics","attention"]],
  surveyAnalytics:["lastMonth",[],["surveys"]],
  blankDeck:["last7",[],[]],
};

export function starterSpec(settings:AppSettings, language:LocaleCode, key:Starter):PresentationSpec {
  const [period,metrics,kinds] = outlines[key];
  const slide = (k:SlideKind) => newSlide(k,language);
  const slides = kinds.filter(k=>availableKinds(settings).includes(k)).map(slide);
  if(metrics.length) slides.unshift(newSlide("overview",language,metrics.filter(k=>allowed(settings,k))));
  return {
    name:presentationText(language)(key),brand:(settings.companyName||"SatisfAI").slice(0,80),
    accent:"#2057BA",language,department:"",agent:"",period,from:"",to:"",compare:true,slides,
    schedule:{cadence:"manual",time:"08:00",timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC",
      day:1,delivery:"none",format:"pdf"}
  };
}

// Only convert widgets with equivalent semantics. Never flatten filtered AI charts into unfiltered totals.
export function dashboardSpec(settings:AppSettings,language:LocaleCode,source:PresentationSource) {
  const {scope,surveyIndex}=source;
  const spec=starterSpec(settings,language,"blankDeck");
  const slides=spec.slides;
  const omitted:string[]=[];
  const kinds=availableKinds(settings);
  // Surveys are rendered separately from saved call widgets. Preserve their position and access check.
  const tiles:(Tile|{kind:"surveys"})[]=[...source.tiles];
  if(surveyIndex!==undefined && kinds.includes("surveys"))tiles.splice(surveyIndex,0,{kind:"surveys"});
  for(const tile of tiles) {
    const {kind}=tile;
    if(kind==="surveys") {
      if(slides.length<12) slides.push(newSlide(kind,language));
      else omitted.push("surveyAnalytics");
    } else if(isMetric(kind) && allowed(settings,kind)) {
      const last=slides.at(-1);
      if(last?.kind==="overview" && last.metrics.length<4 && !last.metrics.includes(kind)) last.metrics.push(kind);
      else if(slides.length<12) slides.push(newSlide("overview",language,[kind]));
      else omitted.push(kind);
    } else if(slides.length>=12 || !kinds.some(k=>k===kind) || kind==="attention") {
      // The dashboard's alert widget is different from negative and unresolved calls.
      omitted.push(kind);
    } else if(kind==="trend"){
      const metric=tile.metric??"calls";
      if(allowed(settings,metric)) slides.push(newSlide("trend",language,[metric]));
      else omitted.push(kind);
    } else slides.push(newSlide(kind as SlideKind,language));
  }
  Object.assign(spec,scope,{name:source.name.slice(0,80),period:"custom"});
  // Dashboard dates are calendar days in UTC, even when the viewer lives elsewhere.
  spec.schedule.timeZone="UTC";
  return {spec,omitted:[...new Set(omitted)]};
}

export function changePeriod(spec:PresentationSpec, period:PresentationSpec["period"]):PresentationSpec {
  const custom=period==="custom", dates=range(7);
  return {...spec,period,from:custom?dates.from:"",to:custom?dates.to:"",
    schedule:custom?{...spec.schedule,cadence:"manual",delivery:"none"}:spec.schedule};
}

export function validateSpec(spec:PresentationSpec, settings:AppSettings):string {
  if(!spec.name.trim() || !spec.slides.length || spec.slides.some(slide=>!slide.title.trim()))return "missingTitle";
  if(spec.period==="custom") {
    const days=(Date.parse(spec.to)-Date.parse(spec.from))/86400000;
    if(!Number.isFinite(days)||days<0||days>=90)return "rangeError";
    if(spec.schedule.cadence!=="manual")return "relativeRequired";
  }
  if(!spec.schedule.time || !spec.schedule.timeZone.trim())return "scheduleMissing";
  const kinds=availableKinds(settings);
  const callMetrics=new Set<SlideMetric>(availableMetrics(settings));
  const surveyChoices=new Set<SlideMetric>(surveyMetrics);
  for(const s of spec.slides) {
    if(!kinds.includes(s.kind) || (s.ai&&!permits(settings,"ask")))return "forbiddenSlide";
    const survey=s.kind==="surveys";
    const choices=survey?surveyChoices:callMetrics;
    if(s.metrics.some(m=>!choices.has(m)))return "forbiddenSlide";
    if(survey&&(!s.metrics.length||new Set(s.metrics).size!==s.metrics.length))return "invalidSurveyMetrics";
  }
  return "";
}

export function moveSlide(slides:SlideSpec[],from:number,to:number) {
  if(to<0 || to>=slides.length || from===to || !slides[from])return slides;
  const result=slides.slice();
  result.splice(to,0,...result.splice(from,1));
  return result;
}

import type { AppSettings, CallFilters } from "./types";
import { permits } from "./permissions";

export const measures = ["calls","completed","coverage","minutes","processedMinutes","qa","satisfaction","friendliness",
  "unresolved","positive","negative","neutral","failed","pending"] as const;
export const kinds = [...measures,"trend","attention","sentiment","topics","agents","coaching",
  "languages","departments","processing","churn","briefing","emerging","anomalies","customChart"] as const;
export type Metric = typeof measures[number];
export type Kind = typeof kinds[number];
export type ChartSpec = {
  metric:"calls"|"completed"|"failed"|"minutes"|"processedMinutes"|"qa"|"satisfaction";
  groupBy:"department"|"agent"|"day"|"topic"|"language"|"sentiment"|"total";
  days:number;sentiment:"any"|"negative"|"positive"|"neutral";unresolved:boolean;topic:string;
};
export type Tile = {chart?:ChartSpec|null;kind: Kind; width: number; metric?: Metric | null; style?: "line"|"bar"|null};
export type Board = {name:string; tiles:Tile[]};
export type Layouts = {version:number; selected:string; boards:Board[]};
export type Scope = {from:string; to:string; department:string; agent:string};
export type Day = {day:string; calls:number; completed:number; failed:number; positive:number; negative:number;
  neutral:number; seconds:number; processedSeconds:number; timed:number; satisfaction:number; satisfactionN:number; friendliness:number; friendlinessN:number;
  qa:number; qaN:number; unresolved:number};
type Group = {name:string; count:number};
export type Fact = {
  metric:"calls"|"negative"|"unresolved"|"failed"|"qa"|"satisfaction"|"dailyCalls"|"critical"|"overdue"|"contradictions"|"risingPhrase"|"risingTopic";
  now:number; prior?:number|null; base?:number|null; previousBase?:number|null;
  day?:string|null; topic?:string|null; unusual:boolean;
};
export type Insights = {facts:Fact[]; ticket:string|null; current:number; prior:number; incomplete:boolean;
  tagged:number|null; priorTagged:number|null; exactOnly:boolean};
export type Report = {asOf:string; insights?:Insights; days:Day[]; quality:Day[]|null; unresolved:Day[];
  agents:(Group & {qa:number|null;scored:number;negative:number})[];
  departments:Group[]; languages:Group[]; topics:Group[]|null;
  critical:number|null; overdue:number|null; contradictions:number|null};
export const presets:Record<string,Kind[]> = {
  "@supervisor":["completed","qa","satisfaction","unresolved","trend","attention","briefing","emerging","anomalies","topics","coaching"],
  "@executive":["calls","minutes","satisfaction","coverage","briefing","trend","sentiment","emerging","anomalies","departments","topics"],
  "@quality":["qa","friendliness","negative","unresolved","coaching","attention","trend","agents"],
  "@compliance":["calls","completed","unresolved","failed","attention","topics","sentiment","agents"],
  "@retention":["satisfaction","negative","unresolved","calls","churn","attention","topics","trend"],
  "@personal":["completed","qa","friendliness","satisfaction","trend","sentiment","topics","processing"],
  "@operations":["calls","completed","failed","pending","processing","trend","languages","departments"]
};
export const isMetric = (kind:Kind):kind is Metric => (measures as readonly string[]).includes(kind);
export function allowed(s:AppSettings,k:Kind) {
  if(k==="qa" || k==="coaching") return permits(s,"qaReviews");
  if(k==="briefing"||k==="customChart") return !!s.userId && !s.apiToken && permits(s,"ask") && permits(s,"calls");
  if(k==="anomalies") return permits(s,"calls");
  if(k==="topics" || k==="emerging") return permits(s,"calls.details");
  if(k==="churn") return !!s.userId && permits(s,"calls.details") && permits(s,"alerts") && permits(s,"alerts.churn");
  if(k==="attention") return permits(s,"alerts") || permits(s,"knowledgeChecks");
  return true;
}
export const tile = (kind:Kind):Tile=>({kind,width:kind==="briefing"?12:isMetric(kind)?3:6,
  ...(kind==="trend"?{metric:"calls" as const,style:"line" as const}:{})});
export function visibleTiles(settings:AppSettings,layouts:Layouts,selected:string) {
  const saved=layouts.boards.find(b=>b.name===selected);
  const items = saved?.tiles ??
    (presets[selected] ?? presets["@supervisor"]).map(tile);
  const visible=items.filter(t=>kinds.includes(t.kind)&&allowed(settings,t.kind)&&
    (t.kind!=="customChart" || (t.chart && allowed(settings,t.chart.metric) &&
      (!(t.chart.topic||t.chart.groupBy==="topic")||permits(settings,"calls.details"))))).map(t=>
    t.kind==="trend" && (!t.metric || !allowed(settings,t.metric)) ? {...t,metric:"calls" as const}:t);
  if(saved)return visible;
  // Keep default rows balanced when an access group hides a widget.
  const metrics=visible.filter(t=>isMetric(t.kind)).length;
  const half=visible.filter(t=>t.width===6);
  return visible.map(t=>isMetric(t.kind)&&metrics>0?{...t,width:12/metrics}:
    half.length%2===1&&t===half[half.length-1]?{...t,width:12}:t);
}
export function shift(date:string,n:number) {
  const d=new Date(date+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+n);
  return d.toISOString().slice(0,10);
}
export const lengthOf = (s:Scope)=>1+(Date.parse(s.to)-Date.parse(s.from))/86400000;
export const range = (n:number):Scope=>{
  const to=new Date().toISOString().slice(0,10);
  return {from:shift(to,1-n),to,department:"",agent:""};
};
const blank = ():Day=>({day:"",calls:0,completed:0,failed:0,positive:0,negative:0,neutral:0,seconds:0,processedSeconds:0,timed:0,
  satisfaction:0,satisfactionN:0,friendliness:0,friendlinessN:0,qa:0,qaN:0,unresolved:0});
export function periods(data:Report,scope:Scope) {
  const byDay=new Map<string,Day>();
  for (const row of [...data.days,...data.quality??[],...data.unresolved]) {
    const key=row.day.slice(0,10);
    byDay.set(key,{...byDay.get(key)??blank(),...row,day:key});
  }
  const n=lengthOf(scope);
  const span=(offset:number)=>Array.from({length:n},(_,i)=>{
    const day=shift(scope.from,offset+i);
    return byDay.get(day)??{...blank(),day};
  });
  return {now:span(0),before:span(-n)};
}
export function sum(days:Day[]){
  const totals=blank();
  for(const d of days)for(const k of Object.keys(totals) as (keyof Day)[])if(k!=="day")totals[k]+=d[k];
  return totals;
}
export function value(d:Day,k:Metric):number|null{
  if(k==="pending")return d.calls-d.completed-d.failed;
  if(k==="minutes")return d.seconds/60;
  if(k==="processedMinutes")return d.timed?d.processedSeconds/60:d.completed?null:0;
  if(k==="coverage")return d.calls?100*d.completed/d.calls:null;
  if(k==="qa"||k==="satisfaction"||k==="friendliness"){
    const n=d[k==="qa"?"qaN":k==="satisfaction"?"satisfactionN":"friendlinessN"];
    return n?d[k]/n:null;
  }
  return d[k];
}
export function drill(k:Metric):Partial<CallFilters>{
  return k==="negative"||k==="positive"||k==="neutral"?{sentiment:k}:{dashboardMetric:k};
}
export function reorder(items:Tile[],from:number,to:number){
  if(from<0||from>=items.length||to<0||to>=items.length||from===to)return items;
  const next=items.slice();
  next.splice(to,0,next.splice(from,1)[0]);
  return next;
}

// @vitest-environment jsdom
import {act,cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import App from "./App";
import {I18nProvider} from "./i18n";
afterEach(()=>{cleanup();localStorage.clear();sessionStorage.clear();vi.restoreAllMocks();vi.unstubAllGlobals();window.history.replaceState({},"","/");});
const root="/api/companies/42";
const disabled={autoQa:false,knowledgeChecks:false,alerts:false,churn:false,workflows:false};
const target={...disabled,autoQa:true};
function mount(addOns:typeof disabled,path="/",failure=false) {
  window.history.replaceState({},"",path);
  vi.spyOn(HTMLMediaElement.prototype,"pause").mockImplementation(()=>undefined);
  vi.spyOn(HTMLMediaElement.prototype,"load").mockImplementation(()=>undefined);
  const settings={baseUrl:"https://api.example.test",companyId:"42",apiToken:"",accessToken:"token",userRole:"Admin",userId:5,preferredLocale:"en"};
  localStorage.setItem("ca-analytics-settings",JSON.stringify(settings));
  const requests:string[]=[];
  vi.stubGlobal("fetch",vi.fn(async(input:RequestInfo|URL)=>{
    const url=new URL(String(input)),p=url.pathname;
    requests.push(p);
    if(p==="/api/auth/me"||p==="/api/auth/token")return Response.json({...settings,role:"Admin",id:5,permissions:{calls:"write",...(addOns.autoQa?{qaReviews:"write","qaProfile.editor":"write"}:{})}});
    if(p===root+"/products")return failure?new Response(null,{status:503}):Response.json({analytics:true,voice:true,status:"active",addOns});
    if(p===root+"/calls")return Response.json({items:[{conversationId:"sample",conversationName:"Synthetic recording",status:"Completed",createdUtc:"2026-12-01T09:00:00Z",modality:"text",knowledgeContradictionCount:1}],page:1,total:1,pageSize:10});
    if(p===root+"/reports/call-summary")return Response.json({totalCalls:1,totalDurationSeconds:20,averageQaScore:90,qaScoredCallCount:1,unknownSentimentCount:0,sentiments:[],agents:[{agentKey:"1",agentName:"Example agent",callCount:1}]});
    if(p===root+"/alerts/rules")return Response.json({rules:[],destinations:[]});
    if(p===root+"/alerts")return Response.json({users:[],items:[],total:0,stats:{open:0,critical:0,overdue:0,resolved:0,falsePositive:0,unread:0,averageAckMinutes:null}});
    if(p===root+"/alerts/churn")return new Response(null,{status:403});
    if(p.endsWith("/users"))return Response.json({items:[]});
    if(p.endsWith("/qa-profile"))return new Response(null,{status:404});
    return Response.json({});
  }));
  render(<I18nProvider><App/></I18nProvider>);
  return requests;
}
async function loaded(r:string[]){
  await waitFor(()=>expect(r).toContain(root+"/products"),{timeout:8500});
  await screen.findByRole("button",{name:"Billing"},{timeout:7000});
  await act(async()=>{await new Promise(resolve=>setTimeout(resolve,100));});
}
const visible=(s:string)=>screen.queryAllByText(s).length>0;
it("requested case - QA controls remain while knowledge, alerts and workflows are hidden",async()=>{
 const r=mount(target);await loaded(r);await screen.findByText("Synthetic recording");
 expect(r.some(x=>x.includes("/alerts")||x.includes("workflow"))).toBe(false);
 expect(visible("QA settings")).toBe(true);
 expect(visible("Workflows")||visible("Alerts")).toBe(false);
 expect(screen.queryByRole("checkbox",{name:"Knowledge issues only"})).toBeNull();
 expect(screen.queryByText(/Knowledge issues ·/)).toBeNull();
 fireEvent.click(screen.getByText("QA settings"));
 await waitFor(()=>expect(r).toContain(root+"/qa-profile"));
 expect(screen.queryByText(/Knowledge checks/i)).toBeNull();
 expect(r.some(x=>x.includes("knowledge"))).toBe(false);
});
it("disabled QA controls are hidden for an admin",async()=>{
 const r=mount(disabled);await loaded(r);await screen.findByText("Synthetic recording");
 expect(visible("QA settings")).toBe(false);
 expect(r.some(x=>x.endsWith("/qa-scoring-settings"))).toBe(false);
 expect(visible("QA Score")).toBe(false);
});
it("disabled churn is hidden in enabled Alerts",async()=>{
 const r=mount({...target,alerts:true},"/alerts?tab=churn");await loaded(r);
 expect(visible("Alerts")).toBe(true);
 expect(visible("Churn risk")).toBe(false);
 expect(r).not.toContain(root+"/alerts/churn");
});
it("failed product load does not show restricted controls",async()=>{
 const r=mount(target,"/",true);await loaded(r);
 expect(visible("Workflows")||visible("Alerts")||!!screen.queryByRole("checkbox",{name:"Knowledge issues only"})).toBe(false);
});
it("direct link to Knowledge does not initiate a disabled request",async()=>{
 const r=mount(target,"/settings/qa-profile#knowledge-checks");await loaded(r);
 expect(r.some(x=>x.includes("knowledge"))).toBe(false);
});

it("revoking QA hides the column and controls on focus",async()=>{
 const flags={...target};
 const r=mount(flags);await loaded(r);await screen.findByText("Synthetic recording");
 expect(visible("QA settings")).toBe(true);
 Object.assign(flags,disabled);
 fireEvent.focus(window);
 await waitFor(()=>expect(visible("QA settings")).toBe(false));
 expect(visible("QA Score")).toBe(false);
});

it.each([true,false])("call report follows AutoQA access (%s)",async autoQa=>{
 const r=mount({...disabled,autoQa},"/reports");await loaded(r);
 await screen.findByText("Example agent",{},{timeout:6000});
 expect(visible("Total calls")).toBe(true);
 expect(visible("Average QA score")).toBe(autoQa);
 expect(visible("QA details")).toBe(autoQa);
});

// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import App from "./App";
import { I18nProvider } from "./i18n";
import { DashboardPage } from "./DashboardPage";
import { range, reorder, tile, value, visibleTiles, periods, sum } from "./dashboardModel";
import type { Report } from "./dashboardModel";
import type { AppSettings } from "./types";

const settings = {baseUrl:"https://example.test",companyId:"1",userId:1,accessToken:"test",
  apiToken:"",userRole:"Admin",permissions:{calls:"read"}} as AppSettings;
afterEach(()=>{cleanup();vi.unstubAllGlobals();sessionStorage.clear();localStorage.clear();window.history.replaceState({},'','/')});

it("weights scores by scored calls and distinguishes empty periods from zero",()=>{
  const scope=range(4);
  const data={days:[],quality:[{day:scope.to,qa:50,qaN:1},{day:scope.from,qa:270,qaN:3}],unresolved:[]} as unknown as Report;
  const p=periods(data,scope);
  expect(value(sum(p.now),"qa")).toBe(80);
  expect(value(sum(p.before),"qa")).toBeNull();
  expect(p.now).toHaveLength(4);
});
it("honors permissions on saved dashboards and trend selectors",()=>{
  const saved={version:1,selected:"A",boards:[{name:"A",tiles:[tile("qa"),tile("churn"),tile("topics"),
    {...tile("trend"),metric:"qa" as const},tile("completed")]}]};
  const items=visibleTiles({...settings,userRole:"User"},saved,"A");
  expect(items.map(v=>v.kind)).toEqual(["trend","completed"]);
  expect(items[0].metric).toBe("calls");
  expect(reorder(items,0,1)[0].kind).toBe("completed");
  expect(items[0].kind).toBe("trend");
});
it("opens scoped calls and saves an edited layout without including call data",async()=>{
  const onExplore=vi.fn();
  let saved:Record<string,unknown>|undefined;
  const response=(data:unknown)=>new Response(JSON.stringify(data),{headers:{"Content-Type":"application/json"}});
  vi.stubGlobal("fetch",vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
    const url=new URL(String(input));
    if(url.pathname.endsWith("layouts")){
      if(init?.method==="PUT"){saved=JSON.parse(String(init.body));return response({...saved,version:1})}
      return response({version:0,selected:"",boards:[]});
    }
    return response({asOf:new Date().toISOString(),days:[{day:range(90).to,calls:25,completed:22,failed:3}],
      quality:[],unresolved:[],agents:[],departments:[],languages:[],topics:[],critical:2,overdue:1,contradictions:3});
  }));
  render(<DashboardPage settings={settings} onUnauthorized={vi.fn()} onChurn={vi.fn()} onExplore={onExplore}/>);
  fireEvent.click(await screen.findByRole("button",{name:/Policy contradictions/i}));
  expect(onExplore).toHaveBeenCalledWith(expect.objectContaining({onlyKnowledgeIssues:true,createdToUtc:range(90).to}));
  fireEvent.click(screen.getByRole("button",{name:"Customize"}));
  fireEvent.change(screen.getByLabelText("Dashboard name"),{target:{value:"Review"}});
  fireEvent.change(screen.getByLabelText("Width Analyzed calls"),{target:{value:"6"}});
  fireEvent.click(screen.getByRole("button",{name:"Save layout"}));
  await waitFor(()=>expect(saved).toMatchObject({selected:"Review",version:0}));
  expect(JSON.stringify(saved)).toContain('"width":6');
  expect(JSON.stringify(saved)).not.toContain("asOf");
});

it("restores a saved board, drills into the exact department and returns to the same view",async()=>{
  window.history.replaceState({}, "", "/dashboard");
  localStorage.setItem("ca-analytics-settings",JSON.stringify(settings));
  const requests:URL[]=[];
  const path="/api/companies/1";
  vi.stubGlobal("fetch",vi.fn(async(input:RequestInfo|URL)=>{
    const url=new URL(String(input));
    requests.push(url);
    if(url.pathname==="/api/auth/me")return Response.json({...settings,companyId:1});
    if(url.pathname===path+"/dashboard/layouts")return Response.json({version:3,selected:"Cards desk",
      boards:[{name:"Cards desk",tiles:[tile("unresolved"),tile("departments")]}]});
    if(url.pathname===path+"/dashboard")return Response.json({
      days:[{day:range(90).to,calls:42,completed:42}],unresolved:[{day:range(90).to,unresolved:3}],
      quality:[],asOf:new Date().toISOString(),agents:[],departments:[{name:"Cards & FX",count:42}],languages:[]});
    if(url.pathname===path+"/calls/filter-options")return Response.json({agents:[],customers:[]});
    if(url.pathname===path+"/calls")return Response.json({page:1,pageSize:10,total:3,items:[
      {conversationId:"c1",conversationName:"Transfer inquiry",createdUtc:new Date().toISOString(),status:"Completed"}]});
    return Response.json({items:[],total:0});
  }));
  render(<I18nProvider><App/></I18nProvider>);
  await screen.findByDisplayValue("Cards desk");
  expect(requests.filter(u=>u.pathname===path+"/calls")).toHaveLength(0);
  fireEvent.change(screen.getByRole("combobox",{name:"Departments"}),{target:{value:"Cards & FX"}});
  await waitFor(()=>expect(requests.some(u=>u.searchParams.get("department")==="Cards & FX")).toBe(true));
  fireEvent.click(await screen.findByRole("button",{name:/Calls with unresolved concerns/}));
  await screen.findByText("Transfer inquiry");
  const q=requests.find(u=>u.pathname===path+"/calls")!.searchParams;
  expect(q.get("dashboardMetric")).toBe("unresolved");
  expect(q.get("dashboardDepartment")).toBe("Cards & FX");
  expect(q.get("createdFromUtc")).toBe(range(90).from);
  expect(window.location.pathname).toBe("/calls");
  fireEvent.click(screen.getByRole("button",{name:/← Dashboard/}));
  await screen.findByDisplayValue("Cards desk");
  expect((screen.getByRole("combobox",{name:"Departments"}) as HTMLSelectElement).value).toBe("Cards & FX");
});

it("restricts saved insight tiles to the relevant user grants",()=>{
  const layouts={version:1,selected:"Saved",boards:[{name:"Saved",tiles:[tile("briefing"),tile("anomalies"),tile("emerging")]}]};
  expect(visibleTiles({...settings,userRole:"User"},layouts,"Saved").map(x=>x.kind)).toEqual(["anomalies"]);
  expect(visibleTiles({...settings,apiToken:"key"},layouts,"Saved").map(x=>x.kind)).toEqual(["anomalies","emerging"]);
  const executive=visibleTiles(settings,layouts,"@executive");
  expect(executive.slice(0,4).map(x=>x.kind)).toEqual(["calls","minutes","satisfaction","coverage"]);
  expect(executive[4]).toEqual({kind:"briefing",width:12});
  const supervisor=visibleTiles(settings,layouts,"@supervisor");
  expect(supervisor.slice(0,6).map(x=>x.kind)).toEqual(["completed","qa","satisfaction","unresolved","trend","attention"]);
  const limited=visibleTiles({...settings,userRole:"User",permissions:{calls:"read"}},layouts,"@supervisor");
  expect(limited.slice(0,3).map(x=>x.width)).toEqual([4,4,4]);
});

const insightReport=()=>({
  days:[{day:range(90).to,calls:100,completed:90}],unresolved:[],quality:[],asOf:new Date().toISOString(),
  agents:[],departments:[],languages:[],topics:[],insights:{
    current:100,prior:80,incomplete:true,tagged:90,priorTagged:70,ticket:"ticket-only",
    facts:[
      {metric:"calls",now:100},
      {metric:"failed",now:10,prior:2,base:100,previousBase:80},
      {metric:"risingPhrase",now:30,prior:0,base:90,previousBase:70,topic:"mobile login"},
      {metric:"dailyCalls",day:range(90).from,now:70,prior:20,previousBase:5,unusual:true}
    ]
  }
});
function mockBrief(status=200){
  const posts:unknown[]=[];
  vi.stubGlobal("fetch",vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
    const url=new URL(String(input));
    if(url.pathname.endsWith("/layouts"))return Response.json({version:0,selected:"",boards:[]});
    if(init?.method==="POST"){
      posts.push([url.pathname,JSON.parse(String(init.body))]);
      return Response.json({summary:"Call volume spiked.",points:[{id:3,action:"Check staffing."}],
        generatedAt:new Date().toISOString()},{status});
    }
    return Response.json(insightReport());
  }));
  const onExplore=vi.fn();
  render(<DashboardPage settings={settings} onUnauthorized={vi.fn()} onChurn={vi.fn()} onExplore={onExplore}/>);
  return {posts,onExplore};
}
it("generates on demand, opens exact evidence and clears the summary on refresh",async()=>{
  const {posts,onExplore}=mockBrief();
  const generate=await screen.findByRole("button",{name:"Generate briefing"});
  expect(posts).toHaveLength(0);
  fireEvent.click(screen.getAllByRole("button",{name:/mobile login/})[0]);
  expect(onExplore).toHaveBeenCalledWith(expect.objectContaining({dashboardMetric:"risingPhrase",dashboardTopic:"mobile login"}));
  fireEvent.click(generate);
  await screen.findByText("Call volume spiked.");
  expect(posts).toEqual([["/api/companies/1/dashboard/briefing",{ticket:"ticket-only",locale:"en"}]]);
  fireEvent.click(screen.getByRole("button",{name:/Check staffing/}));
  expect(onExplore).toHaveBeenCalledWith(expect.objectContaining({createdFromUtc:range(90).from,createdToUtc:range(90).from}));
  fireEvent.click(screen.getByRole("button",{name:/Refresh/}));
  await screen.findByRole("button",{name:"Generate briefing"});
  expect(screen.queryByText("Call volume spiked.")).toBeNull();
  expect(posts).toHaveLength(1);
});
it("keeps evidence available when a briefing snapshot has expired",async()=>{
  const {posts}=mockBrief(409);
  fireEvent.click(await screen.findByRole("button",{name:"Generate briefing"}));
  await screen.findByText(/Refresh the dashboard before/);
  expect(screen.getAllByText("mobile login").length).toBeGreaterThan(0);
  expect(posts).toHaveLength(1);
});

it("shows timed completed minutes across saved layouts and saves a chart without its prompt or records",async()=>{
  const plan={metric:"processedMinutes",groupBy:"department",days:30,sentiment:"any",unresolved:false,topic:""};
  const prompts:string[]=[];
  let saved:unknown;
  const onExplore=vi.fn();
  vi.stubGlobal("fetch",vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
    const url=new URL(String(input));
    if(url.pathname.endsWith("/layouts")){
      if(init?.method==="PUT"){saved=JSON.parse(String(init.body));return Response.json(saved)}
      return Response.json({version:0,selected:"",boards:[]});
    }
    if(url.pathname.endsWith("/chart-plan")){
      prompts.push(JSON.parse(String(init?.body)).prompt);return Response.json(plan);
    }
    if(url.pathname.endsWith("/chart-data")){
      return Response.json({from:range(30).from,to:range(30).to,limited:false,rows:[
        {name:"Billing team",count:2,value:5.5,dashboardMetric:"processedMinutes"}]});
    }
    return Response.json({...insightReport(),days:[{day:range(90).to,calls:4,completed:3,
      timed:2,processedSeconds:330,seconds:510}]});
  }));
  render(<DashboardPage settings={settings} onUnauthorized={vi.fn()} onExplore={onExplore} onChurn={vi.fn()}/>);
  await screen.findByText("5.5");
  const total=screen.getByRole("button",{name:/Processed minutes/});
  expect(total.textContent).toContain("5.5");
  expect(total.textContent).toContain("2/3");
  expect(total.closest("article")?.textContent).toContain("Analyzed calls");
  expect(total.closest("header")).toBeNull();
  fireEvent.click(total);
  expect(onExplore).toHaveBeenCalledWith(expect.objectContaining({dashboardMetric:"processedMinutes"}));
  fireEvent.click(screen.getByRole("button",{name:"Create with AI"}));
  fireEvent.change(screen.getByLabelText("Describe a chart"),{target:{value:"Processed time by branch for the last 30 days"}});
  expect(prompts).toHaveLength(0);
  fireEvent.click(screen.getByRole("button",{name:"Preview chart"}));
  await screen.findByText("Billing team");
  expect(saved).toBeUndefined();
  fireEvent.click(screen.getByRole("button",{name:"New dashboard"}));
  fireEvent.change(screen.getByLabelText("Dashboard name"),{target:{value:"Usage"}});
  fireEvent.click(screen.getByRole("button",{name:"Save layout"}));
  await waitFor(()=>expect(saved).toMatchObject({selected:"Usage",boards:[{name:"Usage",tiles:[{kind:"customChart",chart:plan}]}]}));
  expect(JSON.stringify(saved)).not.toMatch(/Billing team|Processed time by branch|5\.5/);
  await waitFor(()=>expect((screen.getByRole("button",{name:/Billing team/}) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button",{name:/Billing team/}));
  expect(onExplore).toHaveBeenCalledWith(expect.objectContaining({dashboardDepartment:"Billing team",
    dashboardMetric:"processedMinutes",createdFromUtc:range(30).from}));
  expect(prompts).toHaveLength(1);
});
it("hides generated charts after a permission change",()=>{
  const chart={metric:"qa",groupBy:"topic",days:0,sentiment:"any",unresolved:false,topic:""} as const;
  const saved={version:1,selected:"Desk",boards:[{name:"Desk",tiles:[{...tile("customChart"),chart}]}]};
  expect(visibleTiles({...settings,userRole:"User",permissions:{calls:"read",ask:"read"}},saved,"Desk")).toEqual([]);
  expect(visibleTiles(settings,saved,"Desk")).toHaveLength(1);
});

function renderOperations(){
  const writes:{path:string;body:unknown}[]=[];
  vi.stubGlobal("fetch",vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
    const path=new URL(String(input)).pathname;
    if(init?.method==="PUT"||init?.method==="POST"){
      writes.push({path,body:JSON.parse(String(init.body))});
      return new Response(null,{status:204});
    }
    if(path.endsWith("layouts"))return Response.json({version:0,selected:"",boards:[]});
    if(path.endsWith("operations"))return Response.json({
      canReport:true,canShare:true,mailbox:"example@example.com",smtpReady:true,
      targets:[{metric:"calls",value:95,atLeast:true}],targetToken:"version",
      shares:[],groups:[{id:"group",name:"Support"}],schedules:[],
      shared:[{name:"Desk",token:"view",targets:[],tiles:[tile("completed")]}]
    });
    return Response.json(insightReport());
  }));
  render(<DashboardPage settings={settings} onUnauthorized={vi.fn()} onExplore={vi.fn()} onChurn={vi.fn()}/>);
  return writes;
}

it("compares and updates personal targets using the current version",async()=>{
  const writes=renderOperations();
  await screen.findByText("Met");
  fireEvent.click(screen.getByRole("button",{name:"KPI targets"}));
  fireEvent.change(screen.getByRole("spinbutton",{name:"Target"}),{target:{value:"101"}});
  fireEvent.click(screen.getByRole("button",{name:"Save targets"}));
  await waitFor(()=>expect(writes[0].body).toEqual({token:"version",targets:[{metric:"calls",value:101,atLeast:true}]}));
});

it("requires explicit delivery and keeps the recipient server-side",async()=>{
  const writes=renderOperations();
  fireEvent.click(await screen.findByRole("button",{name:"Scheduled reports"}));
  fireEvent.click(screen.getByRole("button",{name:/Weekly/}));
  expect(writes).toEqual([]);
  fireEvent.click(screen.getByRole("button",{name:"Enable delivery"}));
  await waitFor(()=>expect(writes[0].body).toEqual({token:null,schedule:{cadence:"weekly",enabled:true,hour:5,minute:0,pdf:true}}));
});

it("shares only the board and opens a read-only group view",async()=>{
  const writes=renderOperations();
  fireEvent.click(await screen.findByRole("button",{name:"Share dashboard"}));
  fireEvent.change(screen.getByLabelText("Access group"),{target:{value:"group"}});
  fireEvent.click(screen.getAllByRole("button",{name:"Share dashboard"})[1]);
  await screen.findByText("Saved");
  expect(writes[0].body).toMatchObject({groupId:"group",board:{name:"Supervisor"}});
  expect(JSON.stringify(writes[0])).not.toMatch(/ticket-only|mobile login|example@example/);
  fireEvent.change(screen.getByLabelText("View"),{target:{value:"@shared-view"}});
  await screen.findByText("Read-only group dashboard");
  expect(screen.queryByRole("button",{name:"Customize"})).toBeNull();
  expect(screen.queryByRole("button",{name:"Generate briefing"})).toBeNull();
});

it("supports TV mode without fullscreen permission and leaves on Escape without writes",async()=>{
  const writes=renderOperations();
  await screen.findByText("Met");
  fireEvent.click(screen.getByRole("button",{name:"TV mode"}));
  fireEvent.click(screen.getByRole("button",{name:"Pause scrolling"}));
  expect(screen.getByRole("button",{name:"Resume scrolling"})).toBeTruthy();
  fireEvent.keyDown(document,{key:"Escape"});
  await screen.findByRole("button",{name:"Customize"});
  expect(writes).toEqual([]);
});

it("shows a period total until a day is focused, then restores it on blur",async()=>{
  const writes=renderOperations();
  const last=await screen.findByRole("button",{name:range(90).to+" · Total calls 100"});
  const legend=last.closest("article")!.querySelector(".db-legend")!;
  expect(legend.textContent).toContain("Selected period 100");
  const first=screen.getByRole("button",{name:range(90).from+" · Total calls 0"});
  fireEvent.focus(first);
  expect(legend.textContent).not.toContain("Selected period");
  expect(legend.querySelector("b")?.textContent).toBe("0");
  fireEvent.blur(first);
  expect(legend.textContent).toContain("Selected period 100");
  expect(writes).toEqual([]);
});

it("keeps the four topic, anomaly and coaching headings accessible even without calls",async()=>{
  vi.stubGlobal("fetch",vi.fn(async(input:RequestInfo|URL)=>{
    const path=new URL(String(input)).pathname;
    if(path.endsWith("/layouts"))return Response.json({version:0,selected:"",boards:[]});
    if(path.endsWith("/operations"))return Response.json({targets:[],shared:[],shares:[],groups:[],schedules:[]});
    return Response.json({...insightReport(),days:[],insights:undefined});
  }));
  render(<DashboardPage settings={settings} onUnauthorized={vi.fn()} onExplore={vi.fn()} onChurn={vi.fn()}/>);
  const paths=new Set<string|null>();
  for(const name of ["Emerging topics","Anomaly detection","Main topics","Coaching opportunities"]){
    const heading=await screen.findByRole("heading",{name,level:3});
    const path=heading.querySelector('[aria-hidden="true"] svg path');
    expect(path).toBeTruthy();
    paths.add(path!.getAttribute("d"));
  }
  expect(paths.size).toBe(4);
});

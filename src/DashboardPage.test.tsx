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
    return response({asOf:new Date().toISOString(),days:[{day:range(7).to,calls:25,completed:22,failed:3}],
      quality:[],unresolved:[],agents:[],departments:[],languages:[],topics:[],critical:2,overdue:1,contradictions:3});
  }));
  render(<DashboardPage settings={settings} onUnauthorized={vi.fn()} onChurn={vi.fn()} onExplore={onExplore}/>);
  fireEvent.click(await screen.findByRole("button",{name:/Policy contradictions/i}));
  expect(onExplore).toHaveBeenCalledWith(expect.objectContaining({onlyKnowledgeIssues:true,createdToUtc:range(7).to}));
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
      days:[{day:range(7).to,calls:42,completed:42}],unresolved:[{day:range(7).to,unresolved:3}],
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
  expect(q.get("createdFromUtc")).toBe(range(7).from);
  expect(window.location.pathname).toBe("/calls");
  fireEvent.click(screen.getByRole("button",{name:/← Dashboard/}));
  await screen.findByDisplayValue("Cards desk");
  expect((screen.getByRole("combobox",{name:"Departments"}) as HTMLSelectElement).value).toBe("Cards & FX");
});

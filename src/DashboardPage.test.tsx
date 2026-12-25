// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DashboardPage } from "./DashboardPage";
import { range, reorder, tile, value, visibleTiles, periods, sum } from "./dashboardModel";
import type { Report } from "./dashboardModel";
import type { AppSettings } from "./types";

const settings = {baseUrl:"https://example.test",companyId:"1",userId:1,accessToken:"test",
  apiToken:"",userRole:"Admin",permissions:{calls:"read"}} as AppSettings;
afterEach(()=>{cleanup();vi.unstubAllGlobals();sessionStorage.clear()});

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

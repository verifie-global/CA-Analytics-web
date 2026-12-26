// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import {PlatformPage} from "./PlatformPage";
import {BudgetPanel,Monitoring,type Monitor,type MonitoredCompany} from "./UsageMonitor";
import type {Statement} from "./Commercial";

const m:Monitor={revision:0,amount:null,pause:false,graceDays:0,pauseOn:null,paused:false,forecast:120,
  gauges:[{code:"analytics",level:90,used:94,limit:100}],spikes:["voice"]};
const row:MonitoredCompany={id:2,name:"Pilot",period:202612,currency:"AMD",monitor:m,
  isActive:true,status:"active",review:0,audio:94,voice:7,spend:100};
const s:Statement={companyId:2,period:202612,current:202612,next:202701,timeZone:"Asia/Yerevan",currency:"AMD",
  plan:"Pilot",contractVersion:2,version:4,canPrice:true,history:[],rated:{audioMs:0,sessions:0,processingMs:0},rows:[],monitor:m,
  tariff:{version:3,contractVersion:2,currency:"AMD",startPeriod:202612,createdAt:"2026-12-01",
    prices:{analyticsRate:4,analyticsIncluded:100,voiceRate:10,voiceIncluded:25,voiceUnit:"minute",activeMonthFee:100,discount:0}}};
const t=(x:string)=>x;
const click=(name:string)=>fireEvent.click(screen.getByRole("button",{name}));
afterEach(()=>{cleanup();vi.unstubAllGlobals()});

it("surfaces warnings, spikes and forecasts but gives customers no edit controls",()=>{
  render(<BudgetPanel t={t} s={s} m={{...m,amount:110}} busy={false}/>);
  expect(screen.getByText("90%+")).toBeTruthy();
  expect(screen.getByText("Usage spike · AI minutes")).toBeTruthy();
  expect(screen.getByText("Projected to reach budget")).toBeTruthy();
  expect(screen.queryByText("Edit budget")).toBeNull();
});

it("filters without hiding unpriced companies or mixing currencies",()=>{
  render(<Monitoring t={t} busy={false} rows={[row,{...row,name:"Unassigned",id:3,spend:null,monitor:null}]} open={vi.fn()}/>);
  expect(screen.getByText("No tariff")).toBeTruthy();
  click("Needs attention · 1");
  expect(screen.queryByText(/Unassigned/)).toBeNull();
  expect(screen.getByText("Pilot · #2")).toBeTruthy();
});

it("owner opens company usage and reviews a warning-only budget against the effective tariff",async()=>{
  const writes:unknown[]=[];
  vi.stubGlobal("fetch",vi.fn(async(url:string,init:RequestInit)=>{
    if(url.endsWith("/unlock"))return Response.json({proof:"session",expiresAt:new Date(Date.now()+900000).toISOString()});
    if(url.endsWith("/directory"))return Response.json({role:"Owner",companies:[{...row,users:1,admins:1,createdAt:"2026-01-01"}]});
    if(url.endsWith("/monitoring"))return Response.json([row]);
    if(url.endsWith("/companies/2/usage"))return Response.json({...s,monitor:writes.length?{...m,amount:500,revision:1}:m});
    if(url.endsWith("/companies/2/budget")&&init.method==="PUT"){writes.push(JSON.parse(String(init.body)));return new Response(null,{status:204})}
    throw Error("Unexpected request");
  }));
  const settings={companyId:"1",baseUrl:"https://example.test",accessToken:"sample",apiToken:"",userId:7,userRole:"Admin"};
  render(<PlatformPage settings={settings} locale="en" access={{allowed:true,role:"Owner",enrolled:true}} onUnauthorized={vi.fn()}/>);
  fireEvent.change(screen.getByLabelText("6-digit code"),{target:{value:"123456"}});
  click("Unlock");
  fireEvent.click(await screen.findByRole("button",{name:"Usage"}));
  const company=await screen.findByText("Pilot · #2");
  fireEvent.click(company.closest("section")!.querySelector("button")!);
  fireEvent.click(await screen.findByText("Edit budget"));
  fireEvent.change(screen.getByLabelText("Monthly budget · AMD"),{target:{value:"500"}});
  click("Review budget");
  expect(writes).toHaveLength(0);
  click("Save budget");
  expect(await screen.findByText("Budget saved.")).toBeTruthy();
  expect(writes).toEqual([{revision:0,period:202612,currency:"AMD",contractVersion:2,tariffVersion:3,amount:500,pause:false,graceDays:0}]);
});

it("requires a separate confirmation for a pause and lets the owner clear a budget",()=>{
  const save=vi.fn();
  render(<BudgetPanel t={t} s={s} m={{...m,amount:200}} busy={false} save={save}/>);
  click("Edit budget");
  fireEvent.change(screen.getByLabelText("At 100%"),{target:{value:"pause"}});
  fireEvent.change(screen.getByLabelText("Grace period in local calendar days"),{target:{value:"2"}});
  click("Review budget");
  expect(screen.getByText(/In-flight work/)).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
  click("Save budget");
  expect(save).toHaveBeenCalledWith(expect.objectContaining({amount:200,pause:true,graceDays:2}));
  click("Back");
  fireEvent.change(screen.getByLabelText("Monthly budget · AMD"),{target:{value:""}});
  click("Review budget");
  click("Save budget");
  expect(save).toHaveBeenLastCalledWith(expect.objectContaining({amount:null,pause:false,graceDays:0}));
});

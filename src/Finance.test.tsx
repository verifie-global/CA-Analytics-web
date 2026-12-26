// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import {PlatformPage} from "./PlatformPage";
import {FinancialOverview,type FinanceReport} from "./Finance";

const settings={companyId:"1",baseUrl:"https://example.test",accessToken:"test",apiToken:"",userId:10,userRole:"Admin"};
const row={companyId:2,name:"Synthetic",source:"metered",analytics:500,voice:0,fees:4500,revenue:5000,forecast:6500,
  costs:null,costSource:null,costPeriod:null,costRevision:null,profit:null,margin:null,audioMinutes:200,voiceMinutes:5,sessions:1,review:0,unpriced:0};
const report:FinanceReport={currency:"AMD",period:202501,asOf:"2025-01-12",
  rows:[row],unscopedCompanies:0,open:[],renewals:[],trend:[{period:202501,revenue:0}],invoiced:0,provisional:5000,revenue:5000,analytics:500,
  voice:0,fees:4500,outstanding:0,overdue:0,forecast:6500,missing:1,actual:0,costs:null,profit:null,grossMargin:null};
const click=(s:string)=>fireEvent.click(screen.getByText(s));
const change=(s:string,value:string)=>fireEvent.change(screen.getByLabelText(s),{target:{value}});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

async function unlock(role="Owner"){
  const calls:{url:string;init:RequestInit}[]=[];
  vi.stubGlobal("fetch",vi.fn(async(url:string,init:RequestInit)=>{
    if(url.endsWith("/unlock"))return Response.json({proof:"elevated",expiresAt:new Date(Date.now()+900000).toISOString()});
    if(url.endsWith("/directory"))return Response.json({role,companies:[{id:2,name:"Synthetic",isActive:true,users:1,admins:1,createdAt:"2025-01-01"}]});
    calls.push({url,init});
    if(url.includes("/finance?"))return Response.json(report);
    if(url.endsWith("/finance/costs")&&init.method==="PUT")return new Response(null,{status:204});
    if(url.includes("/finance/costs?")){
      const q=new URL(url).searchParams;
      return Response.json({currency:q.get("currency"),period:Number(q.get("period")),kind:q.get("kind"),
        companyId:Number(q.get("companyId")),codes:["stt","storage"],revision:calls.filter(c=>c.init.method==="PUT").length,versions:[],effective:null});
    }
    if(url.endsWith("/finance/compare"))return Response.json({cost:{total:80},plans:[{name:"Test plan",revision:1,voiceUnit:"minute",profit:20,margin:20,revenue:100}]});
    throw Error("Unexpected call");
  }));
  render(<PlatformPage settings={settings} locale="en" access={{allowed:true,role,enrolled:true}} onUnauthorized={vi.fn()}/>);
  change("6-digit code","123456");click("Unlock");
  await screen.findByRole("button",{name:"Companies"});
  return calls;
}

it("keeps both finance tabs out of Operations",async()=>{
  const calls=await unlock("Operations");
  expect(screen.queryByText("Financial Overview")).toBeNull();
  expect(screen.queryByText("Cost Management")).toBeNull();
  expect(calls).toHaveLength(0);
});

it("loads private reports, without converting missing expenses into profit",async()=>{
  const calls=await unlock();
  fireEvent.click(screen.getByRole("button",{name:"Finance"}));
  await screen.findByText(/Portfolio profit is hidden/);
  expect(calls[0].init.headers).toHaveProperty("X-Platform-Proof","elevated");
  expect(calls[0].init.cache).toBe("no-store");
  change("Currency","EUR");
  await waitFor(()=>expect(calls[calls.length-1]?.url).toContain("currency=EUR"));
  fireEvent.click(screen.getByText(/Synthetic/));
  expect(screen.getByText(/Call Analytics · 200 min/)).toBeTruthy();
});

it("reviews rates, compares a saved tariff and never assigns it",async()=>{
  const calls=await unlock();
  fireEvent.click(screen.getByRole("button",{name:"Finance"}));
  fireEvent.click(await screen.findByRole("button",{name:"Cost Management"}));
  await screen.findByText("Source or provider reference");
  change("Source or provider reference","Provider 1");
  change("Speech recognition · Per audio min","1.5");
  change("Storage · Monthly fixed","100");
  click("Review");
  expect(calls.some(c=>c.init.method==="PUT")).toBe(false);
  click("Save costs");
  await screen.findByText("Cost version saved.");
  const write=calls.find(c=>c.init.method==="PUT")!;
  expect(JSON.parse(String(write.init.body))).toMatchObject({companyId:1,revision:0,kind:"rates",
    lines:[{code:"stt",analytics:1.5,voice:0,fixed:0},{code:"storage",analytics:0,voice:0,fixed:100}]});
  change("Audio minutes","1400");click("Calculate");
  await screen.findByText(/Test plan/);
  expect(calls[calls.length-1]?.url).toMatch(/finance\/compare$/);
  expect(calls.some(c=>c.url.includes("assign"))).toBe(false);
});

it("orders company results by profit and keeps unknown margins last",()=>{
  render(<FinancialOverview report={{...report,rows:[row,{...row,name:"Loss",companyId:3,profit:-5},{...row,name:"Gain",companyId:4,profit:30}]}}
    t={s=>s} change={vi.fn()} busy={false} query={{period:202501,currency:"AMD",companyId:1,kind:"rates"}}
    exportFile={vi.fn()} costs={vi.fn()} bill={vi.fn()}/>);
  const order=()=>screen.getAllByRole("article").map(x=>x.textContent?.slice(2,6));
  expect(order()).toEqual(["Gain","Loss","Synt"]);
  change("Sort","loss");
  expect(order()).toEqual(["Loss","Gain","Synt"]);
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CustomerServices, estimate } from "./ServiceProducts";
import { PlatformPage } from "./PlatformPage";
import { TariffManagement, type Catalog } from "./TariffManagement";

const settings={companyId:"1",baseUrl:"https://example.test",accessToken:"test",apiToken:"",userId:10,userRole:"Admin"};
const prices={analyticsRate:3,analyticsIncluded:10,voiceRate:2,voiceIncluded:4,voiceUnit:"session" as const,discount:0,activeMonthFee:10};
const plan={planId:"p",name:"Demo plan",category:"Business",currency:"AMD",prices,revision:2,archived:false,createdAt:"2026-12-01"};
const company={id:2,name:"A",currency:"AMD",current:202612,next:202701,version:0,contractVersion:3,isActive:true,eligible:true,history:[]};
const data:Catalog={plans:[plan],companies:[company,{...company,id:3,name:"B",version:1},{...company,id:4,name:"C",currency:"USD"}]};
const change=(name:string,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}});
const click=(s:string)=>fireEvent.click(screen.getByText(s));
const renderPage=(save=vi.fn(),value=data)=>render(<TariffManagement data={value} busy={false} t={s=>s} save={save} usage={vi.fn()} subscribe={vi.fn()}/>);
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

it("creates a tiered tariff from the owner tab before any companies have been assigned",async()=>{
  const writes:RequestInit[]=[];
  vi.stubGlobal("fetch",vi.fn(async(url:string,init:RequestInit)=>{
    if(url.endsWith("/unlock"))return Response.json({proof:"owner",expiresAt:new Date(Date.now()+900000).toISOString()});
    if(url.endsWith("/directory"))return Response.json({role:"Owner",companies:[]});
    if(url.endsWith("/tariffs")){
      if(init.method==="POST"){writes.push(init);return Response.json({planId:"p",revision:1});}
      return Response.json(writes.length?data:{plans:[],companies:[]});
    }
    throw Error("Unexpected request");
  }));
  render(<PlatformPage settings={settings} locale="en" access={{allowed:true,role:"Owner",enrolled:true}} onUnauthorized={vi.fn()}/>);
  change("6-digit code","123456");
  click("Unlock");
  fireEvent.click(await screen.findByRole("button",{name:"Pricing"}));
  fireEvent.click(await screen.findByText("Create tariff"));
  change("Tariff name","Demo plan");
  change("Plan type","Business");
  change("Rate per audio minute","3");
  change("Rate per voice unit","2");
  click("+ Add volume tier · Audio minutes");
  change("After · Audio minutes","100");
  change("New unit rate","1.5");
  click("Review changes");
  expect(writes.length).toBe(0);
  click("Save tariff");
  await screen.findByText("Tariff changes saved.");
  expect(writes[0].headers).toHaveProperty("X-Platform-Proof","owner");
  expect(JSON.parse(String(writes[0].body))).toMatchObject({revision:0,planId:null,name:"Demo plan",category:"Business",
    prices:{analyticsRate:3,voiceRate:2,analyticsTiers:[{after:100,rate:1.5}]}});
});

it("saves an exact-duration analytics package with VAT and without company assignments",()=>{
  const save=vi.fn(); renderPage(save);
  click("Create tariff");
  change("Tariff name","Analytics demo");
  change("Pricing model","analytics");
  change("Monthly fee","1200");
  change("Rate per audio minute","17");
  click("Review changes");
  expect(screen.getByText("VAT included · 20%")).toBeTruthy();
  click("Save tariff");
  expect(save).toHaveBeenCalledWith("",expect.objectContaining({planId:null,prices:expect.objectContaining({
    analyticsOnly:true,activeMonthFee:1200,analyticsRate:17,includedVat:20,voiceRate:0
  })}));
});

it("does not offer assignment on a quote-only tariff",()=>{
  renderPage(vi.fn(),{...data,plans:[{...plan,prices:{...prices,analyticsOnly:true,quoteOnly:true}}]});
  expect(screen.queryByText("Assign to companies")).toBeNull();
});

it("reviews multiple assignments and limits overrides to the selected company",()=>{
  const save=vi.fn(); renderPage(save);
  click("Assign to companies");
  expect((screen.getByLabelText("C · #4") as HTMLInputElement).disabled).toBe(true);
  click("A · #2");click("B · #3");
  fireEvent.click(screen.getAllByLabelText("Custom pricing")[0]);
  change("Discount (%)","7.5");
  click("Review changes · 2");
  expect(save).not.toHaveBeenCalled();
  click("Confirm assignment · 2");
  const [path,body]=save.mock.calls[0];
  expect(path).toBe("/p/assign");
  expect(body.targets[0]).toMatchObject({companyId:2,contractVersion:3,version:0,startPeriod:202701,overrides:{discount:7.5}});
  expect(body.targets[1].overrides).toBeUndefined();
  expect(body.targets[1].version).toBe(1);
});

it("duplicates independently and confirms archive",()=>{
  const save=vi.fn();renderPage(save);
  click("Duplicate");change("Tariff name","Copy 2");
  click("Review changes");click("Save tariff");
  expect(save).toHaveBeenCalledWith("",expect.objectContaining({name:"Copy 2",planId:null,revision:0}));
  click("Cancel");click("Archive");expect(save).toHaveBeenCalledTimes(1);
  click("Confirm archive");
  expect(save).toHaveBeenLastCalledWith("",{action:"archive",planId:"p",revision:2});
});

it("retains archived plans for history and duplication only",()=>{
  renderPage(vi.fn(),{...data,plans:[{...plan,archived:true}]});
  click("Archived · 1");
  expect(screen.queryByText("Assign to companies")).toBeNull();
  expect(screen.getByText("Duplicate")).toBeTruthy();
  click("Version history · 1");
  expect(screen.getByText(/v2 · Demo plan/)).toBeTruthy();
});
const service={code:"alerts",name:"Call alerts",description:"Route an alert",revision:1,unit:"alert",active:true,currency:"AMD",
  vat:20,fee:120,included:3,rate:12,cost:2,fixedCost:10};
const catalog={...data,services:[service],models:[{currency:"AMD",period:202612,audio:1,voice:1,monthly:5}]};
const offer={...service,mode:"optional",quantity:1,selected:false};
it("configures a bundle in tariff review without copying private costs into a customer offer",()=>{
  const save=vi.fn();renderPage(save,catalog);
  click("Edit");
  fireEvent.click(screen.getByLabelText("Manage add-ons through this tariff"));
  change("Call alerts","included");
  click("Review changes");
  expect(save).not.toHaveBeenCalled();
  click("Save tariff");
  const [path,body]=save.mock.calls[0];
  expect(path).toBe("");
  expect(body.prices.bundle[0]).toMatchObject({code:"alerts",mode:"included",selected:false});
  expect(body.prices.bundle[0]).not.toHaveProperty("cost");
});
it("compares VAT-adjusted optional overages and the cost of included services",()=>{
  const p={...prices,analyticsOnly:true,activeMonthFee:1200,includedVat:20,voiceRate:0,voiceIncluded:0};
  const extra=estimate({...p,bundle:[{...offer,selected:true}]},"AMD",catalog,10,0,0,4,0,5);
  expect(extra).toMatchObject({revenue:1120,baseCost:15,extraCost:20,profit:1085});
  const free=estimate({...p,bundle:[{...offer,mode:"included"}]},"AMD",catalog,10,0,0,4,0,5);
  expect(free).toMatchObject({revenue:1000,profit:965});
});
it("selects options per target only after review",()=>{
  const save=vi.fn();renderPage(save,{...catalog,companies:[{...company,analytics:true}],plans:[{...plan,prices:{...prices,bundle:[offer]}}]});
  click("Assign to companies");click("A · #2");fireEvent.click(screen.getByLabelText("Call alerts"));
  click("Review changes · 1");expect(save).not.toHaveBeenCalled();
  click("Confirm assignment · 1");
  expect(save.mock.calls[0][1].targets[0].overrides.bundle[0].selected).toBe(true);
});
it("requests activation using the customer route without sending rates or approving it",async()=>{
  const fetch=vi.fn(async()=>new Response(null,{status:204}));
  vi.stubGlobal("fetch",fetch);
  render(<CustomerServices settings={{...settings,companyId:"2"}} t={en=>en} bundle={{currency:"AMD",tariff:3,
    items:[{offer,revision:0,enabled:true,active:false,tariff:3}]}}/>);
  click("Request activation");
  expect(fetch).toHaveBeenCalledWith("https://example.test/api/companies/2/billing/addons",expect.objectContaining({
    body:JSON.stringify({tariff:3,code:"alerts",revision:0})}));
});

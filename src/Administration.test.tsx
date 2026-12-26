// @vitest-environment jsdom
import {afterEach,it,expect,vi} from "vitest";
import {cleanup,render,fireEvent,screen,within} from "@testing-library/react";
import {PlatformPage} from "./PlatformPage";
import {AuditTrail} from "./AuditTrail";
import {parseRoute,AdminNav,navigation} from "./AdminNavigation";
import {Comparison,CustomerServices,type Offer} from "./ServiceProducts";
import type {Plan} from "./TariffManagement";

const companies=[{id:2,name:"North",isActive:true},{id:3,name:"South",isActive:true}];
const owner={companies,role:"Owner",operators:[]};
const t=(en:string)=>en;
const settings={companyId:"1",baseUrl:"https://example.test",accessToken:"demo",apiToken:"",userId:7,userRole:"Admin"};
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();history.replaceState({},"","/admin/platform")});

it("groups owner views and restricts deep links to authorized destinations",()=>{
  expect(navigation(owner)).toHaveLength(5);
  for(const view of ["subscription","usage","members","catalog","ledger","finance","costs","operators","billing"]){
    expect(parseRoute("?view="+view+"&company=2",{companies,role:"Operations"})).toEqual({view:"companies"});
  }
  expect(parseRoute("?view=billing&company=1",owner).view).toBe("companies");
  expect(parseRoute("?view=usage&company=998",owner).view).toBe("companies");
  expect(parseRoute("?view=ledger&company=2&month=202613",owner).period).toBeUndefined();
});

it.each([0,1,2])("exposes a compact section picker and keyboard buttons in language %s",lang=>{
  const go=vi.fn();
  render(<AdminNav d={owner} route={{view:"companies"}} go={go} t={(...x)=>x[lang]} labels={{companies:"Directory",subscriptions:"Subscriptions"}} busy={false}/>);
  const nav=screen.getByRole("navigation");
  expect(within(nav).getAllByRole("button")).toHaveLength(5);
  fireEvent.change(screen.getByRole("combobox"),{target:{value:"catalog"}});
  expect(go).toHaveBeenCalledWith({view:"catalog"});
});

it("resumes the authorized company after MFA, carries month to invoices and guards unsaved forms",async()=>{
  history.replaceState({},"","/admin/platform?view=usage&company=2&month=202610");
  const fetch=vi.fn(async(url:string,init:RequestInit)=>{
    if(url.endsWith("/unlock"))return Response.json({proof:"test",expiresAt:new Date(Date.now()+900000).toISOString()});
    expect(init.headers).toHaveProperty("X-Platform-Proof","test");
    if(url.endsWith("/directory"))return Response.json(owner);
    if(url.endsWith("/companies/2/usage?period=202610"))return Response.json({companyId:2,period:202610,current:202612,next:202701,timeZone:"UTC",
      currency:"AMD",plan:"Plan",contractVersion:1,version:0,canPrice:true,history:[],rated:{audioMs:0,sessions:0,processingMs:0},rows:[]});
    if(url.endsWith("/companies/2/billing"))return Response.json({companyId:2,closed:202611,eligible:true,invoices:[],revision:1});
    throw Error("unexpected request");
  });
  vi.stubGlobal("fetch",fetch);
  render(<PlatformPage settings={settings} access={{allowed:true,enrolled:true,role:"Owner"}} locale="en" onUnauthorized={vi.fn()}/>);
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("6-digit code"),{target:{value:"123456"}});
  fireEvent.click(screen.getByText("Unlock"));
  await screen.findByText("Usage and costs");
  fireEvent.click(screen.getByRole("button",{name:"Billing & invoices"}));
  expect((await screen.findByLabelText("Invoice month") as HTMLInputElement).value).toBe("2026-10");
  expect(location.search).toContain("company=2");
  expect(location.search).not.toContain("test");
  const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
  fireEvent.change(screen.getByLabelText("Seller legal name"),{target:{value:"Demo"}});
  fireEvent.change(screen.getByLabelText("Switch company"),{target:{value:"3"}});
  expect(confirm).toHaveBeenCalled();
  expect(location.search).toContain("company=2");
  expect(fetch.mock.calls.every(([url])=>!url.includes("/companies/3/"))).toBe(true);
});

it("finds older audit events across pages and resolves names",async()=>{
  const older=vi.fn(async()=>({items:[{id:4,actorId:7,targetId:3,action:"subscription",detail:"Plan saved",occurredAt:"2026-11-03T12:00:00Z"}],more:false}));
  render(<AuditTrail companies={companies} actors={[{id:7,email:"owner@example.test",fullName:"Morgan"}]} labels={{audit:"Audit",subscription:"Subscription"}}
    first={{items:[{id:9,targetId:2,action:"created",detail:"New account",occurredAt:"2026-12-03T12:00:00Z"}],more:true}} older={older} locale="en" t={t}/>);
  for(const [name,value] of [["Company","3"],["Action","subscription"],["User or ID","Morgan"],["From","2026-11-01"],["To","2026-11-30"]]){
    fireEvent.change(screen.getByLabelText(name),{target:{value}});
  }
  fireEvent.click(screen.getByText("Search older events"));
  expect(await screen.findByText("Plan saved")).toBeTruthy();
  expect(screen.getByText("Morgan · #7")).toBeTruthy();
  expect(screen.queryByText("New account")).toBeNull();
});

it("shows disabled Knowledge checks alongside active automatic QA",()=>{
  const offer={code:"autoQa",name:"AutoQA",mode:"included",unit:"minute"} as Offer;
  render(<CustomerServices t={t} scope={{analytics:true,voice:false}} bundle={{currency:"AMD",tariff:2,items:[
    {offer,active:true,enabled:true,tariff:2,revision:1},
    {offer:{...offer,code:"knowledgeChecks",name:"Knowledge checks",mode:"unavailable"},active:false,enabled:false,tariff:2,revision:1}
  ]}}/>);
  expect(screen.getByText("AutoQA").closest(".aw-bundle")?.textContent).toContain("Enabled");
  expect(screen.getByText("Knowledge checks").closest(".aw-bundle")?.textContent).toContain("Disabled");
});

it("limits comparison to three active tariffs in one currency",()=>{
  const plans=["A","B","C","D","E","F"].map((name,i)=>({name,planId:name,revision:1,currency:i===4?"EUR":"AMD",archived:i===5,
    prices:{analyticsIncluded:0,analyticsRate:2,activeMonthFee:10,voiceIncluded:0,voiceRate:0,voiceUnit:"minute",discount:0}} as Plan));
  render(<Comparison plans={plans} data={{plans,companies:[]}} t={t}/>);
  expect((screen.getByLabelText("D") as HTMLInputElement).disabled).toBe(true);
  expect(screen.queryByLabelText("F")).toBeNull();
  fireEvent.change(screen.getByLabelText("Currency"),{target:{value:"EUR"}});
  expect(screen.getByLabelText("E")).toBeTruthy();
  expect(screen.queryByLabelText("A")).toBeNull();
});
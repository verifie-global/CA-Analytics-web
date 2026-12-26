// @vitest-environment jsdom
import {cleanup,render,screen,fireEvent,waitFor} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import {CustomerPortal,PackageReview,Settlement} from "./CommercePortal";
import {CustomerServices,estimate,readBundle} from "./ServiceProducts";

const t=(en:string)=>en;
const settings={companyId:"2",userId:7,userRole:"Admin",baseUrl:"https://billing.example.test",apiToken:"",accessToken:"test"};
const prices={analyticsRate:25,analyticsIncluded:900,analyticsOnly:true,includedVat:20,voiceRate:0,voiceIncluded:0,
  voiceUnit:"session" as const,discount:0,activeMonthFee:21000};
const base={code:"autoQa",unit:"minute",name:"AutoQA",revision:1,fee:0,rate:4,included:100,vat:20,description:""};
const offer={...base,mode:"optional",trialDays:30,selected:false,quantity:1};
afterEach(()=>{cleanup();vi.unstubAllGlobals()});

it("requires confirmation and sends only the scoped offer and current versions",async()=>{
  const body={contract:4,tariff:2,period:202701,history:[],requests:[],terms:{number:"123",state:"active",currency:"AMD"},
    offers:[{id:"private-1",revision:1,name:"Start",prices}]};
  const fetch=vi.fn(async (_url:string,o:RequestInit)=>o.method==="POST"?new Response(null,{status:204}):Response.json(body));
  vi.stubGlobal("fetch",fetch);
  render(<CustomerPortal settings={settings} t={t}/>);
  fireEvent.click(screen.getByText(/Manage subscription/));
  fireEvent.click(await screen.findByText("Change tariff"));
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Confirm"));
  await waitFor(()=>expect(fetch).toHaveBeenCalledTimes(3));
  const [url,post]=fetch.mock.calls[1];
  expect(url).toBe(settings.baseUrl+"/api/companies/2/billing/portal");
  expect(JSON.parse(String(post.body))).toEqual({id:"private-1",action:"switch",contract:4,tariff:2,period:202701});
});
it("requests a trial without paid activation",async()=>{
  const send=vi.fn(async()=>new Response(null,{status:204}));
  vi.stubGlobal("fetch",send);
  render(<CustomerServices settings={settings} t={t} bundle={{currency:"AMD",tariff:2,items:[{offer,active:false,enabled:true,tariff:2,revision:0,canTrial:true}]}}/>);
  fireEvent.click(screen.getByText(/Request free trial/));
  expect(send).toHaveBeenCalledWith(expect.stringContaining("/billing/addons"),expect.objectContaining({body:JSON.stringify({action:"trial",tariff:2,code:"autoQa",revision:0})}));
});
it("persists metered allowance and caps the modeled overage",()=>{
  const data={plans:[],companies:[],services:[{...base,currency:"AMD",cost:1,fixedCost:0,active:true}]};
  const form=new FormData();
  for(const [k,v] of Object.entries({bundle:"1","autoQa-mode":"allowance","autoQa-cap":"150"}))form.set(k,v);
  const bundle=readBundle(form,data,"AMD");
  expect(bundle?.[0].limit).toBe(150);
  const out=estimate({...prices,bundle},"AMD",data,300,0,0,1,0,0);
  expect(out.revenue).toBeCloseTo(21200/1.2);
});
it("saving the six reviewed plans cannot send assignments",()=>{
  const save=vi.fn();
  const ucom=Array.from({length:6},(_,i)=>({planId:"p"+i,revision:1,name:"Plan "+i,services:[offer]}));
  render(<PackageReview busy={false} t={t} save={save} usage={vi.fn()} subscribe={vi.fn()} data={{ucom,companies:[],plans:[]}}/>);
  fireEvent.click(screen.getByText("Save 6 unassigned versions"));
  expect(save).toHaveBeenCalledWith("/ucom",ucom.map(({planId,revision})=>({planId,revision})));
});
it("only requests an internal settlement preview",async()=>{
  const fetch=vi.fn(async()=>Response.json({month:202601,services:[],matches:true,simulation:{reference:"SIM",total:45,accounting:"simulated",fiscal:"simulated"}}));
  vi.stubGlobal("fetch",fetch);
  render(<Settlement settings={settings} id={2} initial={202601} t={t} proof="proof"/>);
  fireEvent.click(screen.getByText("Run simulation"));
  await screen.findByText(/Invoice matches/);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(settings.baseUrl+"/api/platform/companies/2/collections/check",expect.objectContaining({body:JSON.stringify({action:"preview",period:202601,operation:"refund",amount:0})}));
});

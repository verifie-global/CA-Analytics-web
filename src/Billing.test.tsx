// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {afterEach, expect, it, vi} from "vitest";
import {PlatformPage} from "./PlatformPage";
import {Invoices, CustomerInvoices, type BillingView} from "./Billing";

const settings={companyId:"2",baseUrl:"https://example.test",accessToken:"test",apiToken:"",userId:13,userRole:"Admin"};
const details={seller:"Demo Services",address:"Yerevan",sellerTaxId:"TEST",customerTaxId:"",paymentInstructions:"",taxPercent:10,automatic:true};
const data={seller:details,customer:"Pilot",email:"pilot@example.test",contract:"P100",days:30,zone:"Asia/Yerevan",currency:"AMD",tariffVersion:1,
  audioMs:12000000,processingMs:2000,sessions:1,prices:{voiceUnit:"session",analyticsIncluded:100,voiceIncluded:10,analyticsRate:5,voiceRate:20,discount:10},
  amounts:{audio:500,voice:0,fee:5000,discount:550,total:4950},tax:495,total:5445};
const draft={period:202611,version:1,status:"draft",data,balance:5445,payments:[],deliveries:[]};
const invoice={...draft,version:2,status:"issued",number:"SAI-202611-00002",issued:"2026-12-02",due:"2027-01-01"};
const view:BillingView={companyId:2,eligible:true,details,current:202612,closed:202611,revision:1,today:"2026-12-26",nextPeriod:202612,invoices:[draft]};
const t=(s:string)=>s;
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it("requires approval, keeps email separate and refuses a duplicate draft",()=>{
  const submit=vi.fn();
  render(<Invoices settings={settings} view={view} busy={false} t={t} submit={submit}/>);
  expect((screen.getByText("Generate draft") as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByText(/Draft · v1/));
  expect(screen.queryByText("Email invoice")).toBeNull();
  fireEvent.click(screen.getByText("Issue invoice"));
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Confirm"));
  expect(submit).toHaveBeenCalledWith({period:202611,body:{action:"issue",version:1}});
});
it("records payments with a reference and a selected invoice version",()=>{
  const submit=vi.fn();
  render(<Invoices settings={settings} view={{...view,invoices:[invoice]}} busy={false} t={t} submit={submit}/>);
  fireEvent.click(screen.getByText(invoice.number));
  fireEvent.click(screen.getByText("Record payment"));
  fireEvent.change(screen.getByLabelText("Amount · AMD"),{target:{value:"2000"}});
  fireEvent.change(screen.getByLabelText("Payment reference"),{target:{value:"TEST-01"}});
  fireEvent.click(screen.getByText("Confirm"));
  expect(submit).toHaveBeenCalledWith({period:202611,body:{action:"payment",version:2,amount:2000,reference:"TEST-01",date:view.today}});
});
it("keeps the company statement read-only and scoped to the current company",async()=>{
  const fetch=vi.fn(async(_url:string,_init:RequestInit)=>Response.json({...view,details:null,invoices:[invoice]}));
  vi.stubGlobal("fetch",fetch);
  render(<CustomerInvoices settings={settings} locale="en"/>);
  fireEvent.click(await screen.findByText(invoice.number));
  expect(fetch.mock.calls[0][0]).toBe("https://example.test/api/companies/2/billing");
  expect(fetch.mock.calls[0][1].headers).not.toHaveProperty("X-Platform-Proof");
  expect(screen.getByText("↓ PDF")).toBeTruthy();
  expect(screen.getByText("↓ CSV")).toBeTruthy();
  for(const label of ["Record payment","Generate draft","Email invoice","Credit note","Issue invoice"])
    expect(screen.queryByText(label)).toBeNull();
});

it("opens a customer's billing settings through the owner console with automation off by default",async()=>{
  const writes:RequestInit[]=[];
  vi.stubGlobal("fetch",vi.fn(async(url:string,init:RequestInit)=>{
    if(url.endsWith("/unlock"))return Response.json({proof:"session",expiresAt:new Date(Date.now()+900000).toISOString()});
    if(url.endsWith("/companies/2/subscription"))return Response.json({companyId:2,status:"active",version:1,history:[],usage:{period:202612,uploads:0,audioMs:0}});
    if(url.endsWith("/directory"))return Response.json({role:"Owner",companies:[
      {id:1,name:"Operator",isActive:true,users:1,admins:1,createdAt:"2026-01-01"},
      {id:2,name:"Pilot",isActive:true,users:1,admins:1,createdAt:"2026-01-01"}]});
    if(url.endsWith("/companies/2/billing")){
      if(init.method==="PUT"){writes.push(init);return new Response(null,{status:204});}
      return Response.json({...view,invoices:[],revision:0,details:null,nextPeriod:null});
    }
    throw Error("Unexpected request");
  }));
  render(<PlatformPage settings={{...settings,companyId:"1"}} locale="en" access={{allowed:true,role:"Owner",enrolled:true}} onUnauthorized={vi.fn()}/>);
  const change=(name:string,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}});
  change("6-digit code","123456");
  fireEvent.click(screen.getByText("Unlock"));
  fireEvent.click(await screen.findByRole("button",{name:"Open"}));
  fireEvent.click(await screen.findByRole("button",{name:"Billing & invoices"}));
  expect((screen.getByLabelText("Switch company") as HTMLSelectElement).value).toBe("2");
  await screen.findByText("Seller legal name");
  change("Seller legal name","Demo Services");
  change("Seller address","Yerevan");
  expect((screen.getByLabelText("Tax rate (%)") as HTMLInputElement).value).toBe("");
  change("Tax rate (%)","0");
  fireEvent.click(screen.getByText("Save settings"));
  await screen.findByText("Billing updated.");
  expect(writes).toHaveLength(1);
  expect(writes[0].headers).toHaveProperty("X-Platform-Proof","session");
  expect(JSON.parse(String(writes[0].body))).toMatchObject({revision:0,details:{seller:"Demo Services",taxPercent:0,automatic:false}});
});

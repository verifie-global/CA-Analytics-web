// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PlatformPage } from "./PlatformPage";
import { CustomerBilling } from "./Billing";
import { MemberPanel, type Statement } from "./Commercial";

const settings = { companyId:"1",baseUrl:"https://example.test",accessToken:"sample",apiToken:"",userId:7,userRole:"Admin" };
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();});
const statement:Statement={companyId:2,period:202612,current:202612,next:202701,timeZone:"Asia/Yerevan",
  currency:"AMD",plan:"Pilot",contractVersion:4,version:0,canPrice:true,history:[],
  rated:{audioMs:0,sessions:0,processingMs:0},rows:[]};
const change=(name:string,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}});

it("requires review and schedules a company-specific tariff with the current contract version",async()=>{
  const writes:RequestInit[]=[];
  vi.stubGlobal("fetch",vi.fn(async(url:string,init:RequestInit)=>{
    if(url.endsWith("/unlock"))return Response.json({proof:"session",expiresAt:new Date(Date.now()+900000).toISOString()});
    if(url.endsWith("/companies/2/subscription"))return Response.json({companyId:2,status:"active",version:1,history:[],usage:{period:202612,uploads:0,audioMs:0}});
    if(url.endsWith("/directory"))return Response.json({role:"Owner",companies:[
      {id:1,name:"Operator",isActive:true,users:1,admins:1,createdAt:"2026-01-01"},
      {id:2,name:"Pilot",isActive:true,users:1,admins:1,createdAt:"2026-01-01"}]});
    if(url.endsWith("/companies/2/usage"))return Response.json(statement);
    if(url.endsWith("/companies/2/tariff")){writes.push(init);return new Response(null,{status:204});}
    throw Error("Unexpected request");
  }));
  render(<PlatformPage settings={settings} locale="en" access={{allowed:true,role:"Owner",enrolled:true}} onUnauthorized={vi.fn()}/>);
  change("6-digit code","123456");
  fireEvent.click(screen.getByText("Unlock"));
  fireEvent.click(await screen.findByRole("button",{name:"Open"}));
  fireEvent.click(await screen.findByRole("button",{name:"Tariffs & usage"}));
  expect(screen.queryByText(/Operator ·/)).toBeNull();
  expect((screen.getByLabelText("Switch company") as HTMLSelectElement).value).toBe("2");
  fireEvent.click(await screen.findByText("Set tariff"));
  change("Rate per audio minute","1.75");
  change("Rate per voice unit","3");
  change("Voice unit","minute");
  change("Discount (%)","5");
  fireEvent.click(screen.getByText("Review changes"));
  expect(writes).toHaveLength(0);
  fireEvent.click(screen.getByText("Save tariff"));
  await screen.findByText("Tariff saved.");
  expect(writes[0].headers).toHaveProperty("X-Platform-Proof","session");
  expect(writes[0].method).toBe("PUT");
  expect(JSON.parse(String(writes[0].body))).toMatchObject({version:0,contractVersion:4,startPeriod:202701,
    prices:{voiceUnit:"minute",analyticsRate:1.75,voiceRate:3,discount:5}});
});

it("defaults to a standard user and confirms the group without collecting a password",()=>{
  const create=vi.fn();
  render(<MemberPanel active busy={false} data={{users:[],invitations:[],groups:[{id:"abc",name:"Reviewers"}]}}
    t={en=>en} create={create} revoke={vi.fn()}/>);
  change("Full name","Test user");
  change("Email","recipient@example.test");
  change("Access group","abc");
  expect(screen.queryByLabelText(/password/i)).toBeNull();
  fireEvent.click(screen.getByText("Review invitation"));
  expect(create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Create invitation"));
  expect(create).toHaveBeenCalledWith({fullName:"Test user",email:"recipient@example.test",groupId:"abc",role:"User",locale:"en"});
});

it("shows assigned rates even if the invoice response belongs to another company",async()=>{
  const tariff={version:2,currency:"AMD",prices:{analyticsRate:12,analyticsIncluded:1000,voiceUnit:"minute",
    voiceIncluded:50,voiceRate:24,activeMonthFee:25000,discount:0}};
  vi.stubGlobal("fetch",vi.fn(async(url:string)=>Response.json(url.endsWith("/usage")
    ? {...statement,tariff,canPrice:false}
    : {companyId:3,invoices:[{number:"wrong tenant"}]})));
  render(<CustomerBilling settings={{...settings,companyId:"2"}} locale="en"/>);
  expect(await screen.findByText("Rate per audio minute · 12 AMD")).toBeTruthy();
  expect(screen.getByText("Rate per voice unit · 24 AMD")).toBeTruthy();
  expect(await screen.findByText("Unable to load invoices.")).toBeTruthy();
  expect(screen.queryByText("wrong tenant")).toBeNull();
  expect(screen.queryByText(/No tariff assigned/)).toBeNull();
});

it("loads the current company's read-only statement without any platform proof",async()=>{
  const fetch=vi.fn(async(url:string,_init:RequestInit)=>Response.json(url.endsWith("/usage")
    ? {...statement,canPrice:false} : {companyId:2,invoices:[]}));
  vi.stubGlobal("fetch",fetch);
  render(<CustomerBilling settings={{...settings,companyId:"2"}} locale="en"/>);
  await waitFor(()=>expect(screen.getByText("Usage and costs")).toBeTruthy());
  expect(screen.getByText(/Plan & tariff · Pilot/)).toBeTruthy();
  expect(screen.getByText(/No tariff assigned/)).toBeTruthy();
  expect(fetch.mock.calls.map(([url])=>url)).toContain("https://example.test/api/companies/2/usage");
  for(const [,init] of fetch.mock.calls) expect(init.headers).not.toHaveProperty("X-Platform-Proof");
  expect(screen.queryByText("Set tariff")).toBeNull();
});

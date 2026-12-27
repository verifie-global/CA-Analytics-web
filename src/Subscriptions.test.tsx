// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AddOnEditor, AddOnSummary } from "./AddOns";
import { permits } from "./permissions";
import { PlatformPage } from "./PlatformPage";
import { ContractEditor, type Contract } from "./Subscriptions";
import { enrollmentUri } from "./AuthenticatorSetup";

it("distinguishes the PBX trial allowance from monthly paid limits",()=>{
  const record:Contract={companyId:6,version:2,status:"trial",history:[],
    usage:{period:202701,audioMs:5400000,uploads:1,sessions:0,deployments:0,concurrent:0},
    terms:{plan:"Ucom Call Analytics Trial",number:"PBX-TRIAL-6",legalName:"Pilot",billingEmail:"test@example.org",
      timeZone:"Asia/Yerevan",paymentDays:30,currency:"AMD",start:"2026-12-27",end:"2027-01-09",state:"trial",
      pbxTrial:{days:14,audioMinutes:100},analytics:true,voice:false,api:false,widget:false,historyDays:30,
      audioMinutes:100,uploads:null,sessions:null,concurrent:null,deployments:null,sessionSeconds:null}};
  render(<ContractEditor record={record} company={{id:6,name:"Pilot",isActive:true}} t={en=>en}
    close={vi.fn()} onSave={vi.fn()} busy={false} error=""/>);
  expect(screen.getByLabelText("Total trial minutes")).toHaveProperty("value","100");
  expect(screen.getByText("90")).toBeTruthy();
  expect(screen.queryByLabelText("Monthly audio minutes")).toBeNull();
  fireEvent.change(screen.getByLabelText("Subscription status"),{target:{value:"active"}});
  expect(screen.getByLabelText("Monthly audio minutes")).toBeTruthy();
});

const settings = { companyId:"1",baseUrl:"https://example.test",accessToken:"sample",apiToken:"",userId:7,userRole:"Admin" };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function owner(enrolled:boolean) {
  return render(<PlatformPage settings={settings} locale="en" access={{allowed:true,role:"Owner",enrolled}} onUnauthorized={vi.fn()}/>);
}
function fill(label:string,value:string) {
  fireEvent.change(screen.getByLabelText(label),{target:{value}});
}

it("renders an offline Google Authenticator QR and clears both setup methods on restart", async () => {
  const key = "A".repeat(32);
  const fetch = vi.fn(async () => Response.json({ key, enrollment:"test-ticket" }));
  vi.stubGlobal("fetch",fetch);
  owner(false);
  expect(screen.queryByRole("img")).toBeNull();
  fill("Current password","example-for-test");
  fireEvent.click(screen.getByText("Continue"));
  const image=await screen.findByRole("img",{name:"Google Authenticator QR"});
  expect(image.querySelector("path")?.getAttribute("d")?.length).toBeGreaterThan(1000);
  expect(enrollmentUri(key,"7")).toBe("otpauth://totp/SatisfAI:Platform%207?secret="+key+"&issuer=SatisfAI&algorithm=SHA1&digits=6&period=30");
  expect(document.body.innerHTML).not.toContain(key);
  fireEvent.click(screen.getByText(/Can’t scan/));
  expect(screen.getByText(key)).toBeTruthy();
  fireEvent.click(screen.getByText("Start over"));
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.queryByText(key)).toBeNull();
  expect((screen.getByLabelText("Current password") as HTMLInputElement).value).toBe("");
  expect(fetch).toHaveBeenCalledOnce();
});

it("lets an owner review terms before saving the correct company and version",async()=>{
  const saves:RequestInit[]=[];
  vi.stubGlobal("fetch",vi.fn(async(url:string,init:RequestInit)=>{
    if(url.endsWith("/unlock")) return Response.json({proof:"session",expiresAt:new Date(Date.now()+900000).toISOString()});
    if(url.endsWith("/directory")) return Response.json({role:"Owner",companies:[
      {id:1,name:"Operator",isActive:true,users:1,admins:1,createdAt:"2026-01-01"},
      {id:2,name:"Pilot",isActive:true,users:1,admins:1,createdAt:"2026-01-01"}],
      subscriptions:[{companyId:2,status:"pending",version:1,analytics:false,voice:false}]});
    if(url.endsWith("/companies/2/subscription")){
      if(init.method==="PUT"){saves.push(init);return new Response(null,{status:204});}
      return Response.json({companyId:2,version:1,status:"pending",usage:{period:202612,uploads:0,audioMs:0},history:[]});
    }
    throw Error("Unexpected request");
  }));
  const {container}=owner(true);
  fill("6-digit code","123456");
  fireEvent.click(screen.getByText("Unlock"));
  fireEvent.click(await screen.findByText("Subscriptions"));
  fireEvent.click(await screen.findByText("Manage"));
  await screen.findByLabelText("Plan name");
  fill("Plan name","Pilot plan");
  fill("Contract reference","C-2");
  fill("Billing email","billing@example.test");
  fireEvent.click(screen.getByLabelText("Voice Agents"));
  fireEvent.click(screen.getByLabelText("Automatic QA"));
  fill("Automatic QA · Monthly fee","0");
  fireEvent.click(screen.getByLabelText("Alerts"));
  fill("Alerts · Monthly fee","600.25");
  fireEvent.change(container.querySelector('input[name="uploads"]')!,{target:{value:"0"}});
  fireEvent.click(screen.getByText("Review changes"));
  expect(saves).toHaveLength(0);
  fireEvent.click(screen.getByText("Save subscription"));
  await waitFor(()=>expect(saves).toHaveLength(1));
  expect(saves[0].headers).toHaveProperty("X-Platform-Proof","session");
  expect(JSON.parse(String(saves[0].body))).toMatchObject({version:1,terms:{
    addOns:{autoQa:0,knowledgeChecks:null,alerts:600.25,workflows:null},
    plan:"Pilot plan",number:"C-2",analytics:true,voice:true,uploads:0,sessions:null,timeZone:"Asia/Yerevan"
  }});
  await screen.findByText("Subscription saved.");
});

it("keeps existing access until opted in and clears managed services without their parent",()=>{
  const props={required:false,currency:"AMD",t:(en:string)=>en};
  const form=(parent:boolean)=><form><AddOnEditor {...props} parent={parent}/></form>;
  const {container,rerender}=render(form(true));
  const data=()=>new FormData(container.querySelector("form")!);
  expect(data().has("managed")).toBe(false);
  fireEvent.click(screen.getByLabelText("Manage add-ons separately"));
  fireEvent.click(screen.getByLabelText("Workflows"));
  fill("Workflows · Monthly fee","100");
  expect(data().get("extra-workflows")).toBe("100");
  rerender(form(false));
  expect(data().has("managed")).toBe(true);
  expect(data().has("extra-workflows")).toBe(false);
  rerender(<AddOnSummary fees={{alerts:0,workflows:250}} t={props.t} currency="AMD"/>);
  expect(screen.getByText("Included")).toBeTruthy();
  expect(screen.getByText("250 AMD")).toBeTruthy();
});

it("applies add-ons to nested routes without granting a missing group permission",()=>{
  const access={autoQa:false,knowledgeChecks:true,alerts:false,workflows:false};
  for(const key of ["qaProfile.editor","qaReviews.corrections","exports.qa","alerts","workflows.test"]) {
    expect(permits(settings,key,"read")).toBe(true);
    expect(permits(settings,key,"read",access)).toBe(false);
  }
  expect(permits(settings,"knowledgeBase","write",access)).toBe(true);
  expect(permits({...settings,userRole:"User"},"knowledgeBase","read",access)).toBe(false);
  expect(permits(settings,"agentStudio","write",access)).toBe(true);
});

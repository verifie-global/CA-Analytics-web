// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PlatformPage } from "./PlatformPage";
import { enrollmentUri } from "./AuthenticatorSetup";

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
  fireEvent.click(screen.getByText("Manage"));
  await screen.findByLabelText("Plan name");
  fill("Plan name","Pilot plan");
  fill("Contract reference","C-2");
  fill("Billing email","billing@example.test");
  fireEvent.click(screen.getByLabelText("Voice Agents"));
  fireEvent.change(container.querySelector('input[name="uploads"]')!,{target:{value:"0"}});
  fireEvent.click(screen.getByText("Review changes"));
  expect(saves).toHaveLength(0);
  fireEvent.click(screen.getByText("Save subscription"));
  await waitFor(()=>expect(saves).toHaveLength(1));
  expect(saves[0].headers).toHaveProperty("X-Platform-Proof","session");
  expect(JSON.parse(String(saves[0].body))).toMatchObject({version:1,terms:{
    plan:"Pilot plan",number:"C-2",analytics:true,voice:true,uploads:0,sessions:null,timeZone:"Asia/Yerevan"
  }});
  await screen.findByText("Subscription saved.");
});

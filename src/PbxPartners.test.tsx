// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { InvitationPage, PlatformPage } from "./PlatformPage";

const settings = { companyId: "1", baseUrl: "https://example.test", accessToken: "test-login", apiToken: "", userId: 7, userRole: "Admin" };
const empty = "00000000-0000-0000-0000-000000000000";
const revision = "f0dc1603-bd83-4c8d-bc81-1ae5bf9b99ce";
const subscriptionRevision = "bbb04555-fc87-452a-a162-7f39619230cc";
const subscription = {enabled:true, trialDays:14, audioMinutes:100, revision:empty};
const writeText = vi.fn();
const nativeDialog = { showModal: HTMLDialogElement.prototype.showModal, close: HTMLDialogElement.prototype.close };
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  history.replaceState({}, "", "/admin/platform?view=partners");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Object.assign(HTMLDialogElement.prototype, nativeDialog);
  Reflect.deleteProperty(navigator, "clipboard");
  writeText.mockReset();
  history.replaceState({}, "", "/");
});

function setup(role="Owner", status=200) {
  let ucom=false, viva=true;
  const request = vi.fn(async (url:string, init:RequestInit) => {
    if (url.endsWith("/unlock")) return Response.json({proof:"test-proof",expiresAt:new Date(Date.now()+900000).toISOString()});
    expect(init.headers).toHaveProperty("X-Platform-Proof","test-proof");
    expect(init.headers).toHaveProperty("Authorization","Bearer test-login");
    if (url.endsWith("/directory")) return Response.json({role,actorId:7,operators:[],companies:[]});
    if (url.endsWith("/lock")) return new Response(null,{status:204});
    if (url.endsWith("/partners")) return Response.json({smtpConfigured:false,partners:[
      {partner:"ucom",configured:ucom,revision:ucom ? revision : empty,updatedAt:null,subscription},
      {partner:"viva",configured:viva,revision,updatedAt:"2026-01-02T09:01:00Z",subscription}
    ]});
    if (status!==200) return Response.json({code:status===409?"stale":status===400?"subscription_invalid":"locked"},{status});
    if (init.method==="PUT" && url.endsWith("/subscription")) {
      const {enabled,trialDays,audioMinutes}=JSON.parse(String(init.body));
      return Response.json({enabled,trialDays,audioMinutes,revision:subscriptionRevision});
    }
    if (init.method==="POST") {
      ucom ||= url.endsWith("/ucom/token");
      return Response.json({token:"test-only-once",revision});
    }
    if (init.method==="DELETE") {
      viva=false;
      return new Response(null,{status:204});
    }
    throw Error("Unexpected request");
  });
  vi.stubGlobal("fetch", request);
  render(<PlatformPage settings={settings} locale="en" access={{allowed:true,role,enrolled:true}} onUnauthorized={vi.fn()}/>);
  expect(screen.queryByText("PBX partners")).toBeNull();
  expect(request).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("6-digit code"), {target:{value:"123456"}});
  fireEvent.click(screen.getByText("Unlock"));
  return request;
}
const row = async (name:string) => within(await screen.findByRole("group",{name}));
const confirm = (action:string) => fireEvent.click(within(screen.getByRole("dialog")).getByRole("button",{name:action}));
it("blocks Operations even with a deep link", async () => {
  const request=setup("Operations");
  await screen.findByRole("searchbox");
  expect(screen.queryByText("PBX partners")).toBeNull();
  expect(request.mock.calls.some(([url])=>url.includes("/partners"))).toBe(false);
});
it("uses the owner proof, posts the original revision, reveals once and keeps no stored copy", async () => {
  const request=setup();
  const ucom=await row("Ucom");
  expect(screen.getByText(/Configure SMTP/)).toBeTruthy();
  expect(screen.getByText("POST https://example.test/api/partners/v1/activate")).toBeTruthy();
  fireEvent.click(ucom.getByText("Generate token"));
  confirm("Generate token");
  await screen.findByText("test-only-once");
  expect(request).toHaveBeenCalledWith(settings.baseUrl+"/api/platform/partners/ucom/token",
    expect.objectContaining({method:"POST",body:JSON.stringify({expectedRevision:empty}),cache:"no-store"}));
  fireEvent.click(screen.getByText("Copy token"));
  await screen.findByText("Copied");
  expect(writeText).toHaveBeenCalledWith("test-only-once");
  expect(JSON.stringify([localStorage,sessionStorage,history.state,location.href])).not.toContain("test-only-once");
  fireEvent.click(screen.getByRole("button",{name:"Close"}));
  expect(screen.queryByText("test-only-once")).toBeNull();
  await waitFor(()=>expect(screen.queryAllByText("Rotate token")).toHaveLength(2));
  expect((await row("Ucom")).getByText("Active")).toBeTruthy();
});
it("confirms before rotating and removes the one-time reveal on lock", async () => {
  const request=setup();
  const viva=await row("Viva");
  fireEvent.click(viva.getByText("Rotate token"));
  expect(screen.getByText(/current token will stop/)).toBeTruthy();
  confirm("Cancel");
  expect(request.mock.calls.some(([url])=>url.endsWith("/token"))).toBe(false);
  fireEvent.click(viva.getByText("Rotate token"));
  confirm("Rotate token");
  await screen.findByText("test-only-once");
  expect(request).toHaveBeenCalledWith(settings.baseUrl+"/api/platform/partners/viva/token",
    expect.objectContaining({method:"POST",body:JSON.stringify({expectedRevision:revision})}));
  fireEvent.click(screen.getByText("Lock"));
  await screen.findByText("Unlock");
  expect(screen.queryByText("test-only-once")).toBeNull();
});
it("confirms revocation and sends a revision-guarded DELETE without a body", async () => {
  const request=setup();
  const viva=await row("Viva");
  fireEvent.click(viva.getByText("Revoke token"));
  expect(request.mock.calls.some(([,init])=>init.method==="DELETE")).toBe(false);
  confirm("Revoke token");
  await waitFor(()=>expect(screen.queryAllByText("Generate token")).toHaveLength(2));
  expect(request).toHaveBeenCalledWith(settings.baseUrl+"/api/platform/partners/viva/token?expectedRevision="+revision,
    expect.objectContaining({method:"DELETE",body:undefined}));
  expect((await row("Viva")).queryByText("Revoke token")).toBeNull();
});
it("does not retry stale token changes or reveal a value", async () => {
  const request=setup("Owner",409);
  fireEvent.click((await row("Viva")).getByText("Rotate token"));
  confirm("Rotate token");
  await screen.findByText(/This record changed/);
  expect(screen.queryByText("Copy token")).toBeNull();
  expect(request.mock.calls.filter(([url])=>url.endsWith("/token"))).toHaveLength(1);
});
it("locks again when the API rejects the proof", async () => {
  setup("Owner",403);
  fireEvent.click((await row("Viva")).getByText("Rotate token"));
  confirm("Rotate token");
  await screen.findByText("Unlock");
  expect(screen.queryByText("Viva")).toBeNull();
});
async function trial(name:string){
  const scope=await row(name);
  const plan=scope.getByRole("combobox",{name:"Default subscription"}) as HTMLSelectElement;
  const days=()=>scope.getByRole("spinbutton",{name:"Trial days"}) as HTMLInputElement;
  const minutes=()=>scope.getByRole("spinbutton",{name:"Total trial minutes"}) as HTMLInputElement;
  const save=()=>scope.getByRole("button",{name:"Save defaults"}) as HTMLButtonElement;
  return {scope,plan,days,minutes,save};
}
it("loads independent trial limits, saves only the chosen provider and keeps the other draft",async()=>{
  const request=setup();
  const ucom=await trial("Ucom"),viva=await trial("Viva");
  expect(screen.getByText(/never convert to paid subscriptions/)).toBeTruthy();
  for (const carrier of [ucom,viva]){
    expect(carrier.plan.value).toBe("trial");
    expect(carrier.days().value).toBe("14");
    expect(carrier.minutes().value).toBe("100");
    expect(carrier.save().disabled).toBe(true);
  }
  fireEvent.change(ucom.days(),{target:{value:"21"}});
  fireEvent.change(ucom.minutes(),{target:{value:"250"}});
  fireEvent.change(viva.minutes(),{target:{value:"300"}});
  fireEvent.click(viva.save());
  await viva.scope.findByText("Saved");
  expect(request).toHaveBeenCalledWith(settings.baseUrl+"/api/platform/partners/viva/subscription",
    expect.objectContaining({method:"PUT",cache:"no-store",headers:expect.objectContaining({
      Authorization:"Bearer test-login","X-Platform-Proof":"test-proof","Content-Type":"application/json"
    })}));
  const changes=()=>request.mock.calls.filter(([,init])=>init.method==="PUT")
    .map(([url,init])=>[url,JSON.parse(String(init.body))]);
  expect(changes()).toEqual([[settings.baseUrl+"/api/platform/partners/viva/subscription",
    {enabled:true,trialDays:14,audioMinutes:300,expectedRevision:empty}]]);
  expect(ucom.days().value).toBe("21");
  expect(ucom.minutes().value).toBe("250");
  expect(ucom.save().disabled).toBe(false);
  expect(viva.save().disabled).toBe(true);
  expect(viva.minutes().value).toBe("300");
  fireEvent.click(ucom.save());
  await ucom.scope.findByText("Saved");
  expect(changes()[1]).toEqual([settings.baseUrl+"/api/platform/partners/ucom/subscription",
    {enabled:true,trialDays:21,audioMinutes:250,expectedRevision:empty}]);
  fireEvent.change(viva.plan,{target:{value:"none"}});
  fireEvent.click(viva.save());
  await viva.scope.findByText("Saved");
  expect(changes()[2]).toEqual([settings.baseUrl+"/api/platform/partners/viva/subscription",
    {enabled:false,trialDays:14,audioMinutes:300,expectedRevision:subscriptionRevision}]);
  expect(viva.scope.queryByRole("spinbutton")).toBeNull();
  expect(ucom.plan.value).toBe("trial");
  expect(request.mock.calls.some(([url])=>url.includes("/token"))).toBe(false);
  expect(screen.queryByText("Copy token")).toBeNull();
  const confirmDialog=vi.spyOn(window,"confirm").mockReturnValue(false);
  fireEvent.click(screen.getByText("Lock"));
  await screen.findByText("Unlock");
  expect(confirmDialog).not.toHaveBeenCalled();
});
it("validates whole numbers, permits boundaries, and discards a draft without sending it",async()=>{
  const request=setup();
  const {days,minutes,save,scope}=await trial("Ucom");
  for(const [field,bad] of [[days,["","0","0.5","366"]],[minutes,["","0","3.5","100001"]]] as const){
    for(const value of bad){
      fireEvent.change(field(),{target:{value}});
      expect(save().disabled).toBe(true);
      expect(scope.getByRole("alert")).toBeTruthy();
    }
    fireEvent.change(field(),{target:{value:"1"}});
    expect(save().disabled).toBe(false);
  }
  fireEvent.change(days(),{target:{value:"365"}});
  fireEvent.change(minutes(),{target:{value:"100000"}});
  expect(save().disabled).toBe(false);
  fireEvent.click(scope.getByText("Discard changes"));
  expect(days().value).toBe("14");
  expect(minutes().value).toBe("100");
  expect(request.mock.calls.some(([,init])=>init.method==="PUT")).toBe(false);
});
it.each([[409,/This record changed/],[400,/Check the trial duration/],[403,/^Unlock$/]] as const)(
  "rejects unauthorized, invalid or stale subscription changes with %i",async(status,message)=>{
    const request=setup("Owner",status);
    const {days,save}=await trial("Viva");
    fireEvent.change(days(),{target:{value:"45"}});
    fireEvent.click(save());
    await screen.findByText(message);
    expect(request.mock.calls.filter(([,init])=>init.method==="PUT")).toHaveLength(1);
    expect(screen.queryByText("Saved")).toBeNull();
    if(status===403)expect(screen.queryByText("Viva")).toBeNull();
    else expect(days().value).toBe("45");
  });
it.each(["", "  Demo Person  "])("accepts existing links and sends an optional trimmed name %s", async name => {
  const request=vi.fn(async (_url:string,_init:RequestInit)=>Response.json({companyId:4,email:"first@example.test"}));
  vi.stubGlobal("fetch",request);
  render(<InvitationPage token="invite" baseUrl={settings.baseUrl}/>);
  fireEvent.change(screen.getByLabelText("Full name (optional)"),{target:{value:name}});
  for(const input of screen.getAllByLabelText(/password/i)) fireEvent.change(input,{target:{value:"test-password-012"}});
  fireEvent.click(screen.getByText("Activate account"));
  await screen.findByText(/first@example.test/);
  expect(JSON.parse(String(request.mock.calls[0][1].body))).toEqual({token:"invite",password:"test-password-012",...(name?{fullName:name.trim()}:{})});
});

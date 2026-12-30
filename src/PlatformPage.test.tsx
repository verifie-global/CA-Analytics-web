// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PlatformPage, InvitationPage, usePlatformAccess } from "./PlatformPage";

const settings = { companyId: "1", baseUrl: "https://example.test", accessToken: "sample", apiToken: "", userId: 7, userRole: "Admin" };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("shows access only for the current verified login", async () => {
  const fetch = vi.fn(async () => Response.json({ allowed: true, role: "Owner", enrolled: true }));
  vi.stubGlobal("fetch", fetch);
  function Probe({ enabled }: { enabled: boolean }) {
    const access = usePlatformAccess(settings, enabled);
    return <span>{access?.allowed ? "visible" : "hidden"}</span>;
  }
  const app = render(<Probe enabled={false} />);
  expect(fetch).not.toHaveBeenCalled();
  app.rerender(<Probe enabled />);
  await screen.findByText("visible");
  app.rerender(<Probe enabled={false}/>);
  expect(screen.getByText("hidden")).toBeTruthy();
});

it("requires MFA before showing a directory, protects the operator and locks again", async () => {
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("unlock")) return Response.json({ proof: "session", expiresAt: new Date(Date.now()+900000).toISOString() });
    expect((init.headers as Record<string,string>)["X-Platform-Proof"]).toBe("session");
    if (url.endsWith("/lock")) return new Response(null, { status: 204 });
    return Response.json({ actorId: 7, companies: [
      { id:1, name:"Operator", isActive:true, users:3, admins:1, createdAt:"2026-01-01" },
      { id:2, name:"Pilot", isActive:true, users:2, admins:1, createdAt:"2026-01-02" }] });
  });
  vi.stubGlobal("fetch", fetch);
  render(<PlatformPage settings={settings} locale="en" access={{allowed:true,role:"Operations",enrolled:true}} onUnauthorized={vi.fn()}/>);
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("6-digit code"), {target:{value:"123456"}});
  fireEvent.click(screen.getByText("Unlock"));
  await screen.findByText("Pilot");
  expect(screen.queryByText("Platform access")).toBeNull();
  expect(within(screen.getByRole("row",{name:/Operator/})).queryByText("Suspend")).toBeNull();
  const trigger=screen.getByRole("button",{name:"Actions · Pilot"});
  expect(screen.queryByText("Suspend")).toBeNull();
  fireEvent.click(trigger);
  expect(screen.getByRole("button",{name:"Suspend"})).toBeTruthy();
  expect(screen.queryByRole("button",{name:"Users"})).toBeNull();
  fireEvent.keyDown(screen.getByText("Rename"),{key:"Escape"});
  expect(document.activeElement).toBe(trigger);
  expect(screen.queryByText("Suspend")).toBeNull();
  fireEvent.click(trigger);
  fireEvent.pointerDown(document.body);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  const status=screen.getByRole("combobox",{name:"Status"});
  expect(status.textContent).toContain("Active (2)");
  fireEvent.change(status,{target:{value:"suspended"}});
  expect(screen.queryByText("Pilot")).toBeNull();
  fireEvent.click(screen.getByText("Clear filters"));
  expect(screen.getByText("Pilot")).toBeTruthy();
  fireEvent.change(screen.getByRole("searchbox"), {target:{value:"Pilot"}});
  expect(screen.queryByText("Operator")).toBeNull();
  fireEvent.click(screen.getByText("Lock"));
  await waitFor(() => expect(screen.queryByText("Pilot")).toBeNull());
  expect(screen.getByText("Unlock")).toBeTruthy();
});

it("keeps owner actions scoped to the chosen company and asks before changing status", async ({onTestFinished}) => {
  // jsdom does not implement native modal dialogs.
  const dialog = HTMLDialogElement.prototype;
  const {showModal, close} = dialog;
  dialog.showModal = function () { this.open = true; };
  dialog.close = function () { this.open = false; };
  onTestFinished(() => {
    Object.assign(dialog, {showModal, close});
    history.replaceState({},"","/");
  });
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/unlock")) return Response.json({ proof: "session", expiresAt: new Date(Date.now()+900000).toISOString() });
    if (init.method !== "GET") throw Error("Unexpected write");
    if (url.endsWith("/directory")) return Response.json({ actorId: 7, role: "Owner", companies: [
      { id:2, name:"North", isActive:true, users:2, admins:1, createdAt:"2026-01-02" },
      { id:3, name:"South", isActive:false, users:1, admins:1, createdAt:"2026-01-03" }
    ] });
    if (url.endsWith("/companies/2/members")) return Response.json({users:[],invitations:[],groups:[]});
    throw Error("Unexpected request");
  });
  vi.stubGlobal("fetch",fetch);
  render(<PlatformPage settings={settings} locale="en" access={{allowed:true,role:"Owner",enrolled:true}} onUnauthorized={vi.fn()}/>);
  fireEvent.change(screen.getByLabelText("6-digit code"), {target:{value:"123456"}});
  fireEvent.click(screen.getByText("Unlock"));
  const north = await screen.findByRole("button",{name:"Actions · North"});
  const south = screen.getByRole("button",{name:"Actions · South"});
  fireEvent.click(south);
  expect(screen.getByRole("button",{name:"Restore"})).toBeTruthy();
  expect(screen.queryByRole("button",{name:"Suspend"})).toBeNull();
  fireEvent.pointerDown(north);
  fireEvent.click(north);
  expect(south.getAttribute("aria-expanded")).toBe("false");
  const menu = () => within(screen.getByRole("group",{name:"Actions · North"}));
  expect(menu().getAllByRole("button").map(button=>button.textContent)).toEqual(["Rename","Users","Suspend"]);
  fireEvent.click(menu().getByText("Rename"));
  expect(north.getAttribute("aria-expanded")).toBe("false");
  expect(within(screen.getByRole("dialog")).getByDisplayValue("North")).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Close"}));
  fireEvent.click(north);
  fireEvent.click(menu().getByText("Suspend"));
  expect(within(screen.getByRole("dialog")).getByText("North · #2")).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Close"}));
  expect(fetch).toHaveBeenCalledTimes(2);
  fireEvent.click(north);
  fireEvent.click(menu().getByText("Users"));
  await screen.findByText("Company users · 0");
  expect(location.search).toContain("company=2");
});

const preview = {
  companyName: "Pilot", agreementRequired: true, agreementVersion: "1.0", contractVersion: 7,
  trialDays: 14, audioMinutes: 100, plan: "Pilot plan", locale: "en", expiresAt: "2030-03-01T12:00:00Z"
};
const terms = (language: string) => ({
  version: "1.0", language, effectiveDate: "2026-12-30", title: "Terms " + language,
  acceptance: "I have authority to accept for my company " + language,
  sections: [{ heading: "Section " + language, paragraphs: ["Agreement in " + language] }]
});
const receipt = {
  companyId: 4, email: "first@example.test", agreementVersion: "1.0",
  agreementLanguage: "en", agreementAcceptedAt: "2027-02-03T12:25:34Z"
};
function credentials() {
  for (const input of screen.getAllByLabelText(/password/i)) fireEvent.change(input, {target:{value:"a-synthetic-password"}});
}

it("accepts a member invitation without a session or company agreement", async () => {
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    expect(init.body).toContain("invitation");
    expect(init.headers).not.toHaveProperty("Authorization");
    expect(init.credentials).toBe("omit");
    expect(url).not.toContain("invitation-token");
    if (url.endsWith("/invitations/preview")) return Response.json({...preview, agreementRequired:false, agreementVersion:null, contractVersion:null});
    expect(url).toContain("/accept-invitation");
    expect(init.body).not.toContain("agreement");
    return Response.json({companyId:4,email:"first@example.test"});
  });
  vi.stubGlobal("fetch", fetch);
  render(<InvitationPage token="invitation-token" baseUrl={settings.baseUrl}/>);
  const submit = await screen.findByText("Activate account");
  expect(screen.queryByRole("checkbox")).toBeNull();
  credentials();
  fireEvent.click(submit);
  await screen.findByText(/first@example.test/);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("requires affirmative company acceptance, updates all three languages and displays the server receipt", async () => {
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/invitations/preview")) {
      expect(init.method).toBe("POST");
      expect(JSON.parse(String(init.body))).toEqual({token:"invitation"});
      return Response.json(preview);
    }
    if (url.includes("/agreement/1.0/")) {
      expect(init.body).toBeUndefined();
      return Response.json(terms(url.split("/").at(-1)!));
    }
    expect(url.endsWith("/accept-invitation")).toBe(true);
    expect(JSON.parse(String(init.body))).toEqual({
      token:"invitation", fullName:"Company Admin", password:"a-synthetic-password", agreementAccepted:true,
      agreementVersion:"1.0", agreementLanguage:"en", companyName:"Pilot", contractVersion:7
    });
    return Response.json(receipt);
  });
  vi.stubGlobal("fetch", fetch);
  render(<InvitationPage token="invitation" baseUrl={settings.baseUrl}/>);
  await screen.findByText("Agreement in en");
  expect(screen.getByText(/Pilot plan/).textContent).toMatch(/14.*100/);
  const activate = () => screen.getByRole<HTMLButtonElement>("button", {name:"Start free trial"});
  const checkbox = () => screen.getByRole<HTMLInputElement>("checkbox");
  credentials();
  fireEvent.change(screen.getByLabelText("Full name"), {target:{value:"Company Admin"}});
  expect(activate().disabled).toBe(true);
  expect(checkbox().checked).toBe(false);
  fireEvent.submit(activate().form!);
  expect(fetch).toHaveBeenCalledTimes(2);
  for (const language of ["hy", "ru", "en"]) {
    fireEvent.click(checkbox());
    fireEvent.change(screen.getByRole("combobox"), {target:{value:language}});
    await screen.findByText("Agreement in " + language);
    expect(checkbox().checked).toBe(false);
  }
  fireEvent.click(checkbox());
  expect(activate().disabled).toBe(false);
  fireEvent.click(activate());
  const accepted = await screen.findByText(/Agreement accepted/);
  expect(accepted.textContent).toContain("1.0");
  expect(accepted.querySelector("time")?.dateTime).toBe(receipt.agreementAcceptedAt);
  expect(screen.getByText(/first@example.test/, {selector:".company-fields p"})).toBeTruthy();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.getByRole("button",{name:"Download copy"})).toBeTruthy();
});

it("refreshes a changed order and requires fresh consent", async () => {
  let revision = 1;
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith("/preview")) return Response.json({...preview, trialDays:null, contractVersion:revision, fullName:"Company Admin"});
    if (url.includes("/agreement/")) return Response.json(terms("en"));
    revision++;
    return Response.json({code:"agreement_changed"}, {status:409});
  });
  vi.stubGlobal("fetch", fetch);
  render(<InvitationPage token="invitation" baseUrl={settings.baseUrl}/>);
  fireEvent.click(await screen.findByRole("checkbox"));
  credentials();
  fireEvent.click(screen.getByRole("button", {name:"Activate company"}));
  await screen.findByText(/Order version 2/);
  expect(screen.getByRole("alert").textContent).toContain("changed");
  expect(screen.getByRole<HTMLInputElement>("checkbox").checked).toBe(false);
  expect(screen.getByRole<HTMLButtonElement>("button", {name:"Activate company"}).disabled).toBe(true);
});

it("blocks activation if the terms are missing or a different version is returned", async () => {
  const fetch = vi.fn(async (url: string) => url.endsWith("/preview")
    ? Response.json(preview) : Response.json({...terms("en"), version:"0.9"}));
  vi.stubGlobal("fetch", fetch);
  render(<InvitationPage token="invitation" baseUrl={settings.baseUrl}/>);
  expect((await screen.findByRole("alert")).textContent).toContain("could not be loaded");
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.getByRole<HTMLButtonElement>("button", {name:"Start free trial"}).disabled).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(2);
});

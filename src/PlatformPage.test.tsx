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

it("accepts an invitation without an existing user session",async () => {
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    expect(init.body).toContain("invitation");
    expect(init.headers).not.toHaveProperty("Authorization");
    return Response.json({companyId:4,email:"first@example.test"});
  });
  vi.stubGlobal("fetch", fetch);
  render(<InvitationPage token="invitation" baseUrl={settings.baseUrl}/>);
  for (const input of screen.getAllByLabelText(/password/i)) fireEvent.change(input,{target:{value:"a-synthetic-password"}});
  fireEvent.click(screen.getByText("Activate account"));
  await screen.findByText(/first@example.test/);
  expect(fetch).toHaveBeenCalledOnce();
});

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

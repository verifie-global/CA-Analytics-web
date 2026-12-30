// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CustomerAgreement } from "./CustomerAgreement";
import { PlatformPage } from "./PlatformPage";

const accepted = {
  id: 2, agreementVersion: "1.0", agreementLanguage: "hy" as const,
  agreementAcceptedAt: "2026-12-30T08:04:17Z", agreementAcceptedBy: 157
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  history.replaceState({}, "", "/");
});

it.each([
  ["en", "SaaS agreement", "Accepted", "No acceptance on file"],
  ["hy", "SaaS պայմանագիր", "Ընդունված է", "Ընդունումը գրանցված չէ"],
  ["ru", "Договор SaaS", "Принят", "Нет записи о принятии"]
] as const)("shows the recorded receipt and a distinct missing state in %s", (locale, title, label, missing) => {
  const app = render(<CustomerAgreement company={accepted} locale={locale}/>);
  const section = screen.getByRole("region", {name:title});
  for (const value of [label, "v1.0", "Հայերեն", "#157"]) {
    expect(within(section).getByText(value)).toBeTruthy();
  }
  expect(section.querySelector("time")?.dateTime).toBe(accepted.agreementAcceptedAt);
  app.rerender(<CustomerAgreement company={{id:3}} locale={locale}/>);
  expect(screen.getByText(missing)).toBeTruthy();
  expect(screen.queryByText("#157")).toBeNull();
  expect(app.container.querySelector("time")).toBeNull();
});

it("keeps invitations, incomplete evidence and the operator distinct from acceptance", () => {
  const app = render(<CustomerAgreement company={{id:2, invitation:"2100-01-01"}} locale="en"/>);
  screen.getByText("Awaiting acceptance");
  app.rerender(<CustomerAgreement company={{id:2, invitation:"2000-01-01"}} locale="en"/>);
  screen.getByText("Invitation expired");
  app.rerender(<CustomerAgreement company={{...accepted, agreementAcceptedAt:"invalid"}} locale="en"/>);
  screen.getByText("Incomplete record");
  expect(app.container.querySelector("time")).toBeNull();
  app.rerender(<CustomerAgreement company={{id:1}} locale="en" compact/>);
  expect(app.container.childElementCount).toBe(0);
});

it("shows status in both lists, rechecks an invitation on open and switches receipts with the company", async () => {
  const settings = { companyId:"1", baseUrl:"https://example.test", accessToken:"sample", apiToken:"", userId:7, userRole:"Admin" };
  let reads = 0;
  const writes:string[] = [];
  vi.stubGlobal("fetch", async (url:string, init:RequestInit) => {
    if (url.endsWith("/unlock")) return Response.json({proof:"session",expiresAt:new Date(Date.now()+900000).toISOString()});
    if (init.method !== "GET") writes.push(url);
    if (url.endsWith("/directory")) {
      reads++;
      const common = {isActive:true, createdAt:"2026-01-02", users:1, admins:1};
      return Response.json({role:"Owner", actorId:7, companies:[
        {name:"North", ...common, ...(reads===1 ? {id:2, invitation:"2100-01-01"} : accepted)},
        {id:3, name:"South", ...common}
      ]});
    }
    if (url.endsWith("/companies/2/subscription")) return Response.json({
      companyId:2, status:"legacy", version:4, history:[],
      usage:{period:202612, uploads:0, audioMs:0, sessions:0, concurrent:0, deployments:0}
    });
    if (url.endsWith("/members")) return Response.json({users:[],invitations:[],groups:[]});
    throw Error("Unexpected request");
  });
  render(<PlatformPage settings={settings} locale="en" access={{allowed:true,role:"Owner",enrolled:true}} onUnauthorized={vi.fn()}/>);
  fireEvent.change(screen.getByLabelText("6-digit code"), {target:{value:"123456"}});
  fireEvent.click(screen.getByText("Unlock"));
  const north = await screen.findByRole("row", {name:/North/});
  within(north).getByText("Agreement · Awaiting acceptance");
  within(screen.getByRole("row", {name:/South/})).getByText("Agreement · No acceptance on file");
  fireEvent.click(screen.getByRole("button", {name:"Subscriptions"}));
  const manage = await screen.findAllByRole("button", {name:"Manage"});
  screen.getByText("Agreement · Awaiting acceptance");
  fireEvent.click(manage[0]);
  await screen.findByText("#157");
  const receipt = () => within(screen.getByRole("region", {name:"SaaS agreement"}));
  receipt().getByText("v1.0");
  expect(reads).toBe(2);
  fireEvent.click(screen.getByRole("button", {name:"Company users"}));
  await screen.findByText("Company users · 0");
  receipt().getByText("#157");
  fireEvent.change(screen.getByLabelText("Switch company"), {target:{value:"3"}});
  receipt().getByText("No acceptance on file");
  expect(screen.queryByText("#157")).toBeNull();
  expect(writes).toEqual([]);
});

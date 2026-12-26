// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import {Payments,statement,type CollectionsView} from "./Payments";
import type {BillingView} from "./Billing";

const settings={companyId:"2",baseUrl:"https://example.test",accessToken:"test",apiToken:"",userId:10,userRole:"Admin"};
const state:CollectionsView={mode:"off",verify:false,recurring:false,attached:false,revision:0,
  wallet:0,suspended:false,automation:false,orders:[],moves:[],receipts:[]};
const view=(c:Partial<CollectionsView>)=>({companyId:2,collections:{...state,...c},today:"2026-12-01",
  closed:202611,current:202612,revision:1,eligible:true,invoices:[]} as BillingView);
afterEach(()=>{cleanup();vi.unstubAllGlobals()});

it("never collects raw card data and keeps payment controls off by default",()=>{
  const {container}=render(<Payments view={view({})} settings={settings} busy={false} t={s=>s}/>);
  expect(screen.getByText(/Card payments are disabled/)).toBeTruthy();
  const attach=screen.getByRole("button",{name:"Attach card"}) as HTMLButtonElement;
  expect(attach.disabled).toBe(true);
  fireEvent.click(attach);
  expect(screen.queryByText("Confirm")).toBeNull();
  expect(container.querySelector("input")).toBeNull();
});

it("explains invoice-based attachment when there is no eligible invoice",()=>{
  render(<Payments view={view({mode:"sandbox"})} settings={settings} busy={false} t={s=>s}/>);
  expect((screen.getByText("Attach card") as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText(/Attach a card when paying an AMD invoice/)).toBeTruthy();
});

it("confirms capped monthly consent independently from card linking",async()=>{
  const send=vi.fn(async()=>Response.json({refresh:true}));vi.stubGlobal("fetch",send);
  render(<Payments view={view({revision:4,mode:"sandbox",attached:true,lastFour:"1234",recurring:true})} settings={settings} busy={false} t={s=>s}/>);
  fireEvent.change(screen.getByLabelText("Monthly cap (AMD)"),{target:{value:"25000"}});
  fireEvent.click(screen.getByText("Enable monthly autopay"));
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Confirm"));
  await waitFor(()=>expect(send).toHaveBeenCalledTimes(1));
  expect(send).toHaveBeenCalledWith("https://example.test/api/companies/2/billing/cards",
    expect.objectContaining({body:JSON.stringify({action:"enable",amount:25000,consent:"monthly-v1",revision:4})}));
  await screen.findByRole("status");
});

it("offers separate attachment only when verification is available",async()=>{
  const send=vi.fn(async()=>Response.json({refresh:true}));vi.stubGlobal("fetch",send);
  render(<Payments view={view({verify:true,mode:"sandbox"})} settings={settings} busy={false} t={s=>s}/>);
  fireEvent.click(screen.getByText("Attach card"));
  expect(screen.getByText(/I authorize the bank/)).toBeTruthy();
  fireEvent.click(screen.getByText("Cancel"));
  expect(send).not.toHaveBeenCalled();
});

it("only owners see collection controls and automated issuance starts disabled",()=>{
  render(<Payments proof="owner" view={view({})} settings={settings} busy={false} t={s=>s}/>);
  expect((screen.getByLabelText("Issue verified monthly drafts") as HTMLInputElement).disabled).toBe(true);
  expect(screen.getByText("Bank statement matching")).toBeTruthy();
  expect(screen.queryByText("Remove card")).toBeNull();
});

it("validates the bank statement column order without rounding amounts",()=>{
  expect(statement("reference,invoice,currency,date,amount\nTX1,SAI-123,AMD,2026-12-16,900.05")[0].amount).toBe(900.05);
  expect(()=>statement("reference,invoice,currency,date,amount\nTX1,SAI-123,AMD,2026-12-16,0.005")).toThrow();
  expect(()=>statement("wrong,format\n1,2")).toThrow();
});

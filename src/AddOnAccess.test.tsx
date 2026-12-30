// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AddOnEditor, type AddOnAccess } from "./AddOns";
import { ContractEditor, type Contract } from "./Subscriptions";

afterEach(cleanup);
const all = {autoQa:true,knowledgeChecks:true,alerts:true,workflows:true,aiAlerts:true,churn:true};
const sample:Contract = {
  companyId:11, version:4, status:"active", currentAddOns:all, history:[],
  usage:{period:202612,audioMs:0,uploads:0,sessions:0,deployments:0,concurrent:0},
  terms:{
    plan:"Example",number:"A1",legalName:"Example",billingEmail:"billing@example.test",
    timeZone:"Asia/Yerevan",paymentDays:30,currency:"AMD",start:"2026-01-01",end:null,state:"active",
    analytics:true,voice:true,api:false,widget:false,historyDays:30,
    audioMinutes:null,uploads:null,sessions:null,concurrent:null,deployments:null,sessionSeconds:null
  }
};
const view = (record:Contract, save=vi.fn()) =>
  <ContractEditor record={record} company={{id:11,name:"Example",isActive:true}} t={en=>en}
    close={vi.fn()} onSave={save} busy={false} error=""/>;
const summary = () => screen.getByRole("region",{name:"Current access"});

it("shows saved access with management off and preserves the unmanaged save payload",()=>{
  const save=vi.fn();
  const {container}=render(view(sample,save));
  expect(screen.getByLabelText("Manage add-ons separately")).toHaveProperty("checked",false);
  expect(within(summary()).getAllByText("Available")).toHaveLength(6);
  expect(summary().querySelector("input,button,select")).toBeNull();
  const data=new FormData(container.querySelector("form")!);
  expect([...data.keys()].filter(k=>k==="managed"||k.startsWith("extra-"))).toEqual([]);
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Review changes"));
  fireEvent.click(screen.getByText("Save subscription"));
  expect(save).toHaveBeenCalledOnce();
  const payload=save.mock.calls[0][0];
  expect(payload.terms.addOns).toBeUndefined();
  expect(JSON.stringify(payload)).not.toContain("currentAddOns");
});

it("keeps current access apart from edits to products, add-ons and prices",()=>{
  const access={...all,autoQa:false,workflows:false,churn:false};
  render(view({...sample,currentAddOns:access,terms:{...sample.terms!,addOns:{alerts:0,knowledgeChecks:1}}}));
  const status=(name:string)=>within(summary()).getByText(name).nextElementSibling?.textContent;
  expect(status("Automatic QA")).toBe("Unavailable");
  expect(status("Alerts")).toBe("Available");
  expect(status("Predictive churn")).toBe("Unavailable");
  expect(status("AI alert evaluations")).toBe("Available");
  fireEvent.click(screen.getByLabelText("Automatic QA"));
  fireEvent.change(screen.getByLabelText("Automatic QA · Monthly fee"),{target:{value:"0"}});
  fireEvent.click(screen.getByLabelText("Call Analytics"));
  expect(status("Automatic QA")).toBe("Unavailable");
  expect(status("Alerts")).toBe("Available");
});

it("never infers a grant from a missing API response or a checked product",()=>{
  const {rerender}=render(view({...sample,currentAddOns:undefined}));
  expect(within(summary()).getAllByText("Unknown")).toHaveLength(6);
  const none:AddOnAccess={autoQa:false,alerts:false,aiAlerts:false,knowledgeChecks:false,churn:false,workflows:false};
  rerender(view({...sample,currentAddOns:none}));
  expect(within(summary()).getAllByText("Unavailable")).toHaveLength(6);
});

it("uses effective flags in tariff rows even if an included allowance is exhausted",()=>{
  const record:Contract={...sample,currentAddOns:{...all,autoQa:false,churn:false},
    bundle:{tariff:2,currency:"AMD",items:[{
      tariff:2,active:true,enabled:true,revision:1,used:10,
      offer:{code:"autoQa",name:"Automatic QA",description:"",mode:"allowance",revision:1,
        unit:"minute",limit:10,included:10,selected:false,fee:0,rate:0,vat:0,quantity:1}
    }]}};
  const {container}=render(view(record));
  const rows=()=>[...container.querySelectorAll(".aw-bundle .sub-access-badge")].map(b=>b.textContent);
  expect(rows()).toEqual(["Unavailable","Available","Available","Available","Unavailable","Available","Unavailable","Unavailable"]);
  fireEvent.click(screen.getByLabelText("Call Analytics"));
  expect(rows()[2]).toBe("Available");
  expect(screen.queryByLabelText("Manage add-ons separately")).toBeNull();
});

it.each([
  [0,"Current access","Available","Unavailable"],
  [1,"Ընթացիկ հասանելիություն","Հասանելի է","Անհասանելի է"],
  [2,"Текущий доступ","Доступно","Недоступно"]
] as const)("localizes current subscription access in language %s",(index,title,on,off)=>{
  render(<AddOnEditor access={{...all,churn:false}} required={false} parent currency="AMD"
    t={(en,hy,ru)=>[en,hy,ru][index]}/>);
  const region=within(screen.getByRole("region",{name:title}));
  expect(region.getAllByText(on)).toHaveLength(5);
  expect(region.getByText(off)).toBeTruthy();
});

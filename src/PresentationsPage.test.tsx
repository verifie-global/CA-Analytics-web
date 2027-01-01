// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import App, {getRouteFromPath} from "./App";
import { I18nProvider } from "./i18n";
import { tile } from "./dashboardModel";
import { dashboardSpec, starterSpec, validateSpec } from "./presentationModel";
import type { Detail, PresentationSpec, Template } from "./presentationModel";
import type { AppSettings } from "./types";
import PresentationsPage from "./PresentationsPage";

const session:AppSettings={baseUrl:"https://example.test",companyId:"42",userId:7,userRole:"User",
  apiToken:"",accessToken:"test",permissions:{calls:"read",reports:"write",qaReviews:"read","calls.details":"read",ask:"read"}};
const base="/api/companies/42/presentations";
const scope={from:"2026-09-01",to:"2026-09-30",agent:"Sam",department:"Returns"};
const source={name:"Shift review",scope,tiles:[tile("completed"),tile("qa"),tile("trend"),tile("sentiment")]};
const library={templates:[],runs:[],canManage:true,smtpReady:true,mailbox:"lead@example.test"};
const brief=starterSpec(session,"en","briefingDeck");
function snapshot(spec:PresentationSpec):Detail {
  return {
    run:{id:"r1",templateId:null,name:spec.name,createdUtc:"2026-10-01T00:00:00Z",status:"ready",period:"September",format:"pdf"},
    deck:{...spec,period:"September",comparison:"August",warning:"",
      slides:spec.slides.map(s=>({...s,narrative:s.ai?"Review queue coverage.":"",rows:[{label:"Completed",value:"174",previous:"162",bar:1}]}))}
  };
}
function entry(spec:PresentationSpec):Template {
  return {spec,id:"t1",version:"v1",nextUtc:null,updatedUtc:"2026-10-01T00:00:00Z",status:"manual"};
}
function mock(handler:(path:string,method:string,body:{spec:PresentationSpec;prompt:string;version:string})=>unknown) {
  const requests=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
    const url=new URL(String(input));
    const result=handler(url.pathname+url.search,init?.method||"GET",JSON.parse(String(init?.body||"{}")));
    return result instanceof Response?result:Response.json(result);
  });
  vi.stubGlobal("fetch",requests);
  return requests;
}
afterEach(()=>{
  cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();sessionStorage.clear();localStorage.clear();
  window.history.replaceState({},"","/");
});

it("maps the filtered UTC dashboard without granting access to hidden slides or broadening custom chart filters",()=>{
  const settings={...session,permissions:{calls:"read",reports:"read"} as const};
  const {spec,omitted}=dashboardSpec(settings,"ru",{...source,tiles:[...source.tiles,tile("topics"),tile("customChart")]});
  expect(spec).toMatchObject({...scope,period:"custom",language:"ru",schedule:{timeZone:"UTC",cadence:"manual"}});
  expect(spec.slides.map(s=>s.kind)).toEqual(["overview","trend","sentiment"]);
  expect(spec.slides[0].metrics).toEqual(["completed"]);
  expect(omitted).toEqual(["qa","topics","customChart"]);
  expect(validateSpec({...spec,to:"2026-12-31"},settings)).toBe("rangeError");
  expect(validateSpec({...spec,schedule:{...spec.schedule,cadence:"daily"}},settings)).toBe("relativeRequired");
  expect(getRouteFromPath("/reports/presentations")).toBe("presentations");
});

it("creates from dashboard, reorders slides, and stores an independent first-Monday schedule",async()=>{
  let saved:PresentationSpec|undefined;
  mock((path,method,body)=>{
    if(path===base+"/templates"&&method==="POST"){saved=body.spec;return entry(body.spec)}
    return library;
  });
  render(<PresentationsPage source={source} settings={session} onUnauthorized={vi.fn()}/>);
  await screen.findByDisplayValue("Shift review");
  expect((screen.getByLabelText("Repeat") as HTMLSelectElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Period"),{target:{value:"lastMonth"}});
  fireEvent.click(screen.getByLabelText("Move later"));
  fireEvent.change(screen.getByLabelText("Repeat"),{target:{value:"monthly"}});
  fireEvent.change(screen.getByLabelText("Day of month"),{target:{value:"0"}});
  fireEvent.change(screen.getByLabelText("Delivery"),{target:{value:"approval"}});
  fireEvent.change(screen.getByLabelText("Email format"),{target:{value:"pptx"}});
  fireEvent.click(screen.getByRole("button",{name:"Save template"}));
  await screen.findByText("Saved · Shift review");
  expect(saved).toMatchObject({period:"lastMonth",department:"Returns",agent:"Sam",from:"",to:"",
    schedule:{cadence:"monthly",day:0,delivery:"approval",format:"pptx"}});
  expect(saved?.slides.map(s=>s.kind)).toEqual(["trend","overview","sentiment"]);
  expect(saved?.slides[1].metrics).toEqual(["completed","qa"]);
});

it("allows review, AI regeneration and manual editing before generating a snapshot",async()=>{
  const plan={...brief,name:"AI draft",slides:[{...brief.slides[0],ai:true}]};
  let generated:PresentationSpec|undefined;
  const requests=mock((path,_,body)=>{
    if(path===base+"/plan")return plan;
    if(path===base+"/preview")return snapshot(body.spec).deck;
    if(path===base+"/generate"){generated=body.spec;return snapshot(body.spec)}
    return library;
  });
  render(<PresentationsPage settings={session} onUnauthorized={vi.fn()}/>);
  fireEvent.click(await screen.findByText("Blank presentation"));
  fireEvent.change(screen.getByLabelText("Describe your presentation"),{target:{value:"Write my briefing"}});
  fireEvent.click(screen.getByRole("button",{name:"Draft with AI"}));
  await screen.findByDisplayValue("AI draft");
  expect(requests).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button",{name:"Preview"}));
  fireEvent.click(await screen.findByRole("button",{name:"Regenerate preview"}));
  await waitFor(()=>expect((screen.getByRole("button",{name:"Edit as saved comment"}) as HTMLButtonElement).matches(":disabled")).toBe(false));
  fireEvent.click(screen.getByRole("button",{name:"Edit as saved comment"}));
  expect((screen.getByLabelText("Supervisor comment") as HTMLTextAreaElement).value).toBe("Review queue coverage.");
  fireEvent.change(screen.getByLabelText("Supervisor comment"),{target:{value:"Discuss with QA."}});
  fireEvent.click(screen.getByRole("button",{name:"Generate now"}));
  await screen.findByRole("button",{name:"Download PowerPoint"});
  expect(generated?.slides[0]).toMatchObject({ai:false,comment:"Discuss with QA."});
  expect(requests).toHaveBeenCalledTimes(5);
});

it("loads an emailed snapshot without generating again and sends only after approval",async()=>{
  window.history.replaceState({},"","/reports/presentations?run=r1");
  const detail=snapshot(brief);
  detail.run.status="awaitingApproval";
  let sends=0;
  mock(path=>{
    if(path===base+"/runs/r1")return detail;
    if(path===base+"/runs/r1/approve"){sends++;detail.run.status="sent";return new Response(null,{status:204})}
    return library;
  });
  render(<PresentationsPage settings={session} onUnauthorized={vi.fn()}/>);
  const button=await screen.findByRole("button",{name:"Approve and send"});
  const confirm=vi.spyOn(window,"confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  fireEvent.click(button);
  expect(sends).toBe(0);
  fireEvent.click(button);
  await screen.findByText(/· Sent/);
  expect(sends).toBe(1);
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining(library.mailbox));
});

it("preserves edits on a version conflict and only shows generation to readers",async()=>{
  let version="";
  mock((path,method,body)=>{
    if(path===base+"/templates/t1"&&method==="PUT"){version=body.version;return Response.json({}, {status:409})}
    return {...library,templates:[entry(brief)]};
  });
  const tree=render(<PresentationsPage settings={session} onUnauthorized={vi.fn()}/>);
  fireEvent.click(await screen.findByRole("button",{name:"Edit"}));
  fireEvent.change(screen.getByLabelText("Presentation name"),{target:{value:"Updated"}});
  fireEvent.click(screen.getByRole("button",{name:"Save changes"}));
  await screen.findByRole("alert");
  expect(version).toBe("v1");
  expect(screen.getByDisplayValue("Updated")).toBeTruthy();
  tree.unmount();
  mock(()=>({...library,canManage:false}));
  render(<PresentationsPage source={source} settings={{...session,permissions:{reports:"read",calls:"read"}}} onUnauthorized={vi.fn()}/>);
  await screen.findByRole("button",{name:"Generate now"});
  expect(screen.queryByRole("button",{name:"Save template"})).toBeNull();
  expect(screen.queryByLabelText("Delivery")).toBeNull();
  expect(screen.queryByLabelText("Average QA")).toBeNull();
  expect(screen.queryByText("Draft with AI")).toBeNull();
});

it("connects the dashboard to Reports and preserves the selected department",async()=>{
  window.history.replaceState({},"","/dashboard");
  localStorage.setItem("ca-analytics-settings",JSON.stringify(session));
  mock(path=>{
    if(path==="/api/auth/me")return {...session,companyId:42};
    if(path===base)return library;
    if(path.endsWith("/layouts"))return {version:1,selected:"My team",boards:[{name:"My team",tiles:[tile("calls")]}]};
    if(path.startsWith("/api/companies/42/dashboard?"))return {days:[],quality:[],unresolved:[],agents:[],departments:[{name:"Returns",count:56}],languages:[]};
    return {items:[],total:0};
  });
  render(<I18nProvider><App/></I18nProvider>);
  await screen.findByDisplayValue("My team");
  await screen.findByRole("option",{name:"Returns"});
  fireEvent.change(screen.getByRole("combobox",{name:"Departments"}),{target:{value:"Returns"}});
  const open=screen.getByRole("button",{name:"Create presentation"});
  await waitFor(()=>expect((open as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(open);
  await screen.findByDisplayValue("Returns");
  expect(window.location.pathname).toBe("/reports/presentations");
});

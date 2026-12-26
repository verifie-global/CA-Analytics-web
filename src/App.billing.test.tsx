// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import App from "./App";
import {I18nProvider} from "./i18n";

function open(companyId:number,role:string,path:string,partner=false) {
  window.history.replaceState({},"",path);
  vi.spyOn(HTMLMediaElement.prototype,"pause").mockImplementation(()=>undefined);
  vi.spyOn(HTMLMediaElement.prototype,"load").mockImplementation(()=>undefined);
  localStorage.setItem("ca-analytics-settings",JSON.stringify({
    baseUrl:"https://example.test",companyId:"9",userRole:"Admin",userId:7,
    preferredLocale:"en",accessToken:"test",apiToken:partner?"integration":""
  }));
  const requests:string[]=[];
  vi.stubGlobal("fetch",vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
    const url=String(input);
    if(url.endsWith("/auth/me"))return Response.json({id:7,role,companyId,preferredLocale:"en",permissions:{calls:"read"}});
    if(url.endsWith("/localization/options"))return Response.json({defaultLocale:"en",supportedLocales:[]});
    if(url.endsWith("/users")||url.includes("/calls?"))return Response.json({items:[]});
    if(url.includes("/billing")||url.endsWith("/usage"))requests.push((init?.method||"GET")+" "+url);
    if(url.endsWith("/billing"))return Response.json({companyId,invoices:[],collections:{
      mode:"off",attached:false,wallet:0,orders:[],moves:[],receipts:[],automation:false
    }});
    if(url.endsWith("/usage"))return Response.json({companyId,rows:[],period:202612,next:202701,
      timeZone:"Asia/Yerevan",tariff:null,plan:null});
    return Response.json({});
  }));
  render(<I18nProvider><App/></I18nProvider>);
  return requests;
}
afterEach(()=>{
  cleanup();localStorage.clear();sessionStorage.clear();
  window.history.replaceState({},"","/");
  vi.restoreAllMocks();vi.unstubAllGlobals();
});

it("opens billing from the sidebar using the authenticated company, even without a plan",async()=>{
  const requests=open(5,"Admin","/account");
  const billing=await screen.findByRole("button",{name:"Billing"},{timeout:7000});
  expect(billing.nextElementSibling).toBe(screen.getByRole("button",{name:"User Management"}));
  fireEvent.click(billing);
  expect(screen.getByRole("heading",{name:"Billing",level:1})).toBeTruthy();
  expect(window.location.pathname).toBe("/billing");
  expect(await screen.findByText(/No tariff assigned/)).toBeTruthy();
  expect((await screen.findByText("Attach card") as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText("No invoices to show.")).toBeTruthy();
  expect(requests.sort()).toEqual(["GET https://example.test/api/companies/5/billing","GET https://example.test/api/companies/5/usage"]);
});

it.each([[5,"User",false],[1,"Admin",false],[5,"Admin",true]] as const)(
  "protects direct billing navigation for company %s, role %s, API token %s",async(id,role,partner)=>{
    const requests=open(id,role,"/billing",partner);
    await screen.findByText("Permission denied",{},{timeout:7000});
    expect(screen.queryByText("Billing")).toBeNull();
    expect(requests).toEqual([]);
  });

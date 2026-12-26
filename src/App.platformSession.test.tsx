// @vitest-environment jsdom
import {act,cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import App from "./App";
import {I18nProvider} from "./i18n";
import {PlatformPage} from "./PlatformPage";

const settings = {companyId:"1",baseUrl:"https://example.test",accessToken:"login-fixture",apiToken:"",
  userId:7,userRole:"Admin",preferredLocale:"en" as const};
const access = {role:"Owner",allowed:true,enrolled:true,canResume:true};
const until = "ca-platform-until";
const now = Date.UTC(2026,11,26,12);
const expiry = new Date(now+900000).toISOString();
const unlock = () => {
  fireEvent.change(screen.getByLabelText("6-digit code"),{target:{value:"123456"}});
  fireEvent.click(screen.getByRole("button",{name:"Unlock"}));
};

function fixture() {
  vi.spyOn(HTMLMediaElement.prototype,"pause").mockImplementation(()=>undefined);
  vi.spyOn(HTMLMediaElement.prototype,"load").mockImplementation(()=>undefined);
  const calls:string[]=[];
  let active = false;
  vi.stubGlobal("fetch",vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
    const url=String(input);
    if(url.endsWith("/auth/me"))return Response.json({id:7,role:"Admin",companyId:1,preferredLocale:"en",permissions:{calls:"read"}});
    if(url.endsWith("/localization/options"))return Response.json({defaultLocale:"en",supportedLocales:[]});
    if(url.endsWith("/platform/access"))return Response.json(access);
    if(url.endsWith("/platform/session")){
      const method=init?.method||"GET";
      calls.push(method);
      expect(init?.credentials).toBe("include");
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer login-fixture");
      if(method==="POST"){
        expect(JSON.parse(String(init?.body)).code).toBe("123456");
        active=true;
      }
      if(method==="DELETE")active=false;
      return active ? Response.json({proof:"opaque-fixture",expiresAt:expiry}) : new Response(null,{status:204});
    }
    if(url.endsWith("/platform/directory")){
      expect(new Headers(init?.headers).get("X-Platform-Proof")).toBe("opaque-fixture");
      return Response.json({role:"Owner",actorId:7,companies:[
        {id:2,name:"Sample company",isActive:true,users:3,admins:1,createdAt:"2026-01-01"}]});
    }
    if(url.endsWith("/users")||url.includes("/calls?"))return Response.json({items:[]});
    return Response.json({});
  }));
  return calls;
}
afterEach(()=>{
  cleanup();vi.useRealTimers();sessionStorage.clear();localStorage.clear();
  history.replaceState({},"","/");vi.restoreAllMocks();vi.unstubAllGlobals();
});

it("keeps the original deadline through the sidebar and a fresh app mount, and logs out from another menu",async()=>{
  vi.useFakeTimers({toFake:["Date"]});
  vi.setSystemTime(now);
  const calls=fixture();
  history.replaceState({},"","/admin/platform");
  localStorage.setItem("ca-analytics-settings",JSON.stringify(settings));
  const mount=()=>render(<I18nProvider><App/></I18nProvider>);
  const first=mount();
  await screen.findByLabelText("6-digit code",{},{timeout:6000});
  unlock();
  await screen.findByText("Sample company");
  expect(screen.queryByRole("timer")).toBeNull();
  expect(sessionStorage.getItem(until)).toBe(expiry);
  const saved=JSON.stringify([sessionStorage,localStorage,history.state,location.href]);
  expect(saved).not.toContain("opaque-fixture");
  expect(saved).not.toContain("123456");
  fireEvent.click(screen.getByRole("button",{name:"Open account settings"}));
  expect(screen.queryByText("Sample company")).toBeNull();
  vi.setSystemTime(now+180000);
  fireEvent.click(screen.getByRole("button",{name:"Administration"}));
  await screen.findByText("Sample company");
  expect(sessionStorage.getItem(until)).toBe(expiry);
  first.unmount();
  vi.setSystemTime(now+540000);
  mount();
  await screen.findByText("Sample company",{},{timeout:6000});
  expect(sessionStorage.getItem(until)).toBe(expiry);
  expect(screen.queryByRole("timer")).toBeNull();
  expect(screen.queryByLabelText("6-digit code")).toBeNull();
  expect(calls).toEqual(["POST","GET","GET"]);
  fireEvent.click(screen.getByRole("button",{name:"Open account settings"}));
  fireEvent.click(screen.getByRole("button",{name:"Log out"}));
  expect(calls.at(-1)).toBe("DELETE");
  expect(sessionStorage.getItem(until)).toBeNull();
},20000);

const mountPage=()=>render(<PlatformPage settings={settings} access={access} locale="en" onUnauthorized={vi.fn()}/>);
it("resumes without a countdown and locks at the original 15-minute deadline",async()=>{
  vi.useFakeTimers();
  vi.setSystemTime(now);
  const calls=fixture();
  const first=mountPage();
  await act(async()=>{unlock();});
  await act(async()=>vi.advanceTimersByTimeAsync(600000));
  first.unmount();
  await act(async()=>{mountPage();});
  expect(screen.getByText("Sample company")).toBeTruthy();
  expect(screen.queryByRole("timer")).toBeNull();
  await act(async()=>vi.advanceTimersByTimeAsync(299000));
  expect(screen.getByText("Sample company")).toBeTruthy();
  expect(screen.queryByLabelText("6-digit code")).toBeNull();
  await act(async()=>vi.advanceTimersByTimeAsync(1000));
  expect(screen.queryByText("Sample company")).toBeNull();
  expect(screen.getByLabelText("6-digit code")).toBeTruthy();
  expect(sessionStorage.getItem(until)).toBeNull();
  expect(calls).toEqual(["POST","GET"]);
});
it("does not trust a browser deadline without a valid server session",async()=>{
  vi.useFakeTimers({toFake:["Date"]});
  vi.setSystemTime(now);
  const calls=fixture();
  sessionStorage.setItem(until,expiry);
  mountPage();
  await screen.findByLabelText("6-digit code");
  expect(screen.queryByText("Sample company")).toBeNull();
  expect(sessionStorage.getItem(until)).toBeNull();
  expect(calls).toEqual(["GET"]);
});
it("clears the tab immediately on Lock and does not attempt to resume it",async()=>{
  vi.useFakeTimers({toFake:["Date"]});
  vi.setSystemTime(now);
  const calls=fixture();
  const first=mountPage();
  unlock();
  await screen.findByText("Sample company");
  fireEvent.click(screen.getByRole("button",{name:"Lock"}));
  first.unmount();
  mountPage();
  expect(screen.getByLabelText("6-digit code")).toBeTruthy();
  expect(sessionStorage.getItem(until)).toBeNull();
  expect(calls).toEqual(["POST","DELETE"]);
});

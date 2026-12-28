// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import {I18nProvider} from "./i18n";
import {Invitations} from "./Invitations";
import {InvitationActivation} from "./InvitationActivation";

afterEach(()=>{cleanup();vi.unstubAllGlobals()});

const inboxSettings={companyId:"2",baseUrl:"https://example.test",apiToken:"",accessToken:"synthetic"};
const pending={
  id:"first",email:"first@example.org",fullName:"First Person",state:"pending",revision:"v1",
  groupId:null,groupName:"",created:"2026-01-01T00:00:00Z",expires:"2099-01-01T00:00:00Z",
  inviter:"Admin",history:"sent",requested:false
};
const groups=[{id:"team",name:"Team lead"},{id:"qa",name:"QA reviewer"}];

it("saves and clears a pending invitation's group without resending or changing another row",async()=>{
  const other={...pending,id:"second",fullName:"Second Person",email:"second@example.org"};
  const calls=vi.fn(async(_input:RequestInfo|URL,init?:RequestInit)=>{
    if(init?.method!=="PUT")return Response.json({groups,rows:[pending,other]});
    const {groupId}=JSON.parse(String(init.body));
    return Response.json({...pending,revision:groupId?"v2":"v3",groupId,groupName:groupId?"QA reviewer":""});
  });
  vi.stubGlobal("fetch",calls);
  render(<I18nProvider><Invitations settings={inboxSettings} composing={false} close={vi.fn()}/></I18nProvider>);
  const first=within(await screen.findByRole("row",{name:/First Person/}));
  const second=within(screen.getByRole("row",{name:/Second Person/}));
  fireEvent.click(first.getByRole("button",{name:/Set group/}));
  expect((first.getByText("Save") as HTMLButtonElement).disabled).toBe(true);
  expect(first.getByText(/No email will be sent/)).toBeTruthy();
  fireEvent.change(first.getByRole("combobox"),{target:{value:"qa"}});
  fireEvent.click(first.getByText("Save"));
  await first.findByRole("button",{name:/Change group/});
  expect(first.getByText("QA reviewer")).toBeTruthy();
  expect(second.getByText("Account only")).toBeTruthy();
  fireEvent.click(first.getByText("Change group"));
  expect((first.getByRole("combobox") as HTMLSelectElement).value).toBe("qa");
  fireEvent.change(first.getByRole("combobox"),{target:{value:"account-only"}});
  fireEvent.click(first.getByText("Save"));
  await first.findByText("Account only");
  expect(calls).toHaveBeenCalledTimes(3);
  expect(calls.mock.calls.slice(1).map(([url,init])=>[new URL(String(url)).pathname,init?.method,JSON.parse(String(init?.body))])).toEqual([
    ["/api/companies/2/invitations/first/group","PUT",{revision:"v1",groupId:"qa"}],
    ["/api/companies/2/invitations/first/group","PUT",{revision:"v2",groupId:null}]
  ]);
});

it("edits only live invitations, allows cancellation, and refreshes a stale assignment",async()=>{
  const closed=["accepted","failed","revoked","expired"].map(state=>({...pending,id:state,state}));
  closed.push({...pending,id:"past",expires:"2020-01-01T00:00:00Z"});
  let changed=false;
  const calls=vi.fn(async(_input:RequestInfo|URL,init?:RequestInit)=>{
    if(init?.method==="PUT"){changed=true;return Response.json({code:"stale"},{status:409})}
    const row=changed?{...pending,revision:"v2",groupId:"team",groupName:"Team lead"}:pending;
    return Response.json({groups,rows:[row,...closed]});
  });
  vi.stubGlobal("fetch",calls);
  render(<I18nProvider><Invitations settings={inboxSettings} composing={false} close={vi.fn()}/></I18nProvider>);
  fireEvent.click(await screen.findByRole("button",{name:/Set group/}));
  fireEvent.change(screen.getByRole("combobox"),{target:{value:"qa"}});
  fireEvent.click(screen.getByText("Cancel"));
  expect(calls).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Set group"));
  fireEvent.change(screen.getByRole("combobox"),{target:{value:"qa"}});
  fireEvent.click(screen.getByText("Save"));
  await screen.findByText(/invitation or group changed/);
  await screen.findByText("Change group");
  expect(screen.getByText("Team lead")).toBeTruthy();
  expect(screen.queryByText("QA reviewer")).toBeNull();
  expect(calls).toHaveBeenCalledTimes(3);
});

it("lets an admin replace an unavailable group without silently picking a new one",async()=>{
  const row={...pending,groupId:"removed",groupName:"Old group"};
  const calls=vi.fn(async(_input:RequestInfo|URL,init?:RequestInit)=>init?.method==="PUT"
    ?Response.json({...row,revision:"v2",groupId:"team",groupName:"Team lead"})
    :Response.json({groups,rows:[row]}));
  vi.stubGlobal("fetch",calls);
  render(<I18nProvider><Invitations settings={inboxSettings} composing={false} close={vi.fn()}/></I18nProvider>);
  fireEvent.click(await screen.findByText("Change group"));
  expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("removed");
  expect((screen.getByText("Save") as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByRole("combobox"),{target:{value:"team"}});
  fireEvent.click(screen.getByText("Save"));
  await screen.findByText("Change group");
  expect(screen.getByText("Team lead")).toBeTruthy();
  expect(JSON.parse(String(calls.mock.calls[1][1]?.body))).toEqual({revision:"v1",groupId:"team"});
});

it("previews without sending and submits the group and MFA once",async()=>{
  const calls=vi.fn(async(input:RequestInfo|URL,_init?:RequestInit)=>{
    if(String(input).endsWith("/preview"))return Response.json({subject:"Your invitation",html:"<b>Test</b>"});
    if(String(input).endsWith("/send"))return Response.json({id:"sample"});
    return Response.json({company:"Example",groups:[{id:"abc",name:"Support"}],rows:[]});
  });
  vi.stubGlobal("fetch",calls);
  const settings={companyId:"2",baseUrl:"https://example.test",apiToken:"",accessToken:"synthetic"};
  const close=vi.fn();
  render(<I18nProvider><Invitations settings={settings} composing close={close}/></I18nProvider>);
  await screen.findByText("Support");
  fireEvent.change(screen.getByLabelText("Full name"),{target:{value:"Anna Test"}});
  fireEvent.change(screen.getByLabelText("Email"),{target:{value:"anna@example.org"}});
  const send = screen.getByRole("button",{name:"Send invitation"}) as HTMLButtonElement;
  expect(send.disabled).toBe(true);
  fireEvent.submit(send.form!);
  expect(calls.mock.calls.some(([url])=>String(url).includes("/issue/"))).toBe(false);
  const accountOnly = screen.getByRole("option",{name:"No group · Account only"}) as HTMLOptionElement;
  fireEvent.change(screen.getByLabelText(/Access group/),{target:{value:accountOnly.value}});
  expect(screen.getByText(/User Management → Access groups/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/Access group/),{target:{value:"abc"}});
  expect(screen.queryByText(/User Management → Access groups/)).toBeNull();
  fireEvent.click(screen.getByLabelText("Require MFA"));
  fireEvent.click(screen.getByText("Preview email"));
  await screen.findByText("Your invitation");
  const sent=()=>calls.mock.calls.filter(([url])=>String(url).endsWith("/send"));
  expect(sent()).toHaveLength(0);
  fireEvent.click(screen.getByText("Send invitation"));
  await waitFor(()=>expect(close).toHaveBeenCalledWith(true));
  expect(sent()).toHaveLength(1);
  expect(JSON.parse(String(sent()[0][1]?.body))).toMatchObject({groupId:"abc",hours:72,requireMfa:true});
});

it("requires an explicit account-only choice for a batch when there are no groups",async()=>{
  const people = [{email:"anna@example.org",fullName:"Anna Test"},{email:"bob@example.org",fullName:"Bob Test"}];
  const calls=vi.fn(async(input:RequestInfo|URL,_init?:RequestInit)=>{
    if(String(input).endsWith("/import"))return Response.json(people);
    if(String(input).endsWith("/preview"))return Response.json({subject:"Your invitation",html:"<b>Test</b>"});
    if(String(input).endsWith("/send"))return Response.json({id:"sample"});
    return Response.json({company:"Example",groups:[],rows:[]});
  });
  vi.stubGlobal("fetch",calls);
  const settings={companyId:"2",baseUrl:"https://example.test",apiToken:"",accessToken:"synthetic"};
  const close=vi.fn();
  render(<I18nProvider><Invitations settings={settings} composing close={close}/></I18nProvider>);
  const help=await screen.findByText(/No access groups yet/);
  expect(help.textContent).toContain("User Management → Access groups");
  fireEvent.click(screen.getByText("Excel / CSV"));
  fireEvent.change(screen.getByLabelText(/512 KB/),{target:{files:[new File([""],"people.csv")]}});
  const send=await screen.findByRole("button",{name:"Send invitation · 2"}) as HTMLButtonElement;
  expect(send.disabled).toBe(true);
  const accountOnly = screen.getByRole("option",{name:"No group · Account only"}) as HTMLOptionElement;
  fireEvent.change(screen.getByLabelText(/Access group/),{target:{value:accountOnly.value}});
  fireEvent.click(screen.getByText("Preview email"));
  await screen.findByText("Your invitation");
  fireEvent.click(send);
  await waitFor(()=>expect(close).toHaveBeenCalledWith(true));
  const issued=calls.mock.calls.filter(([url])=>String(url).includes("/issue/"));
  expect(issued.map(([url,init])=>{
    const {email,groupId}=JSON.parse(String(init?.body));
    return [String(url).split("/").pop(),email,groupId];
  })).toEqual([["preview",people[0].email,null],["send",people[0].email,null],["send",people[1].email,null]]);
});

it("dismisses invitations with Close, Cancel or Escape without sending",async()=>{
  const fetchMock=vi.fn(async()=>Response.json({company:"Example",groups:[],rows:[]}));
  vi.stubGlobal("fetch",fetchMock);
  const close=vi.fn();
  const settings={companyId:"2",baseUrl:"https://example.test",apiToken:"",accessToken:"synthetic"};
  render(<I18nProvider><Invitations settings={settings} composing close={close}/></I18nProvider>);
  await screen.findByText("Invite to Example");
  fireEvent.click(screen.getByRole("button",{name:"Close"}));
  fireEvent.click(screen.getByRole("button",{name:"Cancel"}));
  fireEvent.keyDown(document,{key:"Escape"});
  expect(close.mock.calls).toEqual([[false],[false],[false]]);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("offers renewal only for an expired link",async()=>{
  vi.stubGlobal("fetch",vi.fn(async(url:string)=>url.endsWith("/open")?Response.json({code:"renew"},{status:400}):Response.json({requested:true})));
  render(<InvitationActivation token={"x".repeat(43)}/>);
  fireEvent.click(await screen.findByText(/Request a new invitation/));
  await screen.findByText(/Request recorded/);
});

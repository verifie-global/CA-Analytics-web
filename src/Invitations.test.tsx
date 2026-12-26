// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import {I18nProvider} from "./i18n";
import {Invitations} from "./Invitations";
import {InvitationActivation} from "./InvitationActivation";

afterEach(()=>{cleanup();vi.unstubAllGlobals()});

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
  fireEvent.change(screen.getByLabelText(/Access group/),{target:{value:"abc"}});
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

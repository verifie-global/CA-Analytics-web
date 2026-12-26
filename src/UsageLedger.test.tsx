// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import {PriceFields,readPrices} from "./Commercial";
import {PlatformPage} from "./PlatformPage";
import {UsageLedger,type Ledger} from "./UsageLedger";

const settings={companyId:"1",baseUrl:"https://example.test",accessToken:"test",apiToken:"",userId:10,userRole:"Admin"};
const companies=[{id:1,name:"Operator"},{id:2,name:"Sample"}];
const line={source:"audio/3",channel:"analytics",at:"2026-12-10T10:00:00Z",status:"review",version:1,revision:0,
  events:1,actualMs:133000,billableMs:0,units:0,profit:-2,margin:null,editable:true,revenue:0,cost:2};
const data:Ledger={period:202612,agents:[],lines:[line],currency:"AMD",version:1,events:1,review:1,locked:false,
  draft:false,more:false,revenue:0,cost:2,prices:{analyticsRate:10,analyticsIncluded:0,voiceUnit:"minute",
    voiceRate:5,voiceIncluded:2,discount:0,activeMonthFee:0,linkedAnalytics:"included"}};
const edit=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
afterEach(()=>{cleanup();vi.unstubAllGlobals()});

it("keeps prefixed overrides and clears inactive duration rules for successful actions",()=>{
  const {container}=render(<form><PriceFields last={data.prices} prefix="2-" t={s=>s}/></form>);
  const values=()=>readPrices(new FormData(container.querySelector("form")!),"2-");
  fireEvent.change(screen.getAllByLabelText("Billing increment (s)")[0],{target:{value:"6"}});
  fireEvent.change(screen.getAllByLabelText("Minimum (s)")[1],{target:{value:"60"}});
  edit("Analytics on Voice Agent calls","discount");
  edit("Linked discount (%)","25");
  expect(values()).toMatchObject({audioStep:6,voiceMinimum:60,linkedAnalytics:"discount",linkedDiscount:25});
  edit("Voice unit","outcome");
  edit("Analytics on Voice Agent calls","included");
  expect(values()).toMatchObject({voiceUnit:"outcome",voiceMinimum:0,voiceStep:0,linkedDiscount:0});
});

it("requires owner review, scopes the request, and keeps original measurements",async()=>{
  const writes:RequestInit[]=[];
  vi.stubGlobal("fetch",vi.fn(async(url:string,init:RequestInit)=>{
    if(url.endsWith("/unlock"))return Response.json({proof:"owner",expiresAt:new Date(Date.now()+900000).toISOString()});
    if(url.endsWith("/directory"))return Response.json({role:"Owner",companies});
    if(url.endsWith("/monitoring"))return Response.json([]);
    if(!url.includes("/companies/2/ledger"))throw Error("unexpected request");
    if(init.method==="PUT"){writes.push(init);return new Response(null,{status:204})}
    if(url.includes("source="))return Response.json({details:[],history:[]});
    return Response.json(data);
  }));
  render(<PlatformPage settings={settings} locale="en" access={{allowed:true,role:"Owner",enrolled:true}} onUnauthorized={vi.fn()}/>);
  edit("6-digit code","123456");
  fireEvent.click(screen.getByText("Unlock"));
  fireEvent.click(await screen.findByRole("button",{name:"Usage"}));
  fireEvent.click(await screen.findByText("Usage Ledger"));
  expect(screen.queryByText(/Operator ·/)).toBeNull();
  await screen.findByLabelText("Company");
  edit("Company","2");
  fireEvent.click(await screen.findByText("Details"));
  await screen.findByText("Billing correction");
  edit("Action","standalone");
  edit("Reason","Independent recording");
  fireEvent.click(screen.getByText("Review correction"));
  expect(writes).toHaveLength(0);
  fireEvent.click(screen.getByText("Apply correction"));
  await waitFor(()=>expect(writes).toHaveLength(1));
  expect(writes[0].headers).toHaveProperty("X-Platform-Proof","owner");
  expect(JSON.parse(String(writes[0].body))).toMatchObject({period:202612,revision:0,events:1,source:"audio/3",action:"standalone"});
  await screen.findByText("Ledger updated.");
  expect(screen.getByText("133 s")).toBeTruthy();
});

it("filters within the selected company and offers no correction on issued usage",()=>{
  const load=vi.fn(),download=vi.fn();
  render(<UsageLedger t={s=>s} busy={false} companies={companies} query={{id:2,period:202612}}
    data={{...data,locked:true,lines:[{...line,editable:false}]}} load={load} download={download}
    inspect={(_,done)=>done({details:[],history:[]})} amend={vi.fn()}/>);
  edit("Status","review");
  expect(load).toHaveBeenCalledWith({id:2,period:202612,status:"review",page:0});
  fireEvent.click(screen.getByText("Details"));
  expect(screen.queryByText("Billing correction")).toBeNull();
  fireEvent.click(screen.getByText(/Excel$/));
  expect(download).toHaveBeenCalled();
});

// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import {AddOnCosts,type AddOnPanel} from "./AddOnCosts";

const t=(s:string)=>s;
const source={model:"test-model",provider:"OpenRouter",input:100,output:20,responses:2,withTokens:2,credits:0.25,withCost:2};
const row={code:"autoQa",name:"AutoQA",unit:"minute",units:30,sources:[source],responses:2,credits:.25,history:[],changed:false};
function mount(panel:AddOnPanel={companyActual:false,rows:[row]}){
  const save=vi.fn();
  render(<AddOnCosts save={save} currency="AMD" t={t} panel={panel} busy={false}/>);
  fireEvent.click(screen.getByRole("button",{name:/AutoQA/}));
  return save;
}
afterEach(cleanup);
it("requires review and sends only the selected expense, usage snapshot and reference",()=>{
  const save=mount();
  expect(screen.getByText("Unconfirmed")).toBeTruthy();
  fireEvent.click(screen.getByLabelText(/Convert reported/));
  fireEvent.change(screen.getByLabelText("AMD / OpenRouter credit"),{target:{value:"360"}});
  fireEvent.change(screen.getByLabelText(/Infrastructure/),{target:{value:"10"}});
  fireEvent.change(screen.getByLabelText("Source reference"),{target:{value:"INV-001"}});
  fireEvent.click(screen.getByText("Review cost"));
  expect(screen.getByText(/100 AMD · INV-001/)).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Confirm expense"));
  expect(save).toHaveBeenCalledWith({supplier:0,infrastructure:10,other:0,code:"autoQa",revision:0,
    creditRate:360,responses:2,units:30,credits:0.25,reference:"INV-001"});
});
it("keeps incomplete credits out of the conversion and invalidates changed reviews",()=>{
  const save=mount({companyActual:true,rows:[{...row,sources:[{...source,withCost:1}]}]});
  expect(screen.getByText(/Company actuals/)).toBeTruthy();
  expect(screen.queryByRole("checkbox")).toBeNull();
  fireEvent.change(screen.getByLabelText(/Supplier cost/),{target:{value:"0"}});
  fireEvent.change(screen.getByLabelText("Source reference"),{target:{value:"Included"}});
  fireEvent.click(screen.getByText("Review cost"));
  expect(screen.getByText("Confirm expense")).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/Supplier cost/),{target:{value:"1"}});
  expect(screen.queryByText("Confirm expense")).toBeNull();
  expect(save).not.toHaveBeenCalled();
});
it("shows the last revision but excludes stale costs from confirmed totals",()=>{
  mount({companyActual:false,rows:[{...row,changed:true,actual:10,history:[{revision:1,cost:10,actorId:10,createdAt:"2026-01-01"}]}]});
  expect(screen.getByText(/Usage changed/)).toBeTruthy();
  expect(screen.getByText(/Confirmed · 0/)).toBeTruthy();
  expect(screen.getByText(/v1 · 10 AMD/)).toBeTruthy();
});

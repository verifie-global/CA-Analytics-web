// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AlertBell, AlertFilters, AlertMarkers } from "./AlertLinks";
import { request } from "./api";
import type { AppSettings, CallFilters } from "./types";

vi.mock("./api", () => ({request:vi.fn()}));
const settings: AppSettings = {companyId:"5",userId:11,accessToken:"test",userRole:"Admin",
  apiToken:"",baseUrl:"https://example.test",companyName:"Test"};
afterEach(() => { cleanup(); vi.resetAllMocks(); });
describe("Calls Grid alerts", () => {
  it("shows the highest severity for the correct conversation and opens the alert only", () => {
    const open = vi.fn(), row = vi.fn();
    render(<div onClick={row}><AlertMarkers conversationId="C1" open={open} markers={[
      {id:1,name:"Other",severity:"critical",conversationId:"C2",status:"open",ruleId:1},
      {id:2,name:"Review",severity:"low",conversationId:"C1",status:"open",ruleId:2},
      {id:3,name:"Fraud",severity:"critical",conversationId:"C1",status:"open",ruleId:1},
    ]}/></div>);
    fireEvent.click(screen.getByText("Fraud"));
    expect(open).toHaveBeenCalledWith(3);
    expect(row).not.toHaveBeenCalled();
    expect(screen.queryByText("Other")).toBeNull();
  });
  it("routes unread notifications to the newest accessible alert", async () => {
    vi.mocked(request).mockResolvedValue({unread:3,latestId:7});
    const open = vi.fn();
    render(<AlertBell settings={settings} revision={0} open={open}/>);
    fireEvent.click(await screen.findByText("3"));
    expect(open).toHaveBeenCalledWith(7);
    expect(vi.mocked(request).mock.calls[0][1]).toBe("/api/companies/5/alerts/summary");
  });
  it("selects a rule and does not load its directory for a restricted user", async () => {
    vi.mocked(request).mockResolvedValue({rules:[{id:12,name:"Risk"}]});
    const update = vi.fn();
    const {rerender} = render(<AlertFilters settings={{...settings,userRole:"User",permissions:{alerts:"read"}}}
      filters={{} as CallFilters} update={update}/>);
    expect(request).not.toHaveBeenCalled();
    rerender(<AlertFilters settings={settings} filters={{} as CallFilters} update={update}/>);
    const option = await screen.findByText("Risk");
    fireEvent.change(option.closest("select")!, {target:{value:"12"}});
    expect(update).toHaveBeenCalledWith({alertRuleId:12});
  });
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { ConcernCards } from "./ConcernCards";
import type { AppSettings } from "./types";
import { request } from "./api";

vi.mock("./api", () => ({ request: vi.fn() }));
const controls = { revision: "ab", version: 2, track: true, reanalyze: true };
const props = {
  conversationId: "test1", locale: "en" as const, settings: { companyId: "5" } as AppSettings,
  controls, onUpdated: vi.fn(), onUnauthorized: vi.fn(),
  items: [{ status: "follow_up_agreed", resolved: true, customerQuestion: "Plans please",
    actionsTaken: ["I will send them"], evidence: "I will send them", followUpStatus: "pending" }],
};
afterEach(() => { cleanup(); vi.clearAllMocks(); });
test("prefers six-state outcomes and shows the agent quote once", () => {
  render(<ConcernCards {...props} controls={null} />);
  expect(screen.getByText("Follow-up agreed")).toBeTruthy();
  expect(screen.getAllByText("I will send them")).toHaveLength(1);
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByRole("combobox")).toBeNull();
});
test("legacy unknown and false do not collapse into the same status", () => {
  render(<ConcernCards {...props} items={[{}, {resolved:false}, {resolved:"false"}, {resolved:true}, {status:"not_applicable"}]} />);
  expect(screen.getAllByText("Unresolved")).toHaveLength(2);
  expect(screen.getByText("Insufficient evidence")).toBeTruthy();
  expect(screen.getByText("Resolved")).toBeTruthy();
  expect(screen.getByText("Not applicable")).toBeTruthy();
});
test("tracking uses scoped version and leaves the recorded outcome alone", async () => {
  vi.mocked(request).mockResolvedValueOnce({ customerConcerns: props.items, concernControls: controls });
  render(<ConcernCards {...props} />);
  fireEvent.change(screen.getByRole("combobox"), {target:{value:"completed"}});
  await waitFor(() => expect(props.onUpdated).toHaveBeenCalled());
  const [,path,init] = vi.mocked(request).mock.calls[0];
  expect(path).toBe("/api/companies/5/customer-concerns/follow-up");
  expect(JSON.parse(String(init?.body))).toEqual({conversationId:"test1", version:2,revision:"ab",index:0,followUpStatus:"completed"});
});
test("requires confirmation, protects original on conflict", async () => {
  vi.mocked(request).mockRejectedValueOnce({status:409});
  render(<ConcernCards {...props} />);
  fireEvent.click(screen.getByText("Reanalyze concerns"));
  expect(request).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Reanalyze"));
  await screen.findByText(/Reopen this call/);
  expect(props.onUpdated).not.toHaveBeenCalled();
  expect(screen.getByText("I will send them")).toBeTruthy();
});

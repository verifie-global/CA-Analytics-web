// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
test("call details hide analysis buttons even with full permissions and keep tracking available", () => {
  render(<ConcernCards {...props} controls={{ ...controls, preview: true }} />);
  expect(screen.getByText("Follow-up agreed")).toBeTruthy();
  expect(screen.queryAllByRole("button", { hidden: true })).toHaveLength(0);
  expect(screen.getByRole("combobox")).toBeTruthy();
  expect(request).not.toHaveBeenCalled();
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
  render(<ConcernCards {...props} showAnalysisActions />);
  fireEvent.click(screen.getByText("Reanalyze concerns"));
  expect(request).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Reanalyze"));
  await screen.findByText(/Reopen this call/);
  expect(props.onUpdated).not.toHaveBeenCalled();
  expect(screen.getByText("I will send them")).toBeTruthy();
});

const previewProps = { ...props, showAnalysisActions: true, controls: { ...controls, preview: true } };
const previewResult = {
  preview: true, concernControls: previewProps.controls,
  customerConcerns: [{ status: "unresolved", concern: "Requested information" }],
};
function runPreview() {
  fireEvent.click(screen.getByRole("button", { name: "Preview concerns" }));
  fireEvent.click(screen.getByRole("button", { name: "Run preview" }));
}

test("preview needs both server support and permission, then a separate cost confirmation", () => {
  const { rerender } = render(<ConcernCards {...props} showAnalysisActions />);
  expect(screen.queryByText("Preview concerns")).toBeNull();
  rerender(<ConcernCards {...props} showAnalysisActions controls={{ ...controls, preview: true, reanalyze: false }} />);
  expect(screen.queryByText("Preview concerns")).toBeNull();
  rerender(<ConcernCards {...previewProps} />);
  fireEvent.click(screen.getByText("Preview concerns"));
  expect(screen.getByText(/AI usage may incur charges.*saved analysis/)).toBeTruthy();
  expect(screen.queryByText("Reanalyze")).toBeNull();
  fireEvent.click(screen.getByText("Cancel"));
  expect(request).not.toHaveBeenCalled();
});

test("preview displays both versions read-only and closing discards the comparison", async () => {
  vi.mocked(request).mockResolvedValueOnce(previewResult);
  render(<ConcernCards {...previewProps} />);
  runPreview();
  const proposed = await screen.findByRole("region", { name: "Preview · Unsaved" });
  const saved = screen.getByRole("region", { name: "Saved analysis" });
  expect(within(saved).getByText("Follow-up agreed")).toBeTruthy();
  expect(within(proposed).getByText("Unresolved")).toBeTruthy();
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.getAllByRole("button")).toHaveLength(1);
  const [, path, init] = vi.mocked(request).mock.calls[0];
  expect(path).toBe("/api/companies/5/customer-concerns/preview");
  expect(init?.method).toBe("POST");
  expect(JSON.parse(String(init?.body))).toEqual({ conversationId: "test1", version: 2, revision: "ab" });
  fireEvent.click(screen.getByText("Close preview"));
  expect(screen.queryByText("Unresolved")).toBeNull();
  expect(screen.getByText("I will send them")).toBeTruthy();
  expect(screen.getByRole("combobox")).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(1);
  expect(props.onUpdated).not.toHaveBeenCalled();
});

test.each([409, 422, 502])("preview failure %i leaves saved concerns visible", async status => {
  vi.mocked(request).mockRejectedValueOnce({ status });
  render(<ConcernCards {...previewProps} />);
  runPreview();
  await screen.findByText(status === 409 ? /Reopen this call/ : /saved analysis is unchanged/);
  expect(screen.getByRole("status").textContent).toContain("HTTP " + status);
  expect(screen.queryByText("Close preview")).toBeNull();
  expect(screen.getByText("I will send them")).toBeTruthy();
  expect(props.onUpdated).not.toHaveBeenCalled();
});

test.each([
  { code: "preview_evidence", status: 422, reason: "verify the quotes" },
  { code: "preview_provider", status: 503, reason: "AI provider" },
  { code: "preview_timeout", status: 503, reason: "timed out" },
  { code: "preview_failed", status: 500, reason: "server could not complete" },
])("shows a safe reason for $code without provider details", async ({ code, status, reason }) => {
  vi.mocked(request).mockRejectedValueOnce({ code, status, message: "private test details" });
  render(<ConcernCards {...previewProps} />);
  runPreview();
  const notice = await screen.findByText(/Preview unavailable/);
  expect(notice.textContent).toContain(reason);
  expect(notice.textContent).toContain("HTTP " + status);
  expect(notice.textContent).not.toContain("private test details");
  expect(notice.textContent).not.toContain(code);
  expect(props.onUpdated).not.toHaveBeenCalled();
});

test("distinguishes a network error from missing, invalid and stale preview data", async () => {
  vi.mocked(request).mockRejectedValueOnce(new TypeError("private test details"))
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce({ ...previewResult, preview: false })
    .mockResolvedValueOnce({ ...previewResult, concernControls: { ...controls, version: 4 } });
  render(<ConcernCards {...previewProps} />);
  for (const reason of [/Could not connect/, /No preview response/, /Invalid preview response/, /Reopen this call/]) {
    runPreview();
    const notice = await screen.findByText(reason);
    expect(notice.textContent).not.toContain("private test details");
    expect(notice.textContent).not.toContain("HTTP");
    expect(props.onUpdated).not.toHaveBeenCalled();
  }
});

test("an empty preview is distinct from a failed request and clears when the rules change", async () => {
  vi.mocked(request).mockResolvedValueOnce({ ...previewResult, customerConcerns: [] });
  const { rerender } = render(<ConcernCards {...previewProps} />);
  runPreview();
  await screen.findByText("No customer concerns available.");
  expect(screen.getByText("I will send them")).toBeTruthy();
  rerender(<ConcernCards {...previewProps} controls={{ ...previewProps.controls, version: 3 }} />);
  expect(screen.queryByText("Close preview")).toBeNull();
  expect(props.onUpdated).not.toHaveBeenCalled();
});

test("a stale or unmarked response cannot be displayed as a preview or update saved results", async () => {
  vi.mocked(request).mockResolvedValueOnce({ ...previewResult, preview: false })
    .mockResolvedValueOnce({ ...previewResult, concernControls: { ...controls, revision: "other" } });
  render(<ConcernCards {...previewProps} />);
  for (let attempt = 0; attempt < 2; attempt++) {
    runPreview();
    await screen.findByText(/Preview unavailable/);
    expect(screen.queryByText("Requested information")).toBeNull();
    expect(props.onUpdated).not.toHaveBeenCalled();
  }
});

test("revision changes abort a pending preview and ignore late responses", async () => {
  let resolve!: (result: typeof previewResult) => void;
  vi.mocked(request).mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const { rerender } = render(<ConcernCards {...previewProps} />);
  runPreview();
  const signal = vi.mocked(request).mock.calls[0][2]?.signal;
  rerender(<ConcernCards {...previewProps} controls={{ ...previewProps.controls, revision: "other" }} />);
  expect(signal?.aborted).toBe(true);
  await act(async () => { resolve(previewResult); });
  expect(screen.queryByText("Requested information")).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
  expect(props.onUpdated).not.toHaveBeenCalled();
});

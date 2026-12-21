// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { request } from "./api";
import { KnowledgeCallReview } from "./KnowledgeCallReview";

vi.mock("./api", () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const settings = { companyId: "42", baseUrl: "https://example.org", apiToken: "", accessToken: "session" };
const props = { settings, version: 7, canRun: true };
const path = "/api/companies/42/";
const first = { conversationId: "100", conversationName: "Returns", agentName: "Ava",
  createdAt: "2026-01-10T10:30:00Z", status: "completed", contradictionCount: 1 };
const page = { total: 1, items: [first] };
const result = {
  conversationId: "100", status: "completed", knowledgeVersion: 6, isStale: true,
  checkedAt: first.createdAt, findings: [
    { turn: 2, startMs: 0, endMs: 65000, quote: "You have 90 days.", verdict: "contradicted",
      sourceTitle: "Return policy", sourceQuote: "30 days from purchase.", explanation: "The agent overstated the deadline." },
    { turn: 4, startMs: null, endMs: null, quote: "Shipping is free.", verdict: "unverified",
      explanation: "No shipping policy." },
  ],
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

function openById(id: string) {
  fireEvent.change(screen.getByLabelText("Conversation ID"), { target: { value: id } });
  fireEvent.click(screen.getByRole("button", { name: "Open call" }));
}

describe("KnowledgeCallReview", () => {
  it("filters completed calls and reviews saved findings without starting checks", async () => {
    api.mockResolvedValueOnce(page).mockResolvedValueOnce(page).mockResolvedValueOnce(result);
    render(<KnowledgeCallReview {...props} canRun={false} />);
    await screen.findByText("Returns");
    fireEvent.click(screen.getByRole("checkbox", { name: "Contradictions only" }));
    fireEvent.click(await screen.findByText("Returns"));
    expect(await screen.findByText("You have 90 days.")).toBeTruthy();
    expect(screen.getByText("Agent · Turn 2 · 00:00–01:05")).toBeTruthy();
    expect(screen.getByText("Return policy")).toBeTruthy();
    expect(screen.getByText("30 days from purchase.")).toBeTruthy();
    expect(screen.getByText("The agent overstated the deadline.")).toBeTruthy();
    expect(screen.getByText("The knowledge base has changed since this check.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Contradicted 1" }));
    expect(screen.queryByText("Shipping is free.")).toBeNull();
    expect(api.mock.calls.map(call => call[1])).toEqual([
      path + "knowledge-checks?page=1&pageSize=8&onlyContradicted=false",
      path + "knowledge-checks?page=1&pageSize=8&onlyContradicted=true",
      path + "calls/100/knowledge-check",
    ]);
    expect(api.mock.calls.every(call => !call[2]?.method)).toBe(true);
  });

  it("only posts the approved version on click, polls the selected job, and stops when complete", async () => {
    const blank = { conversationId: "100", findings: [] };
    api.mockResolvedValueOnce(page)
      .mockResolvedValueOnce({ ...blank, status: "not_checked" })
      .mockResolvedValueOnce({ ...blank, status: "pending" })
      .mockResolvedValueOnce({ ...blank, status: "running" })
      .mockResolvedValueOnce(result).mockResolvedValueOnce(page);
    render(<KnowledgeCallReview {...props} />);
    fireEvent.click(await screen.findByText("Returns"));
    await screen.findByText("Not checked", { selector: "p" });
    expect(api).toHaveBeenCalledTimes(2);
    vi.useFakeTimers();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Check now" })); });
    expect(api).toHaveBeenNthCalledWith(3, settings, path + "calls/100/knowledge-check",
      expect.objectContaining({ method: "POST", body: '{"version":7}', redirect: "error", credentials: "omit" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(3500); });
    expect(screen.getByText("Checking", { selector: "p" })).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(3500); });
    expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
    expect(api).toHaveBeenCalledTimes(6);
    expect(api.mock.calls.filter(call => call[2]?.method === "POST")).toHaveLength(1);
  });

  it("discards late call results and resets every selection when the session changes", async () => {
    let resolve!: (value: unknown) => void;
    api.mockResolvedValueOnce(page).mockReturnValueOnce(new Promise(done => { resolve = done; }))
      .mockResolvedValueOnce({ ...result, conversationId: "new id", findings: [] })
      .mockResolvedValueOnce({ total: 0, items: [] });
    const { rerender } = render(<KnowledgeCallReview {...props} />);
    fireEvent.click(await screen.findByText("Returns"));
    openById("new id");
    await screen.findByText("No checkable agent statements found.");
    expect(api.mock.calls[1][2]?.signal?.aborted).toBe(true);
    expect(api.mock.calls[2][1]).toBe(path + "calls/new%20id/knowledge-check");
    await act(async () => { resolve(result); });
    expect(screen.queryByText("You have 90 days.")).toBeNull();
    rerender(<KnowledgeCallReview {...props} settings={{ ...settings, companyId: "43", accessToken: "other" }} />);
    expect(screen.queryByText(/new id/)).toBeNull();
    expect(screen.queryByText("Returns")).toBeNull();
    expect(await screen.findByText("No completed calls.")).toBeTruthy();
    expect(api.mock.calls[3][1]).toMatch(/^\/api\/companies\/43\/knowledge-checks/);
  });

  it("rejects unsafe IDs and mismatched results", async () => {
    api.mockResolvedValueOnce(page).mockResolvedValueOnce(result);
    render(<KnowledgeCallReview {...props} />);
    await screen.findByText("Returns");
    openById("..");
    expect(screen.getByRole("alert").textContent).toMatch(/valid conversation ID/);
    expect(api).toHaveBeenCalledTimes(1);
    openById("123");
    expect(await screen.findByText(/does not match/)).toBeTruthy();
    expect(screen.queryByText("You have 90 days.")).toBeNull();
  });
});

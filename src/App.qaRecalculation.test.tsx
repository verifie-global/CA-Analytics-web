// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import App from "./App";
import { I18nProvider } from "./i18n";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("shows saved points in the call list and QA panel without recalculating an incomplete call", async () => {
  const settings = {
    baseUrl: "https://api.example.test", companyId: "42", apiToken: "", accessToken: "token",
    userRole: "Admin", userId: 5, preferredLocale: "en",
  };
  localStorage.setItem("ca-analytics-settings", JSON.stringify(settings));
  const item = {
    conversationId: "partial", conversationName: "Partial conversation", modality: "text",
    status: "Completed", createdUtc: "2026-11-16T09:00:00Z", qaStatus: "incomplete",
    qaScore: null, qaEarnedPoints: 45, qaPossiblePoints: 100, qaIsApplicable: true,
  };
  const calls = "/api/companies/42/calls";
  const requests: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname;
    requests.push(path);
    if (path.endsWith("/products")) return Response.json({status:"legacy",analytics:true,voice:true,addOns:null});
    if (path === "/api/auth/me") return Response.json(settings);
    if (path === calls) return Response.json({ items: [item], page: 1, pageSize: 10, total: 1 });
    if (path === calls + "/partial") return Response.json({
      ...item, transcript: "Example.", qa: {
        status: "incomplete", score: null, earnedPoints: 45, possiblePoints: 100, isApplicable: true,
        evaluation: {
          scoringMode: "section_weighted_ratio",
          sections: [{ id: "a", title: "Opening", weight: 45 }, { id: "b", title: "Closing", weight: 55 }],
          questionResults: [
            { id: "one", title: "Greeting", sectionId: "a", isApplicable: true, score: 1, weight: 1 },
            { id: "two", title: "Next step", sectionId: "b", isApplicable: false, score: 0, weight: 1 },
          ],
        },
      },
    });
    return Response.json({});
  }));

  render(<I18nProvider><App /></I18nProvider>);
  const call = await screen.findByText("Partial conversation", {}, { timeout: 5000 });
  expect(screen.getByText("45 / 100")).toBeTruthy();
  fireEvent.click(call);
  fireEvent.click(await screen.findByText("QA Evaluation", {}, { timeout: 5000 }));
  expect(screen.getAllByText("45 / 100")).toHaveLength(2);
  expect(screen.getByText("Closing")).toBeTruthy();
  expect(requests.some(path => path.includes("/qa-score/recalculate"))).toBe(false);
});

it("stops following a QA job on a call switch and keeps gateway markup out of the next call", async () => {
  const settings = {
    baseUrl: "https://api.example.test", companyId: "42", apiToken: "", accessToken: "token",
    userRole: "Admin", userId: 5, preferredLocale: "en",
  };
  localStorage.setItem("ca-analytics-settings", JSON.stringify(settings));
  const items = ["First", "Second"].map((name) => ({
    conversationId: name, conversationName: name + " conversation",
    modality: "text", status: "Completed", createdUtc: "2026-11-16T09:00:00Z",
  }));
  const callsPath = "/api/companies/42/calls";
  const jobs: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/products")) return Response.json({status:"legacy",analytics:true,voice:true,addOns:null});
    if (path === "/api/auth/me") return Response.json(settings);
    if (path === callsPath) return Response.json({ items, page: 1, pageSize: 10, total: items.length });
    const call = items.find((item) => path === `${callsPath}/${item.conversationId}`);
    if (call) return Response.json({ ...call, transcript: "CUSTOMER: Example.", qa: { score: 90 } });
    if (path.includes("/qa-score/recalculate")) {
      jobs.push(`${init?.method ?? "GET"} ${path}`);
      if (path.includes("/First/")) {
        return Response.json({ jobId: "301f25cf-0e79-4dcb-b164-5327b405fc16", status: "pending" }, { status: 202 });
      }
      return new Response("<!DOCTYPE html><html>via_upstream connection_timed_out</html>", { status: 502 });
    }
    return Response.json({});
  }));

  render(<I18nProvider><App /></I18nProvider>);
  await screen.findByText("First conversation");
  vi.useFakeTimers();
  const start = async (name: string) => {
    await act(async () => fireEvent.click(screen.getByText(name + " conversation")));
    fireEvent.click(screen.getByText("QA Evaluation"));
    await act(async () => fireEvent.click(screen.getByText("Recalculate QA Score")));
  };

  await start("First");
  expect(screen.getByText(/Recalculating QA\./)).toBeTruthy();
  await start("Second");
  await act(async () => vi.advanceTimersByTimeAsync(10_000).then(() => undefined));
  expect(jobs.slice(0, 2)).toEqual([`POST ${callsPath}/First/qa-score/recalculate`, `POST ${callsPath}/Second/qa-score/recalculate`]);
  expect(jobs.slice(2).length).toBeLessThanOrEqual(3);
  for (const followup of jobs.slice(2)) {
    expect(followup).toBe(`GET ${callsPath}/Second/qa-score/recalculate/current`);
  }
  expect(screen.getByText(/HTTP 502/)).toBeTruthy();
  expect(screen.queryByText(/DOCTYPE|via_upstream|connection_timed_out|Recalculating QA\./)).toBeNull();
});

const recoveryPath = "/api/companies/42/calls/recovery/qa-score/recalculate";
const recoveryJob = "901f25cf-0e79-4dcb-b164-5327b405fc16";

async function startWithLostResponse(mode: "running" | "stale") {
  const settings = {
    baseUrl: "https://api.example.test", companyId: "42", apiToken: "", accessToken: "token",
    userRole: "Admin", userId: 5, preferredLocale: "en",
  };
  localStorage.setItem("ca-analytics-settings", JSON.stringify(settings));
  const call = {
    conversationId: "recovery", conversationName: "Recovery conversation", modality: "text",
    status: "Completed", createdUtc: "2026-01-01T10:00:00Z",
  };
  const previous = {
    status: "scored", score: 65, isApplicable: true,
    evaluation: { generatedAtUtc: "2026-01-01T10:05:00Z", questionResults: [] },
  };
  let saved = previous;
  const jobs: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    const method = init?.method ?? "GET";
    if (path.endsWith("/products")) return Response.json({status:"legacy",analytics:true,voice:true,addOns:null});
    if (path === "/api/auth/me") return Response.json(settings);
    if (path === "/api/companies/42/calls") {
      return Response.json({ items: [{ ...call, qaScore: saved.score }], page: 1, pageSize: 10, total: 1 });
    }
    if (path === "/api/companies/42/calls/recovery") {
      return Response.json({ ...call, transcript: "CUSTOMER: Example.", qa: saved });
    }
    if (path.startsWith(recoveryPath)) {
      jobs.push(`${method} ${path}`);
      if (method === "POST") throw new TypeError("Network connection lost");
      if (path === recoveryPath + "/current") {
        return mode === "running"
          ? Response.json({ jobId: recoveryJob, status: "running" }, { status: 202 })
          : Response.json({ companyId: 42, conversationId: call.conversationId, qa: previous });
      }
      if (path === recoveryPath + "/" + recoveryJob) {
        saved = { ...previous, score: 86, evaluation: { ...previous.evaluation, generatedAtUtc: new Date().toISOString() } };
        return Response.json({ companyId: 42, conversationId: call.conversationId, qa: saved });
      }
    }
    return Response.json({});
  }));

  render(<I18nProvider><App /></I18nProvider>);
  const row = await screen.findByText(call.conversationName, {}, { timeout: 5_000 });
  fireEvent.click(row);
  fireEvent.click(await screen.findByText("QA Evaluation", {}, { timeout: 5_000 }));
  const panel = within(screen.getByText("QA Evaluation").closest("details")!);
  expect(panel.getByText("65 / 100")).toBeTruthy();
  vi.useFakeTimers();
  await act(async () => fireEvent.click(panel.getByText("Recalculate QA Score")));
  return { jobs, panel, row };
}

it("recovers an accepted QA job after losing the POST response and never submits it again", async () => {
  const { jobs, panel } = await startWithLostResponse("running");
  await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
  expect(jobs).toEqual([
    `POST ${recoveryPath}`,
    `GET ${recoveryPath}/current`,
    `GET ${recoveryPath}/${recoveryJob}`,
  ]);
  expect(panel.getByText("86 / 100")).toBeTruthy();
  expect(panel.queryByRole("alert")).toBeNull();
});

it("keeps the previous QA score without claiming success when current still has the same generation time", async () => {
  const { jobs, panel } = await startWithLostResponse("stale");
  await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
  expect(jobs[0]).toBe(`POST ${recoveryPath}`);
  expect(jobs.length).toBeGreaterThan(1);
  for (const followup of jobs.slice(1)) expect(followup).toBe(`GET ${recoveryPath}/current`);
  expect(panel.getByText("65 / 100")).toBeTruthy();
  expect(panel.getByText("No active QA job or new result was found. You can try again.")).toBeTruthy();
  expect(screen.queryByText(/QA score recalculated/i)).toBeNull();
});

it("stops recovery when the call is closed", async () => {
  const { jobs, row } = await startWithLostResponse("stale");
  expect(jobs[0]).toBe(`POST ${recoveryPath}`);
  fireEvent.click(row);
  const before = [...jobs];
  await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
  expect(jobs).toEqual(before);
  expect(screen.queryByText(/No active QA job/)).toBeNull();
});

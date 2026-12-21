// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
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
    if (path === "/api/auth/me") return Response.json(settings);
    if (path === callsPath) return Response.json({ items, page: 1, pageSize: 10, total: items.length });
    const call = items.find((item) => path === `${callsPath}/${item.conversationId}`);
    if (call) return Response.json({ ...call, transcript: "CUSTOMER: Example.", qa: { score: 90 } });
    if (path.includes("/qa-score/recalculate")) {
      jobs.push(`${init?.method} ${path}`);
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
  expect(jobs).toEqual([`POST ${callsPath}/First/qa-score/recalculate`, `POST ${callsPath}/Second/qa-score/recalculate`]);
  expect(screen.getByText(/HTTP 502/)).toBeTruthy();
  expect(screen.queryByText(/DOCTYPE|via_upstream|connection_timed_out|Recalculating QA\./)).toBeNull();
});

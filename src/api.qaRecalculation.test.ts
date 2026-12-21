import { afterEach, describe, expect, it, vi } from "vitest";
import { recalculateQaScore } from "./api";
import { createSectionQaResult } from "./qaSectionScoring.testFixtures";
import type { QaResult } from "./types";

const settings = {
  baseUrl: "https://api.example.test/",
  companyId: "123",
  apiToken: "",
  accessToken: "jwt-token",
};
const callId = "call 7/part#2";
const path = "https://api.example.test/api/companies/123/calls/call%207%2Fpart%232/qa-score/recalculate";
const jobId = "a0785f4f-d879-4f7c-8082-237d5d5883ef";
const html = "<!DOCTYPE html><html><body><h1>via_upstream</h1>connection_timed_out</body></html>";
const gateway = (status: number) => new Response(html, { status, headers: { "Content-Type": "text/html" } });
const pending = () => Response.json({ jobId, status: "pending" }, { status: 202 });

function mockRequests(...responses: Response[]) {
  const fetchMock = vi.fn<typeof fetch>();
  for (const response of responses) fetchMock.mockResolvedValueOnce(response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("recalculateQaScore", () => {
  it("requests async scoring once and polls only the same company's call with its bearer token", async () => {
    vi.useFakeTimers();
    const qa = createSectionQaResult();
    const send = mockRequests(
      pending(),
      Response.json({ jobId, status: "running" }, { status: 202 }),
      Response.json({ qa }),
    );

    const result = recalculateQaScore(settings, callId);
    await vi.advanceTimersByTimeAsync(1999);
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2001);
    await expect(result).resolves.toMatchObject(qa);

    expect(send.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"])).toEqual([
      [path, "POST"],
      [path + "/" + jobId, "GET"],
      [path + "/" + jobId, "GET"],
    ]);
    expect(new Headers(send.mock.calls[0][1]?.headers).get("Prefer")).toBe("respond-async");
    for (const [, init] of send.mock.calls) {
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer jwt-token");
    }
  });

  it("accepts synchronous and legacy responses without polling", async () => {
    const qa = createSectionQaResult();
    const send = mockRequests(Response.json({ qa }), Response.json(qa), new Response(null, { status: 204 }));

    await expect(recalculateQaScore(settings, callId)).resolves.toMatchObject(qa);
    await expect(recalculateQaScore(settings, callId)).resolves.toMatchObject(qa);
    await expect(recalculateQaScore(settings, callId)).resolves.toBeNull();
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("recovers from a gateway failure while polling without resubmitting the job", async () => {
    vi.useFakeTimers();
    const qa = createSectionQaResult();
    const send = mockRequests(pending(), gateway(502), Response.json({ qa }));

    const result = recalculateQaScore(settings, callId);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(result).resolves.toMatchObject(qa);
    expect(send.mock.calls.map(([, init]) => init?.method ?? "GET")).toEqual(["POST", "GET", "GET"]);
  });

  it("retries a disconnected GET but never replays a disconnected POST", async () => {
    vi.useFakeTimers();
    const qa = createSectionQaResult();
    const send = mockRequests(pending())
      .mockRejectedValueOnce(new TypeError("Network connection lost"))
      .mockResolvedValueOnce(Response.json({ qa }))
      .mockRejectedValueOnce(new TypeError("Network connection lost"));

    const result = recalculateQaScore(settings, callId);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(result).resolves.toMatchObject(qa);
    await expect(recalculateQaScore(settings, callId)).rejects.toThrow();
    expect(send.mock.calls.map(([, init]) => init?.method ?? "GET")).toEqual(["POST", "GET", "GET", "POST"]);
  });

  it("limits transient gateway retries and preserves the final HTTP status", async () => {
    vi.useFakeTimers();
    const send = mockRequests(pending(), gateway(502), gateway(502), gateway(502));
    const failed = expect(recalculateQaScore(settings, callId)).rejects.toMatchObject({ status: 502 });
    await vi.advanceTimersByTimeAsync(10_000);
    await failed;
    expect(send.mock.calls.map(([, init]) => init?.method ?? "GET")).toEqual(["POST", "GET", "GET", "GET"]);
  });

  it("stops polling on a terminal provider failure even when it has HTTP status 502", async () => {
    vi.useFakeTimers();
    const message = "The QA provider rejected the request.";
    const send = mockRequests(pending(), Response.json({ message }, { status: 502 }));
    const failed = expect(recalculateQaScore(settings, callId)).rejects.toMatchObject({
      status: 502, message: expect.stringContaining(message),
    });
    await vi.advanceTimersByTimeAsync(10_000);
    await failed;
    expect(send).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["gateway error", gateway(502)],
    ["successful HTML response", gateway(200)],
    ["embedded HTML", Response.json({ detail: "Upstream returned " + html }, { status: 502 })],
    ["malformed JSON", new Response('{"qa":')],
  ] as const)("keeps %s out of the displayed error and never retries the POST", async (_, response) => {
    const send = mockRequests(response);
    const error = await recalculateQaScore(settings, callId).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(SyntaxError);
    expect((error as Error).message.trim()).not.toHaveLength(0);
    expect((error as Error).message).not.toMatch(/<|via_upstream|connection_timed_out/i);
    if (response.status === 502) expect(error).toMatchObject({ status: 502 });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("preserves a safe server message and HTTP status", async () => {
    const message = "No enabled company QA profile is configured.";
    mockRequests(Response.json({ message }, { status: 400 }));

    await expect(recalculateQaScore(settings, callId)).rejects.toMatchObject({
      status: 400, message: expect.stringContaining(message),
    });
  });

  it("refuses malformed job IDs before constructing a status request", async () => {
    const send = mockRequests(Response.json({ jobId: "../other-call", status: "pending" }, { status: 202 }));
    await expect(recalculateQaScore(settings, callId)).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("stops waiting when the active call changes", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const send = mockRequests(pending());
    const result = recalculateQaScore(settings, callId, controller.signal);
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe("recovering a QA recalculation when the previous result is known", () => {
  const generated = (generatedAtUtc: string): QaResult => {
    const qa = createSectionQaResult();
    return { ...qa, evaluation: { ...qa.evaluation!, generatedAtUtc } };
  };
  const previous = generated("2026-12-21T11:00:00Z");
  const newer = generated("2026-12-21T11:01:00Z");
  const current = (qa: QaResult) => Response.json({ companyId: 123, conversationId: callId, qa });
  const noJob = () => new Response(null, { status: 204 });
  const checkRequests = (send: ReturnType<typeof mockRequests>, ...gets: string[]) => {
    expect(send.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"])).toEqual([
      [path, "POST"],
      ...gets.map((suffix) => [path + "/" + suffix, "GET"]),
    ]);
  };

  it("finds the running job after a lost POST response and resumes polling it", async () => {
    vi.useFakeTimers();
    const send = mockRequests()
      .mockRejectedValueOnce(new TypeError("Network connection lost"))
      .mockResolvedValueOnce(pending())
      .mockResolvedValueOnce(Response.json({ qa: newer }));
    const result = recalculateQaScore(settings, callId, undefined, "en", null);
    await vi.advanceTimersByTimeAsync(1999);
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2001);
    await expect(result).resolves.toMatchObject(newer);
    checkRequests(send, "current", jobId);
    expect(new Headers(send.mock.calls[1][1]?.headers).get("Authorization")).toBe("Bearer jwt-token");
  });

  it.each([
    ["unchanged", newer],
    ["null", { ...newer, status: "incomplete", score: null, earnedPoints: 45 }],
  ] as const)("recovers a newer evaluation after failed job polls even when the score is %s", async (_, qa) => {
    vi.useFakeTimers();
    const send = mockRequests(pending(), gateway(502), gateway(503), gateway(504), current(qa));
    const result = recalculateQaScore(settings, callId, undefined, "en", previous);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(result).resolves.toMatchObject(qa);
    checkRequests(send, jobId, jobId, jobId, "current");
  });

  it.each([
    ["no saved result", noJob],
    ["the previous evaluation", () => current(previous)],
    ["an older evaluation", () => current(generated("2026-12-21T10:59:00Z"))],
    ["an undated evaluation", () => current(createSectionQaResult())],
    ["a manual correction", () => current({ ...newer, manualCorrection: { reason: "Reviewed" } })],
    ["a pending evaluation", () => current({ ...newer, status: "pending", score: null })],
  ] as const)("stops after three checks when the call has %s", async (_, response) => {
    vi.useFakeTimers();
    const send = mockRequests(gateway(504), response(), response(), response());
    const failed = expect(recalculateQaScore(settings, callId, undefined, "en", previous))
      .rejects.toThrow(/No active QA job/);
    await vi.advanceTimersByTimeAsync(5999);
    checkRequests(send, "current", "current");
    await vi.advanceTimersByTimeAsync(1);
    await failed;
    checkRequests(send, "current", "current", "current");
  });

  it("recovers a saved score when a restart clears the job ID", async () => {
    vi.useFakeTimers();
    const send = mockRequests(pending(), Response.json({ message: "Job unavailable" }, { status: 404 }), current(newer));
    const result = recalculateQaScore(settings, callId, undefined, "en", previous);
    await vi.advanceTimersByTimeAsync(4000);
    await expect(result).resolves.toMatchObject(newer);
    checkRequests(send, jobId, "current");
  });

  it("recovers a saved evaluation after the POST response body disconnects", async () => {
    vi.useFakeTimers();
    const broken = pending();
    vi.spyOn(broken, "text").mockRejectedValueOnce(new TypeError("Interrupted"));
    const send = mockRequests(broken, current(newer));
    const result = recalculateQaScore(settings, callId, undefined, "en", null);
    await vi.advanceTimersByTimeAsync(2000);
    await expect(result).resolves.toMatchObject(newer);
    checkRequests(send, "current");
  });

  it("makes no request when the browser is already offline", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    const send = mockRequests();
    await expect(recalculateQaScore(settings, callId, undefined, "en", null)).rejects.toThrow(/offline/);
    expect(send).not.toHaveBeenCalled();
  });

  it("does not retry scoring if the connection stays down", async () => {
    vi.useFakeTimers();
    const send = mockRequests().mockRejectedValue(new TypeError("Network lost"));
    const failed = expect(recalculateQaScore(settings, callId, undefined, "en", previous))
      .rejects.toThrow(/Connection lost/);
    await vi.advanceTimersByTimeAsync(6000);
    await failed;
    checkRequests(send, "current", "current", "current");
  });

  it("surfaces expired authentication during recovery immediately", async () => {
    vi.useFakeTimers();
    const send = mockRequests(gateway(502), Response.json({ message: "Unauthorized" }, { status: 401 }));
    const failed = expect(recalculateQaScore(settings, callId, undefined, "en", previous))
      .rejects.toMatchObject({ status: 401 });
    await vi.advanceTimersByTimeAsync(10_000);
    await failed;
    checkRequests(send, "current");
  });

  it("cancels the remaining recovery checks when the user leaves the call", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const send = mockRequests(gateway(502), noJob());
    const result = recalculateQaScore(settings, callId, controller.signal, "en", previous);
    await vi.advanceTimersByTimeAsync(2500);
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(10_000);
    checkRequests(send, "current");
  });

  it.each([true, false])("never recovers from a JSON provider error (polling = %s)", async (polling) => {
    vi.useFakeTimers();
    const message = "The QA provider rejected the request.";
    const error = Response.json({ message }, { status: 502 });
    const send = polling ? mockRequests(pending(), error) : mockRequests(error);
    const failed = expect(recalculateQaScore(settings, callId, undefined, "en", previous))
      .rejects.toMatchObject({ status: 502, message: expect.stringContaining(message) });
    await vi.advanceTimersByTimeAsync(10_000);
    await failed;
    checkRequests(send, ...(polling ? [jobId] : []));
  });

  it.each([
    { companyId: 124, conversationId: callId },
    { companyId: 123, conversationId: "unrelated" },
  ])("rejects a result for another company or call (%j)", async (identity) => {
    vi.useFakeTimers();
    const send = mockRequests(gateway(504), Response.json({ ...identity, qa: newer }));
    const failed = expect(recalculateQaScore(settings, callId, undefined, "en", previous)).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(10_000);
    await failed;
    checkRequests(send, "current");
  });
});

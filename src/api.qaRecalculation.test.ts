import { afterEach, describe, expect, it, vi } from "vitest";
import { recalculateQaScore } from "./api";
import { createSectionQaResult } from "./qaSectionScoring.testFixtures";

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

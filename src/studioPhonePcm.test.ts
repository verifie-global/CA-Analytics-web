import { afterEach, describe, expect, it, vi } from "vitest";
import type { StudioAgent } from "./agentStudioApi";
import { studioChatApi } from "./studioChatApi";
import { PhoneAudioTimeout } from "./studioPhonePcm";
import { studioPhoneApi, type PhoneCall, type PhoneEvent } from "./studioPhoneApi";

const settings = { baseUrl: "https://studio.invalid", companyId: "1", userId: 8, userRole: "Admin", accessToken: "", apiToken: "" };
const agent = { id: "desk", companyId: 1, revision: 2 } as StudioAgent;
const phone = studioPhoneApi(settings, agent);
const audio = studioChatApi(settings, agent);
const before: PhoneCall = { sessionId: "lab", sequence: 1, direction: "inbound", state: "connected", reason: null,
  remainingMs: 30000, ringMs: 100, talkMs: 1, turns: 0, reply: null };
const after = { ...before, sequence: 2, turns: 1,
  reply: { sessionId: "lab", turn: 1, source: "llm", messages: ["Բարև\nձեզ"] } };
const event = { kind: "speech", value: "Test", streamSpeech: true } as const;
const type = "application/vnd.satisfai.phone-pcm";
const encode = (s: string) => new TextEncoder().encode(s);
const header = JSON.stringify(after) + "\n";

function pending(prefix: string, requestEvent: PhoneEvent = event, current = before) {
  let send!: ReadableStreamDefaultController<Uint8Array>;
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start(controller) { send = controller; controller.enqueue(encode(prefix)); }, cancel,
  });
  const fetch = vi.fn().mockResolvedValue(new Response(body, { headers: { "Content-Type": type } }));
  vi.stubGlobal("fetch", fetch);
  const request = new AbortController();
  const play = new AbortController();
  return { send, cancel, fetch, request, play, result: phone.event(request.signal, current, requestEvent) };
}

describe("single-response phone audio", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
  const ringing: PhoneCall = { ...before, state: "ringing", sequence: 0 };
  const answer = { kind: "answer", preSpeak: true } as const;
  const dtmf = { kind: "dtmf", value: "2", preSpeak: true } as const;
  const typed = { kind: "speech", value: "Test", preSpeak: true } as const;
  const action = { kind: "action", value: "success", preSpeak: true } as const;
  const opening = { ...before, reply: { ...after.reply, turn: 0, status: "waiting", language: "hy" } };
  const final = { ...after, state: "ended", reason: "completed", reply: { ...after.reply, status: "completed", language: "ru" } };

  it("delivers a guided turn-zero greeting and measures response headers before the second line", async () => {
    const test = pending(JSON.stringify(opening) + "\n", answer, ringing);
    const { reply } = await test.result;
    expect(reply).toEqual(opening.reply);
    expect(test.fetch.mock.calls[0][1].headers.Accept).toBe(type);
    const beforeAudio = performance.now();
    const source = vi.fn(), timing = vi.fn();
    const start = audio.pcm(test.play.signal, reply!, source, timing);
    for (const byte of encode("live;start=4;headers=50;pcm=62;voiced=70;lead=0;parts=2;hits=1"))
      test.send.enqueue(Uint8Array.of(byte));
    test.send.enqueue(Uint8Array.of(10, 10, 255));
    test.send.close();
    const stream = await start;
    expect(source).toHaveBeenCalledWith("live");
    expect(timing.mock.calls[0][0]).toEqual({ start: 4, headers: 50, pcm: 62, voiced: 70, lead: 0, parts: 2, hits: 1 });
    expect(timing.mock.calls[0][1]).toBeLessThanOrEqual(beforeAudio);
    expect(new Uint8Array(await new Response(stream).arrayBuffer())).toEqual(Uint8Array.of(10, 255));
    expect(test.fetch).toHaveBeenCalledOnce();
  });

  it.each([typed, dtmf, action])("plays a cached closing turn on $kind without another request", async input => {
    const test = pending(JSON.stringify(final) + "\nprepared;voiced=3;lead=0;parts=2;hits=2\n", input);
    const { reply } = await test.result;
    expect(reply?.language).toBe("ru");
    expect(test.fetch.mock.calls[0][1].headers.Accept).toBe(type);
    const source = vi.fn(), timing = vi.fn();
    test.send.enqueue(Uint8Array.of(0, 32));
    test.send.close();
    const stream = await audio.pcm(test.play.signal, reply!, source, timing);
    await new Response(stream).arrayBuffer();
    expect(source).toHaveBeenCalledWith("prepared");
    expect(timing.mock.calls[0][0]).toEqual({ voiced: 3, lead: 0, parts: 2, hits: 2 });
    await expect(audio.pcm(test.play.signal, reply!)).rejects.toThrow();
    expect(test.fetch).toHaveBeenCalledOnce();
  });

  it.each([
    ["answer skipped turn zero", ringing, answer, { ...after, sequence: 1 }],
    ["answer out of order", before, answer, { ...opening, sequence: 2 }],
    ["missing speech turn", before, typed, { ...opening, sequence: 2 }],
    ["unverified source", before, typed, { ...after, reply: { ...after.reply, citation: {} } }],
    ["operator transfer", before, dtmf, { ...final, state: "transferring" }],
    ["invalid closing reason", before, action, { ...final, reason: "hangup" }],
    ["invalid closing status", before, typed, { ...final, reply: { ...final.reply, status: "waiting" } }],
    ["closed free call", before, event, final],
  ] as const)("rejects an invalid combined response for %s", async (_name, state, input, response) => {
    const test = pending(JSON.stringify(response) + "\n", input, state);
    await expect(test.result).rejects.toThrow();
    expect(test.cancel).toHaveBeenCalledOnce();
    expect(test.fetch).toHaveBeenCalledOnce();
  });

  it.each(["overlap", "unknown;hits=1", "live;" + "x".repeat(261)])(
    "does not replay malformed guided source metadata (%#)", async line => {
      const test = pending(header + line + "\n", typed);
      const { reply } = await test.result;
      await expect(audio.pcm(test.play.signal, reply!)).rejects.toThrow();
      expect(test.cancel).toHaveBeenCalledOnce();
      expect(test.fetch).toHaveBeenCalledOnce();
    });

  it("cancels while waiting for guided audio and never resubmits the turn", async () => {
    const test = pending(header + "live;start=1;", typed);
    const { reply } = await test.result;
    const stream = audio.pcm(test.play.signal, reply!);
    test.play.abort();
    await expect(stream).rejects.toThrow();
    expect(test.cancel).toHaveBeenCalledOnce();
    expect(test.fetch).toHaveBeenCalledOnce();
  });
  it("delivers UTF-8 text before the source, then only PCM, with a single event and no replay", async () => {
    const test = pending("");
    for (const byte of encode(header)) test.send.enqueue(Uint8Array.of(byte));
    const { reply } = await test.result;
    expect(reply).toEqual(after.reply);
    expect(test.fetch.mock.calls[0][1].headers.Accept).toBe(type);
    const source = vi.fn();
    const start = audio.pcm(test.play.signal, reply!, source);
    test.send.enqueue(encode("over"));
    test.send.enqueue(Uint8Array.of(...encode("lap\n"), 10));
    const stream = await start;
    expect(source).toHaveBeenCalledWith("overlap");
    const reader = stream!.getReader();
    expect((await reader.read()).value).toEqual(Uint8Array.of(10));
    test.send.enqueue(Uint8Array.of(0, 255, 10));
    test.send.close();
    expect((await reader.read()).value).toEqual(Uint8Array.of(0, 255, 10));
    expect((await reader.read()).done).toBe(true);
    await expect(audio.pcm(test.play.signal, reply!)).rejects.toThrow();
    expect(test.fetch).toHaveBeenCalledOnce();
  });
  it.each([true, false])("supports JSON and /speak when streamSpeech is %s", async streaming => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(after), {
      headers: { "Content-Type": "application/json; charset=utf-8" },
    })).mockResolvedValueOnce(new Response(Uint8Array.of(10, 0), {
      headers: { "Content-Type": "application/octet-stream", "X-Studio-Speech": "prepared" },
    }));
    vi.stubGlobal("fetch", fetch);
    const { signal } = new AbortController();
    const { reply } = await phone.event(signal, before, { ...event, streamSpeech: streaming });
    expect(fetch.mock.calls[0][1].headers.Accept).toBe(streaming ? type : undefined);
    const source = vi.fn();
    const stream = await audio.pcm(signal, reply!, source);
    expect(stream).toBeDefined();
    expect(source).toHaveBeenCalledWith("prepared");
    expect(fetch.mock.calls[1][0]).toMatch(/\/speak$/);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it.each([
    ["invalid JSON", "{\n"], ["oversize", "a".repeat(65537)],
    ["wrong call", JSON.stringify({ ...after, sessionId: "stale" }) + "\n"],
    ["wrong sequence", JSON.stringify({ ...after, sequence: 1 }) + "\n"],
    ["wrong reply", JSON.stringify({ ...after, reply: { ...after.reply, sessionId: "other" } }) + "\n"],
    ["wrong turn", JSON.stringify({ ...after, reply: { ...after.reply, turn: 2 } }) + "\n"],
    ["skipped turn", JSON.stringify({ ...after, turns: 2, reply: { ...after.reply, turn: 2 } }) + "\n"],
  ])("cancels the body on %s without retrying", async (_, prefix) => {
    const test = pending(prefix);
    await expect(test.result).rejects.toThrow();
    expect(test.cancel).toHaveBeenCalledOnce();
    expect(test.fetch).toHaveBeenCalledOnce();
  });
  it("rejects another agent and refuses a second claim", async () => {
    const test = pending(header + "live\n");
    const { reply } = await test.result;
    const other = studioChatApi(settings, { ...agent, id: "other" });
    await expect(other.pcm(test.play.signal, reply!)).rejects.toThrow();
    await expect(audio.pcm(test.play.signal, reply!)).rejects.toThrow();
    expect(test.cancel).toHaveBeenCalledOnce();
    expect(test.fetch).toHaveBeenCalledOnce();
  });
  it("keeps the confirmed reply when Pocket times out and never retries the request", async () => {
    const test = pending(header + "timeout\n");
    const { reply } = await test.result;
    const source = vi.fn();
    await expect(audio.pcm(test.play.signal, reply!, source)).rejects.toBeInstanceOf(PhoneAudioTimeout);
    expect(reply).toEqual(after.reply);
    expect(source).not.toHaveBeenCalled();
    await expect(audio.pcm(test.play.signal, reply!)).rejects.toThrow();
    expect(test.fetch).toHaveBeenCalledOnce();
    expect(test.cancel).toHaveBeenCalledOnce();
  });
  it("rejects unknown source without playing or requesting replacement audio", async () => {
    const test = pending(header + "bad\n");
    const { reply } = await test.result;
    const source = vi.fn();
    await expect(audio.pcm(test.play.signal, reply!, source)).rejects.toThrow();
    expect(source).not.toHaveBeenCalled();
    expect(test.cancel).toHaveBeenCalledOnce();
    expect(test.fetch).toHaveBeenCalledOnce();
  });
  it("releases unclaimed responses", async () => {
    vi.useFakeTimers();
    const test = pending(header);
    const { reply } = await test.result;
    vi.advanceTimersByTime(10_001);
    expect(test.cancel).toHaveBeenCalledOnce();
    await expect(audio.pcm(test.play.signal, reply!)).rejects.toThrow();
    expect(test.fetch).toHaveBeenCalledOnce();
  });
  it("aborts a partial header", async () => {
    const test = pending("{");
    test.request.abort();
    await expect(test.result).rejects.toMatchObject({ name: "AbortError" });
    expect(test.cancel).toHaveBeenCalledOnce();
  });
  it("aborts playback while awaiting the source", async () => {
    const test = pending(header);
    const { reply } = await test.result;
    const start = audio.pcm(test.play.signal, reply!);
    test.play.abort();
    await expect(start).rejects.toMatchObject({ name: "AbortError" });
    expect(test.cancel).toHaveBeenCalledOnce();
  });
  it("propagates cancellation from the audio reader to the event", async () => {
    const test = pending(header + "live\n");
    const { reply } = await test.result;
    const stream = await audio.pcm(test.play.signal, reply!);
    await stream!.cancel();
    expect(test.cancel).toHaveBeenCalledOnce();
  });
  it.each([0, 1, 4_320_002])("rejects invalid PCM length %d", async length => {
    const test = pending(header + "prepared\n");
    test.send.enqueue(new Uint8Array(length));
    test.send.close();
    const { reply } = await test.result;
    const stream = await audio.pcm(test.play.signal, reply!);
    await expect(new Response(stream).arrayBuffer()).rejects.toThrow();
    expect(test.fetch).toHaveBeenCalledOnce();
  });
});

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openAsr, type PrepareServerFinal } from "./studioAsr";
import { checkPhone, recentChecks } from "./StudioPhoneCheck";
import { samplesOf } from "./studioSpeechCheck";
import type { StudioAgent } from "./agentStudioApi";
import { studioPhoneApi } from "./studioPhoneApi";
import { studioChatApi } from "./studioChatApi";

vi.mock("./studioSpeechCheck", async importOriginal => ({
  ...await importOriginal<typeof import("./studioSpeechCheck")>(), samplesOf: vi.fn(),
}));

vi.mock("./studioAsr", () => ({ openAsr: vi.fn() }));

function setup(source = "prepared", speechLeadMs?: number) {
  const signal = new AbortController();
  const state = { sessionId: "lab", state: "connected", reply: { sessionId: "lab", turn: 0 } };
  const event = vi.fn().mockResolvedValueOnce(state).mockResolvedValueOnce({
    ...state, speechLeadMs, earlyModelStatus: "discarded", earlyModelReason: "partialChanged", earlyModelChange: "punctuation",
    earlyModelTrigger: "pause", earlyModelPauseMs: 260, modelLeadMs: 310,
    reply: { source: "llm", messages: ["Welcome"], visitorEcho: "Hello", llmMs: 34, turn: 1 }
  });
  const start = vi.fn().mockResolvedValue({ sessionId: "lab", state: "ringing" });
  const close = vi.fn().mockResolvedValue(undefined);
  const speak = vi.fn().mockResolvedValue(new Blob(["fixture"]));
  const listen = vi.fn().mockResolvedValue({ticket:"probe-token"});
  const transcribe = vi.fn();
  const push = vi.fn();
  const finish = vi.fn().mockImplementation(async () => {
    vi.advanceTimersByTime(55);
    return "Hello";
  });
  vi.mocked(openAsr).mockReset().mockReturnValue({ push, finish });
  const pcm = vi.fn((_signal, _reply, identify) => {
    identify(source);
    vi.advanceTimersByTime(65);
    return new ReadableStream<Uint8Array>({ start(c) {
      c.enqueue(new Uint8Array(new Int16Array(960).fill(2000).buffer));
      c.close();
    } });
  });
  const stage = vi.fn();
  vi.mocked(samplesOf).mockReset().mockResolvedValue(Float32Array.from({length: 3200}, (_, i) => .1 * Math.sin(i * .18)));
  const run = async (route?: string, streamSpeech = false, earlyModel = false,
      probe?: Parameters<typeof checkPhone>[10], cache?: Parameters<typeof checkPhone>[11], workflowRevision?: number,
      workflowOptions?: Parameters<typeof checkPhone>[13]) => {
    const pending = checkPhone({ start, event, close }, { speak, transcribe, pcm, listen } as unknown as Parameters<typeof checkPhone>[1],
      2, "en", !!route, signal.signal, stage, route, streamSpeech, earlyModel, probe, cache, workflowRevision, workflowOptions);
    void pending.catch(() => {});
    await vi.runAllTimersAsync();
    return pending;
  };
  return { run, signal, start, event, close, speak, listen, transcribe, stage, pcm, push, finish };
}

describe("phone service check", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const route = "openrouter/google/gemini-3.5-flash-lite";
  const listenId = "af2d5acf-54bc-4409-b258-e758cd11d57e";
  it("runs a guided device probe without model flags and requests audio only for the workflow reply", async () => {
    const test = setup();
    test.finish.mockImplementationOnce(async (prepare: PrepareServerFinal) => {
      prepare(listenId)!();
      return "My laptop is overheating.";
    });
    const result = await test.run(route, true, true, "greeting", {}, 4);
    expect(test.start.mock.calls[0][1]).toEqual({
      mode: "workflow", agentRevision: 2, workflowRevision: 4, direction: "inbound",
      language: "en", voiceConsent: true, quickProbe: "deviceIssue",
    });
    expect(test.event.mock.calls.map(call => call[2])).toEqual([
      { kind: "answer" },
      { kind: "speech", listenId, streamSpeech: true, preSpeak: true },
    ]);
    expect(test.speak).toHaveBeenCalledOnce();
    expect(test.pcm).toHaveBeenCalledOnce();
    expect(test.close).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ usedModel: false, model: 0, mismatch: false });
    expect(result.earlyModelStatus).toBeUndefined();
  });
  it("passes the actual recognized words on a guided probe without a direct ASR final", async () => {
    const test = setup();
    test.finish.mockResolvedValueOnce("Actual final words");
    const result = await test.run(undefined, false, false, undefined, undefined, 4);
    expect(test.event.mock.calls[1][2]).toEqual({ kind: "speech", value: "Actual final words", preSpeak: true });
    expect(result.mismatch).toBe(true);
  });
  it.each([["hy", "Նոթբուքս շատ է տաքանում։"], ["ru", "Ноутбук сильно нагревается."]] as const)(
    "compares the device issue to the localized %s phrase", async (language, text) => {
      const test = setup();
      test.finish.mockResolvedValueOnce(text);
      const pending = checkPhone({ start: test.start, event: test.event, close: test.close },
        { listen: test.listen, speak: test.speak, pcm: test.pcm } as unknown as Parameters<typeof checkPhone>[1],
        2, language, false, test.signal.signal, test.stage, undefined, false, false, undefined, {}, 4);
      await vi.runAllTimersAsync();
      expect((await pending).mismatch).toBe(false);
      expect(test.event.mock.calls[1][2].value).toBe(text);
    });
  it("isolates replay audio by mode and workflow revision even with the same device phrase", async () => {
    const cache = {};
    const free = setup();
    await free.run(route, true, false, "deviceIssue", cache);
    expect(free.start.mock.calls[0][1]).toMatchObject({ mode: "conversation", useLlm: true, quickProbe: "deviceIssue" });
    for (const [revision, reused] of [[4, false], [4, true], [5, false]] as const) {
      const test = setup();
      const result = await test.run(undefined, false, false, undefined, cache, revision);
      expect(result.reusedInput).toBe(reused);
      expect(test.speak).toHaveBeenCalledTimes(reused ? 0 : 1);
    }
  });
  it("uses the actual transcript and streams a hybrid fallback even when no ASR id is available", async () => {
    const cache = {};
    const guided = setup();
    await guided.run(undefined, false, false, undefined, cache, 4);
    const test = setup();
    test.finish.mockResolvedValueOnce("Actual final words");
    const result = await test.run(route, true, true, "greeting", cache, 4, { hybrid: true, prepareWorkflow: true });
    expect(test.start.mock.calls[0][1]).toEqual({
      mode: "hybrid", agentRevision: 2, workflowRevision: 4, direction: "inbound",
      language: "en", voiceConsent: true, quickProbe: "deviceIssue", useLlm: true, externalConsent: true,
      consentRoute: route, earlyModel: true, prepareWorkflow: true,
    });
    expect(test.event.mock.calls[1][2]).toEqual({
      kind: "speech", value: "Actual final words", preSpeak: true, streamSpeech: true,
    });
    expect(result).toMatchObject({ usedModel: true, model: 34, reusedInput: false, mismatch: true,
      earlyModelStatus: "discarded", earlyModelReason: "partialChanged", modelLeadMs: 310 });
  });
  it.each([[undefined, true, 4], ["other", true, 4], [route, false, 4], [route, true, undefined], [route, true, 0]] as const)(
    "rejects an unauthorized hybrid check before start (%s, %s, %s)", async (consented, stream, revision) => {
      const test = setup();
      await expect(test.run(consented, stream, false, undefined, {}, revision, { hybrid: true })).rejects.toThrow("Invalid hybrid check");
      expect(test.start).not.toHaveBeenCalled();
    });
  it.each([undefined, 4])("keeps the detailed issue exclusive to hybrid checks with workflow %s", async revision => {
    const test = setup();
    await expect(test.run(route, true, true, "detailedIssue", {}, revision)).rejects.toThrow("Detailed check requires hybrid mode");
    expect(test.start).not.toHaveBeenCalled();
  });

  it("counts only sub-second checks in the latest ten attempts, retaining slow and failed checks", () => {
    const history = recentChecks(recentChecks(recentChecks([], 999), 1000));
    expect(history).toEqual([true, false, false]);
    let latest = history;
    for (let i = 0; i < 8; i++) latest = recentChecks(latest, 1500);
    expect(latest).toEqual(Array(10).fill(false));
  });
  it("warms with explicit server support and measures readiness before replay without delaying speech", async () => {
    const test = setup();
    const claim = vi.fn();
    const relay = { contextMs: null, upstreamReadyMs: 87, packets: 11, audioMs: 880, maxPacketMs: 80,
      partialsBeforeStop: 0, partialsAfterStop: 0, firstPartialAudioMs: null,
      firstPartialFromStopMs: null, stopToFinalMs: 12, finalToDoneMs: 2 };
    test.listen.mockResolvedValueOnce({ticket:"warm",canWarmDuringPlayback:true});
    vi.mocked(openAsr).mockImplementationOnce(() => {
      const began = performance.now();
      return {push:test.push, finish:test.finish, claim, readyAt:began+200, stopSentAt:began+1380, relay};
    });
    test.speak.mockImplementationOnce(async () => {
      await Promise.resolve();
      expect(openAsr).toHaveBeenCalledOnce();
      expect(test.push).not.toHaveBeenCalled();
      expect(claim).not.toHaveBeenCalled();
      vi.advanceTimersByTime(500);
      return new Blob(["fixture"]);
    });
    const report = await test.run();
    expect(test.listen).toHaveBeenCalledOnce();
    expect(openAsr).toHaveBeenCalledOnce();
    expect(claim).toHaveBeenCalledOnce();
    expect(report.asrTiming).toEqual({setupMs:-300, stopWait:0, finalWait:55});
    expect(report.relay).toEqual(relay);
    expect(vi.mocked(openAsr).mock.calls[0][2].aborted).toBe(true);
  });

  it("never reuses a redeemed ticket after an idle warm socket expires", async () => {
    const test = setup();
    test.listen.mockResolvedValueOnce({ticket:"warm",canWarmDuringPlayback:true});
    test.speak.mockImplementationOnce(async () => {
      await Promise.resolve();
      vi.mocked(openAsr).mock.calls[0][6]!();
      return new Blob(["fixture"]);
    });
    await test.run();
    expect(openAsr).toHaveBeenCalledTimes(2);
    expect(vi.mocked(openAsr).mock.calls[1][7]?.prefetch).toBeUndefined();
    expect(test.finish).toHaveBeenCalledOnce();
  });

  it("closes an already open warm connection if synthesis fails", async () => {
    const test = setup();
    test.listen.mockResolvedValueOnce({ticket:"warm",canWarmDuringPlayback:true});
    test.speak.mockImplementationOnce(async () => { await Promise.resolve(); throw new Error("No clip"); });
    await expect(test.run()).rejects.toThrow("No clip");
    expect(vi.mocked(openAsr).mock.calls[0][2].aborted).toBe(true);
    expect(test.push).not.toHaveBeenCalled();
    expect(test.event).toHaveBeenCalledOnce();
  });

  it("only requests the ticket during synthesis and redeems once the clip is local", async () => {
    const test = setup();
    const grant = Promise.resolve({ ticket: "prepared" });
    test.listen.mockReturnValueOnce(grant);
    test.speak.mockImplementationOnce(async () => {
      expect(test.listen).toHaveBeenCalledOnce();
      expect(openAsr).not.toHaveBeenCalled();
      vi.advanceTimersByTime(500);
      return new Blob(["fixture"]);
    });
    const report = await test.run();
    const options = vi.mocked(openAsr).mock.calls[0][7]!;
    expect(options.prefetch?.grant).toBe(grant);
    expect(test.listen).toHaveBeenCalledOnce();
    expect(report.segmentMs).toBe(200);
    expect(report.draftMs).toBeUndefined();
    expect(report.pause).toBe(680);
  });
  it("aborts a pending listen ticket if synthesis fails and never opens a socket", async () => {
    const test = setup();
    test.listen.mockImplementationOnce((s: AbortSignal) => new Promise((_, reject) => {
      s.addEventListener("abort", () => reject(s.reason));
    }));
    test.speak.mockRejectedValueOnce(new Error("No opening audio"));
    await expect(test.run()).rejects.toThrow("No opening audio");
    expect(test.listen.mock.calls[0][0].aborted).toBe(true);
    expect(openAsr).not.toHaveBeenCalled();
    expect(test.close).toHaveBeenCalledOnce();
  });
  it.each(["repeat", "expired", "other probe", "agent greeting"])(
    "replays identical PCM only for a recent fixed test phrase (%s)", async mode => {
      const cache = {};
      const first = setup();
      const source = await first.run(route, true, false, "greeting", cache);
      expect(source.reusedInput).toBe(false);
      expect(source.mismatch).toBe(false);
      if (mode === "expired") await vi.advanceTimersByTimeAsync(120001);
      const second = setup();
      second.finish.mockResolvedValueOnce("Hello, av");
      const probe = mode === "other probe" ? "soundCheck" : mode === "agent greeting" ? undefined : "greeting";
      const result = await second.run(route, true, false, probe, cache);
      expect(result.mismatch).toBe(mode !== "agent greeting");
      expect(result.reusedInput).toBe(mode === "repeat");
      expect(second.speak).toHaveBeenCalledTimes(mode === "repeat" ? 0 : 1);
      expect(second.listen).toHaveBeenCalledOnce();
      expect(second.event.mock.calls[1][2].value).toBe("Hello, av");
      if (mode === "repeat") expect(second.push.mock.calls).toEqual(first.push.mock.calls);
    });
  it("accepts the Armenian ew spelling, reports extra words and keeps the actual transcript", async () => {
    for (const text of ["Բարեւ ձեզ։", "Բարև ձեզ", "Բարեւ ձեզ, ավ"]) {
      const test = setup();
      test.finish.mockResolvedValueOnce(text);
      const pending = checkPhone({start:test.start, event:test.event, close:test.close},
        {listen:test.listen, speak:test.speak, pcm:test.pcm} as unknown as Parameters<typeof checkPhone>[1],
        2, "hy", true, test.signal.signal, test.stage, route, true, false, "greeting");
      await vi.runAllTimersAsync();
      expect((await pending).mismatch).toBe(text.endsWith("ավ"));
      expect(test.event.mock.calls[1][2].value).toBe(text);
    }
  });
  it("starts connecting before replay, without pausing speech for a slow handshake", async () => {
    const test = setup();
    let startAt = 0;
    let firstPcm = 0;
    let endedAt = 0;
    vi.mocked(openAsr).mockImplementationOnce(() => {
      startAt = performance.now();
      return {
        openedAt: startAt, readyAt: startAt + 950, stopSentAt: startAt + 950,
        push: () => { if (!firstPcm) firstPcm = performance.now(); },
        finish: async () => {
          endedAt = performance.now();
          vi.advanceTimersByTime(325);
          return "Hello";
        }
      };
    });
    const report = await test.run(route, true);
    expect(firstPcm - startAt).toBe(80);
    expect(endedAt - startAt).toBe(880);
    expect(report.asrTiming).toEqual({ setupMs: 950, stopWait: 70, finalWait: 255 });
    expect(report.stt).toBe(325);
    expect(report.first).toBe(report.pause + report.stt + report.turn + report.tts);
    expect(openAsr).toHaveBeenCalledOnce();
    expect(vi.mocked(openAsr).mock.calls[0][2].aborted).toBe(true);
  });
  it("releases a silent preconnection without submitting an unconfirmed onset", async () => {
    const test = setup();
    const click = new Float32Array(3200);
    click[40] = .9;
    vi.mocked(samplesOf).mockResolvedValueOnce(click);
    await expect(test.run()).rejects.toThrow("No speech");
    expect(test.push).not.toHaveBeenCalled();
    expect(test.finish).not.toHaveBeenCalled();
    expect(vi.mocked(openAsr).mock.calls[0][2].aborted).toBe(true);
    expect(test.event).toHaveBeenCalledOnce();
    expect(test.close).toHaveBeenCalledOnce();
  });
  it("uses the response that arrived before the final, without a second event or a second copy of the text", async () => {
    const test = setup();
    test.finish.mockImplementationOnce(async (prepare: PrepareServerFinal) => {
      prepare(listenId)!();
      expect(test.event.mock.calls[1][2]).toEqual({ kind: "speech", listenId, streamSpeech: true });
      await Promise.resolve();
      expect(test.pcm).not.toHaveBeenCalled();
      vi.advanceTimersByTime(55);
      return "Hello";
    });
    const report = await test.run(route, true, true);
    expect(report).toMatchObject({ heard: "Hello", stt: 55, turn: 0, fallback: false });
    expect(test.event).toHaveBeenCalledTimes(2);
    expect(test.transcribe).not.toHaveBeenCalled();
    expect(test.close).toHaveBeenCalledOnce();
  });
  it.each(["socket", "request", "cancel"])("aborts a direct turn on %s failure without retry", async failure => {
    const test = setup();
    if (failure === "request") test.event.mockReset()
      .mockResolvedValueOnce({ sessionId: "lab", state: "connected", reply: { sessionId: "lab", turn: 0 } })
      .mockRejectedValueOnce(new Error("Lost HTTP response"));
    test.finish.mockImplementationOnce(async (prepare: PrepareServerFinal) => {
      prepare(listenId)!();
      if (failure === "socket") throw new Error("Lost final");
      if (failure === "cancel") test.signal.abort();
      await new Promise(resolve => setTimeout(resolve, 20));
      return "Hello";
    });
    await expect(test.run(route, true, true)).rejects.toBeDefined();
    expect(test.event).toHaveBeenCalledTimes(2);
    expect(test.event.mock.calls[1][0].aborted).toBe(true);
    expect(test.transcribe).not.toHaveBeenCalled();
    expect(test.pcm).not.toHaveBeenCalled();
    expect(test.close).toHaveBeenCalledOnce();
  });
  it.each(["prepared", "live", "overlap"])("measures a combined %s reply with no second speech request", async source => {
    const test = setup();
    const settings = { baseUrl: "https://studio.invalid", companyId: "1", userId: 8, userRole: "Admin", accessToken: "", apiToken: "" };
    const agent = { id: "desk", companyId: 1, revision: 2 } as StudioAgent;
    const before = { sessionId: "lab", state: "connected", direction: "inbound", sequence: 1, turns: 0,
      talkMs: 1, ringMs: 100, remainingMs: 10000, reply: { sessionId: "lab", turn: 0 } };
    const after = { ...before, sequence: 2, turns: 1, speechLeadMs: 25,
      earlyModelStatus: "reused", earlyModelReason: "exact", modelLeadMs: 240, earlyModelTrigger: "final", earlyModelPauseMs: 480,
      reply: { sessionId: "lab", turn: 1, source: "llm", messages: ["Welcome"], llmMs: 20 } };
    const fetch = vi.fn().mockImplementation(async () => {
      vi.advanceTimersByTime(40);
      return new Response(new ReadableStream<Uint8Array>({ start(controller) {
        controller.enqueue(new TextEncoder().encode(JSON.stringify(after) + "\n"));
        setTimeout(() => {
          controller.enqueue(new TextEncoder().encode(source + "\n"));
          controller.enqueue(new Uint8Array(new Int16Array(960).fill(2000).buffer));
          controller.close();
        }, 65);
      } }), { headers: { "Content-Type": "application/vnd.satisfai.phone-pcm" } });
    });
    vi.stubGlobal("fetch", fetch);
    test.event.mockReset().mockResolvedValueOnce(before).mockImplementationOnce(studioPhoneApi(settings, agent).event);
    const pending = checkPhone({ start: test.start, event: test.event, close: test.close },
      { ...studioChatApi(settings, agent), speak: test.speak, listen: test.listen }, 2, "en", true, test.signal.signal,
      test.stage, "openrouter/google/gemini-3.5-flash-lite", true, true);
    await vi.runAllTimersAsync();
    const report = await pending;
    expect(report).toMatchObject({ combined: true, turn: 40, tts: 65, cached: source === "prepared" });
    expect(report).toMatchObject({ earlyModelStatus: "reused", earlyModelReason: "exact",
      earlyModelTrigger: "final", earlyModelPauseMs: 480, modelLeadMs: 240 });
    expect(report.speechLeadMs).toBe(source === "overlap" ? 25 : undefined);
    expect(report.first).toBe(report.pause + report.stt + report.turn + report.tts);
    expect(fetch).toHaveBeenCalledOnce();
    expect(test.speak).toHaveBeenCalledOnce();
    expect(test.close).toHaveBeenCalledOnce();
  });
  it("streams one turn and measures from the last speech frame without a microphone", async () => {
    const test = setup();
    const report = await test.run();
    expect(report).toMatchObject({ heard: "Hello", usedModel: true, model: 34, answer: "Welcome",
      pause: 680, stt: 55, tts: 65, cached: true, fallback: false });
    expect(report.first).toBe(report.pause + report.stt + report.turn + report.tts);
    expect(test.start).toHaveBeenCalledWith(test.signal.signal, expect.objectContaining({
      mode: "conversation", externalConsent: false, workflowRevision: 0, agentRevision: 2, useLlm: true
    }));
    expect(test.event).toHaveBeenLastCalledWith(test.signal.signal, expect.anything(), { kind: "speech", value: "Hello" });
    expect(test.push.mock.calls.length).toBeGreaterThan(1);
    expect(test.finish).toHaveBeenCalledOnce();
    expect(test.transcribe).not.toHaveBeenCalled();
    expect(test.speak).toHaveBeenCalledOnce();
    expect(test.pcm).toHaveBeenCalledOnce();
    expect(test.close).toHaveBeenCalledWith("lab");
  });
  it("keeps both sentences in a single recognition stream and times from the second one", async () => {
    const test = setup();
    const words = Float32Array.from({length: 30 * 320}, (_, i) => .1 * Math.sin(i * .18));
    const samples = new Float32Array(200 * 320);
    samples.set(words);
    samples.set(words, 70 * 320); // 800 ms gap followed by another sentence and 2 s of silence
    vi.mocked(samplesOf).mockResolvedValueOnce(samples);
    const report = await test.run();
    expect(openAsr).toHaveBeenCalledOnce();
    expect(test.finish).toHaveBeenCalledOnce();
    expect(test.event).toHaveBeenCalledTimes(2);
    const sent = test.push.mock.calls.reduce((bytes, [frame]) => bytes + frame.byteLength, 0);
    expect(sent).toBe((100 + report.pause / 20) * 640);
    expect(report.pause).toBe(480);
    expect(report.first).toBe(report.pause + report.stt + report.turn + report.tts);
  });
  it("binds the diagnostic to the approved external route", async () => {
    const test = setup();
    const consentRoute = "openrouter/google/gemini-3.5-flash-lite";
    await test.run(consentRoute, true);
    expect(test.start).toHaveBeenCalledWith(test.signal.signal, expect.objectContaining({
      useLlm: true, externalConsent: true, consentRoute
    }));
    expect(test.start.mock.calls[0][1]).not.toHaveProperty("streamSpeech");
    expect(test.start.mock.calls[0][1]).not.toHaveProperty("earlyModel");
    expect(test.event.mock.calls[0][2]).toEqual({ kind: "answer" });
    expect(test.event.mock.calls[1][2]).toEqual({ kind: "speech", value: "Hello", streamSpeech: true });
  });
  it.each([
    [undefined, true],
    ["other", true],
    ["openrouter/google/gemini-3.5-flash-lite", false],
  ] as const)("omits early generation on ineligible route %s with streaming %s", async (route, stream) => {
    const test = setup();
    const report = await test.run(route, stream, true);
    expect(test.finish.mock.calls[0][0]).toBeUndefined();
    expect(test.start.mock.calls[0][1]).not.toHaveProperty("earlyModel");
    expect(report.earlyModelStatus).toBeUndefined();
    expect(report.earlyModelReason).toBeUndefined();
    expect(report.earlyModelChange).toBeUndefined();
    expect(report.earlyModelTrigger).toBeUndefined();
    expect(report.earlyModelPauseMs).toBeUndefined();
    expect(report.modelLeadMs).toBeUndefined();
  });
  it.each([
    ["overlap", 25, 25], ["overlap", 0, 0], ["live", 25, undefined], ["prepared", 25, undefined]
  ] as const)("counts only post-reply wait for %s audio with a %d ms lead", async (source, lead, expected) => {
    const test = setup(source, lead);
    const report = await test.run("openrouter/google/gemini-3.5-flash-lite", true);
    expect(report.speechLeadMs).toBe(expected);
    expect(report.cached).toBe(source === "prepared");
    expect(report.tts).toBe(65);
    expect(report.first).toBe(report.pause + report.stt + report.turn + 65);
    expect(test.pcm).toHaveBeenCalledOnce();
  });
  it("does not submit a turn if cancelled during recognition", async () => {
    const test = setup();
    test.finish.mockImplementationOnce(async () => { test.signal.abort(); return "Hello"; });
    await expect(test.run()).rejects.toMatchObject({ name: "AbortError" });
    expect(test.event).toHaveBeenCalledOnce();
    expect(test.close).toHaveBeenCalledOnce();
  });
  it("reports a transport fallback and never submits a partial", async () => {
    const test = setup();
    vi.mocked(openAsr).mockImplementationOnce((_api, _opening, _signal, partial, allow, fallback) => {
      expect(allow).toBe(true);
      partial("Draft");
      fallback?.();
      return { push: test.push, finish: test.finish };
    });
    await expect(test.run()).resolves.toMatchObject({ fallback: true });
    expect(test.event).toHaveBeenCalledTimes(2);
    expect(test.event.mock.calls[1][2].value).toBe("Hello");
  });
  it("does not retry recognition or send a turn after a refusal", async () => {
    const test = setup();
    test.finish.mockRejectedValueOnce(new Error("Forbidden"));
    await expect(test.run()).rejects.toThrow("Forbidden");
    expect(test.transcribe).not.toHaveBeenCalled();
    expect(test.event).toHaveBeenCalledOnce();
    expect(test.pcm).not.toHaveBeenCalled();
    expect(test.close).toHaveBeenCalledOnce();
  });
  it("does not count a silent reply as success", async () => {
    const test = setup();
    test.pcm.mockReturnValueOnce(new ReadableStream<Uint8Array>({ start(c) {
      c.enqueue(new Uint8Array(1920)); c.close();
    } }));
    await expect(test.run()).rejects.toThrow("Silent reply");
    expect(test.close).toHaveBeenCalledOnce();
  });
});

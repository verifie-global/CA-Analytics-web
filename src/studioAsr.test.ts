import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudioError } from "./agentStudioApi";
import { openAsr } from "./studioAsr";
import type { ChatReply, studioChatApi } from "./studioChatApi";

let ws: FakeSocket | undefined;
class FakeSocket {
  static OPEN = 1;
  readyState = FakeSocket.OPEN;
  onmessage: ((e: {data: string}) => void) | null = null;
  onclose: ((e: {code: number}) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: (Uint8Array | string)[] = [];
  close = vi.fn();
  constructor(readonly url: string, readonly protocols: string[]) { ws = this; }
  send(data: Uint8Array | string) {
    this.sent.push(typeof data === "string" ? data : data.slice());
  }
  event(message: object) { this.onmessage?.({data:JSON.stringify(message)}); }
}

const answer = {sessionId:"first",turn:4} as ChatReply;
const frame = () => new Uint8Array(3200).fill(17);
const url = "wss://studio.invalid/chat/stream";
const listenId = "af2d5acf-54bc-4409-b258-e758cd11d57e";
function setup(id?: string) {
  const controller = new AbortController();
  const partial = vi.fn();
  const listen = vi.fn(async (_signal: AbortSignal, _answer: ChatReply) => ({ticket:"short_test-1", listenId:id}));
  const transcribe = vi.fn(async (_signal: AbortSignal, _answer: ChatReply, _audio: Blob) => ({text:"http result"}));
  const api = {listen, streamUrl: () => url, transcribe} as unknown as ReturnType<typeof studioChatApi>;
  const start = () => openAsr(api, answer, controller.signal, partial);
  return {start, controller, listen, transcribe, partial, api};
}

beforeEach(() => { ws = undefined; vi.useFakeTimers(); vi.stubGlobal("WebSocket", FakeSocket); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("Studio streaming ASR", () => {
  const metrics = {
    contextMs: 320, upstreamReadyMs: 145, audioMs: 100, packets: 2, maxPacketMs: 80,
    partialsBeforeStop: 1, partialsAfterStop: 0, firstPartialAudioMs: 80,
    firstPartialFromStopMs: -25, stopToFinalMs: 15, finalToDoneMs: 1,
  };

  it.each([true, false])("forwards only bounded phone partial offsets, without trusting their text (phone=%s)", async phone => {
    const {api, controller, partial} = setup();
    const input = openAsr(api, answer, controller.signal, partial, true, undefined, undefined, phone ? {} : undefined);
    await vi.advanceTimersByTimeAsync(0);
    ws!.event({type:"ready"});
    ws!.event({type:"partial", text:"empty", endMs:20});
    expect(partial).not.toHaveBeenCalled();
    input.push(frame());
    for (const endMs of [undefined, null, 0, -1, "20", 60.1, 101]) {
      ws!.event({type:"partial", text:"draft", endMs});
      expect(partial).toHaveBeenLastCalledWith("draft");
    }
    ws!.event({type:"partial", text:"draft", endMs:100, privateData:"ignore"});
    expect(partial.mock.calls.at(-1)).toEqual(phone ? ["draft",100] : ["draft"]);
    const result = input.finish();
    ws!.event({type:"final", text:"different final"});
    await expect(result).resolves.toBe("different final");
  });

  it.each(["connecting", "ready"])("claims a %s phone stream and keeps only final timing fields", async stage => {
    const {api, controller, partial} = setup();
    const idle = vi.fn();
    const input = openAsr(api, answer, controller.signal, partial, true, undefined, idle, {});
    await vi.advanceTimersByTimeAsync(0);
    if (stage === "connecting") input.claim!();
    ws!.event({type:"ready"});
    if (stage === "ready") input.claim!();
    await vi.advanceTimersByTimeAsync(2600);
    expect(idle).not.toHaveBeenCalled();
    input.push(frame());
    ws!.event({type:"partial", text:"Hi", asrTiming:metrics});
    expect(input.relay).toBeUndefined();
    const result = input.finish();
    ws!.event({type:"final", text:"Hello", asrTiming:{...metrics, raw:"private"}});
    await expect(result).resolves.toBe("Hello");
    expect(input.relay).toEqual(metrics);
  });

  it.each([0, -14])("retains the last partial at %i ms without filling a missing offset", async lastBeforeStopFromStopMs => {
    const {api, controller, partial} = setup();
    const input = openAsr(api, answer, controller.signal, partial, true, undefined, undefined, {});
    await vi.advanceTimersByTimeAsync(0);
    ws!.event({type:"ready"});
    input.push(frame());
    const result = input.finish();
    const timing = {...metrics, partialsBeforeStop: 2, partialsAfterStop: 1, lastBeforeStopFromStopMs,
      lastBeforeStopAudioMs: lastBeforeStopFromStopMs === 0 ? null : 100};
    ws!.event({type:"final", text:"Hello", asrTiming:{...timing, lastPartialText:"private"}});
    await expect(result).resolves.toBe("Hello");
    expect(input.relay).toEqual(timing);
  });

  it.each([{maxPacketMs: 2000}, {partialsBeforeStop: -1}, {firstPartialFromStopMs: 10},
    {lastBeforeStopAudioMs: 10}, {lastBeforeStopFromStopMs: -25, lastBeforeStopAudioMs: 99},
    {partialsBeforeStop: 2, lastBeforeStopFromStopMs: -26}, {partialsBeforeStop: 2, lastBeforeStopFromStopMs: 1},
    {partialsBeforeStop: 2, lastBeforeStopFromStopMs: -20, lastBeforeStopAudioMs: 101},
    {partialsBeforeStop: 2, lastBeforeStopFromStopMs: -20, lastBeforeStopAudioMs: "80"},
    {partialsBeforeStop: 0, firstPartialAudioMs: null, firstPartialFromStopMs: null, lastBeforeStopFromStopMs: 0},
    {stopToFinalMs: "15"}, {contextMs: 1.5}])("ignores invalid metrics %j without losing the final", async bad => {
    const {api, controller, partial} = setup();
    const input = openAsr(api, answer, controller.signal, partial, true, undefined, undefined, {});
    await vi.advanceTimersByTimeAsync(0);
    ws!.event({type:"ready"});
    input.push(frame());
    const result = input.finish();
    ws!.event({type:"final", text:"Hello", asrTiming:{...metrics, ...bad}});
    await expect(result).resolves.toBe("Hello");
    expect(input.relay).toBeUndefined();
  });

  it("drains delayed phone audio immediately in order in 20 ms packets with a single stop", async () => {
    const {api, controller, partial, listen} = setup();
    const grant = listen(controller.signal, answer);
    const input = openAsr(api, answer, controller.signal, partial, true, undefined, undefined,
      {prefetch: {grant, requestedAt:performance.now()}});
    const data = Uint8Array.from({length: 25_600 + 640}, (_, i) => i % 251);
    input.push(data.subarray(0, 1280));
    input.push(data.subarray(1280));
    const result = input.finish();
    await vi.advanceTimersByTimeAsync(450);
    ws!.event({type:"ready"});
    const audio = ws!.sent.filter(v => typeof v !== "string");
    expect(audio.map(chunk => chunk.byteLength)).toEqual(Array(41).fill(640));
    expect(input.stopSentAt).toBe(input.readyAt);
    const joined = new Uint8Array(data.length);
    let offset = 0;
    for (const chunk of audio) { joined.set(chunk, offset); offset += chunk.length; }
    expect(joined).toEqual(data);
    expect(ws!.sent.at(-1)).toBe('{"type":"stop"}');
    expect(listen).toHaveBeenCalledOnce();
    ws!.event({type:"final",text:"Բարեւ ձեզ, ավ"});
    await expect(result).resolves.toBe("Բարեւ ձեզ, ավ");
  });

  it("sends phone pre-roll and each subsequent frame immediately within the 30 s relay limit", async () => {
    const {api, controller, partial} = setup();
    const input = openAsr(api, answer, controller.signal, partial, true, undefined, undefined, {});
    await vi.advanceTimersByTimeAsync(0);
    ws!.event({type:"ready"});
    input.push(new Uint8Array(640 * 15));
    expect(ws!.sent).toHaveLength(15);
    const bytes = new Uint8Array(640);
    for (let i = 15; i < 1500; i++) {
      bytes[0] = i % 256;
      input.push(bytes);
      expect(ws!.sent).toHaveLength(i + 1);
    }
    expect(ws!.sent.every((v, i) => typeof v !== "string" && v.length === 640 && v[0] === (i < 15 ? 0 : i % 256))).toBe(true);
    const result = input.finish();
    expect(ws!.sent).toHaveLength(1501);
    expect(ws!.sent.at(-1)).toBe('{"type":"stop"}');
    ws!.event({type:"final", text:"готово"});
    await expect(result).resolves.toBe("готово");
  });

  it("renews a stale prefetched grant without trying a stale socket", async () => {
    const {api, controller, partial, listen} = setup();
    const requestedAt = performance.now();
    const grant = Promise.resolve({ticket:"stale"});
    await vi.advanceTimersByTimeAsync(11_000);
    openAsr(api, answer, controller.signal, partial, true, undefined, undefined, {prefetch: {grant, requestedAt}});
    await vi.advanceTimersByTimeAsync(1);
    expect(listen).toHaveBeenCalledOnce();
    expect(ws!.protocols).toContain("ticket.short_test-1");
    controller.abort();
  });

  it("never retries a refused ticket during playback or submits audio after cancellation", async () => {
    const {api, controller, partial, listen, transcribe} = setup();
    const grant = Promise.reject(new StudioError(403, "voice_consent_required"));
    const input = openAsr(api, answer, controller.signal, partial, true, undefined, undefined, {prefetch: {grant, requestedAt:performance.now()}});
    input.push(frame());
    await expect(input.finish()).rejects.toMatchObject({ status:403 });
    expect(listen).not.toHaveBeenCalled();
    expect(transcribe).not.toHaveBeenCalled();
    expect(ws).toBeUndefined();
    let release!: (result: {ticket:string}) => void;
    const pending = new Promise<{ticket:string}>(resolve => { release = resolve; });
    openAsr(api, answer, controller.signal, partial, true, undefined, undefined, {prefetch: {grant:pending, requestedAt:performance.now()}});
    controller.abort();
    release({ticket:"discarded"});
    await vi.advanceTimersByTimeAsync(1);
    expect(ws).toBeUndefined();
  });

  it("warms without sending audio and releases only an unused ready socket", async () => {
    const {api, controller, partial, transcribe} = setup();
    const idle = vi.fn();
    const input = openAsr(api, answer, controller.signal, partial, true, undefined, idle);
    await vi.advanceTimersByTimeAsync(600);
    ws!.event({type:"ready"});
    ws!.event({type:"partial", text:"unexpected"});
    expect(partial).not.toHaveBeenCalled();
    expect(input.readyAt! - input.openedAt!).toBe(600);
    await vi.advanceTimersByTimeAsync(1899);
    expect(idle).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(idle).toHaveBeenCalledOnce();
    expect(ws!.close).toHaveBeenCalledOnce();
    expect(ws!.sent).toEqual([]);
    expect(transcribe).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("keeps the warmed socket for speech even at the idle boundary", async () => {
    const {api, controller, partial, listen} = setup();
    const idle = vi.fn();
    const input = openAsr(api, answer, controller.signal, partial, true, undefined, idle);
    await Promise.resolve();
    ws!.event({type:"ready"});
    await vi.advanceTimersByTimeAsync(2499);
    input.push(frame());
    await vi.advanceTimersByTimeAsync(29000);
    expect(idle).not.toHaveBeenCalled();
    expect(listen).toHaveBeenCalledOnce();
    const result = input.finish();
    expect(input.stopSentAt! - input.openedAt!).toBe(31499);
    expect(ws!.sent).toEqual([frame(), '{"type":"stop"}']);
    ws!.event({type:"final",text:"ok"});
    await expect(result).resolves.toBe("ok");
    expect(vi.getTimerCount()).toBe(0);
  });
  it("dates stop at transmission, including any remaining handshake wait", async () => {
    const {start} = setup();
    const input = start();
    input.push(frame());
    const result = input.finish();
    expect(input.stopSentAt).toBeUndefined();
    await vi.advanceTimersByTimeAsync(560);
    ws!.event({type:"ready"});
    expect(input.stopSentAt! - input.openedAt!).toBe(560);
    ws!.event({type:"final",text:"done"});
    await expect(result).resolves.toBe("done");
  });
  it.each(["refused","abort"])("does not reopen or fall back after a warm session is %s", async mode => {
    const {api, controller, partial, transcribe} = setup();
    const idle = vi.fn();
    const input = openAsr(api, answer, controller.signal, partial, true, undefined, idle);
    await Promise.resolve();
    ws!.event({type:"ready"});
    if (mode === "abort") controller.abort();
    else ws!.onclose!({code:1008});
    await vi.advanceTimersByTimeAsync(3000);
    input.push(frame());
    await expect(input.finish()).rejects.toMatchObject(mode === "abort" ? {name:"AbortError"} : {status:403});
    expect(idle).not.toHaveBeenCalled();
    expect(transcribe).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("opens one direct turn only after sending stop on a ready socket, never replaying a lost final", async () => {
    const {start, transcribe} = setup(listenId);
    const submit = vi.fn(() => ws!.sent.at(-1));
    const prepare = vi.fn(() => submit);
    const client = start();
    client.push(frame());
    const result = client.finish(prepare);
    expect(client.finish(prepare)).toBe(result);
    await Promise.resolve();
    expect(prepare).not.toHaveBeenCalled();
    ws!.event({type:"ready"});
    expect(prepare).toHaveBeenCalledWith(listenId);
    expect(submit).toHaveBeenCalledOnce();
    expect(submit).toHaveReturnedWith('{"type":"stop","serverFinal":true}');
    ws!.onclose!({code:1006});
    await expect(result).rejects.toMatchObject({code:"voice_unavailable"});
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("can still fall back when the connection fails before stop", async () => {
    const {start, transcribe} = setup(listenId);
    const client = start();
    const submit = vi.fn();
    client.push(frame());
    const result = client.finish(() => submit);
    await Promise.resolve();
    ws!.onclose!({code:1006});
    await expect(result).resolves.toBe("http result");
    expect(submit).not.toHaveBeenCalled();
    expect(transcribe).toHaveBeenCalledOnce();
  });

  it.each([undefined, "malformed", listenId])("uses ordinary stop without a valid grant and opt-in (%s)", async id => {
    const client = setup(id).start();
    client.push(frame());
    await Promise.resolve();
    ws!.event({type:"ready"});
    const prepare = vi.fn(() => undefined);
    const result = client.finish(prepare);
    expect(prepare).toHaveBeenCalledTimes(id === listenId ? 1 : 0);
    expect(ws!.sent.at(-1)).toBe('{"type":"stop"}');
    ws!.event({type:"final",text:"Hello"});
    await expect(result).resolves.toBe("Hello");
  });

  it("starts the ticket request immediately and buffers until ready, including a quick finish", async () => {
    const {start, listen, partial, transcribe} = setup();
    const client = start();
    expect(listen).toHaveBeenCalledWith(expect.any(AbortSignal), answer);
    const bytes = new Uint8Array(40000).fill(36);
    client.push(bytes);
    bytes.fill(0);
    const result = client.finish();
    expect(client.finish()).toBe(result);
    await Promise.resolve();
    expect(ws!.url).toBe(url);
    expect(ws!.protocols).toEqual(["studio.asr.v1","ticket.short_test-1"]);
    expect(ws!.sent).toHaveLength(0);
    ws!.event({type:"ready"});
    expect(ws!.sent.map(x => typeof x === "string" ? x : x.byteLength)).toEqual([32000,8000,'{"type":"stop"}']);
    expect((ws!.sent[0] as Uint8Array)[0]).toBe(36);
    ws!.event({type:"partial",text:"draft"});
    ws!.event({type:"final",text:"  result "});
    expect(partial).toHaveBeenCalledWith("draft");
    await expect(result).resolves.toBe("result");
    expect(transcribe).not.toHaveBeenCalled();
    expect(ws!.close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("streams successive frames while speaking and replays exact samples once on lost transport", async () => {
    const {start, transcribe, controller} = setup();
    const client = start();
    await Promise.resolve();
    ws!.event({type:"ready"});
    client.push(frame());
    client.push(new Uint8Array([3,4]));
    expect(ws!.sent).toHaveLength(2);
    ws!.onclose!({code:1006});
    client.push(new Uint8Array([5,6]));
    expect(transcribe).not.toHaveBeenCalled();
    await expect(client.finish()).resolves.toBe("http result");
    await expect(client.finish()).resolves.toBe("http result");
    expect(transcribe).toHaveBeenCalledOnce();
    const [signal, scope, wav] = transcribe.mock.calls[0];
    expect(signal).toBe(controller.signal);
    expect(scope).toBe(answer);
    expect(wav.type).toBe("audio/wav");
    const bytes = await wav.arrayBuffer();
    const view = new DataView(bytes);
    expect(view.getUint32(24,true)).toBe(16000);
    expect(view.getUint16(22,true)).toBe(1);
    expect(view.getUint16(34,true)).toBe(16);
    expect(view.getUint32(40,true)).toBe(3204);
    expect(new Uint8Array(bytes,44)).toEqual(new Uint8Array([...frame(),3,4,5,6]));
  });

  it.each(["ticket", "ready", "final", "missing WebSocket"])("falls back on transport failure at %s", async step => {
    const {start, listen, transcribe} = setup();
    if (step === "ticket") listen.mockImplementationOnce(() => new Promise(() => {}));
    if (step === "missing WebSocket") vi.stubGlobal("WebSocket", undefined);
    const client = start();
    client.push(frame());
    await Promise.resolve();
    if (step === "final") ws!.event({type:"ready"});
    const result = client.finish();
    await vi.advanceTimersByTimeAsync(10000);
    await expect(result).resolves.toEqual("http result");
    expect(transcribe).toHaveBeenCalledOnce();
    expect(listen.mock.calls[0][0].aborted).toBe(true);
  });

  it.each(["unauthorized", "expired", "policy close", "empty final", "malformed"])("does not replay %s", async step => {
    const {start, listen, transcribe} = setup();
    if (step === "unauthorized") listen.mockRejectedValueOnce(new StudioError(401,"unauthorized"));
    const client = start();
    client.push(frame());
    await Promise.resolve();
    if (step === "expired") ws!.event({type:"error",code:"expired",status:410});
    if (step === "policy close") { ws!.onerror!(); ws!.onclose!({code:1008}); }
    if (step === "malformed") ws!.onmessage!({data:"!"});
    if (step === "empty final") ws!.event({type:"ready"});
    const result = client.finish();
    if (step === "empty final") ws!.event({type:"final",text:" "});
    await expect(result).rejects.toBeInstanceOf(StudioError);
    if (step === "expired") await expect(result).rejects.toMatchObject({status:410, code:"expired"});
    expect(transcribe).not.toHaveBeenCalled();
  });

  it.each(["before open","ticket","streaming","after close","waiting final"])("cancels at %s", async step => {
    const {start, controller, transcribe, partial} = setup();
    if (step === "before open") controller.abort();
    const client = start();
    client.push(frame());
    if (step !== "ticket") await Promise.resolve();
    ws?.event({type:"ready"});
    if (step === "after close") ws!.onclose!({code:1006});
    const pending = step === "waiting final" ? client.finish() : undefined;
    controller.abort();
    ws?.event({type:"partial",text:"late"});
    await expect(pending ?? client.finish()).rejects.toMatchObject({name:"AbortError"});
    expect(partial).not.toHaveBeenCalled();
    expect(transcribe).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    if (step === "ticket") expect(ws).toBeUndefined();
  });

  it.each([0, 1, 960002])("rejects invalid PCM length %s", async size => {
    const {start,transcribe} = setup();
    const client = start();
    client.push(new Uint8Array(size));
    await expect(client.finish()).rejects.toMatchObject({code:"invalid_audio"});
    expect(transcribe).not.toHaveBeenCalled();
  });
});

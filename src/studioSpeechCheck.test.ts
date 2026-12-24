import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openAsr } from "./studioAsr";
import type { ChatReply, studioChatApi } from "./studioChatApi";
import { checkSpeech } from "./studioSpeechCheck";

vi.mock("./studioAsr", () => ({ openAsr: vi.fn() }));
const answer = {sessionId: "s", turn: 1} as ChatReply;
function replay(ms: number, corrupt?: number) {
  const bytes = new Uint8Array(44 + 48 * ms);
  const view = new DataView(bytes.buffer);
  for (const [offset, tag] of [[0, "RIFF"], [8, "WAVEfmt "], [36, "data"]] as const)
    bytes.set(new TextEncoder().encode(tag), offset);
  for (const [offset, value] of [[4, bytes.length - 8], [16,16], [24,24000], [28,48000], [40,bytes.length - 44]])
    view.setUint32(offset, value, true);
  for (const [offset, value] of [[20,1], [22,1], [32,2], [34,16]]) view.setUint16(offset, value, true);
  if (corrupt != null) bytes[corrupt] ^= 1;
  return new Blob([bytes], {type:"audio/wav"});
}

function setup() {
  const turn = vi.fn(), transcribe = vi.fn(), partial = vi.fn();
  const api = {turn, transcribe} as unknown as ReturnType<typeof studioChatApi>;
  const controller = new AbortController();
  const push = vi.fn<(pcm: Uint8Array) => void>();
  const finish = vi.fn(async () => "recognized");
  vi.mocked(openAsr).mockReturnValue({push, finish});
  const decode = vi.fn(async (bytes: ArrayBuffer) => {
    const view = new DataView(bytes);
    expect(view.getUint32(4, true)).toBe(bytes.byteLength - 8);
    expect(view.getUint32(40, true)).toBe(bytes.byteLength - 44);
    const data = new Float32Array((bytes.byteLength - 44) / 3);
    data.set([.5, -1, 1]);
    return {length:data.length, sampleRate:16000, numberOfChannels:1, getChannelData:()=>data};
  });
  vi.stubGlobal("OfflineAudioContext", class {
    constructor(channels: number, _length: number, rate: number) {
      expect([channels, rate]).toEqual([1, 16000]);
    }
    decodeAudioData = decode;
  });
  const run = (wav: Blob) => checkSpeech(wav, api, answer, controller.signal, partial);
  return {run, api, partial, push, finish, decode, turn, transcribe, controller};
}
beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.clearAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("paces PCM16 packets in real time, drains the tail and never advances chat", async () => {
  const {run, push, finish, turn, transcribe, controller, partial, api} = setup();
  const result = run(replay(174));
  await vi.advanceTimersByTimeAsync(79);
  expect(openAsr).toHaveBeenCalledWith(api, answer, controller.signal, partial, false);
  expect(push).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(81);
  expect(push).toHaveBeenCalledTimes(2);
  expect([...push.mock.calls[0][0].subarray(0,6)]).toEqual([0,64,0,128,255,127]);
  expect(finish).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(14);
  await expect(result).resolves.toBe("recognized");
  expect(push.mock.calls.map(([chunk]) => chunk.length)).toEqual([2560,2560,448]);
  expect(turn).not.toHaveBeenCalled();
  expect(transcribe).not.toHaveBeenCalled();
});

it("decodes at most ten seconds", async () => {
  const {run, decode, push} = setup();
  const result = run(replay(11000));
  await vi.waitFor(() => expect(openAsr).toHaveBeenCalled());
  await vi.runAllTimersAsync();
  await expect(result).resolves.toBe("recognized");
  expect(decode.mock.calls[0][0].byteLength).toBe(480044);
  expect(push).toHaveBeenCalledTimes(125);
});

it("stops pacing on cancellation and removes the timer", async () => {
  const {run, controller, push, finish} = setup();
  const result = run(replay(320));
  await vi.advanceTimersByTimeAsync(90);
  controller.abort();
  await expect(result).rejects.toMatchObject({name:"AbortError"});
  expect(push).toHaveBeenCalledOnce();
  expect(finish).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it("rejects malformed replay before contacting the server", async () => {
  const {run, decode} = setup();
  for (const offset of [0,4,8,16,20,22,24,28,32,34,36,40])
    await expect(run(replay(160,offset))).rejects.toThrow("Invalid replay");
  expect(decode).not.toHaveBeenCalled();
  expect(openAsr).not.toHaveBeenCalled();
});

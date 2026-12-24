import { afterEach, describe, expect, it, vi } from "vitest";
import { captureSpeech, QuietInput, Utterance } from "./studioMicrophone";
const block = (x: number) => new Float32Array(320).fill(x);

afterEach(() => vi.unstubAllGlobals());
describe("microphone frames", () => {
  it("filters clicks and silence before any upload", () => {
    const u = new Utterance();
    for (let n = 0; n < 499; n++) u.push(block(n % 35 ? .0005 : .15));
    expect(u.push(block(0))).toBe("quiet");
    expect(() => u.wav()).toThrow(QuietInput);
  });

  it("allows slow speech, then emits bounded mono PCM16 WAV", async () => {
    const u = new Utterance();
    for (let i = 0; i < 10; i++) u.push(block(.03));
    for (let i = 0; i < 70; i++) expect(u.push(block(0))).toBe("speech");
    for (let i = 0; i < 5; i++) u.push(block(.04));
    for (let i = 0; i < 79; i++) expect(u.push(block(0))).toBe("speech");
    expect(u.push(block(0))).toBe("done");
    const blob = u.wav();
    expect(blob.type).toBe("audio/wav");
    const view = new DataView(await blob.arrayBuffer());
    expect(view.getInt32(4, true)).toBe(blob.size - 8);
    expect(view.getInt16(22, true)).toBe(1);
    expect(view.getInt32(24, true)).toBe(16000);
    expect(view.getInt16(34, true)).toBe(16);
    expect(view.getInt32(40, true)).toBe(blob.size - 44);
    expect(view.getInt16(44, true)).toBe(Math.round(.03 * 32767));
    expect(blob.size).toBe(44 + 101 * 320 * 2);
  });

  it("stops a continuous signal at thirty seconds", () => {
    const u = new Utterance();
    const frame = block(.1);
    for (let i = 0; i < 1499; i++) u.push(frame);
    expect(u.push(frame)).toBe("done");
    expect(u.wav().size).toBe(960044);
  });

  it("closes the audio context and a late permission grant after cancellation", async () => {
    const close = vi.fn().mockResolvedValue(undefined);
    const stop = vi.fn();
    let grant!: (stream: unknown) => void;
    const getUserMedia = vi.fn(() => new Promise(r => { grant = r; }));
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    vi.stubGlobal("AudioContext", class {
      sampleRate = 16000;
      resume = vi.fn().mockResolvedValue(undefined);
      audioWorklet = { addModule: vi.fn().mockResolvedValue(undefined) };
      close = close;
    });
    const ctrl = new AbortController();
    const capture = captureSpeech(ctrl.signal, vi.fn());
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledOnce());
    ctrl.abort();
    await expect(capture).rejects.toMatchObject({name: "AbortError"});
    grant({getTracks: () => [{stop}]});
    await vi.waitFor(() => expect(stop).toHaveBeenCalledOnce());
    expect(close).toHaveBeenCalledOnce();
  });
});

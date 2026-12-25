import { afterEach, describe, expect, it, vi } from "vitest";
import { playPcm } from "./studioPlayback";

class Source {
  buffer!: {samples: Float32Array};
  connect = vi.fn();
  disconnect = vi.fn();
  start = vi.fn((_at: number) => {});
  stop = vi.fn();
  onended: (() => void) | null = null;
}

function setup(suspended = false, onAudible?: (at: number) => void, onTail?: () => void, onFirstBlock?: () => void) {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const cancel = vi.fn();
  const stream = new ReadableStream<Uint8Array>({start(c) { controller = c; }, cancel});
  const sources: Source[] = [];
  const close = vi.fn().mockResolvedValue(undefined);
  const resume = vi.fn(() => new Promise<void>(() => {}));
  const clock = {time: 1};
  vi.stubGlobal("AudioContext", class {
    get currentTime() {return clock.time;}
    state = suspended ? "suspended" : "running";
    destination = {};
    resume = resume;
    close = close;
    createBuffer(channels: number, frames: number, rate: number) {
      expect(channels).toBe(1);
      expect(rate).toBe(24000);
      const samples = new Float32Array(frames);
      return { samples, getChannelData: () => samples };
    }
    createBufferSource() {
      const source = new Source();
      sources.push(source);
      return source;
    }
  });
  const start = vi.fn();
  const ctrl = new AbortController();
  const result = playPcm(stream, ctrl.signal, start, undefined, onAudible, onTail, onFirstBlock);
  return {controller, stream, cancel, close, clock, sources, start, ctrl, result};
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("streaming speech playback", () => {
  it("reports the first nonempty block before scheduling a split PCM sample", async () => {
    const block = vi.fn();
    const { controller, sources, start, result } = setup(false, undefined, undefined, block);
    controller.enqueue(new Uint8Array());
    controller.enqueue(new Uint8Array([1]));
    await vi.waitFor(() => expect(block).toHaveBeenCalledOnce());
    expect(start).not.toHaveBeenCalled();
    controller.enqueue(new Uint8Array([8]));
    controller.close();
    await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
    sources.forEach(s => s.onended!());
    await result;
    expect(block).toHaveBeenCalledOnce();
  });

  it("signals a short playback tail once, only after the complete stream arrives", async () => {
    const tail = vi.fn();
    const {controller, start, sources, result, close} = setup(false, undefined, tail);
    controller.enqueue(new Uint8Array(3840));
    await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
    expect(tail).not.toHaveBeenCalled();
    controller.close();
    await vi.waitFor(() => expect(tail).toHaveBeenCalledOnce());
    expect(close).not.toHaveBeenCalled();
    sources.forEach(source => source.onended!());
    await result;
    expect(tail).toHaveBeenCalledOnce();
  });

  it("counts unscheduled PCM and the device queue before signalling the last 900 ms", async () => {
    vi.useFakeTimers();
    const tail = vi.fn();
    const {controller, sources, clock, result} = setup(false, undefined, tail);
    controller.enqueue(new Uint8Array(96000)); // 2 s in 50 buffers of 40 ms.
    controller.close();
    await vi.advanceTimersByTimeAsync(1);
    expect(sources).toHaveLength(12);
    const finish = (index: number) => {
      clock.time = sources[index].start.mock.calls[0][0] + .040;
      sources[index].onended!();
    };
    for (let i = 0; i < 27; i++) finish(i);
    expect(tail).not.toHaveBeenCalled(); // 920 ms left.
    finish(27);
    expect(tail).toHaveBeenCalledOnce(); // 880 ms left.
    for (let i = 28; i < 50; i++) finish(i);
    await result;
    expect(tail).toHaveBeenCalledOnce();
  });

  it("ignores a queued playback event after cancelling a fully downloaded reply", async () => {
    vi.useFakeTimers();
    const tail = vi.fn();
    const {controller, sources, clock, ctrl, result} = setup(false, undefined, tail);
    controller.enqueue(new Uint8Array(96000));
    controller.close();
    await vi.advanceTimersByTimeAsync(1);
    const ended = sources[0].onended!;
    ctrl.abort();
    await expect(result).rejects.toMatchObject({name: "AbortError"});
    clock.time += 2;
    ended();
    expect(tail).not.toHaveBeenCalled();
  });

  it("distinguishes scheduled silence from the first signal, including the audio queue", async () => {
    const audible = vi.fn();
    const {controller, sources, start, result} = setup(false, audible);
    const before = performance.now();
    controller.enqueue(new Uint8Array(1920));
    await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
    expect(audible).not.toHaveBeenCalled();
    controller.enqueue(new Uint8Array([0, 128]));
    controller.close();
    await vi.waitFor(() => expect(audible).toHaveBeenCalledOnce());
    expect(audible.mock.calls[0][0] - before).toBeGreaterThanOrEqual(63);
    sources.forEach(s => s.onended!());
    await result;
  });

  it("clears the pending onset timer on barge-in", async () => {
    vi.useFakeTimers();
    const audible = vi.fn();
    const {controller, ctrl, result, sources} = setup(false, audible);
    controller.enqueue(new Uint8Array([0, 128]));
    await vi.advanceTimersByTimeAsync(1);
    expect(sources).toHaveLength(1);
    ctrl.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(100);
    expect(audible).not.toHaveBeenCalled();
  });

  it("starts before EOF, joins split samples and resolves with exact WAV only after playback", async () => {
    const {controller, stream, sources, start, close, result} = setup();
    const end = vi.fn();
    void result.then(end);
    controller.enqueue(new Uint8Array([0, 128, 255]));
    await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
    expect(sources[0].buffer.samples[0]).toBe(-1);
    expect(sources[0].start).toHaveBeenCalledWith(1.024);
    controller.enqueue(new Uint8Array([127, 0, 0]));
    controller.close();
    await vi.waitFor(() => expect(sources).toHaveLength(2));
    expect(sources[1].buffer.samples).toEqual(new Float32Array([32767 / 32768, 0]));
    expect(sources[1].start.mock.calls[0][0]).toBeCloseTo(1.024 + 1/24000, 8);
    sources[0].onended!();
    expect(end).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    sources[1].onended!();
    const blob = await result;
    expect(start).toHaveBeenCalledOnce();
    expect(blob.type).toBe("audio/wav");
    const data = await blob.arrayBuffer();
    const header = new DataView(data);
    expect(header.getUint32(4, true)).toBe(42);
    expect(header.getUint32(24, true)).toBe(24000);
    expect(header.getUint16(34, true)).toBe(16);
    expect(header.getUint32(40, true)).toBe(6);
    expect(new Uint8Array(data, 44)).toEqual(new Uint8Array([0, 128, 255, 127, 0, 0]));
    expect(close).toHaveBeenCalledOnce();
    expect(stream.locked).toBe(false);
  });

  it("preserves order under bursts, bounds the scheduling window and clears every queued buffer on interruption", async () => {
    const {controller, sources, cancel, start, result, ctrl, close} = setup();
    controller.enqueue(new Uint8Array(96000));
    await vi.waitFor(() => expect(sources).toHaveLength(12));
    expect(sources[11].start.mock.calls[0][0]).toBeCloseTo(1.024 + 11 * .040);
    sources[0].onended!();
    expect(sources).toHaveLength(13);
    ctrl.abort();
    for (const source of sources.slice(1)) {
      expect(source.disconnect).toHaveBeenCalledOnce();
      expect(source.stop).toHaveBeenCalledOnce();
    }
    expect(close).toHaveBeenCalledOnce();
    expect(cancel).toHaveBeenCalledOnce();
    await expect(result).rejects.toMatchObject({name:"AbortError"});
    expect(start).toHaveBeenCalledOnce();
  });

  it("resynchronizes after an underrun and can interrupt while the final source is draining", async () => {
    const {controller, sources, start, clock, result, ctrl} = setup();
    controller.enqueue(new Uint8Array(1920));
    await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
    sources[0].onended!();
    clock.time = 3;
    controller.enqueue(new Uint8Array(960));
    controller.close();
    await vi.waitFor(() => expect(sources).toHaveLength(2));
    expect(sources[1].start.mock.calls[0][0]).toBeCloseTo(3.024);
    ctrl.abort();
    await expect(result).rejects.toMatchObject({name:"AbortError"});
    expect(sources[1].stop).toHaveBeenCalledOnce();
  });

  it.each([0, 3, 4320001])("rejects unusable streams of %i bytes without caching them", async bytes => {
    const tail = vi.fn();
    const {controller, result, sources, close} = setup(false, undefined, tail);
    controller.enqueue(new Uint8Array(bytes));
    controller.close();
    await expect(result).rejects.toThrow(/incomplete|90 seconds/);
    expect(tail).not.toHaveBeenCalled();
    for (const source of sources) expect(source.stop).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it("drops partial playback on network errors", async () => {
    const {controller, start, result, sources} = setup();
    controller.enqueue(new Uint8Array(960));
    await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
    controller.error(new Error("Disconnected"));
    await expect(result).rejects.toThrow("Disconnected");
    expect(sources[0].stop).toHaveBeenCalledOnce();
  });

  it("cleans up instead of hanging on blocked autoplay", async () => {
    vi.useFakeTimers();
    const {result, cancel, close, start} = setup(true);
    const rejected = expect(result).rejects.toMatchObject({name:"NotAllowedError"});
    await vi.advanceTimersByTimeAsync(1500);
    await rejected;
    expect(cancel).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
  });
});

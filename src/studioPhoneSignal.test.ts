import { afterEach, describe, expect, it, vi } from "vitest";
import { readPhoneSignal } from "./studioPhoneSignal";

function frame(level: number) {
  const bytes = new Uint8Array(480 * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < 480; i++) view.setInt16(i * 2, i % 2 ? level : -level, true);
  return bytes;
}

function streamOf(...chunks: Uint8Array[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    }
  });
}

afterEach(() => { vi.restoreAllMocks(); });

describe("phone reply signal", () => {
  it("times the first active frame across split samples, ignoring silence, noise and the later confirmation", async () => {
    const first = frame(128);
    const input = streamOf(frame(0), frame(127), first.subarray(0, 959), first.subarray(959),
      frame(0), frame(256), new Uint8Array(2));
    vi.spyOn(performance, "now").mockReturnValueOnce(10).mockReturnValueOnce(20)
      .mockReturnValueOnce(30).mockReturnValueOnce(40).mockReturnValue(50);
    await expect(readPhoneSignal(input, new AbortController().signal)).resolves.toBe(40);
    expect(input.locked).toBe(false);
  });

  it("accepts two active frames in a single chunk at time zero", async () => {
    const input = streamOf(new Uint8Array([...frame(128), ...frame(128)]));
    vi.spyOn(performance, "now").mockReturnValue(0);
    await expect(readPhoneSignal(input, new AbortController().signal)).resolves.toBe(0);
  });

  it("rejects low energy and a single active frame", async () => {
    for (const input of [streamOf(frame(0), frame(127)), streamOf(frame(512), frame(0))]) {
      await expect(readPhoneSignal(input, new AbortController().signal)).rejects.toThrow("Silent reply");
      expect(input.locked).toBe(false);
    }
  });

  it("rejects empty streams and incomplete samples even after detecting speech", async () => {
    for (const input of [streamOf(), streamOf(frame(256), frame(256), new Uint8Array(1))]) {
      await expect(readPhoneSignal(input, new AbortController().signal)).rejects.toThrow("incomplete PCM");
      expect(input.locked).toBe(false);
    }
  });

  it("drains the response and cancels an oversized suffix without waiting for EOF", async () => {
    const cancel = vi.fn();
    const input = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(frame(256));
        controller.enqueue(frame(256));
        controller.enqueue(new Uint8Array(90 * 48_000 - 1920 + 2));
      },
      cancel
    });
    await expect(readPhoneSignal(input, new AbortController().signal)).rejects.toThrow("Invalid reply audio");
    expect(cancel).toHaveBeenCalledOnce();
    expect(input.locked).toBe(false);
  });

  it("does not expose upstream errors or return success on a failed suffix", async () => {
    const input = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(frame(256)); controller.enqueue(frame(256)); },
      pull(controller) { controller.error(new Error("private provider failure")); }
    });
    await expect(readPhoneSignal(input, new AbortController().signal)).rejects.toThrow(/^Invalid reply audio$/);
    expect(input.locked).toBe(false);
  });

  it.each([true, false])("cancels and releases a stalled stream (aborted before read: %s)", async preAborted => {
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    const input = new ReadableStream<Uint8Array>({ cancel });
    const controller = new AbortController();
    if (preAborted) controller.abort();
    const result = readPhoneSignal(input, controller.signal);
    if (!preAborted) controller.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(cancel).toHaveBeenCalledOnce();
    expect(input.locked).toBe(false);
  });
});

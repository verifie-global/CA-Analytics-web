// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { checkPhone } from "./StudioPhoneCheck";
import { samplesOf } from "./studioSpeechCheck";

vi.mock("./studioSpeechCheck", () => ({ samplesOf: vi.fn() }));

function setup() {
  const signal = new AbortController();
  const state = { sessionId: "lab", state: "connected", reply: { sessionId: "lab", turn: 0 } };
  const event = vi.fn().mockResolvedValueOnce(state).mockResolvedValueOnce({
    ...state, reply: { source: "llm", messages: ["Welcome"], visitorEcho: "Hello", llmMs: 34, turn: 1 }
  });
  const start = vi.fn().mockResolvedValue({ sessionId: "lab", state: "ringing" });
  const close = vi.fn().mockResolvedValue(undefined);
  const speak = vi.fn().mockResolvedValue(new Blob(["fixture"]));
  const transcribe = vi.fn().mockResolvedValue({ text: "Hello" });
  const stage = vi.fn();
  vi.mocked(samplesOf).mockReset().mockResolvedValue(new Float32Array(3200).fill(.1));
  const run = () => checkPhone({ start, event, close }, { speak, transcribe } as unknown as Parameters<typeof checkPhone>[1],
    2, "en", false, signal.signal, stage);
  return { run, signal, start, event, close, speak, transcribe, stage };
}

describe("phone service check", () => {
  it("runs one conversation turn and verifies reply audio without a microphone", async () => {
    const test = setup();
    await expect(test.run()).resolves.toMatchObject({ heard: "Hello", usedModel: true, model: 34, answer: "Welcome" });
    expect(test.start).toHaveBeenCalledWith(test.signal.signal, expect.objectContaining({
      mode: "conversation", externalConsent: false, workflowRevision: 0, agentRevision: 2, useLlm: true
    }));
    expect(test.event).toHaveBeenLastCalledWith(test.signal.signal, expect.anything(), { kind: "speech", value: "Hello" });
    expect(test.transcribe).toHaveBeenCalledOnce();
    expect(test.speak).toHaveBeenCalledTimes(2);
    expect(test.close).toHaveBeenCalledWith("lab");
  });
  it("does not submit a turn if cancelled during recognition", async () => {
    const test = setup();
    test.transcribe.mockImplementationOnce(() => { test.signal.abort(); return { text: "Hello" }; });
    await expect(test.run()).rejects.toMatchObject({ name: "AbortError" });
    expect(test.event).toHaveBeenCalledOnce();
    expect(test.close).toHaveBeenCalledOnce();
  });
  it("does not count a silent reply as success", async () => {
    const test = setup();
    vi.mocked(samplesOf).mockResolvedValueOnce(new Float32Array(3200).fill(.1)).mockResolvedValueOnce(new Float32Array(3200));
    await expect(test.run()).rejects.toThrow("Silent reply");
    expect(test.close).toHaveBeenCalledOnce();
  });
});

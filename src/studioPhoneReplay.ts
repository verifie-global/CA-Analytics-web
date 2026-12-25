import { openAsr, type PhoneInput, type PrepareServerFinal } from "./studioAsr";
import type { ChatReply, studioChatApi } from "./studioChatApi";
import { LiveVad } from "./studioMicrophone";
import { waitForAudioFrame } from "./studioSpeechCheck";

// The prerecorded greeting is one test turn. Keep its natural sentence breaks
// in the same stream. The live microphone has no lookahead. At EOF pad with
// silence so even a trimmed clip pays the normal end-of-speech delay.
export async function replayPhoneSpeech(samples: Float32Array, api: ReturnType<typeof studioChatApi>,
    opening: ChatReply, signal: AbortSignal, prepare?: PrepareServerFinal, phone: PhoneInput = {}) {
  const vad = new LiveVad(true);
  const clock: number[] = [];
  let fallback = false;
  const frame = new Float32Array(320);
  const frames = Math.ceil(samples.length / frame.length);
  // Below this peak a frame cannot reach LiveVad's minimum speech RMS.
  // This only holds the stream open. LiveVad still timestamps the last voice.
  const lastSignal = samples.findLastIndex(sample => Math.abs(sample) >= .004);
  signal.throwIfAborted();
  if (lastSignal < 0) throw new Error("No speech");

  // Playback has finished. Start connecting immediately, without waiting for
  // ready or shifting the replay clock. The check is bounded to 10 s of input.
  const input = new AbortController();
  const cancel = () => input.abort();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const start = performance.now();
    let partialAt: number | undefined;
    let hypothesis = "";
    const asr = openAsr(api, opening, input.signal, text => {
      vad.partial(text);
      if (text.trim() !== hypothesis) {
        hypothesis = text.trim();
        partialAt = hypothesis ? performance.now() : undefined;
      }
    }, true, () => { fallback = true; }, undefined, phone);
    for (let i = 0; i < frames + 70; ++i) {
      await waitForAudioFrame(start + (i + 1) * 20 - performance.now(), signal);
      signal.throwIfAborted();
      frame.fill(0);
      frame.set(samples.subarray(i * frame.length, (i + 1) * frame.length));
      const event = vad.push(frame, false, lastSignal >= (i + 1) * frame.length);
      clock.push(performance.now());
      if (event.event === "timeout") break;
      // Only a confirmed onset releases buffered PCM, including its pre-roll.
      if (event.pcm) asr.push(event.pcm);
      if (event.event === "end") {
        const speechEnd = clock[i - event.trailingMs / 20];
        const endpoint = clock[i];
        // Freeze the observed draft age at endpoint. Late results during
        // finalization cannot have affected the detector's decision.
        const segmentMs = vad.segmentMs;
        const draftMs = partialAt == null ? undefined : Math.round(partialAt - speechEnd);
        const text = await asr.finish(prepare);
        signal.throwIfAborted();
        if (!text.trim()) throw new Error("Empty transcript");
        const { openedAt, readyAt, stopSentAt } = asr;
        const timing = !fallback && openedAt != null && readyAt != null && stopSentAt != null
          ? { setupMs: Math.round(readyAt - openedAt), stopSentAt } : undefined;
        return { text, speechEnd, endpoint, fallback, segmentMs, draftMs, ...(timing && { timing }) };
      }
    }
    throw new Error("No speech");
  } finally {
    signal.removeEventListener("abort", cancel);
    input.abort();
  }
}

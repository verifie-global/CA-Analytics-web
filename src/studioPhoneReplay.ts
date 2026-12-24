import { openAsr, type PrepareServerFinal } from "./studioAsr";
import type { ChatReply, studioChatApi } from "./studioChatApi";
import { LiveVad } from "./studioMicrophone";
import { waitForAudioFrame } from "./studioSpeechCheck";

// The prerecorded greeting is one test turn. Keep its natural sentence breaks
// in the same stream. The live microphone has no lookahead. At EOF pad with
// silence so even a trimmed clip pays the normal end-of-speech delay.
export async function replayPhoneSpeech(samples: Float32Array, api: ReturnType<typeof studioChatApi>,
    opening: ChatReply, signal: AbortSignal, prepare?: PrepareServerFinal) {
  const vad = new LiveVad();
  const clock: number[] = [];
  let asr: ReturnType<typeof openAsr> | undefined;
  let fallback = false;
  const frame = new Float32Array(320);
  const frames = Math.ceil(samples.length / frame.length);
  // Below this peak a frame cannot reach LiveVad's minimum speech RMS.
  // This only holds the stream open. LiveVad still timestamps the last voice.
  const lastSignal = samples.findLastIndex(sample => Math.abs(sample) >= .004);
  const start = performance.now();
  for (let i = 0; i < frames + 70; ++i) {
    await waitForAudioFrame(start + (i + 1) * 20 - performance.now(), signal);
    signal.throwIfAborted();
    frame.fill(0);
    frame.set(samples.subarray(i * frame.length, (i + 1) * frame.length));
    const event = vad.push(frame, false, lastSignal >= (i + 1) * frame.length);
    clock.push(performance.now());
    if (event.event === "timeout") break;
    if (event.event === "start") {
      asr = openAsr(api, opening, signal, text => vad.partial(text), true, () => { fallback = true; });
    }
    if (event.pcm) asr?.push(event.pcm);
    if (event.event === "end" && asr) {
      const speechEnd = clock[i - event.trailingMs / 20];
      const endpoint = clock[i];
      const text = await asr.finish(prepare);
      signal.throwIfAborted();
      if (!text.trim()) throw new Error("Empty transcript");
      return { text, speechEnd, endpoint, fallback };
    }
  }
  throw new Error("No speech");
}

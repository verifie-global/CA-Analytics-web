import { openAsr, type PrepareServerFinal } from "./studioAsr";
import type { ChatReply, studioChatApi } from "./studioChatApi";
import { LiveVad, type PhonePause } from "./studioMicrophone";
import { waitForAudioFrame } from "./studioSpeechCheck";

// A single-use grant must explicitly permit opening during synthesis. With
// older servers the same ticket is held until the complete WAV is local.
export function preparePhoneReplay(api: ReturnType<typeof studioChatApi>, opening: ChatReply,
    signal: AbortSignal, pauseMode?: PhonePause) {
  const requestedAt = performance.now();
  const grant = api.listen(signal, opening);
  const vad = new LiveVad(true, pauseMode);
  const state = { fallback: false, partialAt: undefined as number | undefined };
  let hypothesis = "";
  let started = false, expired = false;
  let warm: ReturnType<typeof openAsr> | undefined;
  function connect(early: boolean) {
    return openAsr(api, opening, signal, (text, endMs) => {
      vad.partial(text, endMs);
      if (text.trim() !== hypothesis) {
        hypothesis = text.trim();
        state.partialAt = hypothesis ? performance.now() : undefined;
      }
    }, true, () => { state.fallback = true; }, early ? () => {
      // Only an unused, successfully opened socket can expire. No retries
      // after refusal, cancellation, a transport error or any audio input.
      expired = true;
      warm = undefined;
    } : undefined, expired ? {} : {prefetch: {grant, requestedAt}});
  }
  void grant.then(value => {
    if (value?.canWarmDuringPlayback === true && !started && !signal.aborted &&
        performance.now() - requestedAt < 11_000) warm = connect(true);
  }, () => { /* openAsr consumes the original refusal when the replay starts */ });
  return () => {
    signal.throwIfAborted();
    if (started) throw new Error("Replay already started");
    started = true;
    const asr = warm ?? connect(false);
    asr.claim?.();
    return { asr, vad, state };
  };
}

// The prerecorded greeting is one test turn. Keep its natural sentence breaks
// in the same stream. The live microphone has no lookahead. At EOF pad with
// silence so even a trimmed clip pays the normal end-of-speech delay.
export async function replayPhoneSpeech(samples: Float32Array, api: ReturnType<typeof studioChatApi>,
    opening: ChatReply, signal: AbortSignal, prepare?: PrepareServerFinal, take?: ReturnType<typeof preparePhoneReplay>) {
  const clock: number[] = [];
  const frame = new Float32Array(320);
  const frames = Math.ceil(samples.length / frame.length);
  // Below this peak a frame cannot reach LiveVad's minimum speech RMS.
  // This only holds the stream open. LiveVad still timestamps the last voice.
  const lastSignal = samples.findLastIndex(sample => Math.abs(sample) >= .004);
  signal.throwIfAborted();
  if (lastSignal < 0) throw new Error("No speech");

  // Do not wait for ASR or move the playback clock to hide startup delay.
  const input = new AbortController();
  const cancel = () => input.abort();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const start = performance.now();
    const {asr, vad, state} = (take ?? preparePhoneReplay(api, opening, input.signal))();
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
        const draftMs = state.partialAt == null ? undefined : Math.round(state.partialAt - speechEnd);
        const text = await asr.finish(prepare);
        signal.throwIfAborted();
        if (!text.trim()) throw new Error("Empty transcript");
        const { readyAt, stopSentAt } = asr;
        const fallback = state.fallback;
        const timing = !fallback && readyAt != null && stopSentAt != null
          ? { setupMs: Math.round(readyAt - start), stopSentAt } : undefined;
        return { text, speechEnd, endpoint, fallback, segmentMs, draftMs, ...(timing && { timing }),
          ...(!fallback && asr.relay && {relay: asr.relay}) };
      }
    }
    throw new Error("No speech");
  } finally {
    signal.removeEventListener("abort", cancel);
    input.abort();
  }
}

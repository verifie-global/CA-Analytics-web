import { openAsr } from "./studioAsr";
import type { ChatReply, studioChatApi } from "./studioChatApi";

const seconds = 10;
const sampleRate = 16000;
const chunkFrames = 1280; // 80 ms

// Accept only the replay format produced by studioPlayback, with no extra chunks.
// Decoding resamples at the offline context's rate and never uses a physical device.
export async function samplesOf(wav: Blob, signal: AbortSignal) {
  signal.throwIfAborted();
  if (wav.type !== "audio/wav" || wav.size <= 44 || wav.size % 2 || wav.size > 44 + 48000 * 90)
    throw new Error("Invalid replay");
  const bytes = await wav.slice(0, 44 + 48000 * seconds).arrayBuffer();
  signal.throwIfAborted();
  const view = new DataView(bytes);
  const tag = (at: number, value: string) => [...value].every((c, i) => view.getUint8(at + i) === c.charCodeAt(0));
  const u32 = (i: number) => view.getUint32(i, true);
  const u16 = (i: number) => view.getUint16(i, true);
  if (!tag(0, "RIFF") || u32(4) !== wav.size - 8 || !tag(8, "WAVEfmt ") || u32(16) !== 16 ||
      u16(20) !== 1 || u16(22) !== 1 || u32(24) !== 24000 || u32(28) !== 48000 ||
      u16(32) !== 2 || u16(34) !== 16 || !tag(36, "data") || u32(40) !== wav.size - 44)
    throw new Error("Invalid replay");
  view.setUint32(4, bytes.byteLength - 8, true);
  view.setUint32(40, bytes.byteLength - 44, true);
  const decoded = await new OfflineAudioContext(1, 1, sampleRate).decodeAudioData(bytes);
  signal.throwIfAborted();
  if (decoded.sampleRate !== sampleRate || decoded.numberOfChannels !== 1 || !decoded.length)
    throw new Error("Unsupported audio format");
  return decoded.getChannelData(0).subarray(0, seconds * sampleRate);
}

export function waitForAudioFrame(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(() => { signal.removeEventListener("abort", cancel); resolve(); }, ms);
    function cancel() { clearTimeout(timer); reject(signal.reason); }
    signal.addEventListener("abort", cancel, {once:true});
  });
}

// A diagnostic must fail if the socket fails, even when ordinary chat has HTTP fallback.
export async function checkSpeech(wav: Blob, api: ReturnType<typeof studioChatApi>, answer: ChatReply,
  signal: AbortSignal, onPartial: (text: string) => void): Promise<string> {
  const samples = await samplesOf(wav, signal);
  signal.throwIfAborted();
  const asr = openAsr(api, answer, signal, onPartial, false);
  const start = performance.now();
  for (let i = 0; i < samples.length; i += chunkFrames) {
    const end = Math.min(samples.length, i + chunkFrames);
    await waitForAudioFrame(start + end * 1000 / sampleRate - performance.now(), signal);
    signal.throwIfAborted();
    const chunk = new Uint8Array((end - i) * 2);
    const pcm = new DataView(chunk.buffer);
    for (let j = i; j < end; j++) {
      const value = Math.max(-32768, Math.min(32767, Math.round(32768 * samples[j])));
      pcm.setInt16((j - i) * 2, value, true);
    }
    asr.push(chunk);
  }
  return asr.finish();
}

import captureUrl from "./studioCapture.js?url&no-inline";

const rate = 16000;
const frameSize = 320;
const maxFrames = 1500;

export class QuietInput extends Error {}

// Keep the attack and the last 320 ms. Ignore isolated clicks and allow pauses up to 1.6 s.
export class Utterance {
  private pcm = new Int16Array(maxFrames * frameSize);
  private frames = 0;
  private first = -1;
  private last = -1;
  private streak = 0;
  private noise = .002;

  push(frame: Float32Array): "waiting" | "speech" | "done" | "quiet" {
    if (frame.length !== frameSize || this.frames >= maxFrames) throw new Error("Invalid microphone frame");
    const n = this.frames++;
    let sum = 0;
    for (let i = 0; i < frameSize; i++) {
      const x = Math.max(-1, Math.min(1, frame[i]));
      sum += x * x;
      this.pcm[n * frameSize + i] = Math.round(x * (x < 0 ? 32768 : 32767));
    }
    const rms = Math.sqrt(sum / frameSize);
    const active = rms >= Math.max(.008, this.noise * 3);
    if (!active && this.first < 0) this.noise = this.noise * .95 + rms * .05;
    this.streak = active ? this.streak + 1 : 0;
    if (this.first < 0 && this.streak >= 5) this.first = Math.max(0, n - 18);
    if (this.first < 0) return this.frames >= 500 ? "quiet" : "waiting";
    if (this.streak >= 2) this.last = n;
    return this.frames >= maxFrames || n - this.last >= 80 ? "done" : "speech";
  }

  wav(): Blob {
    if (this.first < 0) throw new QuietInput();
    const samples = this.pcm.subarray(this.first * frameSize, Math.min(this.frames, this.last + 17) * frameSize);
    const buffer = new ArrayBuffer(44 + samples.byteLength);
    const view = new DataView(buffer);
    const ascii = (offset: number, text: string) => new Uint8Array(buffer, offset, text.length).set(new TextEncoder().encode(text));
    ascii(0, "RIFF");
    view.setUint32(4, buffer.byteLength - 8, true);
    ascii(8, "WAVEfmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    ascii(36, "data");
    view.setUint32(40, samples.byteLength, true);
    samples.forEach((sample, i) => view.setInt16(44 + 2 * i, sample, true));
    return new Blob([buffer], { type: "audio/wav" });
  }
}

export function captureSpeech(signal: AbortSignal, onListening: () => void): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const input = new Utterance();
    let context: AudioContext | undefined;
    let stream: MediaStream | undefined;
    let node: AudioWorkletNode | undefined;
    let timer: number;
    let closed = false;
    function finish(reason?: unknown) {
      if (closed) return;
      closed = true;
      window.clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      stream?.getTracks().forEach(track => track.stop());
      if (node) {
        node.port.onmessage = null;
        node.port.close();
        node.disconnect();
      }
      void context?.close().catch(() => {});
      if (reason) reject(reason);
      else {
        try { resolve(input.wav()); } catch (error) { reject(error); }
      }
    }
    function abort() { finish(new DOMException("Cancelled", "AbortError")); }
    if (signal.aborted) return abort();
    signal.addEventListener("abort", abort, { once: true });
    timer = window.setTimeout(() => finish(new Error("Microphone timeout")), 30000);

    async function start() {
      context = new AudioContext({ sampleRate: rate });
      if (context.sampleRate !== rate || !context.audioWorklet) throw new Error("Unsupported microphone");
      await context.resume();
      if (closed) return;
      await context.audioWorklet.addModule(captureUrl);
      if (closed) return;
      const media = await navigator.mediaDevices.getUserMedia({ audio: {
        channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true,
      } });
      if (closed) { media.getTracks().forEach(track => track.stop()); return; }
      stream = media;
      stream.getTracks().forEach(track => track.addEventListener("ended", () => finish(new Error("Microphone disconnected"))));
      node = new AudioWorkletNode(context, "studio-capture", { channelCount: 1, channelCountMode: "explicit" });
      node.onprocessorerror = () => finish(new Error("Audio processor error"));
      node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        if (closed) return;
        try {
          const result = input.push(data);
          if (result === "quiet") finish(new QuietInput());
          else if (result === "done") finish();
        } catch (error) { finish(error); }
      };
      context.createMediaStreamSource(stream).connect(node);
      // The worklet never writes to its output. No local microphone playback.
      node.connect(context.destination);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => finish(new Error("Capture timeout")), 32000);
      onListening();
    }
    void start().catch(finish);
  });
}

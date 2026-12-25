const sampleRate = 24_000;
const maxBytes = sampleRate * 2 * 90;
const maxFrames = sampleRate / 25; // At most 40 ms of PCM per source.
const minFrames = sampleRate / 100;

function replay(pcm: Uint8Array<ArrayBuffer>) {
  const header = new DataView(new ArrayBuffer(44));
  const tag = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) header.setUint8(offset + i, text.charCodeAt(i));
  };
  tag(0, "RIFF");
  header.setUint32(4, 36 + pcm.byteLength, true);
  tag(8, "WAVEfmt ");
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  tag(36, "data");
  header.setUint32(40, pcm.byteLength, true);
  return new Blob([header.buffer, pcm], { type: "audio/wav" });
}

// Input is mono signed little-endian PCM16. Keep one bounded copy for replay
// and schedule only a short window of decoded buffers on the device clock.
export function playPcm(stream: ReadableStream<Uint8Array>, signal: AbortSignal, onStart: () => void,
  sessionContext?: AudioContext, onAudible?: (at: number) => void, onTail?: () => void,
  onFirstBlock?: () => void): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const reader = stream.getReader();
    const sources = new Set<AudioBufferSourceNode>();
    let context: AudioContext;
    let pcm = new Uint8Array(48_000);
    let received = 0;
    let scheduled = 0;
    let nextTime = 0;
    let eof = false;
    let tailNotified = false;
    let closed = false;
    let resumeTimer: ReturnType<typeof setTimeout> | undefined;
    let audibleTimer: ReturnType<typeof setTimeout> | undefined;
    let firstSound: number | undefined;
    function audible() {
      audibleTimer = undefined;
      if (firstSound != null && !signal.aborted) onAudible?.(firstSound);
    }

    function close(error?: unknown) {
      if (closed) return;
      closed = true;
      clearTimeout(resumeTimer);
      if (audibleTimer !== undefined) {
        clearTimeout(audibleTimer);
        if (error === undefined) audible();
      }
      signal.removeEventListener("abort", abort);
      for (const source of sources) {
        source.onended = null;
        source.disconnect();
        source.stop();
      }
      sources.clear();
      if (context) {
        context.onstatechange = null;
        if (context !== sessionContext) void context.close().catch(() => {});
      }
      if (!eof) void reader.cancel().catch(() => {});
      reader.releaseLock();
      if (error !== undefined) reject(error);
      else resolve(replay(pcm.subarray(0, received)));
    }

    function abort() { close(new DOMException("Voice interrupted", "AbortError")); }

    function schedule() {
      if (closed) return;
      try {
        // Network boundaries may split samples. Carry an odd byte into the next read.
        const view = new DataView(pcm.buffer);
        while (!closed && sources.size < 12 && scheduled + 1 < received) {
          const count = Math.min(maxFrames, Math.floor((received - scheduled) / 2));
          if (!eof && scheduled > 0 && count < minFrames) break;
          const buffer = context.createBuffer(1, count, sampleRate);
          const samples = buffer.getChannelData(0);
          for (let i = 0; i < count; i++) samples[i] = view.getInt16(scheduled + i * 2, true) / 32768;
          const source = context.createBufferSource();
          source.buffer = buffer;
          source.connect(context.destination);
          source.onended = () => {
            sources.delete(source);
            source.disconnect();
            schedule();
          };
          // Add 24 ms of jitter protection at startup or after a network underrun only.
          const now = context.currentTime;
          if (nextTime <= now) nextTime = now + .024;
          source.start(nextTime);
          sources.add(source);
          // Estimate audible onset on the device clock. Skip silence and
          // low-level quantization noise in μ-law audio (threshold ≈ -48 dBFS).
          if (onAudible && firstSound === undefined) {
            const index = samples.findIndex(sample => Math.abs(sample) >= 128 / 32768);
            if (index >= 0) {
              const delay = (nextTime - now + index / sampleRate +
                (context.baseLatency || 0) + (context.outputLatency || 0)) * 1000;
              firstSound = performance.now() + delay;
              audibleTimer = setTimeout(audible, Math.ceil(delay));
            }
          }
          nextTime += count / sampleRate;
          scheduled += count * 2;
          if (scheduled === count * 2) onStart();
        }
        // Opening ASR can interrupt a server stream. Only notify after valid
        // EOF, accounting for both the device queue and PCM awaiting scheduling.
        if (eof && onTail && !tailNotified && !closed && !signal.aborted) {
          const remaining = Math.max(0, nextTime - context.currentTime) + (received - scheduled) / (2 * sampleRate);
          if (remaining <= .9) {
            tailNotified = true;
            onTail();
          }
        }
        if (eof && !sources.size) close();
      } catch (error) { close(error); }
    }

    async function read() {
      context = sessionContext ?? new AudioContext({ latencyHint: "interactive" });
      if (context.state !== "running") {
        resumeTimer = setTimeout(() => close(new DOMException("Playback blocked", "NotAllowedError")), 1500);
        await context.resume();
        clearTimeout(resumeTimer);
        if (closed) return;
      }
      context.onstatechange = () => {
        if (context.state !== "running") close(new Error("Audio device interrupted"));
      };
      while (!closed) {
        const {value, done} = await reader.read();
        if (closed) return;
        if (done) {
          if (!received || received % 2) throw new Error("Empty or incomplete PCM stream");
          eof = true;
          schedule();
          return;
        }
        const size = received + value.byteLength;
        if (size > maxBytes) throw new Error("Speech exceeds 90 seconds");
        if (!received && size) onFirstBlock?.();
        if (size > pcm.length) {
          const grown = new Uint8Array(Math.min(maxBytes, Math.max(size, pcm.length * 2)));
          grown.set(pcm);
          pcm = grown;
        }
        pcm.set(value, received);
        received = size;
        schedule();
      }
    }

    if (signal.aborted) return abort();
    signal.addEventListener("abort", abort, {once: true});
    void read().catch(close);
  });
}

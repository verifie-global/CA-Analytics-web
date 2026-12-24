const sampleRate = 24_000;
const frameSamples = sampleRate / 50; // 20 ms of mono PCM16
const maxBytes = sampleRate * 2 * 90;

// Match StudioPhoneMedia.HasSignal on the decoded 24 kHz phone stream.
function hasSignal(frame: DataView) {
  let energy = 0;
  for (let i = 0; i < frame.byteLength; i += 2) {
    const sample = frame.getInt16(i, true);
    energy += sample * sample;
  }
  return energy >= frameSamples * 128 * 128;
}

// Return the arrival time of the first complete active frame, on the browser
// performance clock. Confirm a second frame and validate the rest before success.
export async function readPhoneSignal(stream: ReadableStream<Uint8Array>, signal: AbortSignal): Promise<number> {
  const reader = stream.getReader();
  const frame = new Uint8Array(frameSamples * 2);
  const view = new DataView(frame.buffer);
  let received = 0, filled = 0;
  let first: number | undefined;
  let confirmed = false;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    while (true) {
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      received += value.byteLength;
      if (received > maxBytes) throw new Error("Speech exceeds 90 seconds");
      if (confirmed) continue;
      const arrived = performance.now();
      // A network chunk can split a frame or even a single sample.
      for (let offset = 0; offset < value.byteLength && !confirmed;) {
        const count = Math.min(frame.byteLength - filled, value.byteLength - offset);
        frame.set(value.subarray(offset, offset + count), filled);
        offset += count;
        filled += count;
        if (filled < frame.byteLength) continue;
        filled = 0;
        if (hasSignal(view)) {
          if (first === undefined) first = arrived;
          else confirmed = true;
        }
      }
    }
  } catch {
    cancel();
    signal.throwIfAborted();
    throw new Error("Invalid reply audio");
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
  // The server allows a final partial frame, but never a partial PCM16 sample.
  if (!received || received % 2) throw new Error("Empty or incomplete PCM stream");
  if (first === undefined || !confirmed) throw new Error("Silent reply");
  return first;
}

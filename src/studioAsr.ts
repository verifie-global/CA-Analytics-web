import { StudioError } from "./agentStudioApi";
import type { ChatReply, studioChatApi } from "./studioChatApi";

const maxBytes = 30 * 16000 * 2;
// One 20 ms mono PCM16 capture frame. Split pre-roll and any handshake
// backlog to match the live stream, with no additional pacing or padding.
// At the 30 s limit this uses the relay's 1500 audio messages exactly.
const phonePacket = 16000 * 2 * 20 / 1000;
type ListenGrant = ReturnType<ReturnType<typeof studioChatApi>["listen"]>;
export type PhoneInput = { prefetch?: { grant: ListenGrant; requestedAt: number } };
export type AsrRelayTiming = {
  contextMs: number | null; upstreamReadyMs: number; audioMs: number; packets: number; maxPacketMs: number;
  partialsBeforeStop: number; partialsAfterStop: number;
  firstPartialAudioMs: number | null; firstPartialFromStopMs: number | null;
  lastBeforeStopAudioMs?: number | null; lastBeforeStopFromStopMs?: number | null;
  stopToFinalMs: number; finalToDoneMs: number;
};

// Metrics are optional and cannot authorize a turn or invalidate a transcript.
// Whitelist numeric values, never pass provider payloads through to the UI.
function relayTiming(value: unknown): AsrRelayTiming | undefined {
  if (!value || typeof value !== "object") return;
  const {contextMs, upstreamReadyMs, audioMs, packets, maxPacketMs, partialsBeforeStop, partialsAfterStop,
    firstPartialAudioMs, firstPartialFromStopMs, lastBeforeStopAudioMs, lastBeforeStopFromStopMs,
    stopToFinalMs, finalToDoneMs} = value as AsrRelayTiming;
  const valid = (n: number, max: number, min = 0) => Number.isInteger(n) && n >= min && n <= max;
  if (!valid(upstreamReadyMs, 40000) || !valid(audioMs, 30000, 100) || !valid(packets, 1500, 1) ||
      !valid(maxPacketMs, Math.min(1000, audioMs)) || !valid(partialsBeforeStop, 512) ||
      !valid(partialsAfterStop, 512 - partialsBeforeStop) || !valid(stopToFinalMs, 40000) ||
      !valid(finalToDoneMs, 40000) || (contextMs !== null && !valid(contextMs, 30000)) ||
      (firstPartialAudioMs !== null && !valid(firstPartialAudioMs, audioMs, 1)) ||
      (firstPartialFromStopMs !== null && !valid(firstPartialFromStopMs, 40000, -40000))) return;
  if (partialsBeforeStop + partialsAfterStop === 0 ? firstPartialFromStopMs !== null || firstPartialAudioMs !== null
    : firstPartialFromStopMs === null || (partialsBeforeStop ? firstPartialFromStopMs > 0 : firstPartialFromStopMs < 0)) return;
  // Older relays omit both fields. A missing offset cannot be filled from
  // another packet. The last arrival must fall between the first and stop.
  if (lastBeforeStopFromStopMs != null) {
    if (!partialsBeforeStop || firstPartialFromStopMs == null ||
        !valid(lastBeforeStopFromStopMs, 0, firstPartialFromStopMs) ||
        (lastBeforeStopAudioMs != null && !valid(lastBeforeStopAudioMs, audioMs, 1)) ||
        (partialsBeforeStop === 1 && (lastBeforeStopFromStopMs !== firstPartialFromStopMs ||
          (lastBeforeStopAudioMs != null && lastBeforeStopAudioMs !== firstPartialAudioMs)))) return;
  } else if (lastBeforeStopAudioMs != null) return;
  return {contextMs, upstreamReadyMs, audioMs, packets, maxPacketMs, partialsBeforeStop, partialsAfterStop,
    firstPartialAudioMs, firstPartialFromStopMs, stopToFinalMs, finalToDoneMs,
    ...(lastBeforeStopFromStopMs != null && {lastBeforeStopFromStopMs, lastBeforeStopAudioMs})};
}

const noSpeech = () => new StudioError(422, "no_speech");
const unavailable = () => new StudioError(502, "voice_unavailable");
const cancelled = () => new DOMException("Cancelled", "AbortError");

function toWav(pcm: Uint8Array<ArrayBuffer>): Blob {
  const header = new DataView(new ArrayBuffer(44));
  const ascii = (offset: number, value: string) =>
    new Uint8Array(header.buffer, offset, value.length).set(new TextEncoder().encode(value));
  ascii(0, "RIFF");
  header.setUint32(4, pcm.byteLength + 36, true);
  ascii(8, "WAVEfmt ");
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, 16000, true);
  header.setUint32(28, 32000, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  ascii(36, "data");
  header.setUint32(40, pcm.byteLength, true);
  return new Blob([header.buffer, pcm], {type: "audio/wav"});
}

type Outcome = {text: string} | {error: Error} | null;

// Decide at the actual stop, even if the socket was still opening at the
// endpoint. Only launch the request once the stop has been sent successfully.
export type PrepareServerFinal = (listenId: string) => (() => void) | undefined;

// A null outcome means the transport failed. Only finish() may replay that
// utterance via HTTP. No provisional text is ever submitted as a chat turn.
export function openAsr(
  api: ReturnType<typeof studioChatApi>, answer: ChatReply, signal: AbortSignal,
  onPartial: (text: string, endMs?: number) => void, allowFallback = true, onFallback?: () => void, onIdle?: () => void,
  phone?: PhoneInput,
): {
  push: (pcm: Uint8Array) => void;
  finish: (prepare?: PrepareServerFinal) => Promise<string>;
  readonly openedAt?: number;
  readonly readyAt?: number;
  readonly stopSentAt?: number;
  readonly relay?: AsrRelayTiming;
  claim?: () => void;
} {
  const maxPacket = phone ? phonePacket : 32000;
  const openedAt = performance.now();
  let readyAt: number | undefined, stopSentAt: number | undefined;
  let relay: AsrRelayTiming | undefined;
  let claimed = false;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  const pcm = new Uint8Array(maxBytes);
  const ticketRequest = new AbortController();
  let length = 0, sent = 0;
  let socket: WebSocket | undefined;
  let ready = false, stopped = false, closed = false;
  let listenId: string | undefined, prepareFinal: PrepareServerFinal | undefined;
  let submitted = false;
  let finished: Promise<string> | undefined;
  let failure: Error | undefined;
  let timeout: ReturnType<typeof setTimeout>;
  let complete!: (outcome: Outcome) => void;
  const outcome = new Promise<Outcome>(resolve => { complete = resolve; });

  function end(result: Outcome) {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    clearTimeout(idleTimer);
    ticketRequest.abort();
    if (socket) {
      socket.onmessage = socket.onerror = socket.onclose = null;
      try { socket.close(); } catch { /* Already disconnected. */ }
      socket = undefined;
    }
    if (result) {
      if ("error" in result) failure = result.error;
      pcm.fill(0, 0, length);
      signal.removeEventListener("abort", abort);
    }
    complete(result);
  }

  function abort() {
    pcm.fill(0, 0, length);
    end({error: cancelled()});
  }
  function transportTimeout(ms: number) {
    clearTimeout(timeout);
    timeout = setTimeout(() => end(null), ms);
  }
  function drain() {
    if (!socket || !ready || closed) return;
    try {
      while (sent < length) {
        const next = Math.min(length, sent + maxPacket);
        socket.send(pcm.subarray(sent, next));
        sent = next;
      }
      if (stopped) {
        transportTimeout(5000);
        const submit = listenId && socket.readyState === WebSocket.OPEN ? prepareFinal?.(listenId) : undefined;
        socket.send(submit ? '{"type":"stop","serverFinal":true}' : '{"type":"stop"}');
        stopSentAt = performance.now();
        if (submit) {
          submitted = true;
          submit();
        }
      }
    } catch { end(null); }
  }

  function receive({data}: MessageEvent) {
    if (closed) return;
    try {
      if (typeof data !== "string" || data.length > 16384) throw unavailable();
      const message = JSON.parse(data);
      if (message.type === "error") {
        const code = typeof message.code === "string" ? message.code : "voice_unavailable";
        const status = Number.isInteger(message.status) && message.status >= 400 && message.status < 600
          ? message.status : 502;
        return end({error: new StudioError(status, code)});
      }
      if (message.type === "ready" && !ready) {
        readyAt = performance.now();
        ready = true;
        clearTimeout(timeout);
        // Reserve time within the relay's 39 s lifetime for 30 s of speech and
        // up to 5 s for the final. Only release a completely unused warm socket.
        if (onIdle && !claimed && !length && !stopped) {
          idleTimer = setTimeout(() => {
            if (length || stopped || closed) return;
            end({error: cancelled()});
            onIdle();
          }, Math.max(0, 2500 - (readyAt - openedAt)));
        }
        drain();
        return;
      }
      if (!ready || typeof message.text !== "string" || message.text.length > 2048) throw unavailable();
      if (message.type === "partial") {
        // Audio coordinates are relative to the submitted PCM, including
        // pre-roll. Missing or malformed timing never invalidates the text.
        const end = message.endMs;
        if (phone && Number.isInteger(end) && end > 0 && end * 32 <= sent)
          onPartial(message.text, end);
        else if (sent > 0) onPartial(message.text);
        return;
      }
      if (message.type === "final" && stopped) {
        if (phone) relay = relayTiming(message.asrTiming);
        const text = message.text.trim();
        return end(text ? {text} : {error: noSpeech()});
      }
      throw unavailable();
    } catch { end({error: unavailable()}); }
  }

  async function connect() {
    transportTimeout(4000);
    try {
      // An optional one-use ticket is scoped to this exact diagnostic turn.
      // Consume a refusal without retrying. Replace only a successful grant
      // that has aged too close to its 15-second expiry during synthesis.
      const prefetch = phone?.prefetch;
      let grant = await (prefetch?.grant ?? api.listen(ticketRequest.signal, answer));
      if (closed) return;
      if (!grant?.ticket) return end({error: unavailable()});
      if (prefetch && performance.now() - prefetch.requestedAt >= 11_000) {
        grant = await api.listen(ticketRequest.signal, answer);
        if (closed) return;
      }
      const {ticket, listenId: id} = grant;
      if (typeof id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) listenId = id;
      if (typeof ticket !== "string" || !/^[A-Za-z0-9_-]{1,512}$/.test(ticket)) return end({error: unavailable()});
      socket = new WebSocket(api.streamUrl(), ["studio.asr.v1", "ticket." + ticket]);
      socket.onmessage = receive;
      // Browsers normally deliver close immediately after error. Allow the
      // close code to distinguish policy refusal from a transport outage.
      socket.onerror = () => transportTimeout(150);
      socket.onclose = ({code}) => {
        if (code === 1008 || code >= 4000) {
          const status = code === 4401 ? 401 : 403;
          end({error: new StudioError(status, "voice_unavailable")});
        } else end(null);
      };
    } catch (error) {
      if (error instanceof StudioError && error.status !== 0) end({error});
      else end(null);
    }
  }

  async function finishOnce(prepare?: PrepareServerFinal) {
    prepareFinal = prepare;
    stopped = true;
    if (!length) end({error: noSpeech()});
    drain();
    try {
      const result = await outcome;
      if (signal.aborted) throw cancelled();
      if (failure) throw failure;
      if (result && "error" in result) throw result.error;
      if (!length) throw noSpeech();
      // A server-side turn may already have committed. Never replay its audio.
      if (!result && (submitted || !allowFallback)) throw unavailable();
      if (!result) onFallback?.();
      const {text} = result ?? await api.transcribe(signal, answer, toWav(pcm.subarray(0, length)));
      if (signal.aborted) throw cancelled();
      if (typeof text !== "string" || text.length > 2048) throw unavailable();
      if (!text.trim()) throw noSpeech();
      return text.trim();
    } finally {
      signal.removeEventListener("abort", abort);
      pcm.fill(0, 0, length);
    }
  }

  if (signal.aborted) abort();
  else {
    signal.addEventListener("abort", abort, {once:true});
    void connect();
  }
  return {
    openedAt,
    get readyAt() { return readyAt; },
    get stopSentAt() { return stopSentAt; },
    get relay() { return relay; },
    claim() { claimed = true; clearTimeout(idleTimer); },
    push(frame) {
      if (stopped || failure || signal.aborted) return;
      clearTimeout(idleTimer);
      if (!frame.byteLength || frame.byteLength % 2 || length + frame.byteLength > maxBytes) {
        failure = new StudioError(400, "invalid_audio");
        end({error: failure});
        return;
      }
      pcm.set(frame, length);
      length += frame.byteLength;
      drain();
    },
    finish: prepare => finished ??= finishOnce(prepare),
  };
}


import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { StudioAgent, StudioLanguage } from "./agentStudioApi";
import type { ChatOptions, ChatReply, ChatStart, studioChatApi } from "./studioChatApi";
import type { AppSettings } from "./types";

type Clip = { language: StudioLanguage; text: string; pcm: Uint8Array<ArrayBuffer> };
const maxLine = 961_000;
const maxClips = 20;

// The server wraps verified mono PCM in a canonical 44-byte WAV header.
// A partial, empty, or differently encoded clip must never reach the audio device.
function unpack(encoded: string) {
  if (encoded.length > 960060 || encoded.length % 4) throw new Error("Invalid clip");
  const raw = atob(encoded);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const h = new DataView(bytes.buffer);
  const tag = (at: number, value: string) => [...value].every((c, i) => bytes[at + i] === c.charCodeAt(0));
  if (bytes.length < 4844 || bytes.length > 720044 || bytes.length % 2 ||
      !tag(0, "RIFF") || h.getUint32(4, true) !== bytes.length - 8 || !tag(8, "WAVEfmt ") ||
      h.getUint32(16, true) !== 16 || h.getUint16(20, true) !== 1 || h.getUint16(22, true) !== 1 ||
      h.getUint32(24, true) !== 24000 || h.getUint32(28, true) !== 48000 ||
      h.getUint16(32, true) !== 2 || h.getUint16(34, true) !== 16 ||
      !tag(36, "data") || h.getUint32(40, true) !== bytes.length - 44 ||
      !bytes.subarray(44).some(value => value !== 0)) throw new Error("Invalid clip");
  return bytes.subarray(44);
}

export class SessionPhrases {
  private clips = new Map<string, Clip>();
  private sessionId?: string;
  private closed = false;
  private context?: AudioContext;
  private expiry?: number;
  private endAt = Infinity;
  readonly request = new AbortController();

  // Called on the Start chat gesture. No microphone or audio source is opened here.
  prime() {
    if (this.closed || this.context || typeof AudioContext === "undefined") return;
    try {
      const ctx = this.context = new AudioContext({ latencyHint: "interactive" });
      if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    } catch { /* Web Audio may be unavailable. Keep the normal speech path. */ }
  }
  bind(answer: ChatReply, seconds: number, submitted: number) {
    if (this.closed || this.sessionId && this.sessionId !== answer.sessionId) return;
    this.sessionId = answer.sessionId;
    this.endAt = Math.min(this.endAt, submitted + 1000 * Math.min(seconds, answer.status === "waiting" ? 1800 : 60));
    window.clearTimeout(this.expiry);
    this.expiry = window.setTimeout(() => this.dispose(), Math.max(0, this.endAt - performance.now()));
  }
  dispose() {
    this.closed = true;
    window.clearTimeout(this.expiry);
    this.request.abort();
    this.clips.clear();
    if (this.context && this.context.state !== "closed") void this.context.close?.().catch(() => {});
    this.context = undefined;
  }
  find(answer: ChatReply) {
    if (this.closed || performance.now() >= this.endAt || !this.sessionId || answer.sessionId !== this.sessionId ||
        !answer.clipId || answer.citation || answer.source === "knowledge") return;
    const clip = this.clips.get(answer.clipId);
    if (!clip || clip.language !== answer.language || clip.text !== answer.messages.join(" ").trim().normalize()) return;
    return {
      stream: new ReadableStream<Uint8Array>({start(c) { c.enqueue(clip.pcm); c.close(); }}),
      context: this.context?.state === "running" ? this.context : undefined,
    };
  }
  async consume(stream: ReadableStream<Uint8Array>, agent: StudioAgent, progress: (n: number) => void) {
    const reader = stream.getReader();
    const decoder = new TextDecoder("utf-8", {fatal: true});
    let pending = "", total = 0, lines = 0;
    const cancel = () => { void reader.cancel().catch(() => {}); };
    const signal = this.request.signal;
    signal.addEventListener("abort", cancel, {once:true});
    try {
      while (!this.closed && !signal.aborted) {
        const {value, done} = await reader.read();
        if (done || this.closed || signal.aborted) break;
        total += value.byteLength;
        if (total > maxLine * maxClips) throw new Error("Oversize preload");
        pending += decoder.decode(value, {stream:true});
        let end: number;
        while ((end = pending.indexOf("\n")) >= 0) {
          if (end > maxLine || ++lines > maxClips) throw new Error("Invalid preload");
          const row = JSON.parse(pending.slice(0, end));
          pending = pending.slice(end + 1);
          const item = agent.draft.commonPhrases?.[row.slot];
          if (!Number.isInteger(row.slot) || !item || typeof row.clipId !== "string" ||
              !/^[a-f0-9-]{36}$/i.test(row.clipId) || this.clips.has(row.clipId) || typeof row.wav !== "string")
            throw new Error("Invalid entry");
          this.clips.set(row.clipId, { language:item.language, text:item.text.trim().normalize(), pcm:unpack(row.wav) });
          progress(this.clips.size);
        }
        if (pending.length > maxLine) throw new Error("Oversize clip");
      }
      // An unterminated final record is deliberately ignored.
    } finally {
      signal.removeEventListener("abort", cancel);
      cancel();
      reader.releaseLock();
    }
  }
}

export function useSessionPhrases(api: ReturnType<typeof studioChatApi>, agent: StudioAgent, settings: AppSettings,
  options: ChatOptions | undefined, enabled: boolean, mode: ChatStart["mode"], language: StudioLanguage) {
  const bank = useRef<SessionPhrases | null>(null);
  const [count, setCount] = useState<number>();
  const eligible = !!(enabled && options?.voiceReady && options.agentRevision === agent.revision &&
    agent.draft.commonPhrases?.length && agent.draft.processingMode === "approvedExternal" &&
    typeof AudioContext !== "undefined" && typeof WebSocket !== "undefined");
  const begin = useEffectEvent((cache: SessionPhrases) => {
    if (!options) return;
    const { signal } = cache.request;
    setCount(undefined);
    const timeout = window.setTimeout(() => cache.request.abort(), 30000);
    let loaded = 0;
    void api.preload(signal, {mode, language, agentRevision:options.agentRevision,
      workflowRevision:options.workflowRevision, voiceConsent:true}).then(async stream => {
      if (stream && !signal.aborted)
        await cache.consume(stream, agent, n => { loaded = n; setCount(n); });
    }).catch(() => {
      // Preloading is optional. The normal /speak endpoint rechecks the reply and permissions.
    }).finally(() => {
      window.clearTimeout(timeout);
      if (bank.current === cache) setCount(loaded);
    });
  });
  useEffect(() => {
    if (!eligible) return;
    const cache = new SessionPhrases();
    bank.current = cache;
    const clear = () => {
      if (bank.current === cache) { bank.current = null; setCount(0); }
      cache.dispose();
    };
    const hide = () => { if (document.hidden) clear(); };
    window.addEventListener("pagehide", clear);
    document.addEventListener("visibilitychange", hide);
    if (!document.hidden) begin(cache);
    else clear();
    return () => {
      window.removeEventListener("pagehide", clear);
      document.removeEventListener("visibilitychange", hide);
      bank.current = null;
      cache.dispose();
    };
  }, [eligible, mode, language, agent.id, agent.companyId, agent.revision, options?.workflowRevision,
    options?.voiceEngine, settings.baseUrl, settings.companyId, settings.userId, settings.accessToken]);
  return { bank, eligible, count };
}

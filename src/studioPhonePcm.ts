import type { AppSettings } from "./types";
import type { StudioAgent } from "./agentStudioApi";
import type { ChatReply } from "./studioChatApi";
import type { PhoneCall } from "./studioPhoneApi";

export const phonePcmType = "application/vnd.satisfai.phone-pcm";
export class PhoneAudioTimeout extends Error {}
const maxBytes = 24_000 * 2 * 90;
type Playback = (signal: AbortSignal, scope: string, source?: (value: string) => void) => Promise<ReadableStream<Uint8Array>>;
// Only the exact validated reply may claim the response. A consumed or expired
// offer stays marked so a failed stream cannot trigger another synthesis.
const audio = new WeakMap<ChatReply, Playback | null>();
export const hasPhonePcm = (reply: ChatReply) => audio.has(reply);
export const phoneScope = (settings: AppSettings, agent: StudioAgent) =>
  JSON.stringify([settings.baseUrl, settings.userId, settings.companyId, agent.companyId, agent.id, agent.revision]);

export function claimPhonePcm(reply: ChatReply, signal: AbortSignal, scope: string, source?: (value: string) => void) {
  const play = audio.get(reply);
  if (!play) throw new Error("Phone audio unavailable");
  audio.set(reply, null);
  return play(signal, scope, source);
}

// The first LF ends the phone event. Deliver it to the UI immediately, even
// when the server is still waiting for the first audio packet and source line.
export async function readPhonePcm(response: Response, signal: AbortSignal, scope: string,
    current: PhoneCall, validate: (call: PhoneCall) => void) {
  if (!response.body) throw new Error("Missing phone response");
  const reader = response.body.getReader();
  let rest: Uint8Array = new Uint8Array();
  let playback: AbortSignal | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let offered: ChatReply | undefined;
  let closed = false;
  function finish(cancel = false) {
    if (closed) return;
    closed = true;
    if (offered) audio.set(offered, null);
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    playback?.removeEventListener("abort", stop);
    if (cancel) void reader.cancel().catch(() => {});
    reader.releaseLock();
    rest = new Uint8Array();
  }
  function stop() { finish(true); }
  function check() {
    signal.throwIfAborted();
    playback?.throwIfAborted();
    if (closed) throw new Error("Phone audio unavailable");
  }
  async function line(limit: number) {
    const bytes = new Uint8Array(limit);
    let size = 0;
    while (true) {
      check();
      if (!rest.length) {
        const { done, value } = await reader.read();
        check();
        if (done) throw new Error("Incomplete phone header");
        rest = value;
      }
      const lf = rest.indexOf(10);
      const count = lf < 0 ? rest.length : lf;
      if (size + count > limit) throw new Error("Phone header too long");
      bytes.set(rest.subarray(0, count), size);
      size += count;
      rest = rest.subarray(count + 1);
      if (lf >= 0) return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, size));
    }
  }
  signal.addEventListener("abort", stop, { once: true });
  try {
    const call: PhoneCall = JSON.parse(await line(64 * 1024));
    check();
    validate(call);
    const reply = call.reply;
    if (call.state !== "connected" || call.turns !== current.turns + 1 || !reply || reply.turn !== call.turns ||
        reply.citation != null || !Array.isArray(reply.messages) || !reply.messages.length ||
        !reply.messages.every(message => typeof message === "string" && message.trim()))
      throw new Error("Invalid spoken turn");
    const { sessionId, turn } = reply;
    offered = reply;
    timer = setTimeout(stop, 10_000);
    audio.set(reply, async (next, owner, identify) => {
      clearTimeout(timer);
      playback = next;
      next.addEventListener("abort", stop, { once: true });
      try {
        check();
        if (owner !== scope || reply.sessionId !== sessionId || reply.turn !== turn) throw new Error("Stale phone audio");
        const source = await line(8);
        check();
        if (source === "timeout") throw new PhoneAudioTimeout("Pocket audio start timed out");
        if (!["live", "prepared", "overlap"].includes(source)) throw new Error("Invalid phone audio source");
        identify?.(source);
        let bytes = 0;
        return new ReadableStream<Uint8Array>({
          async pull(controller) {
            try {
              check();
              const chunk = rest.length ? rest : (await reader.read()).value;
              rest = new Uint8Array();
              check();
              if (!chunk) {
                if (!bytes || bytes % 2) throw new Error("Incomplete phone audio");
                finish();
                controller.close();
                return;
              }
              bytes += chunk.length;
              if (bytes > maxBytes) throw new Error("Phone audio too long");
              controller.enqueue(chunk);
            } catch (error) {
              stop();
              throw error;
            }
          },
          cancel: stop,
        });
      } catch (error) {
        stop();
        throw error;
      }
    });
    return call;
  } catch (error) {
    stop();
    throw error;
  }
}

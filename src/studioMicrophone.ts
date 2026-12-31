import captureUrl from "./studioCapture.js?url&no-inline";
import type { VoiceSettings } from "./agentStudioApi";
import { phoneShape, type PhoneShape } from "./studioPhonePause";

export type PhonePause = VoiceSettings["pauseMode"];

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

export type VoiceFrame =
  | { event: "quiet" | "start" | "speech" | "timeout"; pcm?: Uint8Array; trailingMs?: undefined }
  | { event: "end"; pcm: Uint8Array; trailingMs: number };

// A trailing negation cannot be the last word of a stable report,
// even if the recognizer supplied a full stop during the hesitation.
const openNegation = /(?:^|\s)(?:не|ни|չի|չէ|չեմ|չենք|չես|չեք|չեն|not|without)[.!?։]?$/iu;

// Punctuation alone is weak evidence. A recognizer may punctuate hesitation
// sounds or a dangling conjunction, and Armenian ՞ occurs inside a word.
function completePartial(text: string, allowBare = false): boolean {
  const punctuated = /[a-zа-яёա-և][.!?։]$/iu.test(text);
  if (!punctuated && !(allowBare && /[a-zа-яёա-և]$/iu.test(text))) return false;
  const words = (punctuated ? text.slice(0, -1) : text).toLowerCase().split(/\s+/u);
  if (words.length < 3 || !words.every(word => /[a-zа-яёա-և]/u.test(word))) return false;
  return !/^(?:u+h+|u+m+|e+r+m*|h*m+|and|or|but|because|with|for|to|if|э+м*|м+|ну|а|и|или|но|что|если|чтобы|в|на|для|по|при|за|из|к|с|со|ը+մ*|մ+|ու|և|եւ|եվ|կամ|բայց|որ|եթե|թե|երբ)$/u.test(words[words.length - 1]);
}

// A timestamped hypothesis can trail the caller by one recognizer
// lookahead. Do not infer a sentence boundary from a modifier alone.
// An isolated draft needs a closing verb. Other sentences need both a
// growing prefix (in audio and text) and terminal punctuation.
function fluentPhoneEnding(text: string, advancing: boolean): boolean {
  if (text.length > 160 || !completePartial(text, true) ||
      !/^[a-zа-яёա-և,՝ ]+[.!։]?$/iu.test(text) ||
      /(?:^|[ ,՝])(?:э+м*|м+|ну|если|когда|пока|чтобы|что|как|но|или|и|ը+մ*|մ+|եթե|երբ|որ|բայց|կամ|ու|և|եւ|եվ|if|when|and|or|but|u+h+|u+m+)(?:[ ,՝]|$)/iu.test(text)) return false;
  if (/ (?:работает|включается|выключается|перезагружается|заряжается|разряжается|зависает|тормозит|греется|нагревается|перегревается|мигает|мерцает)[.!]?$/iu.test(text) ||
      / (?:աշխատում|միանում|անջատվում|վերագործարկվում|լիցքավորվում|լիցքաթափվում|կախվում|տաքանում|գերտաքանում|թարթում)(?: [էա])?[.!։]?$/iu.test(text)) return true;
  return advancing && /[.!։]$/u.test(text) &&
    !/ (?:очень|сильно|часто|иногда|постоянно|слишком|շատ|է|ա|երբեմն|հաճախ|very|too|often)[.!։]$/iu.test(text);
}

// These short, self-contained phrases can shorten the phone pause. Only
// the server may route a reply, and only after recognition has finished.
const shortPhonePhrases = new Set([
  "hello", "hi", "thanks", "thank you", "can you hear me", "do you hear me",
  "алло", "привет", "здравствуйте", "спасибо", "вы меня слышите", "меня слышно",
  "բարև", "բարև ձեզ", "ալո", "շնորհակալ եմ", "շնորհակալություն", "ինձ լսում եք", "լսում եք ինձ",
]);

function shortPhonePhrase(text: string): boolean {
  if (!text || text.length > 48) return false;
  const key = text.toLowerCase().replace(/եւ|եվ/gu, "և").replace(/[՞՜]/gu, "")
    .replace(/([ա-և]):$/u, "$1").replace(/[.!?։]$/u, "").replace(/ +/g, " ");
  return shortPhonePhrases.has(key);
}

// One detector per turn. RMS excludes DC bias. Reject high-frequency hiss and
// impulses during onset, then keep quiet consonants and short pauses in the stream.
export class LiveVad {
  constructor(private readonly phone = false, private readonly pauseMode?: PhonePause) {}

  private noise = .002;
  private playbackOnset = false;
  private playbackNoise = .003;
  private idle = 0;
  private streak = 0;
  private gap = 0;
  private longestPause = 0;
  private slowGaps = 0;
  private fluentSince = 0;
  private recordedPause = false;
  private sent = 0;
  private onset = 0;
  private turnOnset = 0;
  private phonePause = 0;
  private partialText = "";
  private shape: PhoneShape = "uncertain";
  private cleanFrames = 0;
  private voicedFrames = 0;
  private partialSince = 0;
  private partialEndMs = 0;
  private coveredThrough = 0;
  private partialAt = 0;
  private previousDraftAt = 0;
  private extendedPrefix = false;
  private advancingPrefix = false;
  private done = false;
  private pending: Uint8Array[] = [];

  // Same segment as the pause decision, excluding pre-roll and trailing silence.
  get segmentMs() {
    return Math.max(0, this.sent + this.pending.length - this.onset - this.gap) * 20;
  }

  // The recognizer may repeat the same hypothesis. Track stability in captured
  // frames, independent of network jitter or the browser's wall clock.
  partial(text: string, endMs?: number): void {
    if (!this.sent || this.done) return;
    const at = this.sent + this.pending.length;
    // The offset is measured against PCM sent to the recognizer, not
    // wall time. A changed draft must earn coverage again on its own.
    const next = text.trim();
    const priorEnd = this.partialEndMs;
    this.partialEndMs = this.phone && endMs !== undefined && Number.isInteger(endMs) &&
      endMs >= this.coveredThrough && endMs > 0 && endMs <= this.sent * 20 ? endMs : 0;
    this.coveredThrough = Math.max(this.coveredThrough, this.partialEndMs);
    if (next !== this.partialText) {
      this.previousDraftAt = this.partialAt;
      this.extendedPrefix = this.phone && at - this.partialSince >= 5 &&
        /^\S+\s+\S+/u.test(this.partialText) && next.startsWith(this.partialText + " ");
      this.advancingPrefix = this.extendedPrefix && at - this.partialSince <= 30 &&
        priorEnd > 0 && this.partialEndMs >= priorEnd + 40;
      this.partialText = next;
      if (this.phone && this.pauseMode === "adaptive") this.shape = phoneShape(next);
      this.partialSince = at;
    }
    this.partialAt = at;
  }

  private flush(): Uint8Array {
    if (this.pending.length === 1) {
      this.sent++;
      return this.pending.pop()!;
    }
    const bytes = new Uint8Array(this.pending.length * frameSize * 2);
    this.pending.forEach((frame, index) => bytes.set(frame, index * frameSize * 2));
    this.sent += this.pending.length;
    this.pending.length = 0;
    return bytes;
  }

  push(frame: Float32Array, playing: boolean, moreRecordedSpeech = false): VoiceFrame {
    if (this.done || frame.length !== frameSize) throw new Error("Invalid microphone frame");
    const bytes = new Uint8Array(frameSize * 2);
    const pcm = new DataView(bytes.buffer);
    let sum = 0, power = 0, peak = 0, difference = 0, previous = 0;
    for (let i = 0; i < frame.length; i++) {
      const x = Math.max(-1, Math.min(1, frame[i]));
      sum += x;
      power += x * x;
      if (i) difference += (x - previous) ** 2;
      previous = x;
      peak = Math.max(peak, Math.abs(x));
      pcm.setInt16(i * 2, Math.round(x * (x < 0 ? 32768 : 32767)), true);
    }
    this.pending.push(bytes);
    const energy = Math.max(0, power - sum ** 2 / frameSize);
    const rms = Math.sqrt(energy / frameSize);
    const floor = playing ? this.playbackNoise : this.noise;
    const threshold = this.sent ? Math.max(.004, 1.7 * this.noise)
      : playing ? Math.max(.017, 3.5 * floor) : Math.max(.007, 2.7 * floor);
    const voiced = rms >= threshold && peak < 8 * rms && difference < 1.4 * energy;
    this.streak = voiced ? this.streak + 1 : 0;

    if (!this.sent) {
      // 300 ms includes onset validation. No audio is emitted until speech starts.
      if (this.pending.length > 15) this.pending.shift();
      if (!voiced) {
        const estimate = floor * .95 + .05 * Math.min(rms, .015);
        if (playing) this.playbackNoise = estimate;
        else this.noise = estimate;
      }
      if (this.streak >= (playing ? 6 : 4)) {
        this.turnOnset = this.onset = this.pending.length - this.streak;
        this.voicedFrames = this.streak;
        this.playbackOnset = playing;
        return {event: "start", pcm: this.flush()};
      }
      this.idle = playing ? 0 : this.idle + 1;
      if (this.idle < 500) return {event: "quiet"};
      this.pending.length = 0;
      this.done = true;
      return {event: "timeout"};
    }

    // Isolated clicks must not continually extend the end of a turn. Widen
    // the pause budget for slow speakers after a gap of at least 240 ms.
    const total = this.sent + this.pending.length;
    if (this.streak >= 2) {
      if (this.gap >= 7) {
        this.fluentSince = total - 2;
        // Count at most one hesitation across the whole turn, even when a
        // prerecorded sentence break resets the reported segment below.
        this.phonePause = this.phonePause ? Infinity : this.gap - 1;
      }
      if (this.recordedPause) {
        // Only the diagnostic knows that more speech follows. Start a new
        // sentence budget after two voiced frames, keeping every PCM frame.
        this.onset = total - 2;
        this.longestPause = this.slowGaps = 0;
        this.recordedPause = false;
      } else {
        if (this.gap >= 12) this.slowGaps++;
        this.longestPause = Math.max(this.longestPause, this.gap);
      }
      this.gap = 0;
    } else {
      this.gap++;
      if (moreRecordedSpeech && this.streak === 0 && this.gap >= 12) this.recordedPause = true;
    }
    const lastVoice = total - this.gap;
    const length = lastVoice - this.onset;
    if (voiced) this.voicedFrames++;
    this.cleanFrames = rms < .004 ? this.cleanFrames + 1 : 0;
    const pause = this.phone && this.pauseMode
      ? this.pauseMode === "standard" ? 30 : this.adaptiveFrames(playing, total, lastVoice)
      : this.legacyFrames(playing, total, lastVoice, length);
    if (total >= maxFrames || (!moreRecordedSpeech && this.gap >= pause && this.streak === 0)) {
      this.done = true;
      return {event: "end", pcm: this.flush(), trailingMs: this.streak ? 0 : this.gap * 20};
    }
    // Send every 20 ms phone frame as it is captured. Other modes still
    // batch three frames. Both keep the same onset gate and pre-roll.
    return this.phone || this.pending.length >= 3 ? {event: "speech", pcm: this.flush()} : {event: "speech"};
  }

  private adaptiveFrames(playing: boolean, total: number, lastVoice: number): number {
    // 20 ms frames. Retain the 600 ms safety window on playback, very short
    // sounds, noisy tails or an invalid provider offset.
    if (playing || this.playbackOnset || (this.partialAt && !this.partialEndMs)) return 30;
    if (this.shape === "continuing") return 35;
    if (this.voicedFrames < 12) return 30;
    const resumed = this.fluentSince > 0 && lastVoice - this.fluentSince < 12;
    const fresh = this.partialAt >= lastVoice;
    let target = 18;
    if (resumed || this.shape === "fragment") target = 25;
    else if (fresh && this.shape === "question" && this.partialEndMs >= lastVoice * 20 &&
        this.partialSince >= lastVoice - 6 && total - this.partialSince >= 5) target = 10;
    else if (fresh && (this.shape === "complete" || this.shape === "question")) target = 14;
    return this.cleanFrames >= target ? target : 30;
  }

  private legacyFrames(playing: boolean, total: number, lastVoice: number, length: number): number {
    const unfinished = this.phone && openNegation.test(this.partialText);
    // For general speech, only shorten fluent turns of at least one second. Require a recent
    // hypothesis unchanged for 200 ms, and no internal pause of 120 ms or more.
    // The gap includes the first frame of resumed speech until it is confirmed.
    const fast = this.gap >= 13 && length >= 50 && this.longestPause < 7 &&
      this.partialSince >= this.onset && this.partialAt >= lastVoice - 20 && total - this.partialSince >= 10 &&
      !unfinished &&
      /[\p{L}\p{N}]/u.test(this.partialText) && !/[,;:…–—-]$|\.\.$/u.test(this.partialText);
    // For fluent turns of 1.2 s or longer, finish at 260 ms only if the
    // sentence became stable near the last voice frame and was confirmed
    // during silence at least 100 ms later. Repeats can't freshen an old draft.
    // This only ends capture. The recognizer still has to supply a final.
    const repeated = this.partialAt >= lastVoice + 3 && this.partialAt - this.partialSince >= 5;
    const confirmed = fast && !playing && length >= 60 && this.partialSince >= lastVoice - 8 &&
      repeated && completePartial(this.partialText);
    // A fresh whole phrase needs 260 ms with confirmation or 320 ms alone,
    // including fluent 400–460 ms turns that would otherwise wait 680 ms.
    const phrase = this.phone && !playing && !this.playbackOnset && this.gap >= 13 &&
      length >= 20 && length <= 100 && this.longestPause < 7 &&
      total - this.partialSince >= 7 && shortPhonePhrase(this.partialText);
    const draftDelay = this.partialSince - lastVoice;
    const fresh = phrase && draftDelay >= -6 && draftDelay <= 9;
    // ASR may still be connecting when a very short utterance ends. Allow
    // 200–400 ms delivery delay, still requiring 140 ms of unchanged text
    // and 400 ms of silence. Repeats cannot move a stale draft into range.
    const delayed = phrase && length < 24 && draftDelay >= 10 && draftDelay <= 20;
    // A streaming draft may lag speech by the recognizer's lookahead plus
    // transit time. On sustained turns use that evidence even during a slow
    // speaker's pause; never lengthen a budget in order to wait for a draft.
    // Allow one pause up to 320 ms with at least 500 ms of speech after it.
    // Require 1 s excluding that pause. Bare text needs 140 ms unchanged or
    // an extension of a recent two-word prefix. A conflicting correction
    // during silence requires 160 ms. Always observe two more quiet frames.
    const stable = total - this.partialSince;
    const extended = this.extendedPrefix && this.previousDraftAt >= lastVoice - 20;
    const sustained = lastVoice - this.turnOnset - this.phonePause >= 60;
    const phoneSentence = this.phone && !playing && !this.playbackOnset && !unfinished && this.gap >= 13 &&
      this.phonePause <= 16 && lastVoice - this.turnOnset - this.phonePause >= 50 &&
      lastVoice - this.fluentSince >= 25 && draftDelay >= -8 && draftDelay <= (sustained ? 35 : 15) &&
      stable >= (this.previousDraftAt > lastVoice && !extended ? 8 : 2) &&
      completePartial(this.partialText, extended || stable >= 7);
    const normal = confirmed || (fresh && repeated) ? 13 : fresh ? 16 : delayed ? 20 :
      length < 24 ? 34 : fast ? 17 : 24;
    // A single old hesitation need not extend the final pause indefinitely.
    // Require 1.2 s of resumed fluent speech and a sentence ending updated
    // near the last voice frame, stable for 300 ms. Repeats cannot refresh it.
    const completed = this.slowGaps === 1 && this.gap >= 24 && lastVoice - this.fluentSince >= 60 &&
      this.partialSince >= lastVoice - 10 && total - this.partialSince >= 15 &&
      /[\p{L}\p{N}][.!?։]$/u.test(this.partialText);
    const budget = this.longestPause >= 12 && !completed ? Math.min(64, Math.max(40, this.longestPause + 15)) : normal;
    // With at least 180 ms of stable, corroborated text, leave 280 ms of
    // silence (300 ms with one hesitation). Otherwise retain 320–340 ms.
    const strong = phoneSentence && sustained && stable >= 9 && (extended || completePartial(this.partialText));
    const adaptive = phoneSentence ? Math.min(budget, (strong ? 14 : 16) + (this.phonePause ? 1 : 0)) : budget;
    // Explicit ASR coverage of every voiced frame allows 240 ms of
    // silence (260 ms without punctuation). Retain another 40 ms after a
    // hesitation. Speech resuming on the boundary still prevents a stop.
    const covered = this.phone && !playing && !this.playbackOnset && !unfinished && this.gap >= 11 &&
      sustained && this.phonePause <= 16 && lastVoice - this.fluentSince >= 25 &&
      this.partialEndMs >= lastVoice * 20 && draftDelay >= 0 &&
      stable >= (this.previousDraftAt > lastVoice && !extended ? 8 : 5) &&
      completePartial(this.partialText, extended || repeated || stable >= 9);
    let pause = covered ? Math.min(adaptive, (completePartial(this.partialText) ? 12 : 13) +
      (this.phonePause ? 2 : 0)) : adaptive;
    // The final hypothesis often arrives 320–440 ms after speech. A
    // recent, meaningful ending can instead trigger ASR finalization.
    // Count from the first observation so repeats cannot revive stale text.
    // Never shorten a hesitation, an interruption, or a correction in silence.
    if (this.phone && !playing && !this.playbackOnset && !unfinished && this.gap >= 11 &&
        !this.phonePause && length >= 48 && draftDelay >= -8 && stable >= 4 &&
        this.partialEndMs >= lastVoice * 20 - 320 &&
        (this.previousDraftAt < lastVoice || this.advancingPrefix) &&
        fluentPhoneEnding(this.partialText, this.advancingPrefix)) {
      const corroborated = this.advancingPrefix && sustained && stable >= 6;
      pause = Math.min(pause, corroborated && covered ? 11 : corroborated ? 13 : 14);
    }
    return pause;
  }
}

export function openVoiceMic(
  signal: AbortSignal, onFrame: (frame: Float32Array) => void, onReady: () => void,
): Promise<void> {
  return readMicrophone(signal, frame => { onFrame(frame); return false; }, onReady, false);
}

export async function captureSpeech(signal: AbortSignal, onListening: () => void): Promise<Blob> {
  const input = new Utterance();
  await readMicrophone(signal, frame => {
    const status = input.push(frame);
    if (status === "quiet") throw new QuietInput();
    return status === "done";
  }, onListening, true);
  return input.wav();
}

function readMicrophone(
  signal: AbortSignal, onFrame: (frame: Float32Array) => boolean, onReady: () => void, oneShot: boolean,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let context: AudioContext | undefined;
    let stream: MediaStream | undefined;
    let node: AudioWorkletNode | undefined;
    let timer: number | undefined;
    function disconnected() { finish(new Error("Microphone disconnected")); }
    let closed = false;
    function finish(reason?: unknown) {
      if (closed) return;
      closed = true;
      window.clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      stream?.getTracks().forEach(track => {
        track.removeEventListener("ended", disconnected);
        track.stop();
      });
      if (node) {
        node.onprocessorerror = null;
        node.port.onmessage = null;
        node.port.close();
        node.disconnect();
      }
      void context?.close().catch(() => {});
      if (reason) reject(reason);
      else resolve();
    }
    function abort() { finish(new DOMException("Cancelled", "AbortError")); }
    if (signal.aborted) return abort();
    signal.addEventListener("abort", abort, { once: true });
    if (oneShot) timer = window.setTimeout(() => finish(new Error("Microphone timeout")), 30000);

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
      stream.getTracks().forEach(track => track.addEventListener("ended", disconnected));
      node = new AudioWorkletNode(context, "studio-capture", { channelCount: 1, channelCountMode: "explicit" });
      node.onprocessorerror = () => finish(new Error("Audio processor error"));
      node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        if (closed) return;
        try {
          if (onFrame(data)) finish();
        } catch (error) { finish(error); }
      };
      context.createMediaStreamSource(stream).connect(node);
      // The worklet never writes to its output. No local microphone playback.
      node.connect(context.destination);
      window.clearTimeout(timer);
      if (oneShot) timer = window.setTimeout(() => finish(new Error("Capture timeout")), 32000);
      onReady();
    }
    void start().catch(finish);
  });
}

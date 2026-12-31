import { useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { StudioError, type StudioLanguage } from "./agentStudioApi";
import type { studioChatApi, ChatOptions, ChatReply, SpeechTiming } from "./studioChatApi";
import { locales } from "./studioFlowModel";
import { openAsr } from "./studioAsr";
import { playPcm } from "./studioPlayback";
import { hasPhonePcm, PhoneAudioTimeout } from "./studioPhonePcm";
import { checkSpeech } from "./studioSpeechCheck";
import { captureSpeech, QuietInput, LiveVad, openVoiceMic, type PhonePause } from "./studioMicrophone";
import { useI18n } from "./i18n";

const labels = {
  interrupt: ["Listening · Speak to interrupt", "Слушаю · Говорите, чтобы прервать", "Լսում եմ · Խոսեք՝ ընդհատելու համար"],
  check: ["Test ASR on reply", "Проверить ASR на ответе", "Ստուգել ASR-ը պատասխանով"],
  checking: ["Testing speech recognition without the microphone…", "Проверяю распознавание без микрофона…", "Ստուգում եմ խոսքի ճանաչումն առանց խոսափողի…"],
  checked: ["Streaming transcript", "Результат потокового распознавания", "Հոսքային ճանաչման արդյունքը"],
  explain: ["Send up to 10 seconds of the last reply back to the speech server. No message will be submitted.", "На речевой сервер уйдут до 10 секунд последней озвучки. Сообщение в чат не отправится.", "Վերջին պատասխանի մինչև 10 վայրկյանը կուղարկվի խոսքի սերվերին։ Զրույցում հաղորդագրություն չի ուղարկվի։"],
  localVoice: ["Preloaded phrase", "Фраза из памяти", "Նախապես բեռնված արտահայտություն"],
  startAudio: ["Start to audio", "От запуска до звука", "Մեկնարկից մինչև ձայն"],
  preparedVoice: ["Prepared phrase", "Готовая фраза", "Պատրաստի արտահայտություն"],
  liveVoice: ["Live speech", "Синтез в реальном времени", "Ուղիղ ձայնարկում"],
  first: ["First audio", "Начало звука", "Ձայնի սկիզբ"],
  final: ["ASR finalization", "Завершение ASR", "ASR-ի ավարտ"],
  elapsed: ["Turn to audio", "От отправки до звука", "Ուղարկումից մինչև ձայն"],
  ms: ["ms","мс","մվ"],
  consent: ["Enable voice for this test", "Включить голос для этого теста", "Միացնել ձայնը այս փորձարկման համար"],
  disclosure: [
    "I agree to send microphone audio and agent replies to the company’s SatisfAI speech server. Use test data only. Choose a recording mode to start the microphone.",
    "Я разрешаю отправлять звук с микрофона и ответы агента на речевой сервер SatisfAI компании. Используйте тестовые данные. Микрофон включится после выбора режима записи.",
    "Համաձայն եմ, որ խոսափողի ձայնն ու գործակալի պատասխաններն ուղարկվեն ընկերության SatisfAI խոսքի սերվերին։ Օգտագործեք միայն փորձնական տվյալներ։ Խոսափողը կմիանա ձայնագրման ռեժիմն ընտրելիս։",
  ],
  local: ["Voice requires permission for external processing in the agent settings.", "Для голоса разрешите внешнюю обработку в настройках агента.", "Ձայնի համար գործակալի կարգավորումներում թույլատրեք արտաքին մշակում։"],
  unavailable: ["Voice is unavailable for this company.", "Для этой компании голос недоступен.", "Այս ընկերության համար ձայնը հասանելի չէ։"],
  dictate: ["Dictate", "Продиктовать", "Թելադրել"],
  auto: ["Hands-free", "Без рук", "Առանց ձեռքերի"],
  hint: ["Review dictation before sending. Hands-free sends each turn after a pause.", "Диктовку можно исправить. В режиме «Без рук» реплики отправляются после паузы.", "Թելադրածը կարող եք ուղղել։ «Առանց ձեռքերի» ռեժիմում խոսքն ուղարկվում է դադարից հետո։"],
  replay: ["Play reply", "Прослушать ответ", "Լսել պատասխանը"],
  mute: ["Read replies aloud", "Озвучивать ответы", "Հնչեցնել պատասխանները"],
  stop: ["Stop", "Остановить", "Կանգնեցնել"],
  opening: ["Opening microphone…", "Подключаю микрофон…", "Միացնում եմ խոսափողը…"],
  listening: ["Listening", "Слушаю", "Լսում եմ"],
  sending: ["Transcribing…", "Распознаю речь…", "Ճանաչում եմ խոսքը…"],
  preparing: ["Preparing audio…", "Готовлю озвучку…", "Պատրաստում եմ ձայնը…"],
  playing: ["Playing reply", "Агент говорит", "Գործակալը խոսում է"],
  audioTimeout: ["TTS Engine did not return speech within 3 seconds. You can read the reply in the chat.",
    "За 3 секунды от TTS Engine не поступила речь. Ответ доступен в чате.",
    "TTS Engine-ից 3 վայրկյանում խոսք չստացվեց։ Պատասխանը կարող եք կարդալ զրույցում։"],
  quiet: ["No speech detected. Try again.", "Речь не распознана. Повторите попытку.", "Խոսք չի հայտնաբերվել։ Փորձեք կրկին։"],
  mic: ["Check microphone access or type a message.", "Проверьте доступ к микрофону или напишите сообщение.", "Ստուգեք խոսափողի թույլտվությունը կամ գրեք հաղորդագրություն։"],
  retry: ["Voice is unavailable. Continue by typing.", "Голос недоступен. Можно продолжить текстом.", "Ձայնը հասանելի չէ։ Շարունակեք գրելով։"],
  blocked: ["Press Play reply to hear the audio.", "Нажмите «Прослушать ответ», чтобы включить звук.", "Սեղմեք «Լսել պատասխանը» ձայնը միացնելու համար։"],
  long: ["Long reply shown as text.", "Длинный ответ доступен в тексте.", "Երկար պատասխանը ներկայացված է տեքստով։"],
  paused: ["Choose an action to continue.", "Для продолжения выберите действие.", "Շարունակելու համար ընտրեք գործողություն։"],
} as const;
type Label = keyof typeof labels;
const translate = (locale: StudioLanguage) => (key: Label) => labels[key][locales[locale]];

export function VoiceConsent({options, enabled, disabled, change}: {
  options: ChatOptions; enabled: boolean; disabled: boolean; change: (enabled: boolean) => void;
}) {
  const t = translate(useI18n().locale);
  if (!options.voiceReady) return options.voiceReason ?
    <small>{t(options.voiceReason === "local_only" ? "local" : "unavailable")}</small> : null;
  return <div className="sc-model">
    <label className="as-check">
      <input type="checkbox" checked={enabled} disabled={disabled} onChange={e => change(e.target.checked)}
        aria-describedby="sc-voice-disclosure" />
      {t("consent")} · {options.voiceEngine === "higgs" ? "Higgs" : "TTS Engine"}
    </label>
    <small id="sc-voice-disclosure">{t("disclosure")}</small>
  </div>;
}

function play(blob: Blob, signal: AbortSignal, onPlaying?: () => void) {
  return new Promise<void>((resolve, reject) => {
    const audio = new Audio();
    const url = URL.createObjectURL(blob);
    function end() {
      audio.onplaying = audio.onended = audio.onerror = null;
      signal.removeEventListener("abort", end);
      audio.pause();
      audio.removeAttribute("src");
      URL.revokeObjectURL(url);
      resolve();
    }
    function failed() { reject(new Error("Playback failed")); end(); }
    signal.addEventListener("abort", end, { once: true });
    audio.onended = end;
    audio.onerror = failed;
    audio.onplaying = onPlaying ?? null;
    audio.src = url;
    audio.play().catch(failed);
  });
}

export type VoiceControls = { stop: () => void; autoPcm: boolean };
export type SpeechMetrics = {
  headersMs: number;
  firstBlockMs?: number;
  audibleMs?: number;
  server?: SpeechTiming;
};
export type VoiceMetric =
  | { kind: "interrupt" }
  | { kind: "asr"; ms: number; pause?: number }
  | { kind: "synthesis"; turn: number; timing: SpeechMetrics }
  | { kind: "audio"; turn: number; elapsed: number; speech?: number };
type Props = {
  ref: Ref<VoiceControls>;
  api: ReturnType<typeof studioChatApi>;
  answer: ChatReply;
  submitted?: number;
  getClip?: () => ReturnType<import("./studioPreload").SessionPhrases["find"]>;
  phoneOutput?: { running: () => AudioContext | undefined; close: () => void };
  phonePause?: PhonePause;
  busy: boolean;
  hasText: boolean;
  seconds: number;
  onMetric?: (event: VoiceMetric) => void;
  measureSpeech?: boolean;
  onServerFinal?: (listenId: string, signal: AbortSignal, final: Promise<void>) => void;
  onTranscript: (text: string, send: boolean) => void;
  onFailure: (reason: StudioError) => void;
};
export function StudioVoice({ref, api, answer, getClip, phoneOutput, phonePause, submitted, busy, hasText, seconds, onTranscript, onServerFinal, onFailure, onMetric, measureSpeech}: Props) {
  const t = translate(useI18n().locale);
  const [status, setStatus] = useState<Label>();
  const [read, setRead] = useState(true);
  const [continuous, setContinuous] = useState(false);
  const [expired, setExpired] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const handsFree = useRef(false);
  const playbackTail = useRef<AbortController | null>(null);
  const warmAttempted = useRef(false);
  const [preview, setPreview] = useState("");
  const [checkResult, setCheckResult] = useState("");
  const [timing, setTiming] = useState<{asr?:number; first?:number; elapsed?:number; source?:string | null}>({});
  const sentAt = useRef<number | undefined>(undefined);
  const speechEnd = useRef<number | undefined>(undefined);
  const audibleRequest = useRef<AbortController | null>(null);
  const mic = useRef<AbortController | null>(null);
  const vad = useRef<LiveVad | undefined>(undefined);
  const recognizing = useRef<ReturnType<typeof openAsr> | undefined>(undefined);
  const current = useRef({answer, api, onTranscript, onServerFinal, read});
  const live = typeof AudioContext !== "undefined" && typeof WebSocket !== "undefined";
  useLayoutEffect(() => { current.current = {answer, api, onTranscript, onServerFinal, read}; });
  const cached = useRef<Blob | undefined>(undefined);
  const active = answer.status === "waiting";
  const canRecord = active && !busy && !hasText;
  const processing = status === "checking" || status === "opening" || status === "listening" || status === "sending";
  const speaking = status === "preparing" || status === "playing";

  function closeMic() {
    mic.current?.abort();
    mic.current = null;
    recognizing.current = undefined;
    vad.current = undefined;
    handsFree.current = false;
    warmAttempted.current = false;
    setContinuous(false);
    setPreview("");
  }

  function stop(message?: Label) {
    closeMic();
    sentAt.current = undefined;
    speechEnd.current = undefined;
    audibleRequest.current = null;
    setCheckResult("");
    pending.current?.abort();
    pending.current = null;
    setStatus(message);
  }
  useImperativeHandle(ref, () => ({ stop: () => stop(), autoPcm: live && read && !expired }));
  useEffect(() => {
    const hide = () => { if (document.hidden) stop(); };
    const leave = () => stop();
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", leave);
    const timer = window.setTimeout(() => { stop(); setExpired(true); }, Math.min(1800, seconds) * 1000);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", leave);
      mic.current?.abort();
      mic.current = null;
      pending.current?.abort();
      pending.current = null;
      cached.current = undefined;
    };
  }, [seconds]);

  function failed(error: unknown, fallback: Label) {
    if (error instanceof PhoneAudioTimeout) return stop("audioTimeout");
    if (error instanceof StudioError) {
      if (error.status === 401 || ["expired", "configuration_changed", "stale_session", "archived"].includes(error.code)) {
        stop(); onFailure(error); return;
      }
      if (error.code === "voice_too_long") return stop("long");
      if (error.code === "no_speech") return stop("quiet");
    }
    stop(error instanceof QuietInput ? "quiet" : fallback);
  }

  function connectInput(detector: LiveVad, signal: AbortSignal, warm: boolean) {
    const {api, answer} = current.current;
    const input = openAsr(api, answer, signal, (text, endMs) => {
      if (signal.aborted || vad.current !== detector) return;
      detector.partial(text, endMs);
      setPreview(text);
    }, true, undefined, warm ? () => {
      // After prolonged silence, only the next confirmed onset may reconnect.
      if (recognizing.current === input) recognizing.current = undefined;
    } : undefined, phoneOutput && handsFree.current ? {} : undefined);
    recognizing.current = input;
  }

  // The relay interrupts server synthesis on upgrade. Once the entire response
  // is local it is safe to connect while the last audio buffers are draining.
  function preparePhoneInput() {
    const detector = vad.current;
    const signal = mic.current?.signal;
    const playing = pending.current;
    if (playing && (playing !== playbackTail.current || playing.signal.aborted)) return;
    if (phoneOutput && handsFree.current && !warmAttempted.current && !recognizing.current &&
        detector && signal && !signal.aborted && !document.hidden) {
      warmAttempted.current = true;
      connectInput(detector, signal, true);
    }
  }

  // Keep a single echo-cancelled microphone open across hands-free turns.
  // Frames are ignored while waiting on the workflow. Previews never submit turns.
  function listen(auto: boolean) {
    closeMic();
    setCheckResult("");
    const controller = new AbortController();
    const {signal} = controller;
    mic.current = controller;
    handsFree.current = auto;
    setContinuous(auto);
    if (!pending.current) setStatus("opening");
    void openVoiceMic(signal, frame => {
      const detector = vad.current;
      if (signal.aborted || !detector) return;
      const event = detector.push(frame, !!pending.current);
      if (event.event === "timeout") return stop("quiet");
      if (event.event === "start") {
        // Silence both the device queue and the in-flight fetch before any network round trip.
        const interrupted = pending.current && pending.current === audibleRequest.current;
        pending.current?.abort();
        pending.current = null;
        audibleRequest.current = null;
        if (interrupted) onMetric?.({ kind: "interrupt" });
        setStatus("listening");
        if (!recognizing.current) connectInput(detector, signal, false);
      }
      if (event.pcm) recognizing.current?.push(event.pcm);
      if (event.event !== "end" || !recognizing.current) return;
      const stream = recognizing.current;
      recognizing.current = undefined;
      vad.current = undefined;
      setStatus("sending");
      const endpoint = performance.now();
      let direct = false;
      const final: Promise<void> = stream.finish(auto ? listenId => {
        const { onServerFinal, read } = current.current;
        if (!onServerFinal || !read || document.hidden || signal.aborted) return;
        return () => {
          direct = true;
          // finish can send stop synchronously. Defer only the reference to
          // its completion, so the phone request starts in the same task.
          onServerFinal(listenId, signal, Promise.resolve().then(() => final));
        };
      } : undefined).then(text => {
        if (signal.aborted) return;
        const now = performance.now();
        const ms = Math.round(now - endpoint);
        setTiming({asr: ms});
        onMetric?.({ kind: "asr", ms, pause: event.trailingMs });
        speechEnd.current = auto ? endpoint - event.trailingMs : undefined;
        sentAt.current = auto ? now : undefined;
        setPreview("");
        setStatus(undefined);
        if (!auto) closeMic();
        if (!direct) current.current.onTranscript(text, auto);
      });
      // A direct turn is owned by the phone until both operations finish.
      void final.catch(error => { if (!direct && !signal.aborted) failed(error, "retry"); });
    }, () => {
      if (signal.aborted) return;
      vad.current = new LiveVad(!!phoneOutput && auto, phonePause);
      if (!pending.current) setStatus("listening");
      preparePhoneInput();
    }).catch(error => { if (!signal.aborted) failed(error, "mic"); });
  }

  async function runCheck() {
    if (!cached.current || pending.current || mic.current || busy || !active) return;
    const request = new AbortController();
    pending.current = request;
    setCheckResult("");
    setStatus("checking");
    try {
      const result = await checkSpeech(cached.current, api, answer, request.signal, setPreview);
      if (request.signal.aborted) return;
      pending.current = null;
      setStatus(undefined);
      setPreview("");
      setCheckResult(result);
    } catch (error) {
      if (!request.signal.aborted) failed(error, "retry");
    }
  }

  async function record(auto: boolean) {
    if (!canRecord || expired || document.hidden || (auto && answer.actions.length)) return;
    if (live) return listen(auto);
    stop();
    handsFree.current = auto;
    setContinuous(auto);
    const request = new AbortController();
    pending.current = request;
    const {signal} = request;
    setStatus("opening");
    let captured = false;
    try {
      const blob = await captureSpeech(signal, () => { if (!signal.aborted) setStatus("listening"); });
      if (signal.aborted) return;
      captured = true;
      setStatus("sending");
      const endpoint = performance.now();
      const { text } = await api.transcribe(signal, answer, blob);
      if (signal.aborted) return;
      if (!text?.trim() || text.length > 2048) return stop("quiet");
      onMetric?.({kind: "asr", ms: Math.round(performance.now() - endpoint)});
      speechEnd.current = auto ? endpoint : undefined;
      pending.current = null;
      setStatus(undefined);
      onTranscript(text.trim(), auto);
    } catch (error) {
      if (!signal.aborted) failed(error, captured ? "retry" : "mic");
    }
  }

  async function speak(manual = false) {
    if (document.hidden || expired) return stop();
    pending.current?.abort();
    const request = new AbortController();
    audibleRequest.current = null;
    playbackTail.current = null;
    pending.current = request;
    const {signal} = request;
    try {
      if (answer.messages.length && (manual || read)) {
        setStatus("preparing");
        // A combined response starts at the phone event, before React receives
        // the reply. A separate /speak request has its own timing origin.
        const began = measureSpeech && !manual && submitted != null && hasPhonePcm(answer)
          ? submitted : performance.now();
        const endpoint = speechEnd.current;
        speechEnd.current = undefined;
        let timing: SpeechMetrics | undefined;
        const report = (next: SpeechMetrics) => {
          if (signal.aborted || request !== pending.current || current.current.answer !== answer) return;
          timing = next;
          onMetric?.({ kind: "synthesis", turn: answer.turn, timing: next });
        };
        const audible = (at: number) => {
          if (signal.aborted || request !== pending.current || audibleRequest.current === request) return;
          audibleRequest.current = request;
          if (!manual && submitted != null) {
            if (timing) report({ ...timing, audibleMs: Math.round(at - began) });
            onMetric?.({ kind: "audio", turn: answer.turn, elapsed: Math.round(at - submitted),
              speech: endpoint == null ? undefined : Math.round(at - endpoint) });
          }
        };
        let source: string | null = null;
        const identify = (value: string | null) => { source = value; };
        const started = () => {
          if (signal.aborted) return;
          const now = performance.now();
          const from = sentAt.current ?? submitted;
          const elapsed = from == null ? undefined : Math.round(now - from);
          if (!manual) setTiming(previous => ({...previous, first: Math.round(now - began), elapsed, source}));
          sentAt.current = undefined;
          setStatus("playing");
        };
        if (!cached.current && live) {
          const clip = !manual && !answer.citation ? getClip?.() : undefined;
          if (clip) identify("preloaded");
          const headers = measureSpeech && !manual ? (server?: SpeechTiming, at = performance.now()) =>
            report({ headersMs: Math.round(at - began), server }) : undefined;
          const stream = clip?.stream ?? await api.pcm(signal, answer, identify, headers);
          if (signal.aborted) return;
          if (stream) {
            const tail = () => {
              if (signal.aborted || request !== pending.current || current.current.answer !== answer) return;
              playbackTail.current = request;
              preparePhoneInput();
            };
            const replay = onMetric && phoneOutput
              ? await playPcm(stream, signal, started, clip?.context ?? phoneOutput.running(), audible, tail, () => {
                if (timing) report({ ...timing, firstBlockMs: Math.round(performance.now() - began) });
              })
              : onMetric ? await playPcm(stream, signal, started, clip?.context, audible)
              : clip?.context ? await playPcm(stream, signal, started, clip.context) : await playPcm(stream, signal, started);
            if (!signal.aborted && !answer.citation) cached.current = replay;
          }
        } else {
          const blob = cached.current ?? await api.speak(signal, answer, identify);
          if (signal.aborted) return;
          if (blob) {
            if (!answer.citation) cached.current = blob;
            started();
            await play(blob, signal, onMetric ? () => audible(performance.now()) : undefined);
          }
        }
      }
      if (signal.aborted) return;
      pending.current = null;
      setStatus(mic.current ? "listening" : undefined);
      preparePhoneInput();
      if (!live && handsFree.current) {
        if (!active || answer.actions.length) return stop(active ? "paused" : undefined);
        await record(true);
      }
    } catch (error) {
      if (!signal.aborted) failed(error, cached.current || (error instanceof DOMException && error.name === "NotAllowedError") ? "blocked" : "retry");
    }
  }

  const onReply = useEffectEvent(() => {
    cached.current = undefined;
    setCheckResult("");
    if (live && mic.current) {
      if (!active || answer.actions.length || !handsFree.current) closeMic();
      else {
        warmAttempted.current = false;
        vad.current = new LiveVad(!!phoneOutput, phonePause);
      }
    }
    void speak().finally(() => { if (!active) phoneOutput?.close(); });
  });
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) onReply(); });
    return () => { cancelled = true; pending.current?.abort(); };
  }, [answer]);

  if (expired) return <small>{t("retry")}</small>;
  return <div className="sc-voice">
    <div className="as-actions">
      {active && !processing && !continuous && !mic.current && <>
        <button type="button" disabled={!canRecord} onClick={() => void record(false)}>
          <svg viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" fill="none" strokeWidth="1.8" aria-hidden="true">
            <rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/>
          </svg>{t("dictate")}
        </button>
        {!answer.actions.length && <button type="button" disabled={!canRecord} onClick={() => void record(true)}>{t("auto")}</button>}
      </>}
      {(mic.current || continuous || processing || speaking) && <button className="sc-voice-stop" type="button" onClick={() => stop()}>
        <span aria-hidden="true">■</span> {t("stop")}
      </button>}
      {!continuous && !processing && !speaking && !!answer.messages.length &&
        <button type="button" disabled={busy} onClick={() => void speak(true)}>{t("replay")}</button>}
      <label className="as-check">
        <input type="checkbox" checked={read} onChange={e => {
          setRead(e.target.checked);
          if (speaking) { pending.current?.abort(); pending.current = null; setStatus(mic.current ? "listening" : undefined); }
        }}/>{t("mute")}
      </label>
    </div>
    <small role="status" data-live={status === "listening"}>
      {status === "playing" && continuous ? t("interrupt") : status ? t(status) : active && !continuous && !answer.actions.length ? t("hint") : null}
    </small>
    {preview && <div className="sc-voice-preview" dir="auto">{preview}</div>}
    {checkResult && <div className="sc-voice-preview"><strong>{t("checked")}</strong> <span dir="auto">{checkResult}</span></div>}
    <div className="sc-voice-timings">
      {timing.source === "preloaded" && <small>{t("localVoice")}</small>}
      {(timing.source === "prepared" || timing.source === "live" || timing.source === "overlap") &&
        <small>{t(timing.source === "prepared" ? "preparedVoice" : "liveVoice")}</small>}
      {!onMetric && (["asr", "first", "elapsed"] as const).map(k => timing[k] != null &&
        <small key={k}>{t(k === "asr" ? "final" : k === "elapsed" && answer.turn === 0 ? "startAudio" : k)} {timing[k]} {t("ms")}</small>)}
      {live && active && cached.current && !continuous && !processing && !speaking &&
        <button type="button" disabled={busy || hasText} title={t("explain")} onClick={() => void runCheck()}>{t("check")}</button>}
    </div>
  </div>;
}

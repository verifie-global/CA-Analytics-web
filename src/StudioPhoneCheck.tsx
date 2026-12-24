import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";
import type { AppSettings } from "./types";
import { StudioError, type StudioAgent, type StudioLanguage } from "./agentStudioApi";
import { studioChatApi } from "./studioChatApi";
import { studioPhoneApi } from "./studioPhoneApi";
import { locales } from "./studioFlowModel";
import { samplesOf } from "./studioSpeechCheck";
import { replayPhoneSpeech } from "./studioPhoneReplay";
import { readPhoneSignal } from "./studioPhoneSignal";
import { hasPhonePcm } from "./studioPhonePcm";

type Props = {
  settings: AppSettings; agent: StudioAgent; language: StudioLanguage; enabled: boolean; externalConsent: boolean; consentRoute?: string;
  streamSpeech: boolean; onBusy: (busy: boolean) => void; onUnauthorized: () => void;
};

const strings = {
  start: ["Check without microphone", "Проверить без микрофона", "Ստուգել առանց խոսափողի"],
  note: ["The first 10 seconds of the greeting count as one turn, including pauses between sentences. Model and voice charges may apply.",
    "Первые 10 секунд приветствия считаются одной репликой, включая паузы между предложениями. Возможна плата за модель и речь.",
    "Ողջույնի առաջին 10 վայրկյանը համարվում է մեկ խոսք՝ ներառյալ նախադասությունների միջև դադարները։ Խոսքի և մոդելի ծառայությունները կարող են վճարովի լինել։"],
  cancel: ["Stop check", "Остановить проверку", "Դադարեցնել ստուգումը"],
  opening: ["Preparing the greeting", "Подготовка приветствия", "Ողջույնի պատրաստում"],
  speech: ["Recognizing speech", "Распознавание речи", "Խոսքի ճանաչում"],
  model: ["Waiting for the reply", "Ожидание ответа", "Պատասխանի սպասում"],
  voice: ["Checking the reply audio", "Проверка озвучки ответа", "Պատասխանի ձայնի ստուգում"],
  failed: ["Check stopped at this step", "Проверка остановилась на этапе", "Ստուգումը կանգ առավ այս քայլում"],
  complete: ["Speech, language model and reply audio verified", "Распознавание, модель и озвучка проверены", "Խոսքի ճանաչումը, մոդելը և պատասխանի ձայնը ստուգված են"],
  partial: ["Audio verified. The model did not supply this reply.", "Звук проверен. Модель не сформировала этот ответ.", "Ձայնը ստուգված է։ Այս պատասխանը մոդելը չի ձևավորել։"],
  first: ["Speech end to first audio received", "От конца речи до получения первого звука", "Խոսքի ավարտից մինչև առաջին ձայնի ստացումը"],
  target: ["Target under 1 s", "Цель менее 1 с", "Նպատակը՝ 1 վրկ-ից քիչ"],
  pause: ["End-of-speech pause", "Пауза после речи", "Դադար խոսքից հետո"],
  stt: ["STT finalization", "Завершение STT", "STT-ի ավարտ"],
  fallback: ["HTTP fallback", "резервный HTTP", "պահուստային HTTP"],
  turn: ["Reply incl. network", "Ответ с учётом сети", "Պատասխան՝ ներառյալ ցանցը"],
  tts: ["TTS to first sound", "TTS до первого звука", "TTS մինչև առաջին ձայնը"],
  wait: ["Reply to first sound", "От ответа до первого звука", "Պատասխանից մինչև առաջին ձայնը"],
  overlap: ["Speech synthesis started {ms} ms before the model finished.",
    "Синтез речи начался за {ms} мс до завершения ответа модели.",
    "Խոսքի սինթեզը սկսվել է մոդելի պատասխանի ավարտից {ms} մվ առաջ։"],
  early: ["The server started speech synthesis before the browser requested audio.",
    "Сервер начал синтез речи до запроса аудио из браузера.",
    "Սերվերը սկսել է խոսքի սինթեզը նախքան դիտարկիչը ձայն կպահանջեր։"],
  full: ["Full audio received", "Вся озвучка получена", "Ամբողջ ձայնը ստացվել է"],
  hint: ["The reply time includes the model. Audio arrival excludes speaker playback.",
    "Время ответа включает модель. Измеряется получение звука без вывода на динамик.",
    "Պատասխանի ժամանակը ներառում է մոդելը։ Չափվում է ձայնի ստացումն առանց նվագարկման։"],
  cached: ["prepared audio", "готовая запись", "պատրաստի ձայն"],
  combined: ["Reply and audio in one request", "Ответ и звук за один запрос", "Պատասխանն ու ձայնը մեկ հարցումով"],
  live: ["live synthesis", "синтез в реальном времени", "սինթեզ իրական ժամանակում"],
  parallel: ["early synthesis", "синтез начался заранее", "սինթեզը սկսվել է նախապես"],
  ms: ["ms", "мс", "մվ"],
} as const;
type Step = "opening" | "speech" | "model" | "voice";
type Report = {
  first: number; pause: number; stt: number; turn: number; model: number; tts: number; full: number;
  usedModel: boolean; cached: boolean; combined: boolean; fallback: boolean; heard: string; answer: string;
  speechLeadMs?: number;
};

// Only the agent's own opening is fed back. No microphone, arbitrary file or
// browser audio output is used. This measures arrival, not device playback.
export async function checkPhone(phone: ReturnType<typeof studioPhoneApi>, audio: ReturnType<typeof studioChatApi>,
    revision: number, language: StudioLanguage, externalConsent: boolean, signal: AbortSignal, stage: (step: Step) => void,
    consentRoute?: string, streamSpeech = false): Promise<Report> {
  stage("opening");
  const ring = await phone.start(signal, { mode: "conversation", agentRevision: revision, workflowRevision: 0,
    direction: "inbound", language, voiceConsent: true, useLlm: true, externalConsent,
    ...(externalConsent && consentRoute ? { consentRoute } : {}) });
  try {
    signal.throwIfAborted();
    const answered = await phone.event(signal, ring, { kind: "answer" });
    if (!answered.reply || answered.state !== "connected") throw new Error("No opening");
    const greeting = await audio.speak(signal, answered.reply);
    if (!greeting) throw new Error("No greeting audio");
    const frames = await samplesOf(greeting, signal);
    stage("speech");
    const { text, speechEnd, endpoint, fallback } = await replayPhoneSpeech(frames, audio, answered.reply, signal);
    signal.throwIfAborted();
    const recognized = performance.now();
    stage("model");
    const result = await phone.event(signal, answered, { kind: "speech", value: text,
      ...(streamSpeech && externalConsent && consentRoute ? { streamSpeech: true } : {}) });
    const reply = result.reply;
    if (!reply?.messages.length || result.state === "transferring") throw new Error("No spoken reply");
    stage("voice");
    const requested = performance.now();
    let cached = false;
    let speechLeadMs: number | undefined;
    const stream = await audio.pcm(signal, reply, source => {
      cached = source === "prepared";
      // A prefetched phrase can be discarded. Only the audio response confirms it was used.
      if (source === "overlap") {
        const lead = result.speechLeadMs;
        speechLeadMs = lead != null && Number.isSafeInteger(lead) && lead > 0 ? lead : 0;
      }
    });
    if (!stream) throw new Error("No reply audio");
    const arrival = await readPhoneSignal(stream, signal);
    const full = Math.round(performance.now() - requested);
    // Round cumulative timestamps so the four displayed phases add up exactly.
    const pause = Math.round(endpoint - speechEnd);
    const recognizedAt = Math.round(recognized - speechEnd);
    const requestedAt = Math.round(requested - speechEnd);
    const first = Math.round(arrival - speechEnd);
    const tts = first - requestedAt;
    return { first, pause, stt: recognizedAt - pause, turn: requestedAt - recognizedAt, fallback,
      model: reply.llmMs, tts, full: Math.max(full, tts), usedModel: reply.source === "llm", cached, speechLeadMs,
      combined: hasPhonePcm(reply), heard: reply.visitorEcho ?? "", answer: reply.messages.join(" ") };
  } finally {
    await phone.close(ring.sessionId).catch(() => undefined);
  }
}

export function StudioPhoneCheck({ settings, agent, language, enabled, externalConsent, consentRoute, streamSpeech, onBusy, onUnauthorized }: Props) {
  const { locale } = useI18n();
  const t = (key: keyof typeof strings) => strings[key][locales[locale]];
  const active = useRef<AbortController | null>(null);
  const [step, setStep] = useState<Step>();
  const [failed, setFailed] = useState<Step>();
  const [report, setReport] = useState<Report>();
  useEffect(() => {
    setFailed(undefined); setReport(undefined); setStep(undefined);
    return () => {
      if (active.current) {
        active.current.abort();
        active.current = null;
        onBusy(false);
      }
    };
  }, [agent.id, agent.revision, settings.companyId, settings.userId, language, enabled, externalConsent, consentRoute, streamSpeech, onBusy]);
  async function run() {
    if (!enabled || active.current) return;
    const ctl = new AbortController();
    active.current = ctl;
    let current: Step = "opening";
    const timer = window.setTimeout(() => ctl.abort(new Error("Timeout")), 110000);
    onBusy(true); setFailed(undefined); setReport(undefined);
    try {
      const out = await checkPhone(studioPhoneApi(settings, agent), studioChatApi(settings, agent),
        agent.revision, language, externalConsent, ctl.signal, s => { current = s; if (active.current === ctl) setStep(s); },
        consentRoute, streamSpeech);
      if (active.current === ctl && !ctl.signal.aborted) setReport(out);
    } catch (e) {
      if (active.current !== ctl) return;
      if (e instanceof StudioError && e.status === 401) onUnauthorized();
      else if (!ctl.signal.aborted || ctl.signal.reason?.name !== "AbortError") setFailed(current);
    } finally {
      window.clearTimeout(timer);
      if (active.current === ctl) {
        active.current = null; setStep(undefined); onBusy(false);
      }
    }
  }
  if (!enabled && !step) return null;
  return <div className="sp-check">
    <button className="as-secondary" type="button" onClick={() => step ? active.current?.abort() : void run()}>
      {t(step ? "cancel" : "start")}
    </button>
    <p className="as-hint">{t("note")}</p>
    <div aria-live="polite">
      {step && <p role="status">{t(step)}…</p>}
      {failed && <p role="alert">{t("failed")} · {t(failed)}</p>}
      {report && <>
        <strong>{t(report.usedModel ? "complete" : "partial")}</strong>
        <section className="sp-metrics" aria-label={t("first")}>
          <p>{t("first")} <strong>{report.first} {t("ms")}</strong> · {t("target")}</p>
          <dl>
            <div><dt>{t("pause")}</dt><dd>{report.pause} {t("ms")}</dd></div>
            <div><dt>{t("stt")} · {report.fallback ? t("fallback") : "WebSocket"}</dt><dd>{report.stt} {t("ms")}</dd></div>
            <div><dt>{t("turn")}</dt><dd>{report.turn} {t("ms")}</dd></div>
            <div><dt>{t(report.combined || report.speechLeadMs != null ? "wait" : "tts")}</dt><dd>{report.tts} {t("ms")}{report.cached && !report.combined && " · " + t("cached")}</dd></div>
          </dl>
          <small>LLM {report.usedModel || report.model > 0 ? report.model + " " + t("ms") : "—"} · {t("full")} {report.full} {t("ms")}</small>
          {report.combined && <small>{t("combined")} · {t(report.cached ? "cached" : report.speechLeadMs != null ? "parallel" : "live")}</small>}
          {report.speechLeadMs != null && report.speechLeadMs > 0 &&
            <small>{t("overlap").replace("{ms}", String(report.speechLeadMs))}</small>}
          {!report.combined && report.speechLeadMs === 0 && <small>{t("early")}</small>}
          <small>{t("hint")}</small>
        </section>
        {report.heard && <p dir="auto">«{report.heard}»</p>}
        <p dir="auto">{report.answer}</p>
      </>}
    </div>
  </div>;
}

import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";
import type { AppSettings } from "./types";
import { StudioError, type StudioAgent, type StudioLanguage } from "./agentStudioApi";
import { studioChatApi } from "./studioChatApi";
import { studioPhoneApi } from "./studioPhoneApi";
import { locales } from "./studioFlowModel";
import { samplesOf } from "./studioSpeechCheck";
import { Utterance } from "./studioMicrophone";

type Props = {
  settings: AppSettings; agent: StudioAgent; language: StudioLanguage; enabled: boolean; externalConsent: boolean;
  onBusy: (busy: boolean) => void; onUnauthorized: () => void;
};

const strings = {
  start: ["Check without microphone", "Проверить без микрофона", "Ստուգել առանց խոսափողի"],
  note: ["One test turn uses the first 10 seconds of the greeting as caller speech. Model and voice charges may apply.",
    "Первые 10 секунд приветствия послужат репликой клиента. Возможна плата за модель и речь.",
    "Որպես զանգահարողի խոսք օգտագործվում են ողջույնի առաջին 10 վայրկյանները։ Խոսքի և մոդելի ծառայությունները կարող են վճարովի լինել։"],
  cancel: ["Stop check", "Остановить проверку", "Դադարեցնել ստուգումը"],
  opening: ["Preparing the greeting", "Подготовка приветствия", "Ողջույնի պատրաստում"],
  speech: ["Recognizing speech", "Распознавание речи", "Խոսքի ճանաչում"],
  model: ["Waiting for the reply", "Ожидание ответа", "Պատասխանի սպասում"],
  voice: ["Checking the reply audio", "Проверка озвучки ответа", "Պատասխանի ձայնի ստուգում"],
  failed: ["Check stopped at this step", "Проверка остановилась на этапе", "Ստուգումը կանգ առավ այս քայլում"],
  complete: ["Speech, language model and reply audio verified", "Распознавание, модель и озвучка проверены", "Խոսքի ճանաչումը, մոդելը և պատասխանի ձայնը ստուգված են"],
  partial: ["Audio verified. The model did not supply this reply.", "Звук проверен. Модель не сформировала этот ответ.", "Ձայնը ստուգված է։ Այս պատասխանը մոդելը չի ձևավորել։"],
  reply: ["Reply audio ready", "Озвучка получена", "Պատասխանի ձայնը պատրաստ է"],
  cached: ["prepared audio", "готовая запись", "պատրաստի ձայն"],
  ms: ["ms", "мс", "մվ"],
} as const;
type Step = "opening" | "speech" | "model" | "voice";
type Report = { stt: number; model: number; tts: number; usedModel: boolean; cached: boolean; heard: string; answer: string };

// Only the agent's own opening is fed back. No microphone, arbitrary file or
// browser audio output is used. Delay to the complete WAV differs from live TTFA.
export async function checkPhone(phone: ReturnType<typeof studioPhoneApi>, audio: ReturnType<typeof studioChatApi>,
    revision: number, language: StudioLanguage, externalConsent: boolean, signal: AbortSignal, stage: (step: Step) => void): Promise<Report> {
  stage("opening");
  const ring = await phone.start(signal, { mode: "conversation", agentRevision: revision, workflowRevision: 0,
    direction: "inbound", language, voiceConsent: true, useLlm: true, externalConsent });
  try {
    signal.throwIfAborted();
    const answered = await phone.event(signal, ring, { kind: "answer" });
    if (!answered.reply || answered.state !== "connected") throw new Error("No opening");
    const greeting = await audio.speak(signal, answered.reply);
    if (!greeting) throw new Error("No greeting audio");
    const frames = await samplesOf(greeting, signal);
    const utterance = new Utterance();
    for (let i = 0; i < frames.length; i += 320) {
      const frame = new Float32Array(320);
      frame.set(frames.subarray(i, i + 320));
      const result = utterance.push(frame);
      if (result === "done" || result === "quiet") break;
    }
    const wave = utterance.wav();
    stage("speech");
    const start = performance.now();
    const { text } = await audio.transcribe(signal, answered.reply, wave);
    const stt = Math.round(performance.now() - start);
    if (!text?.trim()) throw new Error("Empty transcript");
    signal.throwIfAborted();
    stage("model");
    const result = await phone.event(signal, answered, { kind: "speech", value: text });
    const reply = result.reply;
    if (!reply?.messages.length || result.state === "transferring") throw new Error("No spoken reply");
    stage("voice");
    const requested = performance.now();
    let cached = false;
    const wav = await audio.speak(signal, reply, source => { cached = source === "prepared"; });
    const tts = Math.round(performance.now() - requested);
    if (!wav || !(await samplesOf(wav, signal)).some(x => Math.abs(x) > 0.008))
      throw new Error("Silent reply");
    return { stt, model: reply.llmMs, tts, usedModel: reply.source === "llm", cached,
      heard: reply.visitorEcho ?? "", answer: reply.messages.join(" ") };
  } finally {
    await phone.close(ring.sessionId).catch(() => undefined);
  }
}

export function StudioPhoneCheck({ settings, agent, language, enabled, externalConsent, onBusy, onUnauthorized }: Props) {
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
  }, [agent.id, agent.revision, settings.companyId, settings.userId, language, enabled, externalConsent, onBusy]);
  async function run() {
    if (!enabled || active.current) return;
    const ctl = new AbortController();
    active.current = ctl;
    let current: Step = "opening";
    const timer = window.setTimeout(() => ctl.abort(new Error("Timeout")), 110000);
    onBusy(true); setFailed(undefined); setReport(undefined);
    try {
      const out = await checkPhone(studioPhoneApi(settings, agent), studioChatApi(settings, agent),
        agent.revision, language, externalConsent, ctl.signal, s => { current = s; if (active.current === ctl) setStep(s); });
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
        <p>STT {report.stt} {t("ms")} · LLM {report.usedModel ? report.model + " " + t("ms") : "—"} · {t("reply")} {report.tts} {t("ms")}{report.cached && " · " + t("cached")}</p>
        {report.heard && <p dir="auto">«{report.heard}»</p>}
        <p dir="auto">{report.answer}</p>
      </>}
    </div>
  </div>;
}

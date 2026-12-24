import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";
import type { StudioLanguage } from "./agentStudioApi";
import { locales } from "./studioFlowModel";
import type { CallScenario, ChatOptions, ChatStart, IncomingResult, studioChatApi } from "./studioChatApi";

const labels = {
  title: ["Incoming call test", "Тест входящего звонка", "Մուտքային զանգի փորձարկում"],
  hint: [
    "The server simulates a call and measures the greeting after answer. No phone is dialed. Missing clips use live speech.",
    "Сервер имитирует звонок и измеряет задержку приветствия после ответа. Номер не набирается. Если записи нет, сервер синтезирует речь.",
    "Սերվերը նմանակում է զանգը և չափում պատասխանից մինչև ողջույնի սկիզբն ընկած ժամանակը։ Իրական զանգ չի կատարվում։ Եթե ձայնագրություն չկա, խոսքը սինթեզվում է։"
  ],
  scenario: ["Call scenario", "Сценарий звонка", "Զանգի սցենար"],
  ring: ["Ring for 750 ms", "Ответ через 750 мс", "Պատասխան 750 մվ անց"],
  immediate: ["Answer immediately", "Ответ сразу", "Անմիջապես պատասխանել"],
  abandon: ["Hang up before answer", "Сброс до ответа", "Անջատել մինչև պատասխանը"],
  run: ["Simulate incoming call", "Имитировать звонок", "Նմանակել մուտքային զանգը"],
  cancel: ["Stop test", "Остановить тест", "Դադարեցնել փորձարկումը"],
  running: ["Testing on server…", "Проверяем на сервере…", "Փորձարկվում է սերվերում…"],
  preloaded: ["Preloaded during ringing", "Загружено до ответа", "Բեռնվել է մինչև պատասխանը"],
  prepared: ["Verified recording", "Проверенная запись", "Ստուգված ձայնագրություն"],
  live: ["Live speech", "Синтез речи", "Խոսքի սինթեզ"],
  abandoned: ["Ended before answer", "Сброшен до ответа", "Ավարտվել է մինչև պատասխանը"],
  setup: ["Session setup", "Подготовка сеанса", "Սեանսի պատրաստում"],
  first: ["Answer to first packet", "До первого пакета", "Մինչև առաջին փաթեթը"],
  signal: ["Answer to first signal", "До начала звука", "Մինչև ձայնի սկիզբը"],
  frames: ["Packets sent", "Передано пакетов", "Ուղարկված փաթեթներ"],
  ms: ["ms", "мс", "մվ"],
} as const;

type Props = {
  api: ReturnType<typeof studioChatApi>; mode: ChatStart["mode"]; options: ChatOptions;
  language: StudioLanguage; disabled: boolean; onError: (error: unknown) => void;
};

export function StudioIncomingTest({api, options, mode, language, disabled, onError}: Props) {
  const {locale} = useI18n();
  const t = (k: keyof typeof labels) => labels[k][locales[locale]];
  const [scenario, setScenario] = useState<CallScenario>("ring");
  const [result, setResult] = useState<IncomingResult>();
  const [running, setRunning] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    const cancel = () => { if (document.hidden) request.current?.abort(); };
    document.addEventListener("visibilitychange", cancel);
    return () => {
      document.removeEventListener("visibilitychange", cancel);
      request.current?.abort();
      request.current = null;
    };
  }, []);
  async function run() {
    if (request.current || disabled) return;
    const control = new AbortController();
    request.current = control;
    setRunning(true);
    setResult(undefined);
    try {
      const value = await api.incoming(control.signal, {
        agentRevision: options.agentRevision, workflowRevision: options.workflowRevision, mode,
        language, scenario, voiceConsent: true,
      });
      if (!control.signal.aborted) setResult(value);
    } catch (err) {
      if (!control.signal.aborted) onError(err);
    } finally {
      if (request.current === control) {
        request.current = null;
        setRunning(false);
      }
    }
  }
  const time = (value: number) => value.toFixed(1) + " " + t("ms");
  return <section className="sc-info sc-phone">
    <h3>{t("title")}</h3>
    <small>{t("hint")}</small>
    <label>{t("scenario")}
      <select value={scenario} disabled={running || disabled}
        onChange={event => {setScenario(event.target.value as CallScenario); setResult(undefined);}}>
        {(["ring", "immediate", "abandon"] as const).map(key => <option key={key} value={key}>{t(key)}</option>)}
      </select>
    </label>
    {running ? <button type="button" onClick={() => request.current?.abort()}>{t("cancel")}</button> :
      <button type="button" disabled={disabled || (mode === "workflow" && !options.workflowValid)}
        onClick={() => void run()}>{t("run")}</button>}
    <div role="status" aria-live="polite">
      {running && t("running")}
      {result && <>
        <strong>{t(result.source)}</strong>
        <small>{result.codec} · {result.sampleRate / 1000} kHz · {result.frameMs} {t("ms")}</small>
        <dl>
          <dt>{t("setup")}</dt><dd>{time(result.setupMs)}</dd>
          {result.firstPacketMs != null && <><dt>{t("first")}</dt><dd>{time(result.firstPacketMs)}</dd></>}
          {result.firstSignalMs != null && <><dt>{t("signal")}</dt><dd>{time(result.firstSignalMs)}</dd></>}
          <dt>{t("frames")}</dt><dd>{result.packets}</dd>
        </dl>
      </>}
    </div>
  </section>;
}

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useI18n } from "./i18n";
import { alertMessages } from "./alertMessages";
import { simulateAlertRule, type AlertRule, type AlertSimulation } from "./alertsApi";
import type { AppSettings, LocaleCode } from "./types";
import "./alertIntelligence.css";

const labels = {
  detection: ["Detection", "Հայտնաբերում", "Обнаружение"],
  keywords: ["Keywords", "Հիմնաբառեր", "Ключевые слова"],
  verify: ["Keywords + AI verification", "Հիմնաբառեր և ԱԲ ստուգում", "Ключевые слова и проверка ИИ"],
  semantic: ["AI intent detection", "Մտադրության բացահայտում ԱԲ-ով", "Анализ намерений с ИИ"],
  confidence: ["AI confidence", "ԱԲ վստահություն", "Уверенность ИИ"],
  minConfidence: ["Minimum AI confidence", "ԱԲ վստահության նվազագույն շեմ", "Минимальная уверенность ИИ"],
  intent: ["What should the AI detect?", "Ի՞նչ պետք է բացահայտի ԱԲ-ն", "Что должен выявить ИИ?"],
  examples: ["Example phrases (optional)", "Օրինակներ (ըստ ցանկության)", "Примеры фраз (необязательно)"],
  verifyExample: [
    "The agent asks for a one-time code. Ignore warnings to never share the code.",
    "Օպերատորը խնդրում է հայտնել մեկանգամյա կոդը։ Անտեսել կոդը չհայտնելու զգուշացումները։",
    "Оператор просит назвать одноразовый код. Игнорировать предупреждения о том, что код нельзя сообщать."
  ],
  semanticExample: [
    "The customer intends to switch banks, even if they never ask to close the account.",
    "Հաճախորդը պատրաստվում է փոխել բանկը, նույնիսկ եթե չի խնդրում փակել հաշիվը։",
    "Клиент собирается сменить банк, даже если не просит закрыть счёт."
  ],
  verifyHelp: [
    "AI checks the context of keyword matches before creating an alert.",
    "Ահազանգ ստեղծելուց առաջ ԱԲ-ն ստուգում է գտնված հիմնաբառերի համատեքստը։",
    "Перед созданием оповещения ИИ проверяет контекст найденных ключевых слов."
  ],
  semanticHelp: [
    "AI checks each eligible call for this intent, even when no example phrase appears.",
    "ԱԲ-ն փնտրում է այս մտադրությունը բոլոր համապատասխան զանգերում, նույնիսկ եթե նշված օրինակները չեն հանդիպում։",
    "ИИ проверяет намерение в каждом подходящем звонке, даже если в нём нет фраз из примеров."
  ],
  usage: [
    "Only redacted text goes to the configured analysis provider. Usage may incur charges.",
    "Վերլուծության ծառայությանն ուղարկվում է միայն ապանձնավորված տեքստը։ Ծառայությունը կարող է վճարովի լինել։",
    "Выбранному поставщику аналитики передаётся только обезличенный текст. Возможна плата за использование."
  ],
  invalidIntent: [
    "Describe the intent in 5–600 characters.",
    "Նկարագրեք մտադրությունը 5–600 նիշով։",
    "Опишите намерение в 5–600 символах."
  ],
  invalidConfidence: [
    "Enter a whole percentage from 50 to 100.",
    "Մուտքագրեք ամբողջ թիվ՝ 50-ից 100։",
    "Укажите целый процент от 50 до 100."
  ],
  invalidExamples: [
    "Use up to 30 examples and 30 exclusions, each with 1–120 characters and a letter or digit.",
    "Նշեք մինչև 30 օրինակ և 30 բացառություն՝ յուրաքանչյուրը 1–120 նիշով, առնվազն մեկ տառով կամ թվանշանով։",
    "Укажите до 30 примеров и 30 исключений по 1–120 знаков с хотя бы одной буквой или цифрой."
  ],
  preview: ["Test on past calls", "Ստուգել նախորդ զանգերով", "Проверка на прошлых звонках"],
  info: [
    "Preview this draft on the latest completed calls you can access. Nothing is saved and no notifications are sent.",
    "Ստուգեք կանոնի սևագիրը ձեզ հասանելի վերջին ավարտված զանգերով։ Տվյալները չեն պահպանվի, ծանուցումներ չեն ուղարկվի։",
    "Проверьте черновик на последних доступных вам завершённых звонках. Данные не сохранятся, уведомления не отправятся."
  ],
  recent: ["Recent calls", "Վերջին զանգեր", "Последние звонки"],
  run: ["Run simulation", "Սկսել ստուգումը", "Запустить проверку"],
  stop: ["Stop simulation", "Դադարեցնել ստուգումը", "Остановить проверку"],
  pending: ["Checking past calls…", "Ստուգվում են նախորդ զանգերը…", "Идёт проверка звонков…"],
  scanned: ["Scanned", "Ստուգված", "Проверено"],
  matched: ["Matched", "Համընկնումներ", "Совпадения"],
  skipped: ["No safe text", "Ապանձնավորված տեքստ չկա", "Нет обезличенного текста"],
  unavailable: ["Could not evaluate", "Չհաջողվեց գնահատել", "Не удалось оценить"],
  empty: ["No calls matched.", "Համապատասխան զանգեր չկան։", "Совпадений нет."],
  noCalls: ["No completed calls available.", "Ավարտված զանգեր չկան։", "Нет доступных завершённых звонков."],
  failure: [
    "Could not run the simulation. Check the rule and try again.",
    "Չհաջողվեց ստուգել։ Ստուգեք կանոնը և կրկին փորձեք։",
    "Не удалось выполнить проверку. Проверьте правило и повторите попытку."
  ],
  throttled: [
    "Please wait before running another simulation.",
    "Հաջորդ ստուգումից առաջ մի փոքր սպասեք։",
    "Немного подождите перед следующей проверкой."
  ],
} satisfies Record<string, [string, string, string]>;

export function intelligenceMessages(locale: LocaleCode) {
  const index = locale === "hy" ? 1 : locale === "ru" ? 2 : 0;
  return (key: keyof typeof labels) => labels[key][index];
}

type PreviewProps = {
  settings: AppSettings;
  usesAi: boolean;
  busy: boolean;
  prepareRule: () => AlertRule | undefined;
  revision: string;
  onDenied?: (error: unknown) => void;
};

export function AlertPreview({revision, usesAi, ...props}: PreviewProps) {
  const ai = intelligenceMessages(useI18n().locale);
  const [sample, setSample] = useState(10);
  const limit = Math.min(sample, usesAi ? 10 : 50);
  const session = props.settings;
  return <details className="ac-simulation">
    <summary>{ai("preview")}</summary>
    <p>{ai("info")}</p>
    {usesAi && <small>{ai("usage")}</small>}
    {/* Keep the disclosure open, but discard results and cancel any request on draft or scope changes. */}
    <SimulationRun key={JSON.stringify([revision, limit, session.companyId, session.userId, session.baseUrl])}
      {...props} usesAi={usesAi} limit={limit} onLimit={setSample}/>
  </details>;
}

function SimulationRun({settings, busy, prepareRule, limit, onLimit, usesAi, onDenied}:
  Omit<PreviewProps, "revision"> & {limit: number; onLimit: (limit: number) => void}) {
  const ai = intelligenceMessages(useI18n().locale);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<"throttled" | "failure">();
  const [result, setResult] = useState<AlertSimulation>();
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function run(event: MouseEvent<HTMLButtonElement>) {
    if (active.current || busy || !event.currentTarget.form?.reportValidity()) return;
    const draft = prepareRule();
    if (!draft) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setResult(undefined);
    setFailure(undefined);
    try {
      const next = await simulateAlertRule(settings, draft, limit, controller.signal);
      if (controller.signal.aborted) return;
      if (!Array.isArray(next?.hits)) throw new Error();
      setResult(next);
    } catch (error) {
      if (controller.signal.aborted) return;
      const status = (error as {status?: number} | null)?.status;
      if (status === 401 || status === 403) onDenied?.(error);
      setFailure(status === 429 ? "throttled" : "failure");
    } finally {
      if (active.current === controller && !controller.signal.aborted) {
        active.current = null;
        setPending(false);
      }
    }
  }

  function stop() {
    active.current?.abort();
    active.current = null;
    setPending(false);
  }

  return <>
    <div className="ac-sim-toolbar">
      <label>{ai("recent")}
        <select value={limit} disabled={busy} onChange={event => onLimit(Number(event.target.value))}>
          {Array.from({length: usesAi ? 10 : 50}, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
        </select>
      </label>
      <button className="secondary-button" type="button" disabled={busy} onClick={pending ? stop : run}>
        {ai(pending ? "stop" : "run")}
      </button>
    </div>
    {pending && <p role="status">{ai("pending")}</p>}
    {failure && <p role="alert">{ai(failure)}</p>}
    {result && <PreviewResults result={result}/>}
  </>;
}

function PreviewResults({result}: {result: AlertSimulation}) {
  const {locale, intlLocale, formatNumber} = useI18n();
  const ai = intelligenceMessages(locale);
  const t = alertMessages(locale);
  const position = (seconds: number) => Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
  return <>
    <div role="status" className="ac-sim-summary">
      {(["scanned", "matched", "skipped", "unavailable"] as const).map(key =>
        <span key={key}>{ai(key)} <strong>{formatNumber(result[key])}</strong></span>)}
    </div>
    {!result.scanned ? <p>{ai("noCalls")}</p> :
      !result.matched && result.scanned > result.skipped + result.unavailable && <p>{ai("empty")}</p>}
    {result.hits.length > 0 && <ol className="ac-sim-hits" aria-label={ai("matched")}>
      {result.hits.map(hit => <li key={hit.conversationId}>
        <div className="ac-row">
          <strong>{hit.conversationId}</strong>
          <time dateTime={hit.createdAt}>{new Date(hit.createdAt).toLocaleString(intlLocale,
            {dateStyle: "medium", timeStyle: "short"})}</time>
        </div>
        <small>
          {[hit.term, t(hit.speaker === "agent" || hit.speaker === "customer" || hit.speaker === "any"
            ? hit.speaker : "unknown"), hit.startSeconds == null ? "" : position(hit.startSeconds),
            hit.confidence == null ? "" : ai("confidence") + " " + formatNumber(hit.confidence) + "%"]
            .filter(Boolean).join(" · ")}
        </small>
        {hit.excerpt && <blockquote>{hit.excerpt}</blockquote>}
      </li>)}
    </ol>}
  </>;
}

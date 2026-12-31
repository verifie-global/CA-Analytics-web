import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";
import type { AppSettings } from "./types";
import { quickReplies, StudioError, type QuickReply, type StudioAgent, type StudioLanguage } from "./agentStudioApi";
import { studioMessages } from "./agentStudioMessages";
import { studioChatApi, type SpeechTiming } from "./studioChatApi";
import { phoneText } from "./studioPhoneMessages";
import type { AsrRelayTiming } from "./studioAsr";
import { checkOnServer, earlyModelTiming, geminiRoute, isPhoneRoute, studioPhoneApi, type EarlyModelTiming,
  type QuickProbe, type ServerCheckResult } from "./studioPhoneApi";
import { locales } from "./studioFlowModel";
import { samplesOf } from "./studioSpeechCheck";
import { preparePhoneReplay, replayPhoneSpeech } from "./studioPhoneReplay";
import type { PhonePause } from "./studioMicrophone";
import { readPhoneSignal } from "./studioPhoneSignal";
import { hasPhonePcm, PhoneAudioTimeout } from "./studioPhonePcm";

type WorkflowOptions = { hybrid?: boolean; prepareWorkflow?: boolean };
type Props = WorkflowOptions & {
  serverCheck?: boolean;
  workflowRevision?: number;
  settings: AppSettings; agent: StudioAgent; language: StudioLanguage; enabled: boolean; externalConsent: boolean; consentRoute?: string;
  streamSpeech: boolean; earlyModel: boolean; onBusy: (busy: boolean) => void; onUnauthorized: () => void;
};

const samples = {
  en: { greeting: "Hello!", soundCheck: "Can you hear me?", deviceIssue: "My laptop is overheating.",
    detailedIssue: "My laptop screen flickers when I open the browser." },
  ru: { greeting: "Здравствуйте!", soundCheck: "Вы меня слышите?", deviceIssue: "Ноутбук сильно нагревается.",
    detailedIssue: "У меня ноутбук, при открытии браузера экран мигает." },
  hy: { greeting: "Բարև ձեզ։", soundCheck: "Ինձ լսո՞ւմ եք։", deviceIssue: "Նոթբուքս շատ է տաքանում։",
    detailedIssue: "Նոթբուքս օգտագործելիս էկրանը երբեմն թարթում է։" },
} as const satisfies Record<StudioLanguage, Record<QuickProbe, string>>;

const strings = {
  onServer: ["Check on server", "Проверить на сервере", "Ստուգել սերվերում"],
  server: ["Server check", "Серверная проверка", "Ստուգում սերվերում"],
  serverHint: ["The server measures one phrase without sending audio through this device.",
    "Сервер измеряет задержку на одной фразе. Звук не проходит через это устройство.",
    "Սերվերը չափում է մեկ արտահայտության ուշացումը։ Ձայնը չի անցնում այս սարքով։"],
  serverTurn: ["Reply preparation", "Подготовка ответа", "Պատասխանի պատրաստում"],
  serverRepeat: ["Reused test audio", "Повтор той же записи", "Նույն ձայնագրության կրկնություն"],
  serverNew: ["New test audio", "Новая запись", "Նոր ձայնագրություն"],
  phrase: ["Test phrase", "Тестовая фраза", "Փորձնական արտահայտություն"],
  original: ["Agent greeting", "Приветствие агента", "Օգնականի ողջույնը"],
  workflow: ["This check sends a synthesized phrase through speech recognition and the saved workflow without a microphone or language model. Speech charges may apply.",
    "Синтезированная фраза проходит распознавание и сохранённый сценарий без микрофона и языковой модели. Возможна плата за обработку речи.",
    "Սինթեզված խոսքը ճանաչվում է և փոխանցվում պահպանված սցենարին՝ առանց խոսափողի կամ լեզվային մոդելի։ Խոսքի մշակումը կարող է վճարովի լինել։"],
  hybrid: ["This check sends a synthesized phrase through speech recognition and the saved workflow with the selected model. Voice and model charges may apply.",
    "Синтезированная фраза проходит распознавание и сохранённый сценарий с выбранной моделью. Возможна плата за обработку речи и модель.",
    "Սինթեզված խոսքը ճանաչվում է և փոխանցվում ընտրված մոդելով աշխատող պահպանված սցենարին։ Խոսքի և մոդելի ծառայությունները կարող են վճարովի լինել։"],
  localParse: ["The workflow identified the device and issue locally. Reply audio verified.",
    "Сценарий определил устройство и проблему локально. Озвучка ответа проверена.",
    "Սցենարը տեղային եղանակով ճանաչեց սարքն ու խնդիրը։ Պատասխանի ձայնը ստուգված է։"],
  workflowComplete: ["Speech recognition and workflow reply audio verified",
    "Распознавание и озвучка ответа сценария проверены", "Խոսքի ճանաչումը և սցենարի պատասխանի ձայնը ստուգված են։"],
  recent: ["Under 1 s in recent checks, including failures", "Менее 1 с в последних проверках, включая неудачные",
    "Մինչև 1 վրկ վերջին ստուգումներում՝ ներառյալ ձախողվածները"],
  afterAsr: ["Final transcript to first audio", "От итогового текста ASR до первого звука", "Վերջնական տեքստից մինչև առաջին ձայնը"],
  synthetic: ["This check uses a synthesized test phrase. Voice and model charges may apply.",
    "Проверка использует синтезированную фразу. Возможна плата за синтез речи и модель.",
    "Ստուգման համար օգտագործվում է սինթեզված արտահայտություն։ Խոսքի և մոդելի ծառայությունները կարող են վճարովի լինել։"],
  preparing: ["Preparing the test phrase", "Подготовка тестовой фразы", "Փորձնական արտահայտության պատրաստում"],
  check: ["Check #{n}", "Проверка №{n}", "Ստուգում №{n}"],
  quick: ["Local quick reply", "Локальный быстрый ответ", "Տեղային արագ պատասխան"],
  quickComplete: ["Speech recognition and quick reply audio verified", "Распознавание и озвучка быстрого ответа проверены",
    "Խոսքի ճանաչումը և արագ պատասխանի ձայնը ստուգված են։"],
  serverFinal: ["The agent received the final transcript directly from the speech server.",
    "Агент получил итоговый текст напрямую от сервера распознавания.",
    "Օգնականը վերջնական տեքստը ստացավ անմիջապես խոսքի ճանաչման սերվերից։"],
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
  audioTimeout: ["TTS Engine did not return speech within 3 seconds. The check stopped.",
    "За 3 секунды от TTS Engine не поступила речь. Проверка остановлена.",
    "TTS Engine-ից 3 վայրկյանում խոսք չստացվեց։ Ստուգումը դադարեցվեց։"],
  complete: ["Speech, language model and reply audio verified", "Распознавание, модель и озвучка проверены", "Խոսքի ճանաչումը, մոդելը և պատասխանի ձայնը ստուգված են"],
  partial: ["Audio verified. The model did not supply this reply.", "Звук проверен. Модель не сформировала этот ответ.", "Ձայնը ստուգված է։ Այս պատասխանը մոդելը չի ձևավորել։"],
  first: ["Speech end to first audio received", "От конца речи до получения первого звука", "Խոսքի ավարտից մինչև առաջին ձայնի ստացումը"],
  target: ["Target under 1 s", "Цель менее 1 с", "Նպատակը՝ 1 վրկ-ից քիչ"],
  pause: ["End-of-speech pause", "Пауза после речи", "Դադար խոսքից հետո"],
  stt: ["STT finalization", "Завершение STT", "STT-ի ավարտ"],
  connection: ["ASR ready in", "ASR готов через", "ASR-ը պատրաստ է"],
  advance: ["ASR ready before replay by", "ASR готов до начала фразы за", "ASR-ը պատրաստ էր խոսքից առաջ"],
  upstream: ["API to ASR ready", "От API до готовности ASR", "API-ից մինչև ASR-ի պատրաստ լինելը"],
  lookahead: ["Model lookahead", "Правый контекст модели", "Մոդելի աջ համատեքստը"],
  audioSent: ["Audio sent", "Передано аудио", "Ուղարկված ձայն"],
  packets: ["Packets", "Пакетов", "Փաթեթներ"],
  maxPacket: ["Longest packet", "Самый длинный пакет", "Ամենաերկար փաթեթը"],
  noPartials: ["ASR sent no partial transcripts", "ASR не прислал промежуточный текст", "ASR-ը նախնական տեքստ չի ուղարկել"],
  beforeStop: ["Partial transcripts before stop", "Промежуточных текстов до остановки", "Նախնական տեքստեր մինչև կանգը"],
  afterStop: ["after stop", "после остановки", "կանգից հետո"],
  firstPartial: ["First partial relative to stop", "Первый текст относительно остановки", "Առաջին տեքստը կանգի պահի համեմատ"],
  audioEnd: ["Audio end in first partial", "Конец аудио в первом тексте", "Առաջին տեքստի ձայնի ավարտը"],
  lastPartial: ["Last partial before stop", "Последний текст перед остановкой", "Վերջին նախնական տեքստը մինչև կանգը"],
  lastAudioEnd: ["Audio position reported by ASR", "Позиция аудио по данным ASR", "Ձայնի դիրքն ըստ ASR-ի"],
  stopFinal: ["ASR server · Stop to final", "Сервер ASR · От остановки до итогового текста", "ASR սերվեր · Կանգից մինչև վերջնական տեքստը"],
  finalDone: ["Final to done", "От текста до завершения", "Տեքստից մինչև ավարտը"],
  repeatInput: ["Same synthesized input as the previous check", "Та же запись тестовой фразы, что и в предыдущей проверке", "Նախորդ ստուգման նույն սինթեզված ձայնագրությունը"],
  mismatch: ["The recognized words differ from the test phrase.", "Распознанные слова отличаются от тестовой фразы.", "Ճանաչված բառերը տարբերվում են փորձնական արտահայտությունից։"],
  segment: ["Last speech segment", "Последний отрезок речи", "Խոսքի վերջին հատվածը"],
  noDraft: ["No draft before stop", "Нет промежуточного текста до остановки", "Մինչև կանգը նախնական տեքստ չկար"],
  draftTime: ["Last draft change relative to speech end", "Последнее изменение текста относительно конца речи", "Տեքստի վերջին փոփոխությունը խոսքի ավարտի համեմատ"],
  concurrent: ["from replay start, excluding advance ticket preparation", "от начала тестовой фразы, без предварительной подготовки билета", "փորձնական խոսքի սկզբից՝ առանց մուտքի նախապատրաստման"],
  stopWait: ["End of pause to stop sent", "От конца паузы до отправки стоп-сигнала", "Դադարի ավարտից մինչև կանգի ազդանշանի ուղարկումը"],
  finalWait: ["Stop sent to final transcript", "От стоп-сигнала до итогового текста", "Կանգի ազդանշանից մինչև վերջնական տեքստը"],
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
  reused: ["The final transcript matched. The agent used the early reply.",
    "Итоговый текст совпал. Агент использовал заранее подготовленный ответ.",
    "Վերջնական տեքստը համընկավ։ Օգնականն օգտագործեց նախապես պատրաստված պատասխանը։"],
  discarded: ["The agent discarded the early reply.", "Агент отбросил предварительный ответ.",
    "Օգնականը չօգտագործեց նախնական պատասխանը։"],
  skipped: ["The model did not start early.", "Модель не запускалась заранее.", "Մոդելը նախապես չի գործարկվել։"],
  unavailable: ["Early generation was unavailable.", "Предварительная генерация была недоступна.",
    "Պատասխանի նախնական պատրաստումն անհասանելի էր։"],
  finalUsed: ["The agent used the reply the model started after recognition finished.",
    "Агент использовал ответ, который агент начал готовить после завершения распознавания.",
    "Օգնականն օգտագործեց այն պատասխանը, որը մոդելը սկսեց պատրաստել խոսքի ճանաչման ավարտից հետո։"],
  modelPause: ["The server detected {ms} ms of silence at launch.",
    "К моменту запуска сервер зафиксировал {ms} мс тишины.",
    "Գործարկման պահին սերվերը գրանցել էր {ms} մվ լռություն։"],
  modelLead: ["The browser’s final text request reached the server {ms} ms after the model started.",
    "Запрос браузера с итоговым текстом пришёл на сервер через {ms} мс после запуска модели.",
    "Վերջնական տեքստով հարցումը դիտարկիչից սերվերին հասավ մոդելի գործարկումից {ms} մվ անց։"],
  modelOverlap: ["Model time can overlap speech recognition.",
    "Часть времени работы модели может совпадать с распознаванием речи.",
    "Մոդելի աշխատանքի ժամանակը կարող է մասամբ համընկնել խոսքի ճանաչման հետ։"],
  arrival: ["Audio arrival excludes speaker playback.", "Измеряется получение звука без вывода на динамик.",
    "Չափվում է ձայնի ստացումն առանց նվագարկման։"],
  ms: ["ms", "мс", "մվ"],
} as const;

type Localized = readonly [string, string, string];
const reasons = {
  exact: ["The final transcript matched exactly. The agent used the early reply.",
    "Итоговый текст совпал полностью. Агент использовал предварительный ответ.",
    "Վերջնական տեքստը լիովին համընկավ։ Օգնականն օգտագործեց նախնական պատասխանը։"],
  formatting: ["The agent used the early reply. The words matched after accounting for permitted spelling or formatting differences.",
    "Агент использовал предварительный ответ. Слова совпали с учётом допустимых различий в написании или оформлении.",
    "Օգնականն օգտագործեց նախնական պատասխանը։ Բառերը համընկան՝ հաշվի առնելով գրության կամ ձևաչափի թույլատրելի տարբերությունները։"],
  partialChanged: ["The draft changed during recognition.", "Текст изменился в ходе распознавания.", "Տեքստը փոխվեց ճանաչման ընթացքում։"],
  finalChanged: ["The final transcript differed from the draft.", "Итоговый текст отличался от промежуточного.", "Վերջնական տեքստը տարբերվում էր նախնականից։"],
  eventChanged: ["The submitted text differed from the final transcript.", "Отправленный текст отличался от итогового распознавания.", "Ուղարկված տեքստը տարբերվում էր ճանաչման վերջնական արդյունքից։"],
  contextChanged: ["The conversation context changed.", "Контекст разговора изменился.", "Զրույցի համատեքստը փոխվեց։"],
  expired: ["The early reply expired.", "Срок действия предварительного ответа истёк.", "Նախնական պատասխանի ժամկետը լրացավ։"],
  noPartial: ["No draft arrived.", "Промежуточный текст не поступил.", "Նախնական տեքստ չստացվեց։"],
  ineligible: ["The draft did not meet the criteria for early generation.", "Фраза не подходила для предварительной генерации.", "Արտահայտությունը չէր բավարարում նախնական պատասխանի պայմաններին։"],
  unstable: ["The draft did not stay stable long enough.", "Текст не оставался неизменным достаточно долго.", "Տեքստը բավական երկար չմնաց անփոփոխ։"],
  provider: ["The model did not return a usable reply.", "Модель не вернула подходящий ответ.", "Մոդելը պիտանի պատասխան չտվեց։"],
  notStarted: ["No early request was sent.", "Предварительный запрос не отправлялся.", "Նախնական հարցում չի ուղարկվել։"],
} as const satisfies Record<NonNullable<EarlyModelTiming["earlyModelReason"]>, Localized>;

const triggers = {
  pause: ["The model started during a pause in speech.", "Модель запустилась во время паузы в речи.",
    "Մոդելը գործարկվեց խոսքի դադարի ընթացքում։"],
  endpoint: ["The model started when audio input ended.", "Модель запустилась в момент окончания передачи звука.",
    "Մոդելը գործարկվեց ձայնի փոխանցման ավարտին։"],
  final: ["The model started after recognition finished.", "Модель запустилась после завершения распознавания.",
    "Մոդելը գործարկվեց խոսքի ճանաչման ավարտից հետո։"],
} as const satisfies Record<NonNullable<EarlyModelTiming["earlyModelTrigger"]>, Localized>;

const changes = {
  addedWords: ["Words were added.", "Добавились слова.", "Բառեր ավելացան։"],
  removedWords: ["Words were removed.", "Исчезли слова.", "Բառեր հանվեցին։"],
  differentWords: ["The wording changed.", "Изменились слова.", "Բառերը փոխվեցին։"],
  punctuation: ["Punctuation changed.", "Изменилась пунктуация.", "Կետադրությունը փոխվեց։"],
  question: ["Question marking changed.", "Изменился признак вопроса.", "Հարցական նշանը փոխվեց։"],
  protected: ["The text required extra safeguards.", "Текст требовал дополнительной защиты.", "Տեքստը լրացուցիչ պաշտպանության կարիք ուներ։"],
} as const satisfies Record<NonNullable<EarlyModelTiming["earlyModelChange"]>, Localized>;

export function AsrRelayNote({ relay }: { relay?: AsrRelayTiming }) {
  const { locale } = useI18n();
  if (!relay) return null;
  const t = (key: keyof typeof strings) => strings[key][locales[locale]];
  const ms = (value: number) => `${value} ${t("ms")}`;
  const first = relay.firstPartialFromStopMs;
  const last = relay.lastBeforeStopFromStopMs;
  return <>
    <small>{t("upstream")} {ms(relay.upstreamReadyMs)}
      {relay.contextMs != null && <> · {t("lookahead")} {ms(relay.contextMs)}</>}</small>
    <small>{t("audioSent")} {ms(relay.audioMs)} · {t("packets")} {relay.packets} · {t("maxPacket")} {ms(relay.maxPacketMs)}</small>
    {relay.partialsBeforeStop + relay.partialsAfterStop === 0 ? <small>{t("noPartials")}</small> : <>
      <small>{t("beforeStop")} {relay.partialsBeforeStop} · {t("afterStop")} {relay.partialsAfterStop}</small>
      {(first != null || relay.firstPartialAudioMs != null) && <small>
        {first != null && <>{t("firstPartial")} {first > 0 ? "+" : ""}{ms(first)}</>}
        {first != null && relay.firstPartialAudioMs != null && " · "}
        {relay.firstPartialAudioMs != null && <>{t("audioEnd")} {ms(relay.firstPartialAudioMs)}</>}
      </small>}
      {last != null && <small>
        {t("lastPartial")} {ms(last)}
        {relay.lastBeforeStopAudioMs != null && <> · {t("lastAudioEnd")} {ms(relay.lastBeforeStopAudioMs)}</>}
      </small>}
    </>}
    <small>{t("stopFinal")} {ms(relay.stopToFinalMs)} · {t("finalDone")} {ms(relay.finalToDoneMs)}</small>
  </>;
}

export function QuickReplyNote({ kind }: { kind?: QuickReply | null }) {
  const { locale } = useI18n();
  if (!kind || !quickReplies.includes(kind)) return null;
  return <small>{strings.quick[locales[locale]]} · {studioMessages(locale)(kind)}</small>;
}

export function EarlyModelNote({ timing }: { timing: EarlyModelTiming }) {
  const { locale } = useI18n();
  const t = (key: keyof typeof strings) => strings[key][locales[locale]];
  const { earlyModelStatus: status, earlyModelReason: reason, earlyModelChange: change,
    earlyModelTrigger: trigger, earlyModelPauseMs: pause, modelLeadMs: lead } = timing;
  const direct = timing.serverFinal === true;
  if (!status || !["reused", "discarded", "skipped", "unavailable"].includes(status))
    return direct ? <small>{t("serverFinal")}</small> : null;
  // Never render a raw diagnostic string from the server.
  const match = reason === "exact" || reason === "formatting";
  const detail = typeof reason === "string" && Object.hasOwn(reasons, reason) &&
    match === (status === "reused") ? reasons[reason][locales[locale]] : undefined;
  const difference = (reason === "partialChanged" || reason === "finalChanged") &&
    typeof change === "string" && Object.hasOwn(changes, change) ? changes[change][locales[locale]] : undefined;
  const launch = status !== "skipped" && typeof trigger === "string" && Object.hasOwn(triggers, trigger)
    ? triggers[trigger][locales[locale]] : undefined;
  const finalUsed = trigger === "final" && status === "reused";
  const summary = detail && (match || reason === "notStarted") ? detail : t(status);
  const hasLead = !direct && status !== "skipped" && lead != null && Number.isSafeInteger(lead) && lead >= 0;
  return <small>
    {finalUsed ? t("finalUsed") : <>
      {summary}
      {detail && detail !== summary && <> {detail}</>}
      {detail && difference && <> {difference}</>}
      {launch && <> {launch}</>}
    </>}
    {launch && pause != null && Number.isSafeInteger(pause) && pause >= 0 &&
      <> {t("modelPause").replace("{ms}", String(pause))}</>}
    {hasLead && <> {t("modelLead").replace("{ms}", String(lead))}</>}
    {direct && <> {t("serverFinal")}</>}
    {!direct && trigger == null && (hasLead || status === "reused") && <> {t("modelOverlap")}</>}
  </small>;
}

type Step = "opening" | "speech" | "model" | "voice";
// Only a fixed synthetic probe can be repeated. Scope the samples to this
// mounted simulator and reset them on identity, consent or settings changes.
type ProbeCache = {
  clip?: { workflowRevision?: number; hybrid: boolean; probe: QuickProbe; language: StudioLanguage; revision: number; until: number; frames: Float32Array };
};

// Diagnostic only. Never use expected words to replace or route a transcript.
function probeWords(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(/եվ/gu, "եւ")
    .replace(/[՞՜՛]/gu, "").trim().replace(/[.!?։]$/u, "").replace(/\s+/gu, " ");
}

// Keep only outcomes in memory. The target is measured from the last speech frame.
export function recentChecks(history: boolean[], firstMs?: number) {
  return [...history.slice(-9), firstMs != null && firstMs >= 0 && firstMs < 1000];
}

type Report = EarlyModelTiming & {
  server?: SpeechTiming;
  segmentMs: number; draftMs?: number; reusedInput: boolean; mismatch: boolean;
  first: number; pause: number; stt: number; turn: number; model: number; tts: number; full: number;
  asrTiming?: { setupMs: number; stopWait: number; finalWait: number };
  relay?: AsrRelayTiming;
  localParse: boolean; usedModel: boolean; cached: boolean; live: boolean; combined: boolean; fallback: boolean; heard: string; answer: string;
  quickReply?: QuickReply;
  speechLeadMs?: number;
};

// Only the agent's opening or a fixed test phrase is fed back. No microphone, arbitrary file or
// browser audio output is used. This measures arrival, not device playback.
export async function checkPhone(phone: ReturnType<typeof studioPhoneApi>, audio: ReturnType<typeof studioChatApi>,
    revision: number, language: StudioLanguage, externalConsent: boolean, signal: AbortSignal, stage: (step: Step) => void,
    consentRoute?: string, streamSpeech = false, earlyModel = false, quickProbe?: QuickProbe,
    cache?: ProbeCache, workflowRevision?: number,
    { hybrid = false, prepareWorkflow = false, pauseMode }: WorkflowOptions & { pauseMode?: PhonePause } = {}): Promise<Report> {
  stage("opening");
  const guided = workflowRevision !== undefined;
  if (!hybrid && quickProbe === "detailedIssue") throw new Error("Detailed check requires hybrid mode");
  const workflowProbe = hybrid && quickProbe === "detailedIssue" ? "detailedIssue" : "deviceIssue";
  const probe = guided ? workflowProbe : quickProbe;
  const modelMode = !guided || hybrid;
  const authorized = streamSpeech && externalConsent && isPhoneRoute(consentRoute);
  if (hybrid && (!guided || workflowRevision <= 0 || !authorized)) throw new Error("Invalid hybrid check");
  const early = modelMode && earlyModel && authorized;
  const start = { agentRevision: revision, direction: "inbound", language, voiceConsent: true } as const;
  const ring = await phone.start(signal, guided ? {
    ...start, workflowRevision,
    ...(prepareWorkflow ? { prepareWorkflow: true as const } : {}),
    ...(hybrid ? { mode: "hybrid" as const, quickProbe: workflowProbe, useLlm: true as const,
      externalConsent: true as const, consentRoute: consentRoute!, ...(early ? { earlyModel: true as const } : {}) }
      : { mode: "workflow" as const, quickProbe: "deviceIssue" as const }),
  } : { ...start, mode: "conversation", workflowRevision: 0, useLlm: true, externalConsent,
    ...(quickProbe && quickProbe !== "detailedIssue" ? { quickProbe } : {}),
    ...(early ? { earlyModel: true as const } : {}),
    ...(externalConsent && consentRoute ? { consentRoute } : {}) });
  const delivery = new AbortController();
  const cancel = () => delivery.abort();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    const answered = await phone.event(signal, ring, { kind: "answer" });
    if (!answered.reply || answered.state !== "connected") throw new Error("No opening");
    signal.throwIfAborted();
    const ticketAt = performance.now();
    const take = preparePhoneReplay(audio, answered.reply, delivery.signal, pauseMode);
    const clip = cache?.clip;
    const reuse = probe && clip && clip.probe === probe && clip.workflowRevision === workflowRevision &&
      clip.hybrid === hybrid && clip.language === language &&
      clip.revision === revision && clip.until > ticketAt ? clip : undefined;
    let frames: Float32Array;
    if (reuse) frames = reuse.frames;
    else {
      if (cache) cache.clip = undefined;
      const greeting = await audio.speak(signal, answered.reply);
      if (!greeting) throw new Error("No greeting audio");
      frames = await samplesOf(greeting, signal);
    }
    signal.throwIfAborted();
    stage("speech");
    let pending: ReturnType<typeof phone.event> | undefined;
    const { text, speechEnd, endpoint, fallback, timing, relay, segmentMs, draftMs } = await replayPhoneSpeech(
      frames, audio, answered.reply, signal,
      guided || early ? listenId => () => {
        signal.throwIfAborted();
        pending = phone.event(delivery.signal, answered, { kind: "speech", listenId, streamSpeech: true,
          ...(guided ? { preSpeak: true as const } : {}) });
        // The HTTP response can win the race. Keep its original result for
        // the await below, even when the WebSocket fails or is cancelled.
        void pending.catch(() => {});
      } : undefined, take);
    signal.throwIfAborted();
    const recognized = performance.now();
    stage("model");
    const result = await (pending ?? phone.event(signal, answered, { kind: "speech", value: text,
      ...(guided ? { preSpeak: true as const } : {}),
      ...(modelMode && streamSpeech && externalConsent && consentRoute ? { streamSpeech: true } : {}) }));
    signal.throwIfAborted();
    const reply = result.reply;
    if (!reply?.messages.length || result.state === "transferring") throw new Error("No spoken reply");
    stage("voice");
    const requested = performance.now();
    let cached = false;
    let live = false;
    let speechLeadMs: number | undefined;
    let server: SpeechTiming | undefined;
    const stream = await audio.pcm(signal, reply, source => {
      cached = source === "prepared";
      live = source === "live";
      // A prefetched phrase can be discarded. Only the audio response confirms it was used.
      if (modelMode && source === "overlap") {
        const lead = result.speechLeadMs;
        speechLeadMs = lead != null && Number.isSafeInteger(lead) && lead > 0 ? lead : 0;
      }
    }, timing => { server = timing; });
    if (!stream) throw new Error("No reply audio");
    const arrival = await readPhoneSignal(stream, signal);
    const full = Math.round(performance.now() - requested);
    // Round cumulative timestamps so the four displayed phases add up exactly.
    const pause = Math.round(endpoint - speechEnd);
    const recognizedAt = Math.round(recognized - speechEnd);
    const requestedAt = Math.round(requested - speechEnd);
    const first = Math.round(arrival - speechEnd);
    const tts = first - requestedAt;
    // Setup overlaps the input. Only the time after the endpoint and before
    // sending stop belongs to STT finalization, together with the final wait.
    const stopAt = timing ? Math.round(timing.stopSentAt - speechEnd) : undefined;
    const asrTiming = timing && stopAt != null && stopAt >= pause && stopAt <= recognizedAt
      ? { setupMs: timing.setupMs, stopWait: stopAt - pause, finalWait: recognizedAt - stopAt }
      : undefined;
    signal.throwIfAborted();
    if (cache && probe && !reuse)
      cache.clip = { probe, language, revision, workflowRevision, hybrid, until: performance.now() + 120_000, frames };
    return { first, pause, stt: recognizedAt - pause, turn: requestedAt - recognizedAt, fallback, asrTiming,
      segmentMs, draftMs, relay: fallback ? undefined : relay, reusedInput: !!reuse,
      mismatch: !!probe && probeWords(text) !== probeWords(samples[language][probe]),
      ...earlyModelTiming(early ? result : { serverFinal: result.serverFinal }, guided || early),
      quickReply: modelMode && reply.source === "local" && result.quickReply && quickReplies.includes(result.quickReply)
        ? result.quickReply : undefined,
      localParse: hybrid && reply.source === "local" && reply.intent === "inform" &&
        !!reply.variables?.device_name?.trim() && !!reply.variables?.issue?.trim(),
      model: modelMode ? reply.llmMs : 0, tts, full: Math.max(full, tts), usedModel: modelMode && reply.source === "llm",
      cached, live, speechLeadMs, server,
      combined: hasPhonePcm(reply), heard: reply.visitorEcho ?? "", answer: reply.messages.join(" ") };
  } finally {
    signal.removeEventListener("abort", cancel);
    delivery.abort();
    await phone.close(ring.sessionId).catch(() => undefined);
  }
}

export function StudioPhoneCheck({ settings, agent, language, enabled, externalConsent, consentRoute, streamSpeech, earlyModel,
    workflowRevision, hybrid = false, prepareWorkflow = false, serverCheck, onBusy, onUnauthorized }: Props) {
  const { locale } = useI18n();
  const phoneLabel = phoneText(locale);
  const guided = workflowRevision !== undefined;
  const workflowOnly = guided && !hybrid;
  const t = (key: keyof typeof strings) => strings[key][locales[locale]];
  const active = useRef<AbortController | null>(null);
  const [step, setStep] = useState<Step | "server">();
  const [failed, setFailed] = useState<Step | "server" | "audioTimeout">();
  const [serverReport, setServerReport] = useState<ServerCheckResult>();
  const [report, setReport] = useState<Report>();
  const [choice, setProbe] = useState<QuickProbe | "">("");
  const probes: QuickProbe[] = !guided ? ["greeting", "soundCheck", "deviceIssue"]
    : hybrid ? ["deviceIssue", "detailedIssue"] : ["deviceIssue"];
  const probe = choice && probes.includes(choice) ? choice : guided ? "deviceIssue" : "";
  const canCheckServer = enabled && serverCheck === true && hybrid && prepareWorkflow && earlyModel && streamSpeech &&
    externalConsent && consentRoute === geminiRoute && (language === "ru" || language === "hy") &&
    workflowRevision !== undefined && workflowRevision > 0 && (probe === "deviceIssue" || probe === "detailedIssue");
  const [history, setHistory] = useState<boolean[]>([]);
  const [runNumber, setRunNumber] = useState(0);
  const cache = useRef<ProbeCache>({});
  useEffect(() => {
    setFailed(undefined); setReport(undefined); setServerReport(undefined); setStep(undefined); setHistory([]);
    return () => {
      cache.current = {};
      if (active.current) {
        active.current.abort();
        active.current = null;
        onBusy(false);
      }
    };
  }, [agent.id, agent.companyId, agent.revision, settings.baseUrl, settings.companyId, settings.userId, settings.accessToken,
    settings.apiToken, language, enabled, externalConsent, consentRoute, streamSpeech, earlyModel, onBusy, probe, workflowRevision,
    hybrid, prepareWorkflow, serverCheck]);
  async function run(server = false) {
    if (!enabled || active.current || (server && !canCheckServer)) return;
    const ctl = new AbortController();
    if (!server) setRunNumber(n => n + 1);
    active.current = ctl;
    let current: Step | "server" = server ? "server" : "opening";
    const timer = window.setTimeout(() => ctl.abort(new Error("Timeout")), 110000);
    onBusy(true); setFailed(undefined); setReport(undefined); setServerReport(undefined);
    try {
      if (server && canCheckServer) {
        setStep("server");
        const result = await checkOnServer(settings, agent, ctl.signal, language, workflowRevision, probe);
        if (active.current === ctl && !ctl.signal.aborted) setServerReport(result);
        return;
      }
      const out = await checkPhone(studioPhoneApi(settings, agent), studioChatApi(settings, agent),
        agent.revision, language, externalConsent, ctl.signal, s => { current = s; if (active.current === ctl) setStep(s); },
        consentRoute, streamSpeech, earlyModel, probe || undefined, cache.current, workflowRevision,
        { hybrid, prepareWorkflow, pauseMode: agent.draft.voiceSettings?.pauseMode });
      if (active.current === ctl && !ctl.signal.aborted) {
        setReport(out);
        setHistory(previous => recentChecks(previous, out.first));
      }
    } catch (e) {
      if (active.current !== ctl || (ctl.signal.aborted && ctl.signal.reason?.name === "AbortError")) return;
      if (!server) setHistory(previous => recentChecks(previous));
      if (e instanceof StudioError && e.status === 401) onUnauthorized();
      else if (e instanceof PhoneAudioTimeout && !ctl.signal.aborted) setFailed("audioTimeout");
      else setFailed(current);
    } finally {
      window.clearTimeout(timer);
      if (active.current === ctl) {
        active.current = null; setStep(undefined); onBusy(false);
      }
    }
  }
  if (!enabled && !step) return null;
  const stepLabel = (s: Step | "server") => t(s === "opening" && probe ? "preparing" : s);
  const serverView = !!serverReport || step === "server" || failed === "server";
  const [status, trigger] = typeof serverReport?.early === "string" ? serverReport.early.split(":") : [];
  return <div className="sp-check">
    <label>{t("phrase")}
      <select disabled={!!step || workflowOnly} value={probe} onChange={e => setProbe(e.target.value as QuickProbe | "")}>
        {!guided && <option value="">{t("original")}</option>}
        {probes.map(key =>
          <option key={key} value={key} lang={language}>{samples[language][key]}</option>)}
      </select>
    </label>
    <div className="as-actions">
      <button className="as-secondary" type="button" onClick={() => step ? active.current?.abort() : void run()}>
        {t(step ? "cancel" : "start")}
      </button>
      {canCheckServer && !step && <button className="as-secondary" type="button" aria-describedby="sp-server-hint"
        onClick={() => void run(true)}>{t("onServer")}</button>}
    </div>
    {canCheckServer && <small id="sp-server-hint">{t("serverHint")}</small>}
    <p className="as-hint">{t(hybrid ? "hybrid" : guided ? "workflow" : probe ? "synthetic" : "note")}</p>
    <div aria-live="polite">
      {!serverView && !!history.length && <small>{t("recent")} · {history.filter(Boolean).length}/{history.length}</small>}
      {!serverView && (step || failed || report) && <small>{t("check").replace("{n}", String(runNumber))}</small>}
      {step && <p role="status">{stepLabel(step)}…</p>}
      {failed && <p role="alert">{failed === "audioTimeout" ? t(failed) : <>{t("failed")} · {stepLabel(failed)}</>}</p>}
      {serverReport && <>
        <strong>{t("server")}</strong>
        <section className="sp-metrics" aria-label={t("server")}>
          <p>{t("first")} <strong>{serverReport.totalMs} {t("ms")}</strong> · {t("target")}</p>
          <dl>
            <div><dt>{t("pause")}</dt><dd>{serverReport.pauseMs} {t("ms")}</dd></div>
            <div><dt>{t("stt")}</dt><dd>{serverReport.asrMs} {t("ms")}</dd></div>
            <div><dt>{t("serverTurn")}</dt><dd>{serverReport.replyMs} {t("ms")}</dd></div>
            <div><dt>{t("wait")}</dt><dd>{serverReport.audioMs} {t("ms")}</dd></div>
          </dl>
          <small>LLM {serverReport.modelMs == null ? "—" : serverReport.modelMs + " " + t("ms")}
            {" · "}{t("full")} {serverReport.fullMs} {t("ms")}</small>
          {serverReport.contextMs != null && <small>{t("lookahead")} {serverReport.contextMs} {t("ms")}</small>}
          {serverReport.stopToFinalMs != null && <small>{t("stopFinal")} {serverReport.stopToFinalMs} {t("ms")}</small>}
          <small>{t(serverReport.reused ? "serverRepeat" : "serverNew")}
            {serverReport.cacheHits != null && <> · {phoneLabel("hits")} {serverReport.cacheHits}</>}
            {serverReport.source === "prepared" && <> · {t("cached")}</>}
            {serverReport.source === "live" && <> · {t("live")}</>}
          </small>
          <EarlyModelNote timing={{
            earlyModelStatus: status as EarlyModelTiming["earlyModelStatus"],
            earlyModelTrigger: trigger as EarlyModelTiming["earlyModelTrigger"],
          }} />
        </section>
        <p dir="auto">«{serverReport.transcript}»</p>
        <p dir="auto">{serverReport.reply}</p>
      </>}
      {report && <>
        <strong>{t(workflowOnly ? "workflowComplete" : report.localParse ? "localParse" :
          report.quickReply ? "quickComplete" : report.usedModel ? "complete" : "partial")}</strong>
        <section className="sp-metrics" aria-label={t("first")}>
          <p>{t("first")} <strong>{report.first} {t("ms")}</strong> · {t("target")}</p>
          <dl>
            <div><dt>{t("pause")}</dt><dd>{report.pause} {t("ms")}</dd></div>
            <div><dt>{t("stt")} · {report.fallback ? t("fallback") : "WebSocket"}</dt><dd>{report.stt} {t("ms")}</dd></div>
            <div><dt>{t("turn")}</dt><dd>{report.turn} {t("ms")}</dd></div>
            <div><dt>{t(report.combined || report.speechLeadMs != null ? "wait" : "tts")}</dt>
              <dd>{report.tts} {t("ms")}{!report.combined && (report.cached ? " · " + t("cached") :
                report.quickReply && report.live ? " · " + t("live") : null)}</dd></div>
          </dl>
          <small>{t("afterAsr")} {report.turn + report.tts} {t("ms")}</small>
          <small>{!workflowOnly && <>LLM {report.usedModel || report.model > 0 ? report.model + " " + t("ms") : "—"} · </>}{t("full")} {report.full} {t("ms")}</small>
          {report.server && <details className="sp-timing">
            <summary>{phoneLabel("speechTiming")}</summary>
            <small>{phoneLabel("synthesisClock")}</small>
            <dl>
              {([["start", "synthesisStart"], ["headers", "pocketHeaders"], ["pcm", "pocketPcm"],
                ["voiced", "pocketVoiced"], ["lead", "speechLead"], ["parts", "parts"], ["hits", "hits"]] as const)
                .map(([key, label]) => report.server?.[key] != null && <div key={key}>
                  <dt>{phoneLabel(label)}</dt><dd>{report.server[key]}{key !== "parts" && key !== "hits" && " " + t("ms")}</dd>
                </div>)}
            </dl>
          </details>}
          {report.asrTiming && <>
            <small>{report.asrTiming.setupMs < 0
              ? <>{t("advance")} {-report.asrTiming.setupMs} {t("ms")}</>
              : <>{t("connection")} {report.asrTiming.setupMs} {t("ms")} · {t("concurrent")}</>}</small>
            <small>{t("stopWait")} {report.asrTiming.stopWait} {t("ms")} · {t("finalWait")} {report.asrTiming.finalWait} {t("ms")}</small>
          </>}
          <small>{t("segment")} {report.segmentMs} {t("ms")} · {report.draftMs == null ? t("noDraft") :
            <>{t("draftTime")} {report.draftMs > 0 ? "+" : ""}{report.draftMs} {t("ms")}</>}</small>
          <AsrRelayNote relay={report.relay} />
          {report.reusedInput && <small>{t("repeatInput")}</small>}
          {report.mismatch && <small>{t("mismatch")}</small>}
          <QuickReplyNote kind={report.quickReply} />
          <EarlyModelNote timing={report.localParse && report.earlyModelStatus === "skipped"
            ? { serverFinal: report.serverFinal } : report} />
          {report.combined && <small>{t("combined")} · {t(report.cached ? "cached" : report.speechLeadMs != null ? "parallel" : "live")}</small>}
          {report.speechLeadMs != null && report.speechLeadMs > 0 &&
            <small>{t("overlap").replace("{ms}", String(report.speechLeadMs))}</small>}
          {!report.combined && report.speechLeadMs === 0 && <small>{t("early")}</small>}
          <small>{t(workflowOnly || !report.usedModel || report.earlyModelStatus || report.quickReply ? "arrival" : "hint")}</small>
        </section>
        {report.heard && <p dir="auto">«{report.heard}»</p>}
        <p dir="auto">{report.answer}</p>
      </>}
    </div>
  </div>;
}

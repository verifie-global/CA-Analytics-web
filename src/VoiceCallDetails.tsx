import { useI18n } from "./i18n";
import type { CallDetail, VoiceCallMetadata, VoiceCallSummary } from "./types";
import "./voiceCallDetails.css";

const labels = {
  en: {
    search: "Search by conversation ID or the original provider ID",
    customer: "Customer", agent: "Agent", queue: "Queue", department: "Department",
    providerId: "Provider conversation ID", recordingId: "Recording ID",
    started: "Started", ended: "Ended", duration: "Call duration", audio: "Recording duration",
    wait: "Wait time", talk: "Talk time", timeline: "Transfer timeline", legs: "Call legs",
    heading: "Provider call details", call: "Call",
  },
  hy: {
    search: "Որոնել ըստ զրույցի ID-ի կամ մատակարարի սկզբնական ID-ի",
    customer: "Հաճախորդ", agent: "Օպերատոր", queue: "Հերթ", department: "Բաժին",
    providerId: "Զրույցի ID-ն մատակարարի մոտ", recordingId: "Ձայնագրության ID",
    started: "Սկիզբ", ended: "Ավարտ", duration: "Զանգի տևողություն", audio: "Ձայնագրության տևողություն",
    wait: "Սպասման ժամանակ", talk: "Խոսակցության տևողություն", timeline: "Զանգի փոխանցումների պատմություն", legs: "Զանգի փուլեր",
    heading: "Զանգի տվյալները մատակարարից", call: "Զանգ",
  },
  ru: {
    search: "Поиск по ID разговора или исходному ID провайдера",
    customer: "Клиент", agent: "Оператор", queue: "Очередь", department: "Отдел",
    providerId: "ID разговора у провайдера", recordingId: "ID записи",
    started: "Начало", ended: "Окончание", duration: "Длительность звонка", audio: "Длительность записи",
    wait: "Время ожидания", talk: "Время разговора", timeline: "История переводов звонка", legs: "Этапы звонка",
    heading: "Данные звонка от провайдера", call: "Звонок",
  },
};

export const voiceCallLabels = (locale: string) => labels[locale === "ru" || locale === "hy" ? locale : "en"];

export function voiceProviderName(provider: VoiceCallSummary["provider"]) {
  switch (provider) {
    case "genesys": return "Genesys Cloud";
    case "asterisk": return "Asterisk / FreePBX";
    case "oktell": return "Oktell";
    default: return "";
  }
}

export function voiceDuration(seconds?: number | null) {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return "—";
  const value = Math.round(seconds);
  const parts = [Math.floor(value / 60) % 60, value % 60];
  if (value >= 3600) parts.unshift(Math.floor(value / 3600));
  return parts.map(part => String(part).padStart(2, "0")).join(":");
}

function party(name?: string | null, id?: string | null, phone?: string | null) {
  return [name, id && id !== name ? `ID ${id}` : null, phone].filter(Boolean).join(" · ") || "—";
}

type Props = { detail: CallDetail; metadata: VoiceCallMetadata };

export function VoiceCallDetails({ detail, metadata }: Props) {
  const { locale, formatDate } = useI18n();
  const t = voiceCallLabels(locale);
  const date = (value?: string) => value
    ? formatDate(value, { dateStyle: "medium", timeStyle: "medium" }) : "—";
  const { agentInfo, customerInfo } = detail;
  const { legs } = metadata;
  return (
    <section className="voice-facts" data-i18n-skip aria-labelledby="voice-facts-heading">
      <h4 id="voice-facts-heading">{t.heading}</h4>
      <dl className="voice-facts-grid">
        <div><dt>{t.started}</dt><dd>{date(metadata.startedAt)}</dd></div>
        <div><dt>{t.ended}</dt><dd>{date(metadata.endedAt)}</dd></div>
        <div><dt>{t.queue}</dt><dd>{party(metadata.queueName, metadata.queueId)}</dd></div>
        <div><dt>{t.department}</dt><dd>{metadata.department || "—"}</dd></div>
        <div><dt>{t.duration}</dt><dd>{voiceDuration(metadata.durationSeconds)}</dd></div>
        <div><dt>{t.wait}</dt><dd>{voiceDuration(metadata.waitSeconds)}</dd></div>
        <div><dt>{t.talk}</dt><dd>{voiceDuration(metadata.talkSeconds)}</dd></div>
        <div><dt>{t.audio}</dt><dd>{voiceDuration(detail.durationSeconds)}</dd></div>
        <div><dt>{t.agent}</dt><dd>{party(agentInfo?.name, metadata.agentId ?? agentInfo?.externalId, agentInfo?.phone)}</dd></div>
        <div><dt>{t.customer}</dt><dd>{party(customerInfo?.name, metadata.customerId ?? customerInfo?.externalId, customerInfo?.phone)}</dd></div>
        {metadata.conversationId && <div><dt>{t.providerId}</dt><dd>{metadata.conversationId}</dd></div>}
        {metadata.recordingId && <div><dt>{t.recordingId}</dt><dd>{metadata.recordingId}</dd></div>}
      </dl>
      {!!legs?.length && (
        <div className="voice-timeline">
          <h5>{t.timeline}</h5>
          <ol aria-label={t.timeline}>
            {legs.map((leg, index) => (
              <li key={index}>
                <span>{date(leg.startedAt)} – {date(leg.endedAt)}</span>
                <span><small>{t.agent}</small>{party(leg.agentName, leg.agentId, leg.agentPhone)}</span>
                <span><small>{t.queue}</small>{party(leg.queueName, leg.queueId)}</span>
                <span><small>{t.department}</small>{leg.department || "—"}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}

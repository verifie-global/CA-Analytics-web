import { useEffect, useState } from "react";
import { request } from "./api";
import { notificationMessages } from "./customNotificationMessages";
import { useI18n } from "./i18n";
import { permits } from "./permissions";
import type { AppSettings } from "./types";
import "./notificationMonitor.css";

type Props = { settings: AppSettings; onUnauthorized?: () => void };

const outcomes = ["accepted", "retrying", "failed", "unknown", "blocked", "authFailed"] as const;
type Outcome = typeof outcomes[number];
type Attempt = {
  id: string; createdAt: string; traceId: string; provider: string; channel: "sms" | "push";
  kind: "invitation" | "reminder"; status: Outcome; attempt: number;
  httpStatus?: number | null; elapsedMs: number;
};
type Page = { page: number; total: number; counts: Partial<Record<Outcome, number>>; items: Attempt[] };
const pageSize = 25;

const messages = {
  title: ["Delivery attempts", "Ուղարկման փորձեր", "Попытки отправки"],
  help: [
    "Each retry counts separately. Provider acceptance does not confirm delivery to the recipient.",
    "Յուրաքանչյուր կրկնափորձ հաշվվում է առանձին։ Մատակարարի կողմից հարցման ընդունումը չի հաստատում հաղորդագրության առաքումը ստացողին։",
    "Каждый повтор учитывается отдельно. Принятие запроса провайдером не подтверждает доставку получателю.",
  ],
  refresh: ["Refresh", "Թարմացնել", "Обновить"],
  period: ["Period", "Ժամանակահատված", "Период"],
  day: ["Last 24 hours", "Վերջին 24 ժամը", "Последние 24 часа"],
  week: ["Last 7 days", "Վերջին 7 օրը", "Последние 7 дней"],
  month: ["Last 30 days", "Վերջին 30 օրը", "Последние 30 дней"],
  channel: ["Channel", "Ալիք", "Канал"],
  channels: ["All channels", "Բոլոր ալիքները", "Все каналы"],
  filter: ["Filter by status", "Զտել ըստ կարգավիճակի", "Фильтр по статусу"],
  all: ["All attempts", "Բոլոր փորձերը", "Все попытки"],
  accepted: ["Accepted", "Ընդունված", "Принято"],
  retrying: ["Retrying", "Կրկնափորձ", "Повтор"],
  failed: ["Failed", "Ձախողված", "Ошибка"],
  unknown: ["Unknown", "Անհայտ", "Неизвестно"],
  blocked: ["Blocked", "Արգելափակված", "Заблокировано"],
  authFailed: ["Auth failed", "Նույնականացման սխալ", "Ошибка авторизации"],
  unknownHelp: [
    "The outcome is unknown. Check with the provider before resending to avoid duplicates.",
    "Արդյունքն անհայտ է։ Կրկնօրինակներից խուսափելու համար նախ ճշտեք արդյունքը մատակարարից։",
    "Результат неизвестен. Чтобы избежать дублей, уточните его у провайдера перед повторной отправкой.",
  ],
  time: ["Local time", "Տեղական ժամանակ", "Местное время"],
  provider: ["Provider", "Մատակարար", "Провайдер"],
  invitation: ["Invitation", "Հրավեր", "Приглашение"],
  reminder: ["Reminder", "Հիշեցում", "Напоминание"],
  attempt: ["Attempt", "Փորձ", "Попытка"],
  status: ["Status", "Կարգավիճակ", "Статус"],
  duration: ["Duration", "Տևողություն", "Время ответа"],
  ms: ["ms", "մվ", "мс"],
  trace: ["Trace ID", "Հետագծման ID", "ID трассировки"],
  previous: ["Previous", "Նախորդ", "Назад"],
  next: ["Next", "Հաջորդ", "Далее"],
  loading: ["Loading attempts…", "Փորձերը բեռնվում են…", "Загрузка попыток…"],
  empty: ["No attempts match these filters.", "Այս զտիչներին համապատասխան փորձեր չկան։", "По этим фильтрам попыток нет."],
} as const;

export function NotificationMonitor(props: Props) {
  const { settings } = props;
  if (!permits(settings, "smsSettings")) return null;
  const key = JSON.stringify([settings.baseUrl, settings.companyId, settings.userId, settings.accessToken]);
  return <History key={key} {...props}/>;
}

function History({ settings, onUnauthorized }: Props) {
  const { locale, intlLocale, formatNumber } = useI18n();
  const t = (key: keyof typeof messages) => messages[key][locale === "hy" ? 1 : locale === "ru" ? 2 : 0];
  const [days, setDays] = useState("7");
  const [channel, setChannel] = useState("");
  const [status, setStatus] = useState<Outcome | "all">("all");
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<Page | "denied" | "failed">();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const path = "/api/companies/" + encodeURIComponent(settings.companyId) + "/notification-apis/attempts";
    const query = new URLSearchParams({ days, page: String(page) });
    if (channel) query.set("channel", channel);
    if (status !== "all") query.set("status", status);
    setResult(undefined);
    request<Page>(settings, path, { cache: "no-store", signal }, query).then(data => {
      if (signal.aborted) return;
      if (!Array.isArray(data.items) || !data.counts || !Number.isInteger(data.total) || data.page !== page ||
        data.items.some(row => !Number.isFinite(Date.parse(row.createdAt)) ||
          !["sms", "push"].includes(row.channel) || !["invitation", "reminder"].includes(row.kind))) {
        throw new Error();
      }
      // A rolling period can lose its last page while a reader has it open.
      const last = Math.max(1, Math.ceil(data.total / pageSize));
      if (page > last) setPage(last);
      else setResult(data);
    }).catch(error => {
      if (signal.aborted) return;
      setResult(error?.status === 401 || error?.status === 403 ? "denied" : "failed");
      if (error?.status === 401) onUnauthorized?.();
    });
    return () => controller.abort();
  }, [days, channel, status, page, refresh]);

  const data = typeof result === "object" ? result : undefined;
  // The API returns all status counts for the selected period and channel, even when the rows are filtered.
  const total = outcomes.reduce((sum, key) => sum + (data?.counts[key] ?? 0), 0);
  const date = new Intl.DateTimeFormat(intlLocale, { dateStyle: "medium" });
  const time = new Intl.DateTimeFormat(intlLocale, { timeStyle: "medium" });

  return <section className="processing-stage cn-monitor" aria-label={t("title")} data-i18n-skip>
    <header className="processing-stage-heading">
      <h2>{t("title")}</h2>
      <button type="button" className="secondary-button small-button" disabled={!result || result === "denied"}
        onClick={() => setRefresh(n => n + 1)}>{t("refresh")}</button>
    </header>
    <p className="processing-stage-help">{t("help")}</p>
    <div className="cn-monitor-filters">
      <label className="stt-settings-field">{t("period")}
        <select value={days} onChange={event => { setDays(event.target.value); setPage(1); }}>
          <option value="1">{t("day")}</option><option value="7">{t("week")}</option>
          <option value="30">{t("month")}</option>
        </select>
      </label>
      <label className="stt-settings-field">{t("channel")}
        <select value={channel} onChange={event => { setChannel(event.target.value); setPage(1); }}>
          <option value="">{t("channels")}</option><option value="sms">SMS</option><option value="push">Push</option>
        </select>
      </label>
    </div>
    <div className="cn-monitor-counts" role="group" aria-label={t("filter")}>
      {(["all", ...outcomes] as const).map(key =>
        <button type="button" key={key} aria-pressed={status === key}
          onClick={() => { setStatus(key); setPage(1); }}>
          <span>{t(key)}</span>{" "}
          <strong>{data ? formatNumber(key === "all" ? total : data.counts[key] ?? 0) : "—"}</strong>
        </button>)}
    </div>
    {!result && <p className="processing-stage-help" role="status">{t("loading")}</p>}
    {typeof result === "string" && <div className="form-message error-message" role="alert">
      {notificationMessages(locale)(result)}
    </div>}
    {data && (data.items.length === 0 ? <p className="processing-stage-help" role="status">{t("empty")}</p> : <>
      {data.items.some(item => item.status === "unknown") &&
        <p className="processing-stage-help">{t("unknownHelp")}</p>}
      <table aria-label={t("title")}>
        <thead><tr>
          <th scope="col">{t("time")}</th><th scope="col">{t("provider")}</th><th scope="col">{t("attempt")}</th>
          <th scope="col">{t("status")}</th><th scope="col">HTTP</th><th scope="col">{t("duration")}</th>
          <th scope="col">{t("trace")}</th>
        </tr></thead>
        <tbody>{data.items.map(item => {
          const when = new Date(item.createdAt);
          const outcome = outcomes.includes(item.status) ? item.status : "unknown";
          return <tr key={item.id}>
            <td data-label={t("time")}><time dateTime={item.createdAt}>
              {date.format(when)}{" "}<small>{time.format(when)}</small>
            </time></td>
            <td data-label={t("provider")}><div>{item.provider || "—"}{" "}<small>
              {item.channel === "sms" ? "SMS" : "Push"} · {t(item.kind)}
            </small></div></td>
            <td data-label={t("attempt")}>{item.attempt}</td>
            <td data-label={t("status")}><span className="cn-monitor-status" data-status={outcome}>{t(outcome)}</span></td>
            <td data-label="HTTP">{item.httpStatus ?? "—"}</td>
            <td data-label={t("duration")}>{formatNumber(item.elapsedMs)} {t("ms")}</td>
            <td data-label={t("trace")}><code>{item.traceId}</code></td>
          </tr>;
        })}</tbody>
      </table>
      <footer>
        <button type="button" className="secondary-button small-button" disabled={page === 1}
          onClick={() => setPage(page - 1)}>{t("previous")}</button>
        <span role="status">{formatNumber((page - 1) * pageSize + 1)}–{formatNumber(Math.min(page * pageSize, data.total))} / {formatNumber(data.total)}</span>
        <button type="button" className="secondary-button small-button" disabled={page * pageSize >= data.total}
          onClick={() => setPage(page + 1)}>{t("next")}</button>
      </footer>
    </>)}
  </section>;
}

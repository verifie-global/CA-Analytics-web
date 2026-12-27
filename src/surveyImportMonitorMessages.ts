import { useI18n } from "./i18n";
import { surveyMessages } from "./surveyMessages";
import { campaignMessages } from "./surveyCampaignMessages";
import { npsMessages } from "./npsIntegrationMessages";
import { importMessages } from "./surveyImportMessages";
import { linkMessages } from "./surveyLinkManagementMessages";

const messages = {
  live: ["Auto-refresh every 15 s", "Թարմացնել 15 վրկ-ը մեկ", "Обновлять каждые 15 с"],
  updated: ["Updated", "Թարմացվել է", "Обновлено"],
  back: ["Back to files", "Վերադառնալ ֆայլերին", "К файлам"],
  loading: ["Loading imports…", "Ներմուծումները բեռնվում են…", "Загружаем импорт…"],
  loadError: ["Could not refresh import data.", "Չհաջողվեց թարմացնել ներմուծման տվյալները։", "Не удалось обновить данные об импорте."],
  total: ["All files", "Բոլոր ֆայլերը", "Все файлы"],
  processing: ["Processing", "Մշակվում է", "В обработке"],
  partial: ["Partially imported", "Մասամբ ներմուծված", "Частично импортировано"],
  completed: ["Completed", "Ավարտված", "Завершено"],
  failed: ["Failed", "Ձախողված", "Ошибка"],
  skipped: ["Skipped", "Բաց թողնված", "Пропущено"],
  historical: ["Earlier import", "Նախկին ներմուծում", "Ранний импорт"],
  historicalHelp: [
    "File names and durations were not recorded for earlier imports. Some counts may be unavailable.",
    "Նախկին ներմուծումների ֆայլերի անուններն ու տևողությունը չեն գրանցվել։ Որոշ թվեր կարող են հասանելի չլինել։",
    "Имена файлов и длительность ранних импортов не записывались. Часть показателей может быть недоступна.",
  ],
  noMatches: ["No matching files", "Համապատասխան ֆայլեր չեն գտնվել", "Нет подходящих файлов"],
  files: ["File history", "Ֆայլերի պատմություն", "История файлов"],
  file: ["File", "Ֆայլ", "Файл"],
  query: ["Search by file name", "Որոնել ֆայլի անունով", "Поиск по имени файла"],
  from: ["From (UTC)", "Սկիզբ (UTC)", "С (UTC)"],
  to: ["Through (UTC)", "Ավարտ (UTC)", "По (UTC)"],
  progress: ["Progress", "Ընթացք", "Ход импорта"],
  accepted: ["Accepted", "Ընդունված", "Принято"],
  sent: ["Sent", "Ուղարկված", "Отправлено"],
  delivery: ["Delivery", "Առաքում", "Доставка"],
  deliveryFailed: ["Send failures", "Ուղարկման սխալներ", "Ошибки отправки"],
  started: ["Started", "Սկիզբ", "Начало"],
  finished: ["Finished", "Ավարտ", "Завершение"],
  duration: ["Duration", "Տևողություն", "Длительность"],
  rows: ["Rows", "Տողեր", "Строки"],
  routed: ["By service", "Ըստ ծառայության", "По услуге"],
  schedules: ["Sources & schedules", "Աղբյուրներ և ժամանակացույց", "Источники и расписание"],
  next: ["Next scan", "Հաջորդ ստուգում", "Следующая проверка"],
  due: ["Due now", "Ստուգման ժամանակն է", "Ожидает проверки"],
  alerts: ["Import alerts", "Ներմուծման ծանուցումներ", "Оповещения об импорте"],
  recent: ["Recent files with errors", "Սխալներով վերջին ֆայլերը", "Недавние файлы с ошибками"],
  sources: ["Sources with errors", "Սխալներով աղբյուրներ", "Источники с ошибками"],
  empty: ["No files imported yet", "Դեռ ներմուծված ֆայլեր չկան", "Файлы ещё не импортированы"],
  setup: [
    "Use Import Sources to connect one server folder or S3 location to multiple surveys.",
    "«Ներմուծման աղբյուրներ» բաժնում մեկ սերվերային պանակ կամ S3 հասցե կապեք մի քանի հարցման հետ։",
    "В разделе «Источники импорта» подключите одну папку сервера или S3 для нескольких опросов.",
  ],
  noRows: ["No matching rows", "Համապատասխան տողեր չկան", "Нет подходящих строк"],
  noRecords: ["No row details recorded.", "Տողերի տվյալներ չեն գրանցվել։", "Сведения о строках не записаны."],
  issues: ["Issues only", "Միայն խնդիրները", "Только проблемы"],
  limit: [
    "Narrow the filters to export up to 5,000 files.",
    "Զտեք ցանկը՝ մինչև 5000 ֆայլ արտահանելու համար։",
    "Сузьте выборку до 5 000 файлов для экспорта.",
  ],
  exportError: ["Could not export files.", "Չհաջողվեց արտահանել ֆայլերը։", "Не удалось экспортировать файлы."],
  retryFile: ["Retry file", "Կրկնել ֆայլի ներմուծումը", "Повторить импорт файла"],
  retryRow: ["Retry row", "Կրկնել տողի ներմուծումը", "Повторить импорт строки"],
  retries: ["Retries", "Կրկնափորձեր", "Повторные попытки"],
  lastRetry: ["Last retry", "Վերջին կրկնափորձը", "Последняя попытка"],
  confirm: [
    "Retry this import? Accepted records can start sending survey invitations automatically. Confirm only if recipients have consented.",
    "Կրկնե՞լ ներմուծումը։ Ընդունված գրառումների հասցեատերերին կարող են ինքնաշխատ հրավերներ ուղարկվել։ Հաստատեք միայն նրանց համաձայնության դեպքում։",
    "Повторить импорт? Для принятых записей приглашения могут быть отправлены автоматически. Подтверждайте только при наличии согласия получателей.",
  ],
  stale: [
    "The file or source changed. Review the latest details before retrying.",
    "Ֆայլը կամ աղբյուրը փոխվել է։ Կրկին փորձելուց առաջ ստուգեք վերջին տվյալները։",
    "Файл или источник изменился. Перед повтором проверьте новые данные.",
  ],
  retried: ["Retry completed.", "Կրկնափորձն ավարտված է։", "Повторный импорт завершён."],
  unconfirmed: [
    "Could not confirm the retry. Refresh and check the result before trying again.",
    "Կրկնափորձը չի հաստատվել։ Թարմացրեք և ստուգեք արդյունքը նորից փորձելուց առաջ։",
    "Результат повтора не подтверждён. Обновите и проверьте данные перед новой попыткой.",
  ],
  invalid: ["Invalid import data.", "Ներմուծման տվյալները սխալ են։", "Некорректные данные импорта."],
  provider: ["Delivery provider unavailable.", "Առաքման մատակարարն անհասանելի է։", "Провайдер отправки недоступен."],
  changed: ["File or source changed.", "Ֆայլը կամ աղբյուրը փոխվել է։", "Файл или источник изменился."],
  duplicate: ["Duplicate", "Կրկնություն", "Дубликат"],
  unavailable: ["Source unavailable.", "Աղբյուրն անհասանելի է։", "Источник недоступен."],
};

export function useMonitorText() {
  const { locale, intlLocale, formatNumber } = useI18n();
  const index = { en: 0, hy: 1, ru: 2 }[locale];
  const t = (key: keyof typeof messages) => messages[key][index];
  const source = importMessages(locale);
  const nps = npsMessages(locale);
  const c = campaignMessages(locale);
  function describe(code?: string | null) {
    switch (code) {
      case "created": return t("accepted");
      case "invalid": case "provider": case "duplicate": case "changed": case "unavailable": return t(code);
      case "unknownRoute": case "quarantined":
      case "unmappedService": case "unmappedMethod": case "missingMethod": return nps(code);
      case "ok": case "unauthorized": case "limit": case "stale": case "rejected": return source(code);
      case "csv": case "columns": case "header": case "size": case "name": case "empty": case "email": case "phone":
      case "language": case "customerId": case "channel": case "sent": case "sending": case "pending":
      case "submitted": case "skipped": case "reminded": case "reminding": case "reminderFailed": case "failed":
      case "cancelled": return c(code);
      default: return code || "—";
    }
  }
  return { t, intlLocale, formatNumber, source, nps, c, describe, common: surveyMessages(locale), link: linkMessages(locale) };
}

import type { LocaleCode } from "./types";

const messages = {
  period: ["Period", "Ժամանակահատված", "Период"],
  week: ["Last 7 days", "Վերջին 7 օրը", "За 7 дней"],
  month: ["Last 30 days", "Վերջին 30 օրը", "За 30 дней"],
  quarter: ["Last 90 days", "Վերջին 90 օրը", "За 90 дней"],
  year: ["Last 365 days", "Վերջին 365 օրը", "За 365 дней"],
  custom: ["Custom dates", "Ընտրել օրերը", "Выбрать даты"],
  from: ["From", "Սկիզբ", "С"],
  to: ["To", "Ավարտ", "По"],
  apply: ["Apply", "Կիրառել", "Применить"],
  invalid: [
    "Choose up to 366 days, ending today or earlier.",
    "Ընտրեք մինչև 366 օր՝ ավարտով այսօր կամ ավելի վաղ։",
    "Выберите не более 366 дней с датой окончания не позднее сегодняшней.",
  ],
  all: ["All surveys", "Բոլոր հարցումները", "Все опросы"],
  versions: ["All versions", "Բոլոր տարբերակները", "Все версии"],
  channel: ["Delivery channel", "Առաքման եղանակ", "Канал доставки"],
  channels: ["All channels", "Բոլոր եղանակները", "Все каналы"],
  reset: ["Reset filters", "Զրոյացնել զտիչները", "Сбросить фильтры"],
  dates: ["Links issued", "Հղումների ստեղծման օրեր", "Ссылки созданы"],
  export: ["Export CSV", "Արտահանել CSV", "Экспорт CSV"],
  empty: ["No links in this period", "Այս ընթացքում հղումներ չկան", "За этот период ссылок нет"],
  emptyHelp: [
    "Try a wider date range or clear the filters.",
    "Ընտրեք ավելի երկար ժամանակահատված կամ զրոյացրեք զտիչները։",
    "Расширьте период или сбросьте фильтры.",
  ],
  start: [
    "Issue a survey link from Links & results to start tracking responses.",
    "Պատասխաններին հետևելու համար ստեղծեք հղում «Հղումներ և արդյունքներ» բաժնում։",
    "Создайте ссылку на опрос в разделе «Ссылки и результаты», чтобы отслеживать ответы.",
  ],
  failed: [
    "Could not load survey analytics.",
    "Չհաջողվեց բեռնել հարցումների վերլուծությունը։",
    "Не удалось загрузить аналитику опросов.",
  ],
};
export function analyticsMessages(locale: LocaleCode) {
  const index = { en: 0, hy: 1, ru: 2 }[locale];
  return (key: keyof typeof messages) => messages[key][index];
}

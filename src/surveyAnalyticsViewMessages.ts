import type { LocaleCode } from "./types";

const messages = {
  comparison: ["Compared with", "Համեմատվող ժամանակահատված", "Сравнение с периодом"],
  previous: ["Previous", "Նախորդ", "Ранее"],
  points: ["pp", "տոկոսային կետ", "п. п."],
  responseRate: ["Response rate", "Պատասխանների տոկոս", "Доля ответов"],
  trend: ["Trend by issue date", "Դինամիկան ըստ հղման ստեղծման ամսաթվի", "Динамика по дате создания ссылки"],
  metric: ["Trend metric", "Դինամիկայի ցուցանիշ", "Показатель динамики"],
  trendHint: [
    "Each period includes all responses to links issued during that period, even if answered later.",
    "Յուրաքանչյուր ժամանակահատվածում հաշվի են առնվում այդ ընթացքում ստեղծված հղումներով ստացված բոլոր պատասխանները, նույնիսկ եթե դրանք ստացվել են ավելի ուշ։",
    "Каждый период включает все ответы по созданным в нём ссылкам, даже если ответ поступил позже.",
  ],
  scores: ["Experience scores", "Փորձառության գնահատականներ", "Оценки клиентов"],
  ratings: ["Rating distribution", "Գնահատականների բաշխում", "Распределение оценок"],
  noScore: [
    "No ratings for this metric in the selected period.",
    "Ընտրված ժամանակահատվածում այս ցուցանիշի համար գնահատականներ չկան։",
    "За выбранный период нет оценок по этому показателю.",
  ],
  promoters: ["Promoters", "Խորհուրդ տվողներ", "Сторонники"],
  passives: ["Passives", "Չեզոքներ", "Нейтральные"],
  detractors: ["Detractors", "Քննադատներ", "Критики"],
  performance: ["Survey performance", "Հարցումների արդյունքներ", "Результаты по опросам"],
  channels: ["By delivery channel", "Ըստ առաքման եղանակի", "По каналам доставки"],
  direct: ["Direct link", "Ուղիղ հղում", "Прямая ссылка"],
  languages: ["Response languages", "Պատասխանների լեզուները", "Языки ответов"],
  workflow: ["Follow-up status", "Արձագանքների ընթացք", "Обработка отзывов"],
  late: [
    "Responses with overdue tasks",
    "Ժամկետանց առաջադրանքներով պատասխաններ",
    "Ответы с просроченными задачами",
  ],
  causes: ["Root causes", "Հիմնական պատճառներ", "Первопричины"],
  definitions: ["How scores are calculated", "Ինչպես են հաշվարկվում ցուցանիշները", "Как считаются показатели"],
  noResponses: [
    "No responses yet for these links.",
    "Այս հղումներով դեռ պատասխաններ չկան։",
    "По этим ссылкам пока нет ответов.",
  ],
};

export function analyticsViewMessages(locale: LocaleCode) {
  const index = { en: 0, hy: 1, ru: 2 }[locale];
  return (key: keyof typeof messages) => messages[key][index];
}

import type { LocaleCode } from "./types";

const labels = {
  title: ["Churn risk", "Հեռանալու ռիսկ", "Риск оттока"],
  window: ["Period", "Ժամանակահատված", "Период"],
  days: ["Last # days", "Վերջին # օրը", "Последние # дней"],
  all: ["All scored customers", "Բոլոր գնահատված հաճախորդները", "Все клиенты с оценкой"],
  high: ["High risk", "Բարձր ռիսկ", "Высокий риск"],
  medium: ["Medium risk", "Միջին ռիսկ", "Средний риск"],
  low: ["Low risk", "Ցածր ռիսկ", "Низкий риск"],
  score: ["Risk score", "Ռիսկի միավոր", "Балл риска"],
  summary: ["Main signals", "Հիմնական ազդակներ", "Основные признаки"],
  calls: ["Calls", "Զանգեր", "Звонки"],
  latest: ["Last call", "Վերջին զանգը", "Последний звонок"],
  scanned: ["Calls reviewed", "Դիտարկված զանգեր", "Проверено звонков"],
  unlinked: ["No customer link", "Առանց հաճախորդի նույնացուցիչի", "Без привязки к клиенту"],
  unscored: ["Insufficient data", "Անբավարար տվյալներ", "Недостаточно данных"],
  asOf: ["Updated", "Թարմացվել է", "Обновлено"],
  limited: [
    "Only the latest 5,000 completed calls are included. Choose a shorter period for better coverage.",
    "Ներառված են միայն վերջին 5 000 ավարտված զանգերը։ Ավելի ամբողջական պատկերի համար ընտրեք ավելի կարճ ժամանակահատված։",
    "Включены только последние 5 000 завершённых звонков. Выберите более короткий период для лучшего охвата.",
  ],
  guide: ["How scores work", "Ինչպե՞ս է հաշվարկվում միավորը", "Как рассчитывается балл"],
  index: [
    "The score ranks customers for review on a 0–100 scale. It does not estimate a percentage chance of leaving.",
    "0–100 միավորն օգնում է որոշել, թե որ հաճախորդների դեպքերն ուսումնասիրել առաջինը։ Այն չի արտահայտում հեռանալու հավանականությունը տոկոսներով։",
    "Балл от 0 до 100 помогает выбрать клиентов для проверки. Он не показывает вероятность ухода в процентах.",
  ],
  grouping: [
    "Calls are grouped by customer ID or normalized phone number within this company. Calls without a reliable identifier or usable analysis are excluded.",
    "Զանգերը խմբավորվում են այս ընկերության հաճախորդի նույնացուցիչով կամ միատեսակ ձևաչափի բերված հեռախոսահամարով։ Առանց հուսալի նույնացուցիչի կամ վերլուծության տվյալների զանգերը չեն հաշվարկվում։",
    "Звонки компании сгруппированы по идентификатору клиента или номеру телефона в едином формате. Звонки без надёжной привязки или данных анализа исключены.",
  ],
  explanation: [
    "Signals from up to five recent scored calls add up to a maximum of 100. Checking intent requires redacted customer speech. Review the linked calls before acting.",
    "Վերջին հինգ գնահատված զանգերի ազդակները տալիս են առավելագույնը 100 միավոր։ Մտադրությունը գնահատելու համար անհրաժեշտ է հաճախորդի ապանձնավորված խոսքը։ Նախ ուսումնասիրեք համապատասխան զանգերը։",
    "Признаки из последних пяти оценённых звонков дают до 100 баллов. Для оценки намерения уйти нужна обезличенная речь клиента. Перед принятием решения изучите звонки.",
  ],
  reasons: ["Score breakdown", "Միավորի բաղադրիչները", "Состав оценки"],
  recent: ["Recent calls", "Վերջին զանգերը", "Последние звонки"],
  speech: ["Calls with redacted customer speech", "Հաճախորդի ապանձնավորված խոսքով զանգեր", "Звонки с обезличенной речью клиента"],
  noSpeech: ["No redacted customer speech", "Հաճախորդի ապանձնավորված խոսքը բացակայում է", "Нет обезличенной речи клиента"],
  satisfaction: ["Satisfaction", "Գոհունակություն", "Удовлетворённость"],
  noSignals: ["No risk signals found", "Ռիսկի ազդակներ չեն հայտնաբերվել", "Признаков риска нет"],
  empty: ["No customers to score", "Գնահատման համար հաճախորդներ չկան", "Нет клиентов для оценки"],
  emptyHint: [
    "Try a longer period or check that completed calls have a customer ID or phone number and analysis results.",
    "Ընտրեք ավելի երկար ժամանակահատված կամ ստուգեք հաճախորդի նույնացուցիչի կամ հեռախոսահամարի և վերլուծության արդյունքների առկայությունն ավարտված զանգերում։",
    "Выберите более длинный период или проверьте, есть ли у завершённых звонков идентификатор или телефон клиента и результаты анализа.",
  ],
  noneHere: ["No customers in this risk band", "Այս ռիսկային խմբում հաճախորդներ չկան", "Нет клиентов с таким уровнем риска"],
  failed: ["Could not load churn scores.", "Չհաջողվեց բեռնել հեռանալու ռիսկի միավորները։", "Не удалось загрузить оценки риска оттока."],
  retry: ["Try again", "Կրկին փորձել", "Повторить"],
  signal: ["Other signal", "Այլ ազդակ", "Другой признак"],
  exit: ["Intent to leave", "Հեռանալու մտադրություն", "Намерение уйти"],
  considering: ["Considering a switch", "Դիտարկում է այլ ծառայություն անցնելը", "Рассматривает переход"],
  competitor: ["Interest in a competitor", "Հետաքրքրված է մրցակցի առաջարկով", "Интерес к конкуренту"],
  unresolved: ["Unresolved issue", "Չլուծված խնդիր", "Нерешённая проблема"],
  repeatIssue: ["Repeated calls on the same issue", "Նույն խնդրով կրկնվող զանգեր", "Повторные звонки по одной проблеме"],
  negative: ["Negative sentiment", "Բացասական տրամադրվածություն", "Негативный настрой"],
  negativeTrend: ["Repeated or worsening negative sentiment", "Կրկնվող կամ սրվող բացասական տրամադրվածություն", "Повторяющийся или усиливающийся негативный настрой"],
  lowSatisfaction: ["Low satisfaction", "Ցածր գոհունակություն", "Низкая удовлетворённость"],
  satisfactionDrop: ["Declining satisfaction", "Գոհունակության անկում", "Снижение удовлетворённости"],
} satisfies Record<string, [string, string, string]>;

export function churnMessages(locale: LocaleCode) {
  const index = locale === "hy" ? 1 : locale === "ru" ? 2 : 0;
  return (key: keyof typeof labels) => labels[key][index];
}


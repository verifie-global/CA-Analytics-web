import type { LocaleCode } from "./types";

const messages = {
  links: ["Links", "Հղումներ", "Ссылки"],
  languages: ["Languages", "Լեզուներ", "Языки"],
  results: ["Results", "Արդյունքներ", "Результаты"],
  version: ["Version", "Տարբերակ", "Версия"],
  create: ["Create link", "Ստեղծել հղում", "Создать ссылку"],
  lifetime: ["Valid for (days)", "Գործողության ժամկետը (օր)", "Срок действия (дни)"],
  linkHelp: [
    "Create a separate link for each person. Each link accepts one response and keeps this version of the survey.",
    "Ստեղծեք առանձին հղում յուրաքանչյուր անձի համար։ Հղումն ընդունում է մեկ պատասխան և պահպանում է հարցման այս տարբերակը։",
    "Создайте отдельную ссылку для каждого участника. По ссылке можно ответить один раз на эту версию опроса.",
  ],
  mismatch: [
    "The public survey page uses a different API. Connect to the same API to create working links.",
    "Հարցման հանրային էջն այլ API է օգտագործում։ Գործող հղումներ ստեղծելու համար միացեք նույն API-ին։",
    "Страница опроса использует другой API. Чтобы создавать рабочие ссылки, подключитесь к тому же API.",
  ],
  oneTime: [
    "Copy this private link now. You won’t be able to retrieve it later.",
    "Պատճենեք անձնական հղումը հիմա։ Հետագայում այն վերականգնել հնարավոր չի լինի։",
    "Скопируйте личную ссылку сейчас. Получить её повторно не удастся.",
  ],
  copy: ["Copy link", "Պատճենել հղումը", "Копировать ссылку"],
  copied: ["Copied", "Պատճենված է", "Скопировано"],
  manual: ["Select and copy the link manually.", "Ընտրեք և պատճենեք հղումը ձեռքով։", "Выделите и скопируйте ссылку вручную."],
  hide: ["Hide link", "Թաքցնել հղումը", "Скрыть ссылку"],
  history: ["Latest 10 links", "Վերջին 10 հղումները", "Последние 10 ссылок"],
  viewAllLinks: ["Manage survey links", "Կառավարել հարցման հղումները", "Управлять ссылками опроса"],
  none: ["No links yet", "Հղումներ դեռ չկան", "Ссылок пока нет"],
  active: ["Active", "Ակտիվ", "Активна"],
  opened: ["Opened", "Բացված", "Открыта"],
  expired: ["Expired", "Ժամկետանց", "Истекла"],
  revoked: ["Revoked", "Չեղարկված", "Отозвана"],
  submitted: ["Submitted", "Լրացված", "Заполнена"],
  expires: ["Expires", "Վերջնաժամկետ", "Действует до"],
  revoke: ["Revoke", "Չեղարկել հղումը", "Отозвать"],
  confirmRevoke: [
    "Revoke this link permanently? The participant will no longer be able to submit a response.",
    "Ընդմիշտ չեղարկե՞լ այս հղումը։ Մասնակիցն այլևս չի կարողանա պատասխան ուղարկել։",
    "Отозвать ссылку навсегда? Участник больше не сможет отправить ответ.",
  ],
  stale: [
    "The original survey changed. Review every translation and save before creating links.",
    "Սկզբնական հարցումը փոխվել է։ Նախքան հղում ստեղծելը ստուգեք և պահպանեք բոլոր թարգմանությունները։",
    "Исходный опрос изменился. Проверьте и сохраните все переводы перед созданием ссылок.",
  ],
  review: ["Review languages", "Ստուգել լեզուները", "Проверить языки"],
  add: ["Add translation", "Ավելացնել թարգմանություն", "Добавить перевод"],
  remove: ["Remove translation", "Հեռացնել թարգմանությունը", "Убрать перевод"],
  confirmRemove: [
    "Remove this translation from the draft? Existing links will keep the original translation.",
    "Ջնջե՞լ այս թարգմանությունը սևագրից։ Գործող հղումները կպահպանեն նախնական թարգմանությունը։",
    "Удалить этот перевод из черновика? У существующих ссылок останется прежний перевод.",
  ],
  complete: [
    "Translate the name and every question. Each option needs a unique label.",
    "Թարգմանեք անվանումը և բոլոր հարցերը։ Պատասխանի յուրաքանչյուր տարբերակ պետք է ունենա եզակի անվանում։",
    "Переведите название и все вопросы. Укажите разные названия для вариантов ответа.",
  ],
  available: ["Available", "Հասանելի է", "Доступен"],
  saved: ["Translations saved", "Թարգմանությունները պահպանվել են", "Переводы сохранены"],
  issued: ["Links issued", "Ստեղծված հղումներ", "Ссылок создано"],
  responses: ["Responses", "Պատասխաններ", "Ответы"],
  count: ["Answers", "Պատասխանների քանակ", "Ответов"],
  score: ["Score", "Գնահատական", "Оценка"],
  metricHelp: [
    "NPS is the share of ratings 9–10 minus the share of 0–6. CSAT counts 4–5 as satisfied. CES and friendliness show average ratings. Skipped questions are excluded.",
    "NPS-ը 9–10 և 0–6 գնահատականների տոկոսների տարբերությունն է։ CSAT-ի համար 4–5-ը բավարարված է։ CES-ը և բարեհամբույր վերաբերմունքը միջին գնահատականներ են։ Բաց թողնված հարցերը չեն հաշվարկվում։",
    "NPS — разница между долями оценок 9–10 и 0–6. CSAT — доля оценок 4–5. CES и доброжелательность — средние оценки. Пропуски не учитываются.",
  ],
  show: ["View individual responses", "Տեսնել առանձին պատասխանները", "Показать отдельные ответы"],
  conceal: ["Hide responses", "Թաքցնել պատասխանները", "Скрыть ответы"],
  skipped: ["All questions skipped", "Բոլոր հարցերը բաց են թողնվել", "Все вопросы пропущены"],
};

export function collectionMessages(locale: LocaleCode) {
  const index = { en: 0, hy: 1, ru: 2 }[locale];
  return (key: keyof typeof messages) => messages[key][index];
}

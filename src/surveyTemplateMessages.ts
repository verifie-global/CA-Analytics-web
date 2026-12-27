import type { LocaleCode } from "./types";

const messages = {
  title: ["Message templates", "Հաղորդագրությունների ձևանմուշներ", "Шаблоны сообщений"],
  scope: [
    "Changes apply to new campaigns, including automatic imports. Existing campaigns keep their messages.",
    "Փոփոխությունները վերաբերում են նոր արշավներին՝ ներառյալ ավտոմատ ներմուծումները։ Գործող արշավների տեքստերը չեն փոխվում։",
    "Изменения действуют для новых кампаний, включая автоматический импорт. В существующих кампаниях тексты сохранятся.",
  ],
  language: ["Recipient language", "Ստացողի լեզուն", "Язык получателя"],
  inactive: [
    "Add this language to the survey before using it for delivery.",
    "Առաքման համար նախ ավելացրեք այս լեզուն հարցմանը։",
    "Чтобы отправлять сообщения на этом языке, сначала добавьте его в опрос.",
  ],
  invitation: ["Invitation", "Հրավեր", "Приглашение"],
  reminder: ["Reminder", "Հիշեցում", "Напоминание"],
  sms: ["SMS text", "SMS-ի տեքստ", "Текст SMS"],
  smsReminder: ["Reminder text", "Հիշեցման տեքստ", "Текст напоминания"],
  subject: ["Subject", "Թեմա", "Тема"],
  reminderSubject: ["Reminder subject", "Հիշեցման թեմա", "Тема напоминания"],
  heading: ["Heading", "Վերնագիր", "Заголовок"],
  body: ["Email body", "Նամակի տեքստ", "Текст письма"],
  reminderBody: ["Reminder body", "Հիշեցման նամակի տեքստ", "Текст письма-напоминания"],
  button: ["Button label", "Կոճակի տեքստ", "Текст кнопки"],
  accent: ["Brand color", "Բրենդի գույն", "Цвет бренда"],
  footer: ["Footer", "Ստորագիր", "Подвал письма"],
  shared: [
    "Heading, footer and color are shared by both emails in this language.",
    "Վերնագիրը, ստորագիրն ու գույնը ընդհանուր են այս լեզվով երկու նամակների համար։",
    "Заголовок, подвал и цвет общие для обоих писем на этом языке.",
  ],
  insert: ["Insert into", "Տեղադրել դաշտում", "Вставить в поле"],
  reset: ["Reset", "Վերականգնել", "Сбросить"],
  fallback: [
    "Empty fields use the default text shown.",
    "Դատարկ դաշտերում օգտագործվում է ցուցադրված հիմնական տեքստը։",
    "Пустые поля используют указанный текст по умолчанию.",
  ],
  linkHint: [
    "Use {{link}} once to position the personal link, or leave it out to add the link at the end.",
    "Անձնական հղման տեղը նշեք մեկ {{link}}-ով կամ բաց թողեք, և հղումը կավելացվի վերջում։",
    "Вставьте {{link}} один раз в нужном месте или пропустите, и ссылка добавится в конце.",
  ],
  provider: [
    "Prelude uses its approved templates. Custom SMS APIs must map {{message}} to send this text.",
    "Prelude-ն օգտագործում է իր հաստատված ձևանմուշները։ Այս տեքստն ուղարկելու համար անհատական SMS API-ում կապեք {{message}} դաշտը։",
    "Prelude использует свои утверждённые шаблоны. Для отправки этого текста через собственный SMS API подключите {{message}}.",
  ],
  noLink: [
    "Reminders have no link. Direct recipients to the original invitation.",
    "Հիշեցումները հղում չեն պարունակում։ Խնդրեք բացել սկզբնական հրավերը։",
    "В напоминаниях нет ссылки. Предложите открыть первое приглашение.",
  ],
  preview: ["Preview", "Նախադիտում", "Предпросмотр"],
  sample: ["Sample data", "Օրինակային տվյալներ", "Пример данных"],
  company: ["Example Bank", "Օրինակ բանկ", "Пример банка"],
  survey: ["Branch visit", "Այց մասնաճյուղ", "Визит в отделение"],
  name: ["Ani", "Անի", "Ани"],
  validity: ["Personal link valid until", "Անձնական հղումը վավեր է մինչև", "Личная ссылка действует до"],
  saved: ["Templates saved.", "Ձևանմուշները պահպանվել են։", "Шаблоны сохранены."],
  conflict: [
    "These templates changed. Copy any edits you want to keep, then refresh.",
    "Ձևանմուշները փոխվել են։ Պատճենեք անհրաժեշտ փոփոխությունները, ապա թարմացրեք։",
    "Шаблоны изменились. Скопируйте нужные правки, затем обновите данные.",
  ],
  invalid: [
    "Use only the variables shown for each field and check the length.",
    "Օգտագործեք միայն տվյալ դաշտի համար նշված փոփոխականները և ստուգեք երկարությունը։",
    "Используйте только переменные, указанные для каждого поля, и проверьте длину текста.",
  ],
};

export function templateMessages(locale: LocaleCode) {
  const index = { en: 0, hy: 1, ru: 2 }[locale];
  return (key: keyof typeof messages) => messages[key][index];
}

import type { LocaleCode } from "./types";

const messages = {
  translate: ["Translate with AI", "Թարգմանել ԱԲ-ով", "Перевести с ИИ"],
  from: ["Original", "Բնօրինակ", "Оригинал"],
  target: ["Translate into", "Թարգմանել հետևյալ լեզուներով", "Языки перевода"],
  tone: ["Tone", "Ոճ", "Стиль"],
  professional: ["Professional", "Գործնական", "Деловой"],
  banking: ["Banking", "Բանկային", "Банковский"],
  friendly: ["Friendly", "Ընկերական", "Дружелюбный"],
  content: ["Content", "Բովանդակություն", "Содержание"],
  changes: ["Missing and changed text", "Բացակայող և փոփոխված տեքստեր", "Пропущенные и изменённые тексты"],
  all: ["All text", "Բոլոր տեքստերը", "Все тексты"],
  generate: ["Generate preview", "Ստեղծել նախադիտում", "Создать перевод"],
  generating: ["Translating", "Թարգմանվում է", "Переводим"],
  review: ["Review translations", "Ստուգել թարգմանությունները", "Проверить переводы"],
  keep: ["Current translation", "Ընթացիկ թարգմանություն", "Текущий перевод"],
  apply: ["Apply to draft", "Կիրառել սևագրում", "Применить к черновику"],
  use: ["Use translation", "Օգտագործել թարգմանությունը", "Использовать перевод"],
  intro: [
    "Only the selected text goes to your company’s AI provider. Review and edit the results before saving.",
    "Ձեր ընկերության ԱԲ մատակարարին ուղարկվում են միայն ընտրված տեքստերը։ Պահպանելուց առաջ ստուգեք և խմբագրեք արդյունքը։",
    "Провайдеру ИИ вашей компании отправляется только выбранный текст. Проверьте и отредактируйте результат перед сохранением.",
  ],
  hint: [
    "Uncheck any text you want to keep as it is. Applying updates the draft only. Use Save changes after review.",
    "Հանեք նշումն այն տեքստերի մոտ, որոնք չեք ուզում փոխել։ Փոփոխությունները կիրառվում են միայն սևագրում։ Ստուգելուց հետո պահպանեք դրանք։",
    "Снимите отметку, чтобы оставить текущий текст. Перевод попадёт в черновик. После проверки сохраните изменения.",
  ],
  none: ["No text needs translation.", "Թարգմանության կարիք ունեցող տեքստ չկա։", "Все тексты уже переведены."],
  failed: [
    "Couldn’t generate a complete translation. Check the AI settings or try again. Your draft is unchanged.",
    "Չհաջողվեց ստանալ ամբողջական թարգմանություն։ Ստուգեք ԱԲ կարգավորումները կամ կրկին փորձեք։ Սևագիրը չի փոխվել։",
    "Не удалось получить полный перевод. Проверьте настройки ИИ или повторите попытку. Черновик не изменён.",
  ],
  stale: ["The original changed. Refresh before translating.", "Բնօրինակը փոխվել է։ Նախ թարմացրեք էջը։", "Оригинал изменился. Обновите страницу перед переводом."],
  invalid: [
    "Check the length, placeholders, links and formatting in the selected fields.",
    "Ստուգեք ընտրված դաշտերի երկարությունը, փոփոխականները, հղումները և ձևաչափումը։",
    "Проверьте длину, переменные, ссылки и форматирование отмеченных полей.",
  ],
  sourceFirst: [
    "Save changes to the original message before translating.",
    "Նախ պահպանեք բնօրինակ հաղորդագրության փոփոխությունները։",
    "Сначала сохраните изменения исходного сообщения.",
  ],
  welcome: ["Welcome", "Ողջույն", "Приветствие"],
  done: ["Thank-you page", "Շնորհակալության էջ", "Страница благодарности"],
  block: ["Text block", "Տեքստային բլոկ", "Текстовый блок"],
  question: ["Question", "Հարց", "Вопрос"],
  channel: ["Messages", "Հաղորդագրություններ", "Сообщения"],
  both: ["SMS and email", "SMS և էլ․ փոստ", "SMS и эл. почта"],
  email: ["Email", "Էլ․ փոստ", "Эл. почта"],
  version: [
    "Saving creates a new survey version. If you use service codes, confirm the new version in Campaigns after saving.",
    "Պահպանելիս ստեղծվում է հարցման նոր տարբերակ։ Եթե օգտագործում եք ծառայությունների կոդեր, պահպանելուց հետո հաստատեք նոր տարբերակը «Արշավներ» բաժնում։",
    "При сохранении создаётся новая версия опроса. Если вы используете коды услуг, подтвердите новую версию в разделе «Кампании».",
  ],
} as const;

export const translationMessages = (locale: LocaleCode) => (key: keyof typeof messages) =>
  messages[key][locale === "hy" ? 1 : locale === "ru" ? 2 : 0];

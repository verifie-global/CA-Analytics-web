import type { LocaleCode } from "./types";

const messages = {
  design: ["Design", "Կազմել", "Конструктор"],
  questions: ["Questions", "Հարցեր", "Вопросы"],
  title: ["Surveys", "Հարցումներ", "Опросы"],
  new: ["New survey", "Նոր հարցում", "Новый опрос"],
  drafts: ["Drafts", "Սևագրեր", "Черновики"],
  archived: ["Archived", "Արխիվ", "Архив"],
  refresh: ["Refresh", "Թարմացնել", "Обновить"],
  search: ["Search surveys", "Որոնել հարցումներ", "Поиск опросов"],
  clear: ["Clear search", "Մաքրել որոնումը", "Сбросить поиск"],
  none: ["No drafts yet", "Սևագրեր դեռ չկան", "Черновиков пока нет"],
  noneHelp: [
    "Give your survey a name, choose its language and save it as a draft.",
    "Անվանեք հարցումը, ընտրեք լեզուն և պահպանեք որպես սևագիր։",
    "Укажите название опроса, выберите язык и сохраните черновик.",
  ],
  readOnlyHelp: [
    "Drafts created by your team will appear here.",
    "Այստեղ կերևան ձեր թիմի ստեղծած սևագրերը։",
    "Здесь появятся черновики вашей команды.",
  ],
  emptyArchive: ["No archived surveys", "Արխիվացված հարցումներ չկան", "В архиве нет опросов"],
  archiveHelp: [
    "Archived surveys are kept here and can be restored to drafts.",
    "Արխիվացված հարցումները պահվում են այստեղ։ Դրանք կարելի է վերադարձնել սևագրեր։",
    "Здесь хранятся архивные опросы. Их можно вернуть в черновики.",
  ],
  noMatches: ["No matching surveys", "Համապատասխան հարցումներ չկան", "Совпадений нет"],
  loading: ["Loading surveys…", "Հարցումները բեռնվում են…", "Загружаем опросы…"],
  error: ["Could not load surveys.", "Չհաջողվեց բեռնել հարցումները։", "Не удалось загрузить опросы."],
  retry: ["Try again", "Կրկին փորձել", "Повторить"],
  denied: [
    "You no longer have access to this action. Refresh to check your permissions.",
    "Այս գործողության թույլտվությունն այլևս չունեք։ Թարմացրեք էջը՝ ստուգելու համար։",
    "У вас больше нет доступа к этому действию. Обновите страницу, чтобы проверить права.",
  ],
  survey: ["Survey", "Հարցում", "Опрос"],
  actions: ["Actions", "Գործողություններ", "Действия"],
  updated: ["Last updated", "Վերջին փոփոխությունը", "Последнее изменение"],
  created: ["Created", "Ստեղծվել է", "Дата создания"],
  name: ["Survey name", "Հարցման անվանումը", "Название опроса"],
  description: ["Description", "Նկարագրություն", "Описание"],
  optional: ["Optional", "Ոչ պարտադիր", "Необязательно"],
  language: ["Default language", "Հիմնական լեզուն", "Основной язык"],
  en: ["English", "Անգլերեն", "Английский"],
  hy: ["Armenian", "Հայերեն", "Армянский"],
  ru: ["Russian", "Ռուսերեն", "Русский"],
  details: ["Survey details", "Հարցման տվյալները", "Сведения об опросе"],
  edit: ["Edit", "Խմբագրել", "Изменить"],
  editDraft: ["Edit draft", "Խմբագրել սևագիրը", "Изменить черновик"],
  archive: ["Archive", "Արխիվացնել", "В архив"],
  restore: ["Restore", "Վերականգնել", "Восстановить"],
  archiveTitle: ["Archive this survey?", "Արխիվացնե՞լ հարցումը։", "Переместить опрос в архив?"],
  archiveHint: [
    "You can restore it from Archived at any time.",
    "Ցանկացած պահի կարող եք վերականգնել այն արխիվից։",
    "Опрос можно будет в любой момент вернуть из архива.",
  ],
  restoreTitle: ["Restore this survey?", "Վերականգնե՞լ հարցումը։", "Восстановить опрос?"],
  restoreHint: [
    "The survey will return to Drafts for editing.",
    "Հարցումը կվերադառնա սևագրերի ցանկ, որտեղ կարող եք այն խմբագրել։",
    "Опрос вернётся в черновики, и его снова можно будет редактировать.",
  ],
  save: ["Save draft", "Պահպանել սևագիրը", "Сохранить черновик"],
  saveChanges: ["Save changes", "Պահպանել փոփոխությունները", "Сохранить изменения"],
  saving: ["Saving…", "Պահպանվում է…", "Сохраняем…"],
  saved: ["Draft saved.", "Սևագիրը պահպանվել է։", "Черновик сохранён."],
  moved: ["Survey archived.", "Հարցումն արխիվացվել է։", "Опрос перемещён в архив."],
  restored: ["Survey restored to drafts.", "Հարցումը վերադարձվել է սևագրեր։", "Опрос возвращён в черновики."],
  cancel: ["Cancel", "Չեղարկել", "Отмена"],
  close: ["Close", "Փակել", "Закрыть"],
  conflict: [
    "This survey changed while you were working. Copy any edits you want to keep, then reload the list.",
    "Այս ընթացքում հարցումը փոխվել է։ Պատճենեք անհրաժեշտ փոփոխությունները և թարմացրեք ցանկը։",
    "Опрос изменился. Скопируйте нужные правки и обновите список.",
  ],
  reload: ["Reload list", "Թարմացնել ցանկը", "Обновить список"],
  saveError: [
    "Could not confirm the change. Check the survey list before trying again.",
    "Չհաջողվեց հաստատել փոփոխությունը։ Կրկին փորձելուց առաջ ստուգեք հարցումների ցանկը։",
    "Не удалось подтвердить изменение. Перед повторной попыткой проверьте список опросов.",
  ],
  next: ["Next", "Հաջորդը", "Далее"],
  previous: ["Previous", "Նախորդը", "Назад"],
};

export type SurveyText = keyof typeof messages;
export function surveyMessages(locale: LocaleCode) {
  const index = { en: 0, hy: 1, ru: 2 }[locale];
  return (key: SurveyText) => messages[key][index];
}

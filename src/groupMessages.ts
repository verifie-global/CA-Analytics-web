import type { LocaleCode } from "./types";

const messages = {
  title: ["Access groups", "Մուտքի խմբեր", "Группы доступа"],
  intro: ["Members receive the highest access granted by any of their groups. Agent assignments still limit which calls they can see.", "Օգտատիրոջ համար գործում է իր խմբերում տրված ամենաբարձր իրավունքը։ Տեսանելի զանգերը սահմանափակվում են կցված օպերատորներով։", "Пользователь получает наивысший уровень доступа из всех своих групп. Список доступных звонков по-прежнему зависит от назначенных операторов."],
  add: ["Create group", "Ստեղծել խումբ", "Создать группу"],
  load: ["Loading access groups…", "Բեռնվում են խմբերը…", "Загрузка групп…"],
  empty: ["No access groups yet.", "Դեռ խմբեր չկան։", "Групп пока нет."],
  saved: ["Group saved.", "Խումբը պահպանված է։", "Группа сохранена."],
  removed: ["Group deleted.", "Խումբը ջնջված է։", "Группа удалена."],
  save: ["Save group", "Պահպանել խումբը", "Сохранить группу"],
  remove: ["Delete group", "Ջնջել խումբը", "Удалить группу"],
  confirm: ["Members will lose permissions granted only by this group. Delete it?", "Անդամները կկորցնեն միայն այս խմբով ստացած իրավունքները։ Ջնջե՞լ խումբը։", "Участники потеряют права, выданные только этой группой. Удалить группу?"],
  cancel: ["Cancel", "Չեղարկել", "Отмена"],
  error: ["Unable to load or save access. Check the group and try again.", "Չհաջողվեց բեռնել կամ պահպանել։ Ստուգեք խումբը և կրկին փորձեք։", "Не удалось загрузить или сохранить права. Проверьте группу и повторите попытку."],
  conflict: ["The group has changed or the name is already taken. Reload groups or choose another name.", "Խումբը փոփոխվել է կամ անունն արդեն օգտագործվում է։ Թարմացրեք խմբերը կամ ընտրեք այլ անուն։", "Группа изменилась или имя уже занято. Обновите список или выберите другое имя."],
  reload: ["Reload groups", "Թարմացնել խմբերը", "Обновить группы"],
  edit: ["Edit group", "Խմբագրել խումբը", "Изменить группу"],
  name: ["Group name", "Խմբի անունը", "Название группы"],
  members: ["Members", "Անդամներ", "Участники"],
  inactive: ["Inactive", "Ոչ ակտիվ", "Неактивен"],
  search: ["Search by name or email", "Փնտրել անունով կամ էլ․ հասցեով", "Поиск по имени или почте"],
  admins: ["Administrators already have full access in this company.", "Ադմինիստրատորներն արդեն ունեն լիարժեք մուտք այս ընկերությունում։", "У администраторов уже есть полный доступ в этой компании."],
  noUsers: ["No matching users.", "Օգտատերեր չեն գտնվել։", "Пользователи не найдены."],
  component: ["Component", "Բաժին", "Раздел"],
  permissions: ["Permissions", "Իրավունքներ", "Права доступа"],
  none: ["None", "Չկա", "Нет"],
  read: ["Read", "Կարդալ", "Чтение"],
  write: ["Read & write", "Կարդալ և գրել", "Чтение и запись"],
  hint: ["Calls access opens the call grid. Agent Studio access opens its tools. Grant the related components below as needed.", "Զանգերի մուտքը բացում է զանգերի ցանկը։ Agent Studio-ի մուտքը բացում է իր գործիքները։ Ընտրեք նաև անհրաժեշտ ենթաբաժինները։", "Доступ к звонкам открывает список звонков, а доступ к Agent Studio открывает его инструменты. Назначьте права и на нужные разделы ниже."],
} as const;

const labels: Record<string, string[]> = {
  calls: ["Calls", "Զանգեր", "Звонки"],
  audio: ["Call audio", "Զանգերի ձայնագրություններ", "Аудиозаписи звонков"],
  exports: ["Exports", "Արտահանում", "Экспорт"],
  reports: ["Reports", "Հաշվետվություններ", "Отчёты"],
  ask: ["Ask about calls", "Հարցեր զանգերի մասին", "Вопросы о звонках"],
  qaReviews: ["QA reviews", "Որակի գնահատում", "Оценка качества"],
  qaProfile: ["QA profile", "Որակի պրոֆիլ", "Профиль оценки"],
  knowledgeBase: ["Knowledge base", "Գիտելիքների բազա", "База знаний"],
  knowledgeChecks: ["Knowledge checks", "Գիտելիքների ստուգումներ", "Проверки знаний"],
  processingSettings: ["Processing settings", "Մշակման կարգավորումներ", "Настройки обработки"],
  transcription: ["Transcription", "Վերծանում", "Расшифровка"],
  workflows: ["Workflows", "Աշխատանքային հոսքեր", "Рабочие процессы"],
  voiceConnectors: ["Voice connectors", "Ձայնային ինտեգրումներ", "Голосовые интеграции"],
  textConnectors: ["Text connectors", "Տեքստային ինտեգրումներ", "Текстовые интеграции"],
  demoCalls: ["Demo calls", "Ցուցադրական զանգեր", "Демозвонки"],
  annotations: ["Dataset Studio", "Տվյալների ստուդիա", "Студия данных"],
  users: ["User management", "Օգտատերերի կառավարում", "Управление пользователями"],
  agentStudio: ["Agent Studio", "Agent Studio", "Agent Studio"],
  studioChat: ["Studio chat", "Ստուդիայի զրույց", "Чат агента"],
  studioTools: ["Studio tools", "Ստուդիայի գործիքներ", "Инструменты агента"],
  studioWorkflows: ["Studio workflows", "Ստուդիայի հոսքեր", "Сценарии агента"],
  studioKnowledge: ["Studio knowledge", "Ստուդիայի գիտելիքներ", "Знания агента"],
  studioVoice: ["Studio voice", "Ստուդիայի ձայն", "Голос агента"],
  studioPhone: ["Studio phone", "Ստուդիայի հեռախոսակապ", "Телефония агента"],
  studioGenerator: ["Agent generator", "Գործակալի ստեղծում", "Генератор агентов"],
};

export function groupMessages(locale: LocaleCode) {
  const index = locale === "hy" ? 1 : locale === "ru" ? 2 : 0;
  return {
    text: (key: keyof typeof messages) => messages[key][index],
    label: (component: string) => labels[component]?.[index] || component,
  };
}

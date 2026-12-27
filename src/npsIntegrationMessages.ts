import type { LocaleCode } from "./types";

const messages = {
  title: ["NPS integrations", "NPS ինտեգրումներ", "Интеграции NPS"],
  intro: [
    "These sources serve all surveys in this company. Each enabled source sends invitations automatically for matching transactions.",
    "Այս աղբյուրները գործում են ընկերության բոլոր հարցումների համար։ Միացված աղբյուրն ինքնաշխատ հրավերներ է ուղարկում համապատասխան գործարքների համար։",
    "Эти источники доступны для всех опросов компании. При совпадении с правилом включённый источник автоматически отправляет приглашения.",
  ],
  add: ["New NPS source", "Նոր NPS աղբյուր", "Новый источник NPS"],
  empty: ["No NPS sources yet.", "NPS աղբյուրներ դեռ չկան։", "Источников NPS пока нет."],
  sharedRouting: ["Campaign service codes", "Արշավի ծառայությունների կոդեր", "Коды услуг кампании"],
  sharedHelp: [
    "Assign service codes in Links & results → Campaigns → Service codes. CSV column 6 selects the survey and column 10 selects delivery (1 SMS, 2 push, 3 email). SMS and push use the default or only available provider.",
    "Ծառայությունների կոդերը կցեք «Հղումներ և արդյունքներ → Արշավներ → Ծառայությունների կոդեր» բաժնում։ CSV-ի 6-րդ սյունակով ընտրվում է հարցումը, իսկ 10-րդով՝ առաքման եղանակը (1՝ SMS, 2՝ push, 3՝ էլ․ փոստ)։ SMS-ի և push-ի համար օգտագործվում է լռելյայն կամ միակ հասանելի մատակարարը։",
    "Назначьте коды услуг в разделе «Ссылки и результаты → Кампании → Коды услуг». Столбец 6 файла CSV определяет опрос, столбец 10 — способ доставки (1 — SMS, 2 — push, 3 — эл. почта). Для SMS и push используется провайдер по умолчанию или единственный доступный.",
  ],
  noCodes: [
    "No service codes are assigned yet. Scanning now will skip all rows. Assigning codes later won’t resend skipped rows.",
    "Ծառայությունների կոդեր դեռ կցված չեն։ Այժմ սկանավորելու դեպքում բոլոր տողերը բաց կթողնվեն։ Հետագայում կոդեր կցելիս բաց թողնված տողերը չեն ուղարկվի։",
    "Коды услуг ещё не назначены. При проверке сейчас все строки будут пропущены. После назначения кодов пропущенные строки не отправятся автоматически.",
  ],
  routes: ["Survey routing", "Հարցումների ընտրություն", "Выбор опроса"],
  routeHelp: [
    "Match the exact service code and delivery method to one survey version. Codes are case-sensitive. Unmatched transactions are skipped.",
    "Ծառայության ճշգրիտ կոդը և առաքման եղանակը կապեք հարցման մեկ տարբերակի հետ։ Մեծատառերն ու փոքրատառերը տարբերվում են։ Չհամապատասխանող գործարքները բաց են թողնվում։",
    "Укажите версию опроса для каждой пары кода услуги и способа доставки. Регистр кода важен. Транзакции без совпадения пропускаются.",
  ],
  service: ["Service code", "Ծառայության կոդ", "Код услуги"],
  method: ["Delivery method", "Առաքման եղանակ", "Способ доставки"],
  survey: ["Target survey", "Նպատակային հարցում", "Целевой опрос"],
  select: ["Choose a survey", "Ընտրեք հարցում", "Выберите опрос"],
  route: ["Rule", "Կանոն", "Правило"],
  addRoute: ["Add rule", "Ավելացնել կանոն", "Добавить правило"],
  remove: ["Remove rule", "Հեռացնել կանոնը", "Удалить правило"],
  repeat: [
    "This service and method already have a rule. Keep only one.",
    "Այս ծառայության և եղանակի համար արդեն կա կանոն։ Թողեք միայն մեկը։",
    "Для этой услуги и способа доставки уже есть правило. Оставьте только одно.",
  ],
  stale: [
    "The selected version is unavailable. Review the survey and select its current version.",
    "Ընտրված տարբերակն անհասանելի է։ Ստուգեք հարցումը և ընտրեք ընթացիկ տարբերակը։",
    "Выбранная версия недоступна. Проверьте опрос и выберите текущую версию.",
  ],
  notReady: ["Not ready", "Պատրաստ չէ", "Не готов"],
  quarantine: ["Quarantine in days", "Կարանտին՝ օրերով", "Карантин в днях"],
  quarantineHelp: [
    "After an invitation, skip the same customer for this survey across all NPS sources and channels. Set 0 to turn off quarantine.",
    "Հրավերից հետո նույն հաճախորդին այս հարցման համար նոր հրավեր չի ուղարկվի որևէ NPS աղբյուրից կամ կապուղով։ Անջատելու համար նշեք 0։",
    "После приглашения пропускать этого клиента для того же опроса во всех источниках и каналах NPS. Укажите 0, чтобы отключить карантин.",
  ],
  quarantined: ["In quarantine", "Կարանտինում", "На карантине"],
  unmappedService: ["Unmapped service", "Ծառայությունը կարգավորված չէ", "Для услуги нет правил"],
  unmappedMethod: [
    "No delivery rule for this service",
    "Այս ծառայության համար առաքման կանոն չկա",
    "Для услуги нет правила с этим способом доставки",
  ],
  missingMethod: ["Missing delivery method", "Առաքման եղանակը նշված չէ", "Не указан способ доставки"],
  unknownRoute: ["No matching rule", "Համապատասխան կանոն չկա", "Нет подходящего правила"],
  history: ["Transaction history", "Գործարքների պատմություն", "История транзакций"],
  branch: ["Branch", "Մասնաճյուղ", "Филиал"],
  employee: ["Employee", "Աշխատակից", "Сотрудник"],
  transaction: ["Transaction ID", "Գործարքի ID", "ID транзакции"],
  amount: ["Amount", "Գումար", "Сумма"],
  date: ["Service date", "Սպասարկման ամսաթիվ", "Дата обслуживания"],
  tracking: ["Tracking ID", "Հետևման ID", "ID отслеживания"],
  campaign: ["Campaign ID", "Արշավի ID", "ID кампании"],
  details: ["Details", "Մանրամասներ", "Подробности"],
  api: ["NPS API guide", "NPS API ուղեցույց", "Руководство по NPS API"],
  step1: [
    "Save a partner source, generate credentials and enable the source. Request a token with the key and secret using JSON.",
    "Պահպանեք գործընկերոջ աղբյուրը, ստեղծեք մուտքի տվյալներն ու միացրեք աղբյուրը։ Բանալին և գաղտնիքն ուղարկեք JSON ձևաչափով՝ թոքեն ստանալու համար։",
    "Сохраните источник, создайте учётные данные и включите источник. Для получения токена передайте ключ и секрет в формате JSON.",
  ],
  step2: [
    "Use the full data.accessToken value, including Bearer, in the Authorization header. Send one transaction per request. A successful response does not confirm delivery.",
    "Authorization վերնագրում փոխանցեք data.accessToken արժեքն ամբողջությամբ՝ ներառյալ Bearer բառը։ Ամեն հարցմամբ ուղարկեք մեկ գործարք։ Հաջող պատասխանը չի հաստատում առաքումը։",
    "Передайте всё значение data.accessToken вместе с Bearer в заголовке Authorization. Передавайте по одной транзакции за запрос. Успешный ответ не подтверждает доставку.",
  ],
  methods: [
    "1 sends SMS to customerPhone, 2 sends push to clientCode and 3 sends email to customerEmail.",
    "1՝ SMS customerPhone համարին, 2՝ push ծանուցում clientCode-ով, 3՝ էլ․ նամակ customerEmail հասցեին։",
    "1 — SMS на customerPhone, 2 — push по clientCode, 3 — письмо на customerEmail.",
  ],
  credentials: [
    "Store both values securely now. The secret is shown only once.",
    "Ապահով պահեք երկու արժեքներն էլ։ Գաղտնիքը ցուցադրվում է միայն մեկ անգամ։",
    "Сохраните оба значения в безопасном месте. Секрет показывается только один раз.",
  ],
  secret: ["Secret", "Գաղտնիք", "Секрет"],
  csv: ["NPS transaction CSV", "NPS գործարքների CSV", "CSV транзакций NPS"],
  csvHelp: [
    "Separate fields with semicolons and omit the header. The first ten fields are required. Set distributionMethod (field 10) to 1, 2 or 3. Rows are skipped if the method is missing, blank or zero, or if the service code is unmapped. Sources with their own rules also require a matching method. The default language is Armenian. One file may contain several services and methods.",
    "Դաշտերն առանձնացրեք կետ-ստորակետով և մի ավելացրեք վերնագրի տող։ Առաջին տասը դաշտերը պարտադիր են։ distributionMethod դաշտում (10-րդ դաշտ) նշեք 1, 2 կամ 3։ Տողը բաց է թողնվում, եթե եղանակը բացակայում է, դաշտը դատարկ է կամ 0 է, կամ ծառայության կոդը կցված չէ։ Սեփական կանոններով աղբյուրների դեպքում պետք է համընկնի նաև առաքման եղանակը։ Լռելյայն լեզուն հայերենն է։ Մեկ ֆայլում կարող են լինել տարբեր ծառայություններ և եղանակներ։",
    "Разделяйте поля точкой с запятой и не добавляйте строку заголовков. Первые десять полей обязательны. В поле 10 (distributionMethod) укажите 1, 2 или 3. Строка пропускается, если поле отсутствует, пустое или равно нулю, либо код услуги не назначен. Для источников со своими правилами также требуется совпадение способа доставки. По умолчанию используется армянский язык. В одном файле могут быть разные услуги и способы доставки.",
  ],
} as const;

export const npsMessages = (locale: LocaleCode) => (key: keyof typeof messages) =>
  messages[key][locale === "hy" ? 1 : locale === "ru" ? 2 : 0];

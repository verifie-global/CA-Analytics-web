import type { LocaleCode } from "./types";

const messages = {
  title: ["Service codes", "Ծառայությունների կոդեր", "Коды услуг"],
  shared: ["Shared folder and S3 imports", "Ընդհանուր ներմուծումներ պանակից և S3-ից", "Общий импорт из папок и S3"],
  assigned: ["Assigned to", "Կցված է", "Назначены версии"],
  empty: ["No codes assigned", "Կոդեր կցված չեն", "Коды не назначены"],
  scope: [
    "New shared sources use column 6 of each CSV row to select this survey. Each code can belong to one survey per company. Sources with their own rules keep those rules.",
    "Նոր ընդհանուր աղբյուրներն ընտրում են այս հարցումը CSV տողի 6-րդ սյունակի կոդով։ Ընկերության ներսում յուրաքանչյուր կոդ կարող է կցվել մեկ հարցման։ Սեփական կանոններով աղբյուրները պահպանում են այդ կանոնները։",
    "Новые общие источники выбирают этот опрос по коду в столбце 6 файла CSV. В одной компании каждому коду соответствует один опрос. Источники со своими правилами сохраняют их.",
  ],
  delivery: [
    "Column 10 selects delivery (1 SMS, 2 push, 3 email). SMS and push use the default provider or the only available provider for that channel.",
    "10-րդ սյունակը սահմանում է առաքման եղանակը (1՝ SMS, 2՝ push, 3՝ էլ․ փոստ)։ SMS-ի և push-ի համար օգտագործվում է տվյալ ալիքի լռելյայն կամ միակ հասանելի մատակարարը։",
    "Столбец 10 задаёт способ доставки (1 — SMS, 2 — push, 3 — эл. почта). Для SMS и push используется провайдер по умолчанию или единственный доступный провайдер канала.",
  ],
  hint: [
    "One code per line, up to 100 characters each. Case and leading zeros matter.",
    "Յուրաքանչյուր տողում նշեք մեկ կոդ՝ մինչև 100 նիշ։ Մեծատառերն ու փոքրատառերը տարբերվում են, սկզբի զրոները կարևոր են։",
    "Один код на строку, до 100 символов в каждом. Регистр и начальные нули важны.",
  ],
  clearHint: [
    "Clear the field to remove all codes.",
    "Բոլոր կոդերը հեռացնելու համար դատարկեք դաշտը։",
    "Очистите поле, чтобы удалить все коды.",
  ],
  archived: [
    "This survey is archived. Remove the codes to free them for another survey.",
    "Հարցումն արխիվացված է։ Հեռացրեք կոդերը՝ այլ հարցման համար օգտագործելու նպատակով։",
    "Опрос находится в архиве. Удалите коды, чтобы использовать их для другого опроса.",
  ],
  changed: [
    "The survey changed. Reopen Links & results to review the latest version.",
    "Հարցումը փոխվել է։ Վերջին տարբերակը ստուգելու համար կրկին բացեք «Հղումներ և արդյունքներ» բաժինը։",
    "Опрос изменился. Снова откройте раздел «Ссылки и результаты» и проверьте последнюю версию.",
  ],
  review: [
    "The survey changed. To resume matching these codes, confirm the current version",
    "Հարցումը փոխվել է։ Այս կոդերով հարցումներ կրկին ուղարկելու համար հաստատեք ընթացիկ տարբերակը՝",
    "Опрос изменился. Чтобы возобновить отправку по этим кодам, подтвердите текущую версию",
  ],
  notReady: [
    "Finish the survey design and review translations before assigning codes.",
    "Նախ ավարտեք հարցման կազմումը և ստուգեք թարգմանությունները։",
    "Завершите настройку опроса и проверьте переводы перед назначением кодов.",
  ],
  remove: ["Remove all codes", "Հեռացնել բոլոր կոդերը", "Удалить все коды"],
  confirmVersion: ["Confirm version", "Հաստատել տարբերակը", "Подтвердить версию"],
  confirm: [
    "This takes effect immediately. Active shared imports can automatically send this survey to customers whose rows match these codes.",
    "Փոփոխությունն ուժի մեջ կմտնի անմիջապես։ Ակտիվ ընդհանուր ներմուծումները կարող են այս հարցումն ինքնաշխատ ուղարկել այն հաճախորդներին, որոնց տվյալներում նշված են այս կոդերը։",
    "Изменения вступят в силу сразу. Активные общие источники смогут автоматически отправлять опрос клиентам, если в строке указан один из этих кодов.",
  ],
  confirmRemove: [
    "Remove every service code from this survey? Active shared imports will immediately stop selecting this survey by these codes.",
    "Հեռացնե՞լ այս հարցման բոլոր կոդերը։ Ակտիվ ընդհանուր ներմուծումներն անմիջապես կդադարեն այս կոդերով ընտրել հարցումը։",
    "Удалить все коды услуг из этого опроса? Общие источники сразу перестанут выбирать этот опрос по этим кодам.",
  ],
  saved: ["Service codes saved.", "Ծառայությունների կոդերը պահպանվել են։", "Коды услуг сохранены."],
  stale: [
    "The survey or codes changed. Copy any edits you want to keep, then refresh.",
    "Հարցումը կամ կոդերը փոխվել են։ Պատճենեք անհրաժեշտ փոփոխությունները և թարմացրեք տվյալները։",
    "Опрос или коды изменились. Скопируйте нужные правки и обновите данные.",
  ],
  duplicate: [
    "Another survey already uses one or more of these codes.",
    "Այս կոդերից մեկն արդեն օգտագործվում է այլ հարցման մեջ։",
    "Один или несколько кодов уже используются другим опросом.",
  ],
  repeated: ["Enter each code only once.", "Յուրաքանչյուր կոդ նշեք միայն մեկ անգամ։", "Укажите каждый код только один раз."],
  tooMany: ["Enter up to 100 codes.", "Նշեք առավելագույնը 100 կոդ։", "Укажите не более 100 кодов."],
  invalid: [
    "Use 1–100 characters per code. Remove tabs and other control characters.",
    "Յուրաքանչյուր կոդը պետք է ունենա 1–100 նիշ։ Հեռացրեք ներդիրներն ու այլ կառավարման նիշերը։",
    "В каждом коде должно быть от 1 до 100 символов. Удалите табуляцию и другие управляющие символы.",
  ],
  failed: [
    "Could not confirm the save. Refresh to check the current codes.",
    "Չհաջողվեց հաստատել պահպանումը։ Թարմացրեք տվյալները՝ ընթացիկ կոդերը ստուգելու համար։",
    "Не удалось подтвердить сохранение. Обновите данные и проверьте текущие коды.",
  ],
};

export function serviceCodeMessages(locale: LocaleCode) {
  const index = { en: 0, hy: 1, ru: 2 }[locale];
  return (key: keyof typeof messages) => messages[key][index];
}

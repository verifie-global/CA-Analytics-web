import type { LocaleCode } from "./types";

export const questionTypes = ["nps", "csat", "ces", "friendliness", "yesNo", "single", "multiple", "text"] as const;
export type QuestionType = (typeof questionTypes)[number];
export type Answer = string | string[];
export type BranchRule = { op: "eq" | "lte" | "gte" | "contains"; value: string; target: string };
export type Question = {
  id: string;
  type: QuestionType;
  prompt: string;
  required: boolean;
  options: { id: string; label: string }[];
  rules: BranchRule[];
  next: string;
};
export type IssueCode = "limit" | "question" | "prompt" | "options" | "labels" | "rules" | "target";

export function scale(type: QuestionType): number[] {
  switch (type) {
    case "nps": return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    case "csat":
    case "friendliness": return [1, 2, 3, 4, 5];
    case "ces": return [1, 2, 3, 4, 5, 6, 7];
    default: return [];
  }
}

export function newQuestion(type: QuestionType): Question {
  const options = type === "single" || type === "multiple"
    ? Array.from({ length: 2 }, () => ({ id: crypto.randomUUID(), label: "" })) : [];
  return { type, id: crypto.randomUUID(), prompt: "", required: true, options, rules: [], next: "next" };
}

export function duplicateQuestion(q: Question): Question {
  const ids = new Map(q.options.map(o => [o.id, crypto.randomUUID()]));
  return {
    ...q, id: crypto.randomUUID(),
    options: q.options.map(o => ({ ...o, id: ids.get(o.id)! })),
    rules: q.rules.map(r => ({ ...r, value: ids.get(r.value) ?? r.value })),
  };
}

export function normalizeQuestions(qs: Question[]): Question[] {
  return qs.map(q => ({
    ...q, prompt: q.prompt.trim(),
    options: q.options.map(o => ({ ...o, label: o.label.trim() })),
  }));
}

function validId(id: string) {
  return /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id) &&
    id !== "00000000-0000-0000-0000-000000000000";
}

function validText(text: string, limit: number) {
  return !!text && text.length <= limit && !text.includes("\0");
}

function validCondition(q: Question, { op, value }: BranchRule) {
  switch (q.type) {
    case "text": return false;
    case "yesNo": return op === "eq" && (value === "yes" || value === "no");
    case "single":
    case "multiple":
      return op === (q.type === "single" ? "eq" : "contains") && q.options.some(o => o.id === value);
    default:
      return (op === "eq" || op === "lte" || op === "gte") && scale(q.type).some(n => String(n) === value);
  }
}

export function issues(questions: Question[]): { index: number; code: IssueCode }[] {
  const result: { index: number; code: IssueCode }[] = [];
  if (questions.length > 60) result.push({ index: 60, code: "limit" });
  const positions = new Map(questions.map((q, index) => [q.id, index]));
  questions.forEach((q, index) => {
    const add = (code: IssueCode) => result.push({ index, code });
    if (!validId(q.id) || positions.get(q.id) !== index || !questionTypes.includes(q.type) ||
        typeof q.required !== "boolean") add("question");
    if (!validText(q.prompt.trim(), 500)) add("prompt");

    const choice = q.type === "single" || q.type === "multiple";
    const count = q.options.length;
    if ((choice ? count < 2 || count > 20 : count !== 0) ||
        q.options.some(o => !validId(o.id)) || new Set(q.options.map(o => o.id)).size !== count) add("options");
    const labels = q.options.map(o => o.label.trim());
    if (labels.some(label => !validText(label, 160)) ||
        new Set(labels.map(label => label.toLowerCase())).size !== count) add("labels");

    if (q.rules.length > 20 || q.rules.some(r => !validCondition(q, r)) ||
        new Set(q.rules.map(r => r.op + ":" + r.value)).size !== q.rules.length) add("rules");
    const invalidTarget = (id: string) => id !== "next" && id !== "end" && (positions.get(id) ?? -1) <= index;
    if (invalidTarget(q.next) || q.rules.some(r => invalidTarget(r.target))) add("target");
  });
  return result;
}

function matches({ op, value }: BranchRule, answer: Answer) {
  if (Array.isArray(answer)) return op === "contains" && answer.includes(value);
  // A skipped rating must not be coerced to a customer score of zero.
  if (!answer.trim()) return false;
  switch (op) {
    case "eq": return answer === value;
    case "lte": return Number(answer) <= Number(value);
    case "gte": return Number(answer) >= Number(value);
    default: return false;
  }
}

export function nextIndex(qs: Question[], index: number, answer: Answer): number {
  const q = qs[index];
  if (!q) return qs.length;
  const destination = q.rules.find(rule => matches(rule, answer))?.target ?? q.next;
  if (destination === "next") return index + 1;
  if (destination === "end") return qs.length;
  const target = qs.findIndex(item => item.id === destination);
  return target > index ? target : qs.length;
}

type Translation = [en: string, hy: string, ru: string];

export function templates(locale: LocaleCode): { name: string; description: string; questions: Question[] }[] {
  const i = { en: 0, hy: 1, ru: 2 }[locale];
  const text = (...labels: Translation) => labels[i];
  const ask = (type: QuestionType, prompt: string, labels?: Translation[]): Question => ({
    ...newQuestion(type), prompt, required: type !== "text",
    options: labels?.map(label => ({ id: crypto.randomUUID(), label: label[i] })) ?? [],
  });

  const recommend = ask("nps", text(
    "Based on your visit, how likely are you to recommend our bank to a friend or colleague?",
    "Այս այցից հետո որքա՞ն հավանական է, որ մեր բանկը խորհուրդ կտաք ընկերոջը կամ գործընկերոջը։",
    "Насколько вероятно, что после этого визита вы порекомендуете наш банк другу или коллеге?"));
  const improve = ask("multiple", text(
    "What should we improve at the branch?", "Ի՞նչը բարելավենք մասնաճյուղում։", "Что нам стоит улучшить в отделении?"), [
    ["Waiting time", "Սպասման ժամանակը", "Время ожидания"],
    ["Clarity of explanations", "Բացատրությունների հստակությունը", "Понятность объяснений"],
    ["Speed of service", "Սպասարկման արագությունը", "Скорость обслуживания"],
    ["Other", "Այլ", "Другое"],
  ]);
  const welcome = ask("friendliness", text(
    "How friendly was the staff?", "Որքանո՞վ էր անձնակազմը բարեհամբույր։", "Насколько приветливы были сотрудники?"));
  recommend.rules = [{ op: "gte", value: "7", target: welcome.id }];
  const branchNote = ask("text", text(
    "What else would you like us to know about your visit?",
    "Ուրիշ ի՞նչ կցանկանայիք հայտնել ձեր այցի մասին։",
    "Что ещё вы хотели бы рассказать о визите?"));

  const success = ask("yesNo", text(
    "Did you complete your transfer in the app?", "Հաջողվե՞ց փոխանցումը կատարել հավելվածում։",
    "Удалось ли вам выполнить перевод в приложении?"));
  const ease = ask("ces", text(
    "How easy was it to make the transfer?", "Որքանո՞վ էր հեշտ կատարել փոխանցումը։",
    "Насколько легко было сделать перевод?"));
  const obstacle = ask("single", text(
    "Where did you have difficulty?", "Ո՞ր փուլում դժվարություն առաջացավ։", "На каком этапе возникли трудности?"), [
    ["Finding the transfer menu", "Փոխանցումների բաժինը գտնելիս", "Поиск раздела переводов"],
    ["Entering recipient details", "Ստացողի տվյալները մուտքագրելիս", "Ввод данных получателя"],
    ["Confirming the transfer", "Փոխանցումը հաստատելիս", "Подтверждение перевода"],
    ["Other", "Այլ", "Другое"],
  ]);
  const transferNote = ask("text", text(
    "What would make this easier? Please leave out any account details.",
    "Ի՞նչը կհեշտացներ այս գործընթացը։ Խնդրում ենք չնշել հաշվի տվյալները։",
    "Что помогло бы упростить перевод? Не указывайте данные счёта."));
  success.rules = [{ op: "eq", value: "no", target: obstacle.id }];
  ease.rules = [{ op: "gte", value: "6", target: "end" }];

  const satisfaction = ask("csat", text(
    "How satisfied are you with the support you received on this call?",
    "Որքանո՞վ եք գոհ այս զանգի ընթացքում ստացած աջակցությունից։",
    "Насколько вы довольны помощью, которую получили во время звонка?"));
  const resolved = ask("yesNo", text(
    "Was your issue resolved?", "Ձեր խնդիրը լուծվե՞ց։", "Ваш вопрос решён?"));
  const missing = ask("single", text(
    "What is still missing?", "Ի՞նչ է դեռ անհրաժեշտ։", "Чего ещё не хватает?"), [
    ["An explanation", "Պարզաբանում", "Разъяснение"],
    ["A callback", "Հետադարձ զանգ", "Обратный звонок"],
    ["A technical fix", "Տեխնիկական լուծում", "Устранение технической проблемы"],
    ["Other", "Այլ", "Другое"],
  ]);
  const supportNote = ask("text", text(
    "How could we improve our support?", "Ինչպե՞ս կարող ենք բարելավել մեր աջակցությունը։",
    "Как мы можем улучшить работу службы поддержки?"));
  resolved.rules = [{ op: "eq", value: "yes", target: supportNote.id }];
  missing.rules = [{ op: "eq", value: missing.options[3].id, target: supportNote.id }];
  missing.next = "end";

  return [
    {
      name: text("Branch visit", "Այց մասնաճյուղ", "Визит в отделение"),
      description: text("Measure loyalty and staff friendliness after a visit.",
        "Գնահատեք հաճախորդի հավատարմությունն ու անձնակազմի բարեհամբույր վերաբերմունքը։",
        "Оцените лояльность клиентов и приветливость сотрудников после визита."),
      questions: [recommend, improve, welcome, branchNote],
    },
    {
      name: text("Mobile transfer", "Փոխանցում հավելվածով", "Перевод в приложении"),
      description: text("Find out where customers struggle when transferring money.",
        "Պարզեք, թե որ փուլում են հաճախորդները դժվարանում գումար փոխանցելիս։",
        "Узнайте, на каком этапе перевода у клиентов возникают трудности."),
      questions: [success, ease, obstacle, transferNote],
    },
    {
      name: text("After a support call", "Աջակցության ծառայության հետ զանգից հետո", "После звонка в поддержку"),
      description: text("Check satisfaction and learn what remains unresolved.",
        "Գնահատեք գոհունակությունը և պարզեք, թե որ խնդիրներն են մնացել չլուծված։",
        "Оцените удовлетворённость клиентов и узнайте, что осталось нерешённым."),
      questions: [satisfaction, resolved, missing, supportNote],
    },
  ];
}

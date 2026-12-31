// Keep the simulator's text cues aligned with StudioVoicePacing. They
// determine the silence window only. Only a final transcript can be submitted.
const words = (text: string) => new Set(text.trim().split(/\s+/u));
const open = words(`
  and or but because if then with from for between plus minus including about until at to of without
  и или а но потому если с из до от к между плюс минус про для в на по чтобы что без со
  ու և եւ եվ կամ իսկ բայց եթե որ թե քանի որովհետև որովհետեւ համար մասին էլ առանց մինչեւ մինչև
`);
const numbers = words(`
  zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen
  sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million
  ноль один одна два две три четыре пять шесть семь восемь девять десять одиннадцать двенадцать тринадцать
  четырнадцать пятнадцать шестнадцать семнадцать восемнадцать девятнадцать двадцать тридцать сорок
  пятьдесят шестьдесят семьдесят восемьдесят девяносто сто двести триста четыреста пятьсот шестьсот
  семьсот восемьсот девятьсот тысяча тысячи тысяч миллион миллиона миллионов հարյուր հազար միլիոն միլիարդ տաս ինն
`);
const units = "մեկ երկու երեք չորս հինգ վեց յոթ ութ ինը".split(" ");
for (const ten of "քսան երեսուն քառասուն հիսուն վաթսուն յոթանասուն ութսուն իննսուն".split(" ")) {
  numbers.add(ten);
  for (const unit of units) numbers.add(ten + unit);
}
numbers.add("զրո");
for (const unit of units) {
  numbers.add(unit);
  numbers.add("տասն" + unit);
}
numbers.add("տասը");
const isNumber = (word: string) => numbers.has(word) ||
  (word.includes("-") && word.split("-").every(part => numbers.has(part)));

const openers = words(`
  what when where why who which how is are does do did can could will would
  как когда где куда откуда сколько почему какой какая какие какое кто что можно есть
  ինչ ինչի ինչպես երբ որտեղ որտեղից ուր ինչքան քանի որքան որն ոնց հնարավոր արդյոք
`);
const hesitations = words(`
  the a an my your um uh well want need not is are i can would could does will
  мне хочу нужно ну это мой наш ваш эм не ни
  ինձ իմ ձեր ուզում պետք ըմ հմ կարող չեմ չի չենք
`);
const fragments = new Set([
  "i would like", "can you", "could you", "when are you", "do you", "do you have",
  "can you please", "could you please", "can you tell me", "could you tell me",
  "what time do you", "how much does it", "i would like to know",
  "я хотел бы", "скажите пожалуйста", "подскажите пожалуйста", "вы можете",
  "не могли бы вы", "я хочу узнать", "есть ли у вас", "где я могу",
  "ինչ է", "ինչ եք", "ուզում եմ", "կարող եք", "ասեք խնդրում եմ",
  "կարող եք ասել", "ուզում եմ իմանալ", "ինչպես կարող եմ", "երբ կարող եմ",
]);

export type PhoneShape = "uncertain" | "continuing" | "fragment" | "question" | "complete";

export function phoneShape(text: string): PhoneShape {
  if (text.length > 240 || !/[\p{L}\p{N}]/u.test(text)) return "uncertain";
  const clean = text.replace(/[?!.։․]+$/u, "").replace(/՞/gu, "").toLowerCase().trimEnd();
  const parts = clean.split(/\s+/u);
  const last = parts[parts.length - 1];
  if (/[,;:՝…֊–—-]$/u.test(clean) || /\.\.$/u.test(text) || /\p{N}/u.test(last) ||
      isNumber(last) || open.has(last)) return "continuing";
  if (hesitations.has(last) || fragments.has(clean)) return "fragment";
  if (parts.length >= 2 && parts.length <= 30 && /\p{L}/u.test(last) && !/[\p{N}\p{Cc}]/u.test(text) &&
      !parts.some(isNumber) &&
      (text.endsWith("?") || text.includes("՞") || parts.length >= 3 && openers.has(parts[0]))) return "question";
  return "complete";
}

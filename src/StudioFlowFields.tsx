import { useId, useRef, useState } from "react";
import type { StudioLanguage } from "./agentStudioApi";
import { studioMessages } from "./agentStudioMessages";
import {
  kindTitle, link, ports, portTitle, type FlowConfig, type FlowNode, type FlowTranslations, type FlowVariable, type WorkflowDocument,
} from "./studioFlowModel";
import "./studioFlowFields.css";

type EditorProps = {
  doc: WorkflowDocument;
  locale: StudioLanguage;
  disabled: boolean;
  onChange: (doc: WorkflowDocument) => void;
};

type InspectorProps = EditorProps & {
  aliases?: string[];
  node: FlowNode;
  onDelete: () => void;
  onDuplicate: () => void;
  onVariables: () => void;
};

const copy = {
  boundTool: ["API Builder · Test this operation in chat using its mock response.",
    "API Builder · В чате можно проверить операцию на примере ответа.",
    "API Builder · Զրույցում ստուգեք գործողությունը պատասխանի օրինակով։"],
  label: ["Step name", "Название шага", "Քայլի անունը"],
  message: ["Message", "Сообщение", "Հաղորդագրություն"],
  prompt: ["Question", "Вопрос", "Հարց"],
  closing: ["Closing message (optional)", "Прощание (необязательно)", "Հրաժեշտի խոսք (ըստ ցանկության)"],
  texts: ["Message translations", "Переводы сообщения", "Հաղորդագրության թարգմանություններ"],
  labels: ["Action names", "Названия действия", "Գործողության անվանումներ"],
  displayValues: ["Display values", "Отображаемые значения", "Ցուցադրվող արժեքներ"],
  fallback: ["Leave a field blank to use the original.", "Для исходного варианта оставьте поле пустым.", "Սկզբնական տարբերակն օգտագործելու համար դաշտը թողեք դատարկ։"],
  translateHint: ["The agent uses the version in the customer’s language. Keep variable names unchanged.",
    "Агент выбирает текст на языке клиента. Имена переменных оставляйте без изменений.",
    "Գործակալն ընտրում է հաճախորդի լեզվով տեքստը։ Փոփոխականների անունները թողեք անփոփոխ։"],
  labelHint: ["Customers see the name in their language. The alias stays the same.",
    "Клиент видит название на своём языке. Имя инструмента или очереди не меняется.",
    "Հաճախորդը տեսնում է անվանումն իր լեզվով։ Գործիքի կամ հերթի անունը չի փոխվում։"],
  displayHint: ["Only messages use these translations. Conditions and API requests use the original value.",
    "Переводы видны только в сообщениях. Условия и запросы к API используют исходное значение.",
    "Թարգմանությունները միայն հաղորդագրությունների համար են։ Պայմաններն ու API հարցումները կիրառում են սկզբնական արժեքը։"],
  insert: ["Insert variable", "Вставить переменную", "Տեղադրել փոփոխական"],
  variables: ["Manage variables", "Управление переменными", "Կառավարել փոփոխականները"],
  variable: ["Variable", "Переменная", "Փոփոխական"],
  capture: ["Save answer to", "Сохранить ответ в", "Պահել պատասխանը"],
  choose: ["Choose a variable", "Выберите переменную", "Ընտրեք փոփոխական"],
  operator: ["Comparison", "Сравнение", "Համեմատություն"],
  pickOperator: ["Choose a comparison", "Как сравнивать", "Ընտրեք համեմատությունը"],
  eq: ["Equals", "Равно", "Հավասար է"],
  ne: ["Does not equal", "Не равно", "Հավասար չէ"],
  gt: ["Greater than", "Больше", "Մեծ է"],
  gte: ["Greater than or equal", "Больше или равно", "Մեծ է կամ հավասար"],
  lt: ["Less than", "Меньше", "Փոքր է"],
  lte: ["Less than or equal", "Меньше или равно", "Փոքր է կամ հավասար"],
  value: ["Value", "Значение", "Արժեք"],
  chooseValue: ["Choose a value", "Выберите значение", "Ընտրեք արժեք"],
  true: ["True", "Истина", "Ճիշտ"],
  false: ["False", "Ложь", "Սխալ"],
  case: ["Case", "Вариант", "Տարբերակ"],
  addCase: ["Add case", "Добавить вариант", "Ավելացնել տարբերակ"],
  unique: ["Each case needs a unique value.", "Укажите разные значения для всех вариантов.", "Յուրաքանչյուր տարբերակ պետք է ունենա եզակի արժեք։"],
  tool: ["Tool alias", "Имя инструмента", "Գործիքի անունը"],
  queue: ["Queue alias", "Имя очереди", "Հերթի անունը"],
  alias: ["Use up to six names separated by dots, such as support.team.", "Укажите до шести имён через точку, например support.team.", "Նշեք կետերով առանձնացված մինչև վեց անուն, օրինակ՝ support.team։"],
  simulated: ["Use a symbolic name. The simulator asks you for the outcome.", "Укажите условное имя. При проверке вы сами выберете результат.", "Նշեք պայմանական անուն։ Փորձարկման ժամանակ ինքներդ կընտրեք արդյունքը։"],
  privacy: ["Use fictional data. Values are saved in the draft.", "Используйте вымышленные данные. Значения сохраняются в черновике.", "Օգտագործեք հորինված տվյալներ։ Արժեքները պահվում են սևագրում։"],
  connections: ["Connections", "Переходы", "Անցումներ"],
  unlinked: ["No connection", "Нет перехода", "Կապ չկա"],
  duplicate: ["Duplicate", "Дублировать", "Կրկնօրինակել"],
  remove: ["Remove", "Удалить", "Հեռացնել"],
  new: ["New variable", "Новая переменная", "Նոր փոփոխական"],
  name: ["Variable name", "Имя переменной", "Փոփոխականի անունը"],
  type: ["Type", "Тип", "Տեսակ"],
  string: ["Text", "Текст", "Տեքստ"],
  integer: ["Integer", "Целое число", "Ամբողջ թիվ"],
  boolean: ["True / false", "Да / нет", "Այո / ոչ"],
  date: ["Date", "Дата", "Ամսաթիվ"],
  time: ["Time", "Время", "Ժամ"],
  phone: ["Phone", "Телефон", "Հեռախոս"],
  email: ["Email", "Электронная почта", "Էլ․ փոստ"],
  sensitive: ["Mask in simulation", "Скрывать при проверке", "Քողարկել փորձարկման ժամանակ"],
  add: ["Add variable", "Добавить переменную", "Ավելացնել փոփոխական"],
  edit: ["Edit", "Изменить", "Խմբագրել"],
  apply: ["Apply", "Применить", "Կիրառել"],
  cancel: ["Cancel", "Отмена", "Չեղարկել"],
  inUse: ["Used by", "Используется в шагах", "Օգտագործվում է քայլերում"],
  inUseHint: ["Remove references before deleting.", "Сначала удалите ссылки на переменную.", "Նախ հեռացրեք փոփոխականի հղումները։"],
  format: ["Start with a Latin letter. Use letters, digits and underscores only.", "Начните с латинской буквы. Можно использовать латинские буквы, цифры и знак подчёркивания.", "Սկսեք լատինական տառով։ Օգտագործեք միայն լատինական տառեր, թվեր և ընդգծման նշան։"],
  reserved: ["This name is reserved.", "Имя зарезервировано.", "Այս անունը վերապահված է։"],
  conflict: ["This name is already in use.", "Такое имя уже используется.", "Այս անունն արդեն օգտագործվում է։"],
  limit: ["Renaming would exceed 2,000 characters in a message.", "После переименования сообщение превысит 2 000 символов.", "Անվան փոփոխությունից հետո հաղորդագրությունը կգերազանցի 2000 նիշը։"],
  masked: ["Masked", "Скрыто", "Քողարկված"],
  secure: ["Masked variables cannot be assigned or compared with saved values.", "Скрытые переменные нельзя задавать или сравнивать с сохранёнными значениями.", "Քողարկված փոփոխականներին չի կարելի վերագրել պահպանված արժեքներ կամ դրանք համեմատել այդ արժեքների հետ։"],
  intro: ["Variables hold answers and values during a conversation.", "В переменных хранятся ответы и другие данные на время разговора.", "Փոփոխականները զրույցի ընթացքում պահում են պատասխաններն ու այլ արժեքներ։"],
} as const;

function messages(locale: StudioLanguage) {
  const column = { en: 0, ru: 1, hy: 2 }[locale];
  return (key: keyof typeof copy) => copy[key][column];
}

const types = ["string", "integer", "boolean", "date", "time", "phone", "email"] as const;
const comparisons = ["eq", "ne", "gt", "gte", "lt", "lte"] as const;
const reserved = new Set(["prototype", "constructor", "tostring", "valueof", "hasownproperty", "isprototypeof", "propertyisenumerable", "tolocalestring"]);
const identifier = /^[A-Za-z][A-Za-z0-9_]{0,47}$/;
const takesLiteral = (node: FlowNode) => ["set_variable", "condition", "switch"].includes(node.kind);
const isContact = (type: FlowVariable["type"]) => type === "phone" || type === "email";
const languages = ["en", "hy", "ru"] as const;

function renameReferences(node: FlowNode, oldName: string, name: string) {
  const config = node.config;
  const rename = (value?: string) => value?.replace(/\{\{(\s*)([a-zA-Z][a-zA-Z0-9_]*)(\s*)\}\}/g,
    (match, left, key, right) => key === oldName ? "{{" + left + name + right + "}}" : match);
  const text = rename(config.text);
  let texts = config.texts;
  for (const language of languages) {
    const value = rename(config.texts?.[language]);
    if (value !== config.texts?.[language]) texts = { ...texts, [language]: value };
  }
  if (config.field !== oldName && text === config.text && texts === config.texts) return node;
  const next = { ...config };
  if (config.field === oldName) next.field = name;
  if (text !== undefined) next.text = text;
  if (texts) next.texts = texts;
  return { ...node, config: next };
}

function VariableForm({ doc, onChange, locale, original, close }: EditorProps & {
  original?: FlowVariable; close: () => void;
}) {
  const t = messages(locale);
  const hint = useId();
  const [draft, setDraft] = useState<FlowVariable>(original ?? { name: "", type: "string", sensitive: false });
  const [submitted, setSubmitted] = useState(false);
  const { name, type } = draft;
  const changedName = original && original.name !== name;
  const nodes = changedName ? doc.nodes.map(node => renameReferences(node, original.name, name)) : doc.nodes;
  const usedBy = original ? doc.nodes.filter(node => renameReferences(node, original.name, "") !== node) : [];
  const protectedField = (draft.sensitive || isContact(type)) &&
    nodes.some(node => takesLiteral(node) && node.config.field === name);
  const error = !identifier.test(name) ? "format" : reserved.has(name.toLowerCase()) ? "reserved"
    : doc.variables.some(item => item !== original && item.name === name) ? "conflict"
    : protectedField ? "secure" : nodes.some(({ config }) => (config.text?.length ?? 0) > 2000 ||
      languages.some(language => (config.texts?.[language]?.length ?? 0) > 2000)) ? "limit" : null;

  return <form className="sf-field-stack sf-variable-edit" noValidate autoComplete="off" onSubmit={event => {
    event.preventDefault();
    setSubmitted(true);
    if (error) return;
    const item = { ...draft, sensitive: draft.sensitive || isContact(type) };
    const variables = original ? doc.variables.map(v => v === original ? item : v) : [...doc.variables, item];
    onChange({ ...doc, nodes, variables });
    close();
  }}>
    <label>{t("name")}
      <input autoFocus={!!original || doc.variables.length > 0} maxLength={48} value={name} spellCheck={false}
        placeholder="guestCount" aria-describedby={hint} aria-invalid={submitted && !!error}
        onChange={event => setDraft({ ...draft, name: event.target.value })} />
    </label>
    {submitted && error ? <small id={hint} role="alert">{t(error)}</small> : <small id={hint}>{t("format")}</small>}
    <label>{t("type")}
      <select value={type} onChange={event => setDraft({ ...draft, type: event.target.value as FlowVariable["type"] })}>
        {types.map(key => <option key={key} value={key}>{t(key)}</option>)}
      </select>
    </label>
    <label className="as-check">
      <input type="checkbox" disabled={isContact(type)} checked={draft.sensitive || isContact(type)}
        onChange={event => setDraft({ ...draft, sensitive: event.target.checked })} />
      {t("sensitive")}
    </label>
    <div className="sf-field-row">
      <button type="submit" className="as-primary">{t(original ? "apply" : "add")}</button>
      {doc.variables.length > 0 && <button type="button" onClick={close}>{t("cancel")}</button>}
    </div>
    {original && (usedBy.length ?
      <small>{t("inUse")} · {usedBy.map(node => node.label || kindTitle(node.kind, locale)).join(", ")}. {t("inUseHint")}</small>
      : <button type="button" className="sf-danger" onClick={() => {
        onChange({ ...doc, variables: doc.variables.filter(item => item !== original) });
        close();
      }}>{t("remove")} {original.name}</button>)}
  </form>;
}

export function FlowVariables(props: EditorProps) {
  const { doc, locale, disabled } = props;
  const t = messages(locale);
  const [editing, setEditing] = useState<string | null>(null);
  const current = doc.variables.find(item => item.name === editing);
  const adding = !doc.variables.length || editing === "";
  const close = () => setEditing(null);
  return <fieldset className="sf-fields sf-field-stack" disabled={disabled}>
    <small>{t("intro")}</small>
    {adding || current ?
      <VariableForm key={JSON.stringify(current) ?? "new"} {...props} original={current} close={close} /> :
      <button type="button" onClick={() => setEditing("")} disabled={doc.variables.length >= 256}>+ {t("new")}</button>}
    {doc.variables.map(item => <button className="sf-variable-row" type="button" key={item.name}
      disabled={editing === "" || !!current} aria-label={t("edit") + " " + item.name} onClick={() => setEditing(item.name)}>
      <span><strong>{item.name}</strong><small>{t(item.type)}
        {(item.sensitive || isContact(item.type)) && " · " + t("masked")}</small></span>
      <span>{t("edit")}</span>
    </button>)}
  </fieldset>;
}

function Literal({ label, value, type, t, change }: {
  label: string; value: string; type?: FlowVariable["type"];
  t: ReturnType<typeof messages>; change: (value: string) => void;
}) {
  return <label>{label}
    {type === "boolean" ?
      <select value={value} onChange={event => change(event.target.value)}>
        <option value="">{t("chooseValue")}</option>
        {value && !["true", "false"].includes(value) && <option value={value}>{value}</option>}
        <option value="true">{t("true")}</option>
        <option value="false">{t("false")}</option>
      </select> :
      <input value={value} autoComplete="off" maxLength={256}
        placeholder={type === "date" ? "YYYY-MM-DD" : type === "time" ? "HH:mm" : type === "integer" ? "0" : ""}
        onChange={event => change(event.target.value)} />}
  </label>;
}

function MessageField({ label, value, variableOptions, insertLabel, language, onChange }: {
  label: string; value: string; variableOptions: React.ReactNode[]; insertLabel: string;
  language?: StudioLanguage; onChange: (text: string) => void;
}) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  function insert(name: string) {
    const input = textarea.current;
    if (!input || !name) return;
    const token = "{{" + name + "}}";
    const start = input.selectionStart;
    const text = input.value.slice(0, start) + token + input.value.slice(input.selectionEnd);
    if (text.length > 2000) return;
    onChange(text);
    input.focus();
    queueMicrotask(() => input.setSelectionRange(start + token.length, start + token.length));
  }
  return <>
    <label>{label}
      <textarea value={value} ref={textarea} maxLength={2000} rows={language ? 3 : 4} lang={language}
        onChange={event => onChange(event.target.value)} />
    </label>
    {variableOptions.length > 0 && <select aria-label={insertLabel} value="" onChange={event => insert(event.target.value)}>
      <option value="" disabled>{insertLabel}</option>
      {variableOptions}
    </select>}
  </>;
}

function TranslationFields({ type, locale, values, variableOptions, onChange }: {
  type: "texts" | "labels" | "displayValues"; locale: StudioLanguage; values?: FlowTranslations;
  variableOptions: React.ReactNode[]; onChange: (values?: FlowTranslations) => void;
}) {
  const t = messages(locale);
  const names = studioMessages(locale);
  const translated = languages.filter(language => values?.[language]?.trim());
  function edit(language: StudioLanguage, text: string) {
    const next: FlowTranslations = {};
    for (const key of languages) {
      const value = key === language ? text : values?.[key];
      if (value?.trim()) next[key] = value;
    }
    onChange(Object.keys(next).length ? next : undefined);
  }
  return <details className="sf-translations">
    <summary>{t(type)} · {translated.length}/{languages.length}</summary>
    <div className="sf-field-stack">
      <small>{t(type === "texts" ? "translateHint" : type === "labels" ? "labelHint" : "displayHint")} {t("fallback")}</small>
      {languages.map(language => {
        const label = names(language);
        const value = values?.[language] ?? "";
        return type === "texts" ?
          <MessageField key={language} language={language} value={value} label={label}
            variableOptions={variableOptions} insertLabel={t("insert") + " · " + label}
            onChange={text => edit(language, text)} /> :
          <label key={language}>{label}
            <input lang={language} value={value} maxLength={type === "labels" ? 120 : 256}
              onChange={event => edit(language, event.target.value)} />
          </label>;
      })}
    </div>
  </details>;
}

export function FlowInspector({ doc, locale, disabled, node, onChange, onDelete, onDuplicate, onVariables, aliases = [] }: InspectorProps) {
  const toolList = useId();
  const t = messages(locale);
  const { kind, config, id } = node;
  const title = kindTitle(kind, locale);
  const field = doc.variables.find(item => item.name === config.field);
  const capture = kind === "wait_for_input" || kind === "collect_data";
  const textField = capture || kind === "send_message" || kind === "confirmation" || kind === "end";
  const literal = takesLiteral(node);
  const restricted = (item: FlowVariable) => literal && (item.sensitive || isContact(item.type));
  const blocked = !!field && restricted(field);
  const cases = config.cases ?? [];
  const exits = ports(node);
  const aliasParts = config.ref?.split(".");
  const badAlias = !!config.ref && !!aliasParts && (aliasParts.length > 6 ||
    aliasParts.some(part => !identifier.test(part) || reserved.has(part.toLowerCase())));

  function update(next: FlowNode, edges = doc.edges) {
    onChange({ ...doc, nodes: doc.nodes.map(item => item.id === id ? next : item), edges });
  }
  function change(patch: FlowConfig) {
    update({ ...node, config: { ...config, ...patch } });
  }
  function removeCase(index: number) {
    // Keep the destinations of the remaining cases when their port numbers shift.
    const next = { ...config, cases: cases.filter((_, i) => i !== index) };
    const edges = doc.edges.filter(edge => edge.from !== id || edge.port !== "case" + index)
      .map(edge => {
        const i = Number(edge.port.slice(4));
        return edge.from === id && edge.port.startsWith("case") && i > index
          ? { ...edge, port: "case" + (i - 1) } : edge;
      });
    update({ ...node, config: next }, edges);
  }
  const variableOptions = doc.variables.map(item =>
    <option key={item.name} value={item.name} disabled={restricted(item)}>{item.name} · {t(item.type)}</option>);
  function translations(type: "texts" | "labels" | "displayValues") {
    return <TranslationFields type={type} values={config[type]} locale={locale} variableOptions={variableOptions}
      onChange={values => {
        const next = { ...config };
        if (values) next[type] = values;
        else delete next[type];
        update({ ...node, config: next });
      }} />;
  }

  return <fieldset className="sf-fields sf-field-stack" disabled={disabled}>
    <div className="sf-field-row">
      <h3>{title}</h3><code>{id}</code>
    </div>
    <label>{t("label")}
      <input value={node.label} maxLength={120} placeholder={title} onChange={event => update({ ...node, label: event.target.value })} />
    </label>

    {textField && <>
      <MessageField label={t(kind === "end" ? "closing" : kind === "send_message" ? "message" : "prompt")}
        value={config.text ?? ""} variableOptions={variableOptions} insertLabel={t("insert")}
        onChange={text => change({ text })} />
      {translations("texts")}
    </>}

    {(capture || literal) && <>
      <label>{t(capture ? "capture" : "variable")}
        <select value={config.field ?? ""} onChange={event => {
          const name = event.target.value;
          const variable = doc.variables.find(item => item.name === name);
          const resetComparison = kind === "condition" && variable?.type !== "integer" && config.op !== "ne";
          change(resetComparison ? { field: name, op: "eq" } : { field: name });
        }}>
          <option value="">{t("choose")}</option>
          {config.field && !field && <option value={config.field} disabled>{config.field}</option>}
          {variableOptions}
        </select>
      </label>
      {literal && doc.variables.some(restricted) && <small>{t("secure")}</small>}
    </>}
    {(capture || literal || textField) &&
      <button className="sf-field-link" type="button" onClick={onVariables}>{t("variables")}</button>}

    {literal && !blocked && <>
      {kind === "condition" && <label>{t("operator")}
        <select value={config.op ?? ""} onChange={event => change({ op: event.target.value })}>
          {!config.op && <option value="">{t("pickOperator")}</option>}
          {comparisons.map((op, i) =>
            <option key={op} value={op} disabled={i > 1 && field?.type !== "integer"}>{t(op)}</option>)}
        </select>
      </label>}
      {kind === "switch" ? <>
        {cases.map((value, i) => <div className="sf-field-case" key={i}>
          <Literal t={t} label={t("case") + " " + (i + 1)} value={value} type={field?.type}
            change={text => change({ cases: cases.map((item, k) => k === i ? text : item) })} />
          <button type="button" aria-label={t("remove") + " · " + t("case") + " " + (i + 1)}
            onClick={() => removeCase(i)}>×</button>
        </div>)}
        {new Set(cases).size !== cases.length && <small role="alert">{t("unique")}</small>}
        <button type="button" disabled={cases.length >= 8} onClick={() => change({ cases: [...cases, ""] })}>+ {t("addCase")}</button>
      </> : <Literal t={t} label={t("value")} value={config.value ?? ""} type={field?.type}
        change={value => change({ value })} />}
      <small>{t("privacy")}</small>
      {kind === "set_variable" && translations("displayValues")}
    </>}

    {(kind === "api_request" || kind === "human_transfer") && <>
      <label>{t(kind === "api_request" ? "tool" : "queue")}
        <input value={config.ref ?? ""} list={kind === "api_request" && aliases.length ? toolList : undefined}
          maxLength={160} spellCheck={false} autoComplete="off" aria-invalid={badAlias}
          placeholder={kind === "api_request" ? "catalog.lookup" : "support.team"}
          onChange={event => change({ ref: event.target.value })} />
      </label>
      {kind === "api_request" && aliases.length > 0 && <datalist id={toolList}>
        {aliases.map(alias => <option value={alias} key={alias} />)}
      </datalist>}
      {badAlias ? <small role="alert">{t("alias")}</small> :
        <small>{kind === "api_request" && aliases.includes(config.ref ?? "") ? t("boundTool") : t("simulated")}</small>}
      {translations("labels")}
    </>}

    {!!exits.length && <div className="sf-field-stack sf-field-divider">
      <h3>{t("connections")}</h3>
      {exits.map(port => {
        const current = doc.edges.find(edge => edge.from === id && edge.port === port);
        return <label className="sf-port" key={port}>
          <span>{portTitle(port, locale, node)}</span>
          <select value={current?.to ?? ""} onChange={event => {
            const target = event.target.value;
            onChange(target ? link(doc, id, port, target) : { ...doc, edges: doc.edges.filter(edge => edge !== current) });
          }}>
            <option value="">{t("unlinked")}</option>
            {doc.nodes.filter(item => item.kind !== "start").map(item =>
              <option key={item.id} value={item.id}>
                {item.label || kindTitle(item.kind, locale)} · {item.id}
              </option>)}
          </select>
        </label>;
      })}
    </div>}

    {kind !== "start" && <div className="sf-field-divider sf-field-row">
      <button type="button" disabled={doc.nodes.length >= 256} onClick={onDuplicate}>{t("duplicate")}</button>
      <button type="button" className="sf-danger" onClick={onDelete}>{t("remove")}</button>
    </div>}
  </fieldset>;
}

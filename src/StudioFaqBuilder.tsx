import { useState, type ReactNode } from "react";
import type { StudioLanguage } from "./agentStudioApi";
import { studioMessages } from "./agentStudioMessages";
import { useI18n } from "./i18n";
import { fileSupported, fileTypes, readKnowledgeFile, type Base, type FaqInput, type FaqPreview } from "./studioKnowledgeApi";
import { knowledgeText } from "./studioKnowledgeMessages";
import "./studioFaqBuilder.css";

const words = {
  build: ["Build from a document", "Создать из документа", "Ստեղծել փաստաթղթից"],
  generate: ["Generate FAQs", "Создать FAQ", "Ստեղծել ՀՏՀ"],
  instruction: [
    "Use a file, pasted text or a saved source. Studio extracts FAQs on the server without sending the text to a model. Check the wording and conditions before approval.",
    "Используйте файл, текст или сохранённый источник. Studio формирует FAQ на сервере без отправки текста модели. Перед утверждением проверьте формулировки и условия.",
    "Օգտագործեք ֆայլ, տեղադրված տեքստ կամ պահպանված աղբյուր։ Studio-ն ՀՏՀ է կազմում սերվերում՝ առանց տեքստը մոդելին ուղարկելու։ Ստուգեք ձևակերպումներն ու պայմանները մինչև հաստատելը։"
  ],
  threshold: ["New bases start at a 55% match threshold. You can change it in Settings.", "Порог совпадения новой базы — 55%. Его можно изменить в настройках.", "Նոր բազայի համընկնման շեմը 55% է։ Այն կարող եք փոխել կարգավորումներում։"],
  from: ["Source", "Источник", "Աղբյուր"],
  saved: ["Saved source", "Сохранённый источник", "Պահպանված աղբյուր"],
  paste: ["Paste text", "Вставить текст", "Տեղադրել տեքստ"],
  preview: ["Preview FAQs", "Проверить FAQ", "Դիտել ՀՏՀ-ն"],
  drafts: ["FAQ drafts", "Черновики FAQ", "ՀՏՀ սևագրեր"],
  edit: ["Change source", "Изменить источник", "Փոխել աղբյուրը"],
  save: ["Save selected drafts", "Сохранить выбранные черновики", "Պահպանել ընտրված սևագրերը"],
  approve: [
    "Selected FAQs are saved as drafts. Review and approve each one before callers can hear it. The source and each FAQ have separate approval histories.",
    "Выбранные FAQ сохранятся как черновики. Проверьте и утвердите их по отдельности до использования в звонках. Источник и каждый FAQ утверждаются независимо.",
    "Ընտրված հարցերը պահպանվում են որպես սևագրեր։ Նախքան զանգերում օգտագործելը ստուգեք և հաստատեք յուրաքանչյուր հարցը։ Աղբյուրն ու հարցերն ունեն հաստատման առանձին պատմություն։"
  ],
  empty: [
    "No new FAQs found. Try one question and its answer on separate lines, or use a table with Question and Answer columns.",
    "Новых FAQ нет. Напишите вопрос и ответ на отдельных строках или используйте таблицу со столбцами «Вопрос» и «Ответ».",
    "Նոր հարցեր չեն գտնվել։ Գրեք հարցն ու պատասխանը առանձին տողերով կամ օգտագործեք «Հարց» և «Պատասխան» սյունակներով աղյուսակ։"
  ],
  selected: ["Selected", "Выбрано", "Ընտրված է"],
  all: ["Select all", "Выбрать все", "Ընտրել բոլորը"],
  none: ["Clear selection", "Снять выделение", "Մաքրել ընտրությունը"],
  line: ["Line", "Строка", "Տող"],
  duplicates: ["Duplicates", "Дубликаты", "Կրկնություններ"],
  conflicts: ["Conflicts", "Противоречия", "Հակասություններ"],
  omitted: ["Skipped", "Пропущено", "Բաց թողնված"],
  filtered: [
    "Check these source lines for contact details, links or protected content. They were skipped for FAQs. The original source retains this text.",
    "В этих строках возможны контакты, ссылки или защищённые данные. Они пропущены при создании FAQ. Текст остаётся в исходном материале.",
    "Ստուգեք այս տողերը։ Դրանք կարող են պարունակել կոնտակտներ, հղումներ կամ պաշտպանված տվյալներ։ Դրանք չեն ներառվել ՀՏՀ-ում, բայց մնացել են սկզբնաղբյուրում։"
  ],
};
export function faqText(lang: StudioLanguage) {
  const i = { en: 0, ru: 1, hy: 2 }[lang];
  return (key: keyof typeof words) => words[key][i];
}

export function FaqReview({ preview, selected, change, busy, language }: {
  preview: FaqPreview; selected: number[]; change: (next: number[]) => void; busy: boolean; language: StudioLanguage;
}) {
  const f = faqText(useI18n().locale);
  const { items, duplicates, conflicts, omitted, filteredLines = [] } = preview;
  const all = selected.length === items.length;
  return <section className="sk-faq-review" aria-label={f("drafts")}>
    <div className="as-row">
      <h3>{f("drafts")} · {items.length}</h3>
      {items.length > 0 && <div className="as-actions">
        <span role="status">{f("selected")} {selected.length} / {items.length}</span>
        <button type="button" disabled={busy} onClick={() => change(all ? [] : items.map(i => i.line))}>{f(all ? "none" : "all")}</button>
      </div>}
    </div>
    {(conflicts > 0 || duplicates > 0 || omitted > 0) && <p className="as-hint">
      {f("duplicates")} {duplicates} · {f("conflicts")} {conflicts} · {f("omitted")} {omitted}
    </p>}
    {filteredLines.length > 0 && <div className="as-notice">
      <p>{f("filtered")}</p>
      <small>{f("line")} {filteredLines.slice(0, 30).join(", ")}{filteredLines.length > 30 && " …"}</small>
    </div>}
    {items.length === 0 ? <p className="as-notice">{f("empty")}</p> : <>
      <p className="as-hint">{f("approve")}</p>
      <div className="sk-faq-items">
        {items.map(item => <label key={item.line} className="as-check">
          <input type="checkbox" disabled={busy} checked={selected.includes(item.line)} aria-label={item.question}
            onChange={e => change(e.target.checked ? [...selected, item.line] : selected.filter(line => line !== item.line))} />
          <span>
            <small>{f("line")} {item.line}</small>
            <strong lang={language}>{item.question}</strong>
            <span lang={language}>{item.answer}</span>
          </span>
        </label>)}
      </div>
    </>}
  </section>;
}

type Props = {
  base?: Base; language: StudioLanguage; source?: string; busy: boolean; blocked: boolean; alert: ReactNode;
  changed: (value: boolean) => void; cancel: () => void;
  run: (task: (signal: AbortSignal) => Promise<void>) => Promise<void>;
  preview: (input: FaqInput, signal: AbortSignal) => Promise<FaqPreview>;
  save: (input: FaqInput, selected: number[]) => void;
};

export function StudioFaqBuilder({ base, source, busy, blocked, alert, changed, cancel, language, run, preview, save }: Props) {
  const { locale } = useI18n();
  const f = faqText(locale), t = knowledgeText(locale), s = studioMessages(locale);
  const sources = base?.documents.filter(d => d.kind !== "faq" && d.status !== "withdrawn") ?? [];
  const [mode, setMode] = useState(sources.length ? "saved" : "file");
  const [name, setName] = useState(""), [title, setTitle] = useState(""), [body, setBody] = useState("");
  const [lang, setLang] = useState<StudioLanguage>(language || locale);
  const [assigned, setAssigned] = useState(true);
  const [file, setFile] = useState<File>();
  const [id, setId] = useState(source || sources[0]?.id || "");
  const current = sources.find(d => d.id === id);
  const [review, setReview] = useState<{ input: FaqInput; result: FaqPreview }>();
  const [selected, setSelected] = useState<number[]>([]);
  const invalidFile = mode === "file" && !!file && (!fileSupported(file) || file.name.length > 160);
  const ready = !busy && !blocked && (base || name.trim()) &&
    (mode === "saved" ? current : title.trim() && (mode === "file" ? file && !invalidFile : body.trim()));
  function generate() {
    if (!ready) return;
    void run(async signal => {
      const data: FaqInput = base ? { baseId: base.id, baseRevision: base.revision } : { name: name.trim(), assigned };
      if (mode === "saved" && current) {
        data.sourceId = current.id;
        data.sourceRevision = current.revision;
      } else {
        data.title = title.trim();
        data.language = lang;
        if (mode === "file") {
          data.fileName = file?.name;
          data.fileBase64 = await readKnowledgeFile(file, signal);
        } else data.text = body.trim();
      }
      signal.throwIfAborted();
      const result = await preview(data, signal);
      signal.throwIfAborted();
      setReview({ input: data, result });
      setSelected([]);
      changed(true);
    });
  }
  return <>
    <div className="as-body">
      <fieldset className="as-fields" hidden={!!review} disabled={busy || blocked || !!review} onChange={() => changed(true)}>
        <p className="as-hint">{f("instruction")}</p>
        {!base && <>
          <label>{t("baseName")}<input value={name} maxLength={80} placeholder={t("example")}
            onChange={e => setName(e.target.value)} /></label>
          <label className="as-check"><input type="checkbox" checked={assigned} onChange={e => setAssigned(e.target.checked)} />{t("assign")}</label>
          <p className="as-hint">{f("threshold")}</p>
        </>}
        <div className="as-pair">
          <label>{f("from")}<select value={mode} onChange={e => {
            if (mode === "file") {
              if (title === file?.name) setTitle("");
              setFile(undefined);
            }
            setMode(e.target.value);
          }}>
            {sources.length > 0 && <option value="saved">{f("saved")}</option>}
            <option value="file">{t("file")}</option>
            <option value="paste">{f("paste")}</option>
          </select></label>
          {mode === "saved" ? <label>{f("saved")}<select value={id} onChange={e => setId(e.target.value)}>
            {sources.map(d => <option key={d.id} value={d.id}>{d.title} · v{d.revision}</option>)}
          </select></label> : <label>{t("language")}<select value={lang}
              onChange={e => setLang(e.target.value as StudioLanguage)}>
            {(["en", "ru", "hy"] as const).map(l => <option key={l} value={l}>{s(l)}</option>)}
          </select></label>}
        </div>
        {mode === "file" && <label>{t("file")}<input type="file" accept={fileTypes} aria-invalid={invalidFile}
          onChange={e => {
            const next = e.target.files?.[0];
            if (!title || title === file?.name) setTitle(next?.name.slice(0, 160) ?? "");
            if (!base && !name && next) setName(next.name.replace(/\.[^.]+$/, "").slice(0, 80));
            setFile(next);
          }} /><small className="as-hint">{t("fileHint")}</small></label>}
        {mode !== "saved" && <label>{t("sourceTitle")}<input maxLength={160} value={title}
          onChange={e => setTitle(e.target.value)} /></label>}
        {mode === "paste" && <label>{t("text")}<textarea rows={9} lang={lang} maxLength={60000} value={body}
          onChange={e => setBody(e.target.value)} /></label>}
        {invalidFile && <p role="alert" className="as-alert">{t("invalidFile")}</p>}
      </fieldset>
      {review && <FaqReview preview={review.result} selected={selected} busy={busy || blocked}
        change={setSelected} language={review.input.language ?? current?.language ?? lang} />}
      {alert}
    </div>
    <footer className="as-footer">
      <div className="as-actions">
        {review ? <>
          <button disabled={busy || blocked || !selected.length} className="as-primary"
            onClick={() => save(review.input, selected)}>{f("save")} · {selected.length}</button>
          <button disabled={busy || blocked} onClick={() => { setReview(undefined); changed(true); }}>{f("edit")}</button>
        </> : <button className="as-primary" disabled={!ready} onClick={generate}>{f("preview")}</button>}
        <button disabled={busy} onClick={cancel}>{s("cancel")}</button>
      </div>
    </footer>
  </>;
}

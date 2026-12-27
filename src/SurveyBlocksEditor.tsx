import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "./i18n";
import type { SurveyAppearance, SurveyBlock, SurveyImage } from "./surveyAppearance";
import { DesignIcon, Tool } from "./SurveyQuestionEditor";
import "./surveyBlocksEditor.css";

type Props = {
  appearance: SurveyAppearance;
  anchor: string;
  change: (next: SurveyAppearance) => void;
  imageField: (value: SurveyImage | undefined, change: (image: SurveyImage | undefined) => void, label: string) => ReactNode;
  readOnly: boolean;
};

const copy = {
  title: ["Content blocks", "Բովանդակության բլոկներ", "Блоки содержимого"],
  add: ["Add", "Ավելացնել", "Добавить"],
  heading: ["Heading", "Վերնագիր", "Заголовок"],
  paragraph: ["Paragraph", "Պարբերություն", "Абзац"],
  list: ["List", "Ցանկ", "Список"],
  image: ["Image", "Պատկեր", "Изображение"],
  section: ["Section", "Բաժին", "Раздел"],
  divider: ["Divider", "Բաժանարար", "Разделитель"],
  up: ["Move block up", "Տեղափոխել բլոկը վերև", "Переместить блок вверх"],
  down: ["Move block down", "Տեղափոխել բլոկը ներքև", "Переместить блок вниз"],
  duplicate: ["Duplicate block", "Կրկնօրինակել բլոկը", "Дублировать блок"],
  remove: ["Remove block", "Հեռացնել բլոկը", "Удалить блок"],
  drag: ["Drag to reorder", "Քաշեք՝ հերթականությունը փոխելու համար", "Перетащите, чтобы изменить порядок"],
  left: ["Align left", "Հավասարեցնել ձախից", "Выровнять по левому краю"],
  center: ["Align center", "Հավասարեցնել կենտրոնում", "Выровнять по центру"],
  right: ["Align right", "Հավասարեցնել աջից", "Выровнять по правому краю"],
  bold: ["Bold", "Թավ", "Полужирный"],
  italic: ["Italic", "Շեղ", "Курсив"],
  underline: ["Underline", "Ընդգծված", "Подчёркнутый"],
  listHelp: ["One item per line", "Յուրաքանչյուր կետը՝ նոր տողում", "Каждый пункт с новой строки"],
  blockLimit: ["This survey has reached the 80-block limit.", "Հարցումը հասել է 80 բլոկի սահմանաչափին։", "В опросе уже 80 блоков."],
  textLimit: [
    "Shorten the text to fit formatting within 2,000 characters.",
    "Կրճատեք տեքստը, որպեսզի ձևաչափմամբ հանդերձ այն չգերազանցի 2 000 նիշը։",
    "Сократите текст до 2 000 символов с учётом форматирования.",
  ],
};

type Label = (key: keyof typeof copy) => string;

const kinds = ["heading", "paragraph", "list", "image", "section", "divider"] as const;
const markers = { bold: "**", italic: "*", underline: "__" };
type Format = keyof typeof markers;
const paths = {
  heading: "M5 4v16M19 4v16M5 12h14",
  paragraph: "M4 5h16M4 10h16M4 15h16M4 20h9",
  list: "M4 5h.5M4 12h.5M4 19h.5M9 5h11M9 12h11M9 19h11",
  image: "M3 4h18v16H3zM3 17l6-6 5 5 3-3 4 4M15 8h.5",
  section: "M3 4h18v6H3zM3 15h18M3 20h11",
  divider: "M3 12h18M12 5v3M12 16v3",
  left: "M3 5h18M3 10h11M3 15h18M3 20h11",
  center: "M3 5h18M6 10h12M3 15h18M6 20h12",
  right: "M3 5h18M10 10h11M3 15h18M10 20h11",
};

function BlockIcon({ name }: { name: keyof typeof paths }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name]} /></svg>;
}

// The survey renderer interprets inline marks on one line at a time, after any list marker.
function markLine(line: string, mark: string) {
  if (!line.trim()) return line;
  return line.replace(/^(\s*(?:[-*•]\s+)?)(.+?)(\s*)$/, (_, prefix, text: string, suffix) => {
    const marked = /^(\*\*|__|\*)(.+)\1$/.exec(text);
    const content = marked?.[2] ?? text;
    return prefix + (marked?.[1] === mark ? content : mark + content + mark) + suffix;
  });
}

function BlockBody({ block, readOnly, imageField, update, t }: Pick<Props, "readOnly" | "imageField"> & {
  block: SurveyBlock; update: (patch: Partial<SurveyBlock>) => void; t: Label;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const selection = useRef<[number, number] | null>(null);
  const [tooLong, setTooLong] = useState(false);
  const { kind } = block;
  const text = block.text ?? "";
  const align = block.align ?? "left";
  useLayoutEffect(() => {
    if (!selection.current || !field.current) return;
    field.current.focus();
    field.current.setSelectionRange(...selection.current);
    selection.current = null;
  }, [text]);

  function format(style: Format) {
    const input = field.current;
    if (!input || readOnly) return;
    let { selectionStart: start, selectionEnd: end } = input;
    if (start === end && text) {
      start = text.slice(0, start).lastIndexOf("\n") + 1;
      const newline = text.indexOf("\n", end);
      end = newline < 0 ? text.length : newline;
    }
    const marker = markers[style];
    const replacement = start === end ? marker + marker :
      text.slice(start, end).split("\n").map(line => markLine(line, marker)).join("\n");
    const next = text.slice(0, start) + replacement + text.slice(end);
    setTooLong(next.length > 2000);
    if (next.length > 2000 || next === text) return;
    const cursor = start + marker.length;
    selection.current = start === end ? [cursor, cursor] : [start, start + replacement.length];
    update({ text: next });
  }

  if (kind === "divider") return <hr/>;
  return <>
    {!readOnly && <div className="sd-block-bar">
      {kind !== "image" && <div className="sd-block-actions">
        {(["bold", "italic", "underline"] as const).map(style =>
          <button type="button" key={style} aria-label={t(style)} title={t(style)}
            onMouseDown={event => event.preventDefault()} onClick={() => format(style)}>
            {style === "bold" ? <strong>B</strong> : style === "italic" ? <em>I</em> : <u>U</u>}
          </button>)}
      </div>}
      <div className="sd-block-actions">
        {(["left", "center", "right"] as const).map(position =>
          <button type="button" key={position} aria-label={t(position)} title={t(position)}
            aria-pressed={align === position} onClick={() => update({ align: position })}>
            <BlockIcon name={position} />
          </button>)}
      </div>
    </div>}
    {kind === "image" ? imageField(block.image, image => update({ image }), t("image")) : <>
      <textarea ref={field} aria-label={t(kind)} rows={kind === "list" || kind === "paragraph" ? 4 : 2}
        maxLength={2000} value={text} style={{ textAlign: align }} readOnly={readOnly}
        onChange={event => {
          const value = event.target.value;
          if (value.length <= 2000) { setTooLong(false); update({ text: value }); }
        }}
        onKeyDown={event => {
          if (readOnly || !(event.metaKey || event.ctrlKey) || event.altKey) return;
          const key = event.key.toLowerCase();
          if (key !== "b" && key !== "i" && key !== "u") return;
          event.preventDefault();
          format(key === "b" ? "bold" : key === "i" ? "italic" : "underline");
        }}/>
      {!readOnly && (kind === "list" || text.length >= 1800) && <small className="sd-block-hint">
        {kind === "list" && t("listHelp")}
        {text.length >= 1800 && <span>{text.length} / 2000</span>}
      </small>}
      {tooLong && <small role="alert">{t("textLimit")}</small>}
    </>}
  </>;
}

export function SurveyBlocksEditor({ appearance, anchor, change, imageField, readOnly }: Props) {
  const language = { en: 0, hy: 1, ru: 2 }[useI18n().locale];
  const t: Label = key => copy[key][language];
  const blocks = appearance.blocks ?? [];
  const visible = blocks.filter(block => block.anchor === anchor);
  const full = blocks.length >= 80;
  const [drag, setDrag] = useState<string>();
  const [over, setOver] = useState<string>();
  const focusId = useRef<string | undefined>(undefined);
  const cards = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!focusId.current) return;
    const index = visible.findIndex(item => item.id === focusId.current);
    const card = cards.current?.children[index] as HTMLElement | undefined;
    if (card) (card.querySelector<HTMLElement>("textarea,input") ?? card).focus();
    focusId.current = undefined;
  });

  function apply(next: SurveyBlock[]) {
    if (!readOnly) change({ ...appearance, blocks: next });
  }
  function add(kind: SurveyBlock["kind"], source?: SurveyBlock) {
    if (readOnly || full) return;
    const block: SurveyBlock = { ...source, id: crypto.randomUUID(), anchor, kind };
    const next = [...blocks];
    next.splice(source ? blocks.indexOf(source) + 1 : blocks.length, 0, block);
    focusId.current = block.id;
    apply(next);
  }
  function move(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || to >= visible.length) return;
    const reordered = [...visible];
    reordered.splice(to, 0, ...reordered.splice(from, 1));
    // Preserve slots belonging to other screens when anchors are interleaved.
    let index = 0;
    apply(blocks.map(block => block.anchor === anchor ? reordered[index++] : block));
  }
  function endDrag() {
    setDrag(undefined);
    setOver(undefined);
  }

  if (readOnly && !visible.length) return null;
  return <fieldset className="sd-blocks" disabled={readOnly} aria-label={t("title")} data-i18n-skip>
    <h3>{t("title")} <small>{visible.length}</small></h3>
    {!readOnly && <div className="sd-block-palette">
      {kinds.map(kind => {
        const label = t("add") + " " + t(kind).toLowerCase();
        return <button type="button" key={kind} className="secondary-button" aria-label={label}
          title={label} disabled={full} onClick={() => add(kind)}>
          <BlockIcon name={kind} />{t(kind)}
        </button>;
      })}
    </div>}
    {!readOnly && full && <small role="status">{t("blockLimit")}</small>}
    <div className="sd-block-cards" ref={cards}>
      {visible.map((block, i) =>
        <div key={block.id} className="sd-block-card" role="group" aria-label={t(block.kind) + " " + (i + 1)}
          tabIndex={-1} data-drop={over === block.id && drag !== block.id}
          onDragOver={event => {
            if (!drag || readOnly) return;
            event.preventDefault();
            setOver(block.id);
          }}
          onDrop={event => {
            if (!drag || readOnly) return;
            event.preventDefault();
            move(visible.findIndex(b => b.id === drag), i);
            endDrag();
          }}>
          <div className="sd-block-head" draggable={!readOnly}
            onDragStart={event => {
              if (readOnly || event.currentTarget.closest("fieldset:disabled")) return event.preventDefault();
              if (event.dataTransfer) {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("application/x-survey-block", block.id);
              }
              setDrag(block.id);
            }} onDragEnd={endDrag}>
            <strong>{!readOnly && <span className="sd-grip" title={t("drag")}><DesignIcon name="handle" /></span>}
              {t(block.kind)}</strong>
            {!readOnly && <div className="sd-block-actions">
              <Tool icon="up" label={t("up")} disabled={i === 0} run={() => move(i, i - 1)} />
              <Tool icon="down" label={t("down")} disabled={i === visible.length - 1} run={() => move(i, i + 1)} />
              <Tool icon="copy" label={t("duplicate")} disabled={full} run={() => add(block.kind, block)} />
              <Tool icon="trash" label={t("remove")} run={() => apply(blocks.filter(item => item !== block))} />
            </div>}
          </div>
          <BlockBody block={block} t={t} imageField={imageField} readOnly={readOnly}
            update={patch => apply(blocks.map(item => item === block ? { ...item, ...patch } : item))}/>
        </div>)}
    </div>
  </fieldset>;
}

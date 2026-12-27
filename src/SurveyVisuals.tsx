import { useId, type CSSProperties, type ReactNode } from "react";
import type { Question } from "./surveyDesign";
import type { SurveyAppearance, SurveyBlock, SurveyImages } from "./surveyAppearance";
import { AnswerField, labels, SurveyPicture } from "./SurveySteps";
import type { LocaleCode } from "./types";
import "./surveyVisuals.css";

export type SurveyArtwork = { appearance?: SurveyAppearance; images?: SurveyImages };

const validColor = (s?: string) => typeof s === "string" && /^#[0-9a-f]{6}$/i.test(s);

// Text and focus rings sit on a white survey card, regardless of the outer page color.
function luminance(color: string) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255)
    .map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  return .2126 * r + .7152 * g + .0722 * b;
}

export function surveyTheme(appearance?: SurveyAppearance): CSSProperties | undefined {
  if (!appearance) return undefined;
  const { accent, ink, background, font, corners } = appearance;
  const style: Record<string, string> = {};
  if (accent && validColor(accent)) {
    const dark = luminance(accent) <= .183;
    style["--sp-accent"] = accent;
    style["--sp-on-accent"] = dark ? "#ffffff" : "#000000";
    style["--blue"] = dark ? accent : "color-mix(in srgb, " + accent + " 54%, #10141d)";
    style["--blue-ink"] = dark ? accent : "color-mix(in srgb, " + accent + " 35%, #10141d)";
    style["--blue-soft"] = "color-mix(in srgb, " + accent + " 10%, #fff)";
  }
  if (background && validColor(background)) style["--sp-background"] = background;
  if (ink && validColor(ink) && luminance(ink) <= .183) style["--ink"] = ink;
  if (font === "system") style["--font-sans"] = "system-ui, sans-serif";
  if (font === "serif") style["--font-sans"] = "Georgia, 'Times New Roman', serif";
  if (font === "mono") style["--font-sans"] = "var(--font-mono)";
  if (corners === "square" || corners === "soft" || corners === "round") {
    style["--radius-sm"] = corners === "square" ? "0px" : corners === "round" ? "20px" : "12px";
    style["--radius-lg"] = corners === "square" ? "0px" : corners === "round" ? "30px" : "22px";
  }
  return style as CSSProperties;
}

// Produce text nodes and a closed set of inline elements. Unmatched markers and HTML stay literal.
function inline(text: string) {
  return text.split(/(\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*)/g).map((part, i) => {
    if (!(i % 2)) return part;
    if (part.startsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("__")) return <u key={i}>{part.slice(2, -2)}</u>;
    return <em key={i}>{part.slice(1, -1)}</em>;
  });
}

const bullet = /^\s*[-*•]\s+/;
function richLines(text: string, list: boolean) {
  const nodes: ReactNode[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length;) {
    const start = i;
    const asList = list || bullet.test(lines[i]);
    while (i < lines.length && (list || bullet.test(lines[i])) === asList) i++;
    const group = lines.slice(start, i);
    nodes.push(asList
      ? <ul key={start}>{group.filter(line => line.trim()).map((line, j) =>
          <li key={j}>{inline(line.replace(bullet, ""))}</li>)}</ul>
      : <p key={start}>{inline(group.join("\n"))}</p>);
  }
  return nodes;
}

function Block({ block, images }: { block: SurveyBlock; images?: SurveyImages }) {
  const { kind, align, text } = block;
  const alignment = align === "center" || align === "right" ? align : "left";
  if (kind === "divider") return <hr className="sp-divider" />;
  if (kind === "image")
    return <div className="sp-visual" data-align={alignment}>
      <SurveyPicture image={block.image} images={images} className="sp-illustration" />
    </div>;
  if (!text || typeof text !== "string") return null;
  if (kind === "heading" || kind === "section")
    return <h3 className="sp-visual" data-kind={kind} data-align={alignment}>{inline(text)}</h3>;
  if (kind === "paragraph" || kind === "list")
    return <div className="sp-visual" data-align={alignment}>{richLines(text, kind === "list")}</div>;
  return null;
}

export function SurveyBlocks({ anchor, appearance, images }: SurveyArtwork & { anchor: string }) {
  if (!Array.isArray(appearance?.blocks)) return null;
  return <>{appearance.blocks.filter(block => block?.anchor === anchor)
    .map(block => <Block key={block.id} block={block} images={images} />)}</>;
}

export function QuestionLead({ appearance, images, questions, index, cursor, language }: SurveyArtwork & {
  questions: Question[]; index: number; cursor: number; language: LocaleCode;
}) {
  const question = questions[index];
  const t = labels(language);
  const illustration = appearance?.questions?.[question.id]?.image;
  return <>
    {index === 0 && <SurveyBlocks anchor="welcome" appearance={appearance} images={images} />}
    <SurveyBlocks anchor={question.id} appearance={appearance} images={images} />
    {appearance?.progress && <progress className="sp-progress" aria-label={t("progress")}
      max={cursor + questions.length - index} value={cursor + 1} />}
    <div className="sp-step">{t("question")} {cursor + 1} · {t(question.required ? "required" : "optional")}</div>
    <SurveyPicture image={illustration} images={images} className="sp-illustration" />
  </>;
}

export function SurveyCanvas({ surveyName, questions, index, language, appearance, images }: {
  surveyName: string; questions: Question[]; index: number; language: LocaleCode;
  appearance: SurveyAppearance; images: SurveyImages;
}) {
  const promptId = useId();
  const question = questions[index];
  const t = labels(language);
  return <div className="sp-canvas sp-themed" lang={language} style={surveyTheme(appearance)} data-i18n-skip>
    <div className="sp-content">
      <SurveyPicture image={appearance?.logo} images={images} className="sp-logo" />
      <strong>{surveyName}</strong>
      {index === -1 ? <SurveyBlocks anchor="welcome" appearance={appearance} images={images} /> : question ? <>
        <QuestionLead appearance={appearance} images={images} questions={questions}
          index={index} cursor={index} language={language} />
        <h3 id={promptId}>{question.prompt || t("question") + " " + (index + 1)}</h3>
        <fieldset disabled inert aria-hidden="true">
          <AnswerField question={question} answer="" change={() => {}} t={t} promptId={promptId}
            visual={appearance?.questions?.[question.id]} images={images} />
        </fieldset>
      </> : <>
        <h3>{t("done")}</h3>
        <SurveyBlocks anchor="done" appearance={appearance} images={images} />
      </>}
    </div>
  </div>;
}

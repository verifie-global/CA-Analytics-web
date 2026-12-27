import { useRef, useState, type ReactNode } from "react";
import { useI18n } from "./i18n";
import { SurveyCanvas } from "./SurveyVisuals";
import { SurveyBlocksEditor } from "./SurveyBlocksEditor";
import type { Survey } from "./surveysApi";
import { scale, type Question } from "./surveyDesign";
import { appearanceMessages, type AppearanceKey } from "./surveyAppearanceMessages";
import { imageUploadSizes, imageIds, maxSurveyImages, prepareSurveyImage, remainingPixels, type QuestionStyle,
  type SurveyAppearance, type SurveyImage, type SurveyImages, type SurveyUpload } from "./surveyAppearance";
import "./surveyAppearanceEditor.css";

type Props = {
  survey: Survey; questions: Question[]; index: number; appearance: SurveyAppearance;
  images: SurveyImages; uploads?: Record<string, SurveyUpload>; change: (appearance: SurveyAppearance) => void;
  addAsset: (id: string, preview: string, upload: SurveyUpload) => void;
  readOnly: boolean; lock: (locked: boolean) => void; resetDesign: () => void;
};
const themes = [
  ["blue", "#2563eb", "#f4f7fc", "#172339"],
  ["mint", "#047857", "#effaf5", "#12392f"],
  ["orchid", "#6d28d9", "#f6f3ff", "#312350"],
  ["sand", "#a64122", "#fff6f1", "#44271c"],
] as const;

type ImageFieldProps = {
  value?: SurveyImage; onChange: (next?: SurveyImage) => void; label: string;
  appearance: SurveyAppearance; images: SurveyImages; lock: Props["lock"];
  uploadInfo?: SurveyUpload; addAsset: Props["addAsset"]; size: number; readOnly: boolean;
};

function ImageField({ value, onChange, label, appearance, images, lock, addAsset, size, readOnly, uploadInfo }: ImageFieldProps) {
  const { locale, intlLocale } = useI18n();
  const t = appearanceMessages(locale);
  const info = uploadInfo && imageUploadSizes(uploadInfo);
  function formatSize(bytes: number) {
    const unit = bytes < 1000 ? "byte" : bytes < 1000000 ? "kilobyte" : "megabyte";
    const scale = unit === "byte" ? 1 : unit === "kilobyte" ? 1000 : 1000000;
    return (bytes / scale).toLocaleString(intlLocale, { style: "unit", unit, maximumFractionDigits: 2 });
  }
  const [problem, setProblem] = useState<"invalid" | "limit">();
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const localBusy = useRef(false);
  if (readOnly && !value) return null;
  const upload = async (file?: File) => {
    if (!file || readOnly || localBusy.current || input.current?.closest("fieldset[disabled]")) return;
    setProblem(undefined);
    localBusy.current = true;
    lock(true);
    try {
      const inUse = imageIds(appearance);
      // Count a replaced image only when another block still uses it.
      const shared = value && JSON.stringify(appearance).split('"' + value.id + '"').length > 2;
      const replacing = value && !shared;
      if (inUse.size >= maxSurveyImages && !replacing) throw new Error("limit");
      const available = { ...images };
      if (replacing) delete available[value.id];
      const next = await prepareSurveyImage(file, size, remainingPixels(appearance, available));
      if (!input.current) return;
      addAsset(next.id, next.preview, next.upload);
      onChange({ id: next.id, alt: value?.alt ?? "", fit: value?.fit ?? "contain" });
    } catch (e) {
      setProblem(e instanceof Error && e.message === "limit" ? "limit" : "invalid");
    } finally { localBusy.current = false; lock(false); }
  };
  return <div className="va-image">
    <strong>{label}</strong>
    <div className="va-drop" data-over={drag || undefined}
      onDragOver={e => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDrag(true); } }}
      onDragLeave={() => setDrag(false)}
      onDrop={e => { e.preventDefault(); e.stopPropagation(); setDrag(false); void upload(e.dataTransfer.files[0]); }}>
      {value && images[value.id]?.startsWith("data:image/png;base64,iVBORw0KGgo") &&
        <img src={images[value.id]} alt={value.alt} />}
      {!readOnly && <>
        <input hidden ref={input} aria-label={label} type="file" accept="image/png,image/jpeg,image/webp"
          onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; void upload(file); }} />
        <button type="button" className="secondary-button small-button" onClick={() => input.current?.click()}>
          <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <rect x="2" y="3" width="16" height="14" rx="3"/><circle cx="7" cy="8" r="1.6"/><path d="m3 15 4-4 3 3 4-5 4 5"/>
          </svg>
          {t(value ? "replace" : "add")}
        </button>
        {!value && <small>{t("format")}</small>}
        {value && <button type="button" className="secondary-button small-button"
          onClick={() => { setProblem(undefined); onChange(undefined); }}>{t("remove")}</button>}
      </>}
    </div>
    {value && uploadInfo && info && !readOnly && <small role="status" className="va-transfer">
      {uploadInfo.width} × {uploadInfo.height} px · {t("uploadSize")}{" "}
      {info.after < info.before && <>{formatSize(info.before)} → </>}
      <strong>{formatSize(info.after)}</strong>
    </small>}
    {problem && <p role="alert" className="sd-notice">{t(problem)}</p>}
    {value && <div className="va-image-properties">
      <label>{t("alt")}<input type="text" maxLength={180} value={value.alt}
        onChange={e => onChange({ ...value, alt: e.target.value })}/></label>
      {label !== t("logo") && <label>{t("fit")}<select value={value.fit ?? "contain"}
        onChange={e => onChange({ ...value, fit: e.target.value as SurveyImage["fit"] })}>
        <option value="contain">{t("contain")}</option><option value="cover">{t("cover")}</option>
      </select></label>}
    </div>}
  </div>;
}

export function SurveyAppearanceEditor({ survey, questions, index, appearance, images, uploads, change, addAsset, readOnly, lock, resetDesign }: Props) {
  const t = appearanceMessages(useI18n().locale);
  const [tab, setTab] = useState<"brand" | "welcome" | "question" | "done">("brand");
  const [phone, setPhone] = useState(false);
  const current = questions[index];
  const style = appearance.questions?.[current?.id] ?? {};
  const patch = (next: Partial<SurveyAppearance>) => change({ ...appearance, ...next });
  const questionStyle = (next: Partial<QuestionStyle>) =>
    patch({ questions: { ...appearance.questions, [current.id]: { ...style, ...next } } });
  const imageField = (value: SurveyImage | undefined, onChange: ImageFieldProps["onChange"], label: string, size = 1200): ReactNode =>
    <ImageField uploadInfo={value && uploads?.[value.id]} {...{ value, onChange, label, appearance, images, lock, addAsset, size, readOnly }}/>;
  function options<T extends AppearanceKey>(label: AppearanceKey, values: readonly T[], value: T, set: (next: T) => void) {
    return <label>{t(label)}<select value={value} onChange={e => set(e.target.value as T)}>
      {values.map(key => <option key={key} value={key}>{t(key)}</option>)}
    </select></label>;
  }
  const anchor = tab === "question" ? current?.id : tab;
  const canvasIndex = tab === "welcome" ? -1 : tab === "done" ? questions.length : index;
  return <div className="va-editor">
    <section className="va-inspector">
      <div className="va-tabs">
        {(["brand", "welcome", "question", "done"] as const).map(key =>
          <button type="button" className="secondary-button small-button" key={key} aria-pressed={tab === key}
            onClick={() => setTab(key)}>{t(key)}</button>)}
      </div>
      <fieldset className="va-controls" disabled={readOnly}>
        {tab === "brand" && <>
          <div className="va-row"><h3>{t("colors")}</h3>
            {!readOnly && <button type="button" className="secondary-button small-button"
              onClick={() => patch({accent:undefined, background:undefined, ink:undefined, font:undefined, corners:undefined, progress:undefined})}>
              {t("themeReset")}</button>}
          </div>
          <div className="va-palettes">
            {themes.map(([name, accent, background, ink]) =>
              <button type="button" key={name} aria-pressed={appearance.accent === accent}
                className="secondary-button" onClick={() => patch({accent, background, ink})}>
                <span aria-hidden="true">{[accent, ink, background].map(color =>
                  <i key={color} style={{ backgroundColor: color }}/>)}</span>{t(name)}
              </button>)}
          </div>
          <div className="va-colors">{(["accent", "background", "ink"] as const).map((key, i) =>
            <label key={key}>{t(key)}<input type="color" value={appearance[key] ?? themes[0][i + 1]}
              onChange={e => patch({ [key]: e.target.value })}/></label>)}</div>
          <div className="va-pair">
            {options("font", ["system", "serif", "mono"], appearance.font ?? "system", font => patch({font}))}
            {options("corners", ["square", "soft", "round"], appearance.corners ?? "soft", corners => patch({corners}))}
          </div>
          <label className="va-progress"><input type="checkbox" checked={appearance.progress ?? false}
            onChange={e => patch({ progress: e.target.checked })}/>{t("progress")}</label>
          {imageField(appearance.logo, logo => patch({logo}), t("logo"), 480)}
          {!readOnly && Object.keys(appearance).length > 0 &&
            <button type="button" className="secondary-button small-button" onClick={resetDesign}>{t("resetAll")}</button>}
        </>}
        {tab === "question" && current && <>
          <h3>{index + 1}. {current.prompt || t("question")}</h3>
          {scale(current.type).length > 0 &&
            options("scale", ["numbers", "stars", "faces"], style.scale ?? "numbers", scale => questionStyle({scale}))}
          {current.options.length > 0 &&
            options("layout", ["list", "cards"], style.layout ?? "list", layout => questionStyle({layout}))}
          {imageField(style.image, image => questionStyle({image}), t("image"))}
          {current.options.map((option, i) => <details key={option.id}>
            <summary>{option.label || (i + 1)}{style.choices?.[option.id] && " ✓"}</summary>
            {imageField(style.choices?.[option.id], image => {
              const choices = { ...style.choices };
              if (image) choices[option.id] = image;
              else delete choices[option.id];
              questionStyle({ choices, ...(image ? { layout: "cards" } : {}) });
            }, t("option") + " " + (i + 1), 400)}
          </details>)}
          <h3>{t("before")}</h3>
        </>}
        {tab !== "brand" && <>
          {tab !== "question" && <p>{t(tab === "welcome" ? "welcomeHint" : "doneHint")}</p>}
          <small>{t("shared")}</small>
          {anchor && <SurveyBlocksEditor key={anchor} {...{ appearance, change, anchor, imageField, readOnly }}/>}
        </>}
      </fieldset>
    </section>
    <section className="va-preview" data-phone={phone || undefined}>
      <div className="va-row"><h3>{t("preview")}</h3><div className="va-tabs">
        {(["desktop", "mobile"] as const).map(key => <button type="button" key={key} className="secondary-button small-button"
          aria-pressed={phone === (key === "mobile")} onClick={() => setPhone(key === "mobile")}>{t(key)}</button>)}
      </div></div>
      <div className="va-stage">
        <SurveyCanvas surveyName={survey.name} language={survey.defaultLanguage} index={canvasIndex}
          {...{ questions, appearance, images }}/>
      </div>
    </section>
  </div>;
}

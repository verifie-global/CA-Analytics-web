import { useMemo, useState } from "react";
import { useI18n } from "./i18n";
import { surveyMessages } from "./surveyMessages";
import { campaignMessages } from "./surveyCampaignMessages";
import { surveyPageSize } from "./surveysApi";
import { PageControls } from "./SurveyCollectionData";
import type { Campaign, CampaignApi, Preview } from "./surveyCampaignApi";
import type { LocaleCode } from "./types";

export type Operation = <T>(send: () => Promise<T>, success: (data: T) => void) => Promise<void>;

type Props = {
  api: CampaignApi; version: number; languages: LocaleCode[]; onSaved: (campaign: Campaign) => void;
  run: Operation; onDirty: (dirty: boolean) => void; setBusy: (busy: boolean) => void;
};

const sizeLimit = 256 * 1024;
const field = (value: string) => '"' + value.trim().replaceAll('"', '""') + '"';

function Review({ preview }: { preview: Preview }) {
  const { locale } = useI18n();
  const t = campaignMessages(locale);
  const common = surveyMessages(locale);
  const [page, change] = useState(1);
  const from = (page - 1) * surveyPageSize;
  if (preview.errors.length) return <div className="sc-stack" role="alert">
    <strong>{t("errors")} · {preview.errors.length}</strong>
    <ul className="sc-campaign-errors">
      {preview.errors.map(({ row, code }, i) => <li key={i}>
        {row > 0 && <strong>{t("row")} {row} · </strong>}{t(code)}
      </li>)}
    </ul>
  </div>;

  return <section className="sc-stack">
    <h3>{t("confirmed")} · {preview.total}</h3>
    <ul className="sc-campaign-rows">
      {preview.recipients.slice(from, from + surveyPageSize).map(item => <li key={item.email}>
        <div><strong>{item.email}</strong>{item.name && <small>{item.name}</small>}</div>
        <span>{common(item.language)}</span>
      </li>)}
    </ul>
    <PageControls page={page} total={preview.total} change={change} />
  </section>;
}

export function SurveyCampaignDraft({ api, version, languages, onSaved, run, onDirty, setBusy }: Props) {
  const { locale } = useI18n();
  const t = campaignMessages(locale);
  const common = surveyMessages(locale);
  const [name, setName] = useState("");
  const [lifetime, setLifetime] = useState("7");
  const [reminder, setReminder] = useState(false);
  const [days, setDays] = useState("3");
  const [manual, setManual] = useState(false);
  const [source, setSource] = useState("");
  const [email, setEmail] = useState("");
  const [recipient, setRecipient] = useState("");
  const [language, setLanguage] = useState(languages[0]);
  const [fileError, setFileError] = useState<"size" | "fileError">();
  const [preview, setPreview] = useState<Preview>();
  const csv = manual ? "email,name,language\n" + [email, recipient, language].map(field).join(",") : source;
  const tooLarge = useMemo(() => new TextEncoder().encode(csv).length > sizeLimit, [csv]);
  const validReminder = !reminder || (Number.isInteger(+days) && +days >= 1 && +days < +lifetime);
  const canCreate = !!name.trim() && Number.isInteger(+lifetime) && +lifetime >= 1 && +lifetime <= 90 &&
    validReminder && preview && !preview.errors.length && preview.total > 0 &&
    preview.total === preview.recipients.length;

  function changed() {
    setPreview(undefined);
    setFileError(undefined);
    onDirty(true);
  }
  async function load(file: File) {
    changed();
    if (file.size > sizeLimit) { setFileError("size"); return; }
    setBusy(true);
    try {
      const bytes = await file.arrayBuffer();
      setSource(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch { setFileError("fileError"); }
    finally { setBusy(false); }
  }
  function review() {
    setPreview(undefined);
    void run(() => api.preview(version, csv), setPreview);
  }
  function save() {
    if (!canCreate) return;
    void run(() => api.create({ name: name.trim(), surveyVersion: version, csv,
      expiresInDays: +lifetime, reminderAfterDays: reminder ? +days : null }), onSaved);
  }
  return <>
    <p>{t("draftHelp")}</p>
    <div className="sc-campaign-fields">
      <label>{t("campaignName")}
        <input maxLength={120} required value={name} onChange={e => { onDirty(true); setName(e.target.value); }} />
      </label>
      <label>{t("expiry")}
        <input type="number" min={1} max={90} value={lifetime} required
          onChange={e => { onDirty(true); setLifetime(e.target.value); }} />
      </label>
      <label className="sv-actions sc-check">
        <input type="checkbox" checked={reminder} onChange={e => { onDirty(true); setReminder(e.target.checked); }} />
        {t("reminder")}
      </label>
      {reminder && <label>{t("afterDays")}
        <input type="number" min={1} max={+lifetime - 1} required value={days} aria-invalid={!validReminder}
          onChange={e => { onDirty(true); setDays(e.target.value); }} />
      </label>}
    </div>
    {reminder && <small role={validReminder ? undefined : "alert"}>{t("reminderHelp")}</small>}
    <div className="sc-stack sc-question">
      <div className="sc-row">
        <h3>{t("recipients")}</h3>
        <div className="sv-actions">
          {(["file", "manual"] as const).map(option => {
            const active = (option === "manual") === manual;
            return <button type="button" key={option} aria-pressed={active}
              className={active ? "small-button" : "small-button secondary-button"}
              onClick={() => { if (!active) { changed(); setManual(!manual); } }}>{t(option)}</button>;
          })}
        </div>
      </div>
      {manual ? <div className="sc-campaign-fields">
        <label>{t("emailAddress")}
          <input type="email" maxLength={254} autoComplete="off" value={email} required
            onChange={e => { changed(); setEmail(e.target.value); }} />
        </label>
        <label>{t("recipientName")}
          <input type="text" maxLength={120} autoComplete="off" value={recipient}
            onChange={e => { changed(); setRecipient(e.target.value); }} />
        </label>
        <label>{t("recipientLanguage")}
          <select value={language} onChange={e => { changed(); setLanguage(e.target.value as LocaleCode); }}>
            {languages.map(code => <option key={code} value={code}>{common(code)}</option>)}
          </select>
        </label>
      </div> : <>
        <p>{t("csvHint")}</p>
        <small>{t("available")} · {languages.join(", ")}</small>
        <label>{t("chooseFile")}
          <input type="file" accept=".csv,text/csv" onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void load(file);
          }} />
        </label>
        <label>{t("csvText")}
          <textarea spellCheck={false} autoComplete="off" rows={4}
            placeholder={"email,name,language\ncustomer@example.test,Alex," + languages[0]}
            value={source} onChange={e => { changed(); setSource(e.target.value); }} />
        </label>
      </>}
      {(tooLarge || fileError) && <p role="alert">{t(fileError ?? "size")}</p>}
      <button type="button" className="small-button secondary-button" onClick={review}
        disabled={tooLarge || !!fileError || !(manual ? email : source).trim()}>{t("review")}</button>
    </div>
    {preview && <Review preview={preview} />}
    <div className="sv-actions sv-pagination">
      <button type="button" className="small-button" disabled={!canCreate} onClick={save}>{t("save")}</button>
    </div>
  </>;
}

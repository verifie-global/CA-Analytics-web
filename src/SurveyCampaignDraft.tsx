import { useMemo, useState } from "react";
import { customerText } from "./SurveyCustomers";
import { useI18n } from "./i18n";
import { surveyMessages } from "./surveyMessages";
import { campaignMessages } from "./surveyCampaignMessages";
import { surveyPageSize } from "./surveysApi";
import { PageControls } from "./SurveyCollectionData";
import {
  canDeliver, channelLabel, channels, destination, providerLabel, providerNames, setupMessage,
  type Campaign, type CampaignApi, type Channel, type Integrations, type Preview,
} from "./surveyCampaignApi";
import type { LocaleCode } from "./types";

export type Operation = <T>(send: () => Promise<T>, success: (data: T) => void, context?: Channel | "s3") => Promise<void>;

type Props = {
  api: CampaignApi; version: number; languages: LocaleCode[]; integrations: Integrations; onSaved: (campaign: Campaign) => void;
  run: Operation; onDirty: (dirty: boolean) => void; setBusy: (busy: boolean) => void;
};

const sizeLimit = 256 * 1024;
const field = (value: string) => '"' + value.trim().replaceAll('"', '""') + '"';

const labels = { email: "emailAddress", sms: "phoneNumber", push: "customer" } as const;
const examples = { email: "customer@example.test", sms: "+12025550123", push: "000132" };
const lengths = { email: 254, sms: 16, push: 128 };

function validKey(key: string) {
  return key.length <= 512 && /^[a-zA-Z0-9_. /-]+\.csv$/i.test(key) &&
    key.split("/").every(segment => segment && segment !== "." && segment !== ".." && segment.trim() === segment);
}

function Review({ preview, channel }: { preview: Preview; channel: Channel }) {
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
      {preview.recipients.slice(from, from + surveyPageSize).map(item => <li key={item[destination[channel]]}>
        <div><strong>{item[destination[channel]]}</strong>{item.name && <small>{item.name}</small>}</div>
        <span>{common(item.language)}</span>
      </li>)}
    </ul>
    <PageControls page={page} total={preview.total} change={change} />
  </section>;
}

export function SurveyCampaignDraft({ api, version, languages, integrations, onSaved, run, onDirty, setBusy }: Props) {
  const { locale } = useI18n();
  const t = campaignMessages(locale);
  const common = surveyMessages(locale);
  const [name, setName] = useState("");
  const [lifetime, setLifetime] = useState("7");
  const labelsQ = customerText(locale);
  const [skip, setSkip] = useState(true);
  const [apply, setApply] = useState(false);
  const [minutes, setMinutes] = useState("15");
  const [reminder, setReminder] = useState(false);
  const [days, setDays] = useState("3");
  const [channel, setChannel] = useState<Channel>("email");
  const providers = providerNames(integrations, channel);
  const [mode, setMode] = useState<"file" | "manual" | "s3">("file");
  const [s3Key, setKey] = useState("");
  const [source, setSource] = useState("");
  const [addresses, setAddresses] = useState({ email: "", sms: "", push: "" });
  const [recipient, setRecipient] = useState("");
  const [language, setLanguage] = useState(languages[0]);
  const [fileError, setFileError] = useState<"size" | "fileError">();
  const [preview, setPreview] = useState<Preview>();
  const address = addresses[channel];
  const sample = destination[channel] + ",name,language\n" + examples[channel] + ",Alex," + languages[0];
  const csv = mode === "manual" ? destination[channel] + ",name,language\n" +
    [address, recipient, language].map(field).join(",") : mode === "file" ? source : "";
  const tooLarge = useMemo(() => new TextEncoder().encode(csv).length > sizeLimit, [csv]);
  const canReview = mode === "s3" ? integrations.s3Ready && validKey(s3Key) :
    !tooLarge && !fileError && !!(mode === "manual" ? address : source).trim();
  const validReminder = !reminder || (Number.isInteger(+days) && +days >= 1 && +days < +lifetime);
  const canCreate = !!name.trim() && Number.isInteger(+lifetime) && +lifetime >= 1 && +lifetime <= 90 &&
    validReminder && (!apply || (Number.isInteger(+minutes) && +minutes >= 1 && +minutes <= 525600)) && preview && !preview.errors.length && preview.total > 0 &&
    preview.total === preview.recipients.length && (mode !== "s3" || !!preview.sourceVersion);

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
    if (!canReview) return;
    setPreview(undefined);
    void run(() => api.preview(version, channel, mode === "s3" ? { s3Key } : { csv }),
      setPreview, mode === "s3" ? "s3" : channel);
  }
  function save() {
    if (!canCreate) return;
    const fields = { name: name.trim(), surveyVersion: version, channel,
      ...(!skip && { skipQuarantined: false }), ...(apply && { quarantineMinutes: +minutes }),
      expiresInDays: +lifetime, reminderAfterDays: reminder ? +days : null };
    if (mode === "s3") {
      const sourceVersion = preview?.sourceVersion;
      if (!sourceVersion) return;
      // A changed object must be reviewed again. Never fall back to a local CSV.
      setPreview(undefined);
      void run(() => api.create({ ...fields, s3Key, sourceVersion }), onSaved, "s3");
    } else void run(() => api.create({ ...fields, csv }), onSaved, channel);
  }
  return <>
    <p>{t("draftHelp")}</p>
    <div className="sv-actions">
      <label className="sv-actions">{t("channelLabel")}
        <select value={channel} onChange={e => { changed(); setChannel(e.target.value as Channel); }}>
          {channels.map(key => <option key={key} value={key}>{t(channelLabel[key])}</option>)}
        </select>
      </label>
      {canDeliver(integrations, channel)
        ? <span className="sc-badge" data-status="sent">
          {providers.length === 1 ? providerLabel(providers[0], integrations, locale) + " · " : ""}{t("configured")}
        </span>
        : <small role="status">{t(setupMessage[channel])}</small>}
    </div>
          {providers.length > 1 && <small>{t("providerHelp")} {providers.map(name => providerLabel(name, integrations, locale)).join(", ")}</small>}
    {channel === "push" && <small>{t("pushIdentity")}</small>}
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
    <div className="sc-campaign-fields">
      <label><input type="checkbox" checked={skip} onChange={e => { onDirty(true); setSkip(e.target.checked); }} /> {labelsQ[1]}</label>
      <label><input type="checkbox" checked={apply} onChange={e => { onDirty(true); setApply(e.target.checked); }} /> {labelsQ[2]}</label>
      {apply && <label>{labelsQ[3]}<input type="number" required min={1} max={525600} value={minutes}
        onChange={e => { onDirty(true); setMinutes(e.target.value); }} /></label>}
    </div>
    {reminder && <small role={validReminder ? undefined : "alert"}>{t("reminderHelp")}</small>}
    <div className="sc-stack sc-question">
      <div className="sc-row">
        <h3>{t("recipients")}</h3>
        <div className="sv-actions">
          {(["file", "manual", "s3"] as const).map(option => {
            const active = option === mode;
            return <button type="button" key={option} aria-pressed={active}
              className={active ? "small-button" : "small-button secondary-button"}
              onClick={() => { if (!active) { changed(); setMode(option); } }}>{t(option)}</button>;
          })}
        </div>
      </div>
      {mode === "manual" ? <div className="sc-campaign-fields">
        <label>{t(labels[channel])}
          <input type={channel === "email" ? "email" : channel === "sms" ? "tel" : "text"}
            maxLength={lengths[channel]} autoComplete="off" value={address} placeholder={examples[channel]} required
            onChange={e => { changed(); setAddresses({ ...addresses, [channel]: e.target.value }); }} />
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
        <code className="sc-campaign-sample">{sample}</code>
        <small>{t("available")} · {languages.join(", ")}</small>
        {mode === "s3" ? integrations.s3Ready ? <>
          <label>{t("key")}
            <input type="text" value={s3Key} autoComplete="off" spellCheck={false} placeholder="campaigns/contacts.csv"
              aria-invalid={!!s3Key && !validKey(s3Key)} onChange={e => { changed(); setKey(e.target.value); }} />
          </label>
          <small role={s3Key && !validKey(s3Key) ? "alert" : undefined}>{t("keyHint")}</small>
        </> : <p role="status">{t("noS3")}</p> : <>
          <label>{t("chooseFile")}
            <input type="file" accept=".csv,text/csv" onChange={e => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void load(file);
            }} />
          </label>
          <label>{t("csvText")}
            <textarea spellCheck={false} autoComplete="off" rows={4}
              value={source} onChange={e => { changed(); setSource(e.target.value); }} />
          </label>
        </>}
      </>}
      {(tooLarge || fileError) && <p role="alert">{t(fileError ?? "size")}</p>}
      <button type="button" className="small-button secondary-button" onClick={review}
        disabled={!canReview}>{t("review")}</button>
    </div>
    {preview && <Review preview={preview} channel={channel} />}
    {mode === "s3" && preview && !preview.errors.length && !preview.sourceVersion &&
      <p role="alert">{t("sourceChanged")}</p>}
    <div className="sv-actions sv-pagination">
      <button type="button" className="small-button" disabled={!canCreate} onClick={save}>{t("save")}</button>
    </div>
    <details className="sc-response">
      <summary>{t("apiExample")}</summary>
      <pre className="sc-campaign-sample">{"POST " + api.root + "\n\n" + JSON.stringify({
        surveyVersion: version, channel, name: "Survey", skipQuarantined: skip, quarantineMinutes: apply ? +minutes : 0, expiresInDays: 7, reminderAfterDays: null,
        contacts: [{ [destination[channel]]: examples[channel], name: "Alex", language: languages[0] }],
      }, null, 2)}</pre>
    </details>
  </>;
}

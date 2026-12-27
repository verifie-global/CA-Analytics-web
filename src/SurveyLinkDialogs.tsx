import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "./i18n";
import { surveyMessages } from "./surveyMessages";
import { collectionMessages } from "./surveyCollectionMessages";
import { campaignMessages } from "./surveyCampaignMessages";
import { linkMessages } from "./surveyLinkManagementMessages";
import { CollectionData } from "./SurveyCollectionData";
import { PrivateLink } from "./SurveyLinksPanel";
import { visibleFields, type LinkDetails, type LinkRow, type managementApi } from "./surveyLinkManagementApi";
import type { IssuedLink } from "./surveyCollectionApi";

export type LinkDialog =
  | { mode: "details"; row: LinkRow }
  | { mode: "revoke"; ids: string[] }
  | { mode: "reissue"; id: string; version: number }
  | { mode: "issued"; issued: IssuedLink };

type Props = {
  dialog: LinkDialog; api: ReturnType<typeof managementApi>; campaigns: boolean; responses: boolean;
  busy: boolean; onDenied: (status: number) => void; close: () => void; confirm: (days: number) => void;
};

export function LinkTime({ value }: { value: string | null }) {
  const { intlLocale } = useI18n();
  if (!value) return <>—</>;
  const stamp = new Date(value);
  return <time dateTime={value}>
    <span>{stamp.toLocaleDateString(intlLocale, { dateStyle: "medium", timeZone: "UTC" })}</span>{" "}
    <span>{stamp.toLocaleTimeString(intlLocale, { timeStyle: "short", timeZone: "UTC" })}</span>
  </time>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}

const deliveryStatuses = ["pending", "sending", "sent", "reminding", "reminderFailed", "failed", "skipped",
  "submitted", "expired", "revoked", "cancelled"] as const;

function Details({ row, data, campaigns, responses }: {
  row: LinkRow; data: LinkDetails; campaigns: boolean; responses: boolean;
}) {
  const { locale } = useI18n();
  const t = linkMessages(locale);
  const common = surveyMessages(locale);
  const c = collectionMessages(locale);
  const campaign = campaignMessages(locale);
  const { delivery, answers } = data;
  const openedAt = data.openedAt ?? row.openedAt;
  const status = deliveryStatuses.find(key => key === delivery?.status);
  return <>
    <small>{t("utc")}</small>
    <dl>
      <Field label={t("link")}>{data.id}</Field>
      <Field label={c("version")}>v{data.version}</Field>
      <Field label={common("created")}><LinkTime value={data.createdAt} /></Field>
      {openedAt && <Field label={t("firstOpened")}><LinkTime value={openedAt} /></Field>}
      <Field label={c("expires")}><LinkTime value={data.expiresAt} /></Field>
      {data.submittedAt && <Field label={c("submitted")}><LinkTime value={data.submittedAt} /></Field>}
      {data.revokedAt && <Field label={c("revoked")}><LinkTime value={data.revokedAt} /></Field>}
      {data.language && <Field label={t("language")}>{data.language.toUpperCase()}</Field>}
      {campaigns && row.customer && <Field label={t("customer")}>
        <bdi data-channel={row.channel}>{row.customer}</bdi>
      </Field>}
      {campaigns && row.channel && <Field label={t("channel")}>{t(row.channel)}</Field>}
      {campaigns && visibleFields(responses).map(key => row[key] && <Field key={key} label={t(key)}>{row[key]}</Field>)}
    </dl>
    {campaigns && delivery && <>
      <h3>{t("delivery")}</h3>
      <dl>
        <Field label={t("status")}>{status ? campaign(status) : delivery.status}</Field>
        {delivery.provider && <Field label={campaign("provider")}>{delivery.provider}</Field>}
        {delivery.claimedAt && <Field label={t("claimed")}><LinkTime value={delivery.claimedAt} /></Field>}
        {delivery.sentAt && <Field label={campaign("sent")}><LinkTime value={delivery.sentAt} /></Field>}
        {delivery.remindedAt && <Field label={t("reminded")}><LinkTime value={delivery.remindedAt} /></Field>}
        {delivery.failureCode && <Field label={t("failure")}>{delivery.failureCode}</Field>}
      </dl>
    </>}
    {responses && answers && <>
      <h3>{c("responses")}</h3>
      {answers.length === 0 ? <p>{c("skipped")}</p> : <dl className="slm-answers">
        {answers.map((answer, index) => <Field label={answer.question} key={index}>{answer.answer}</Field>)}
      </dl>}
    </>}
  </>;
}

export function SurveyLinkDialog({ dialog, api, campaigns, responses, busy, close, confirm, onDenied }: Props) {
  const { locale } = useI18n();
  const common = surveyMessages(locale);
  const c = collectionMessages(locale);
  const t = linkMessages(locale);
  const modal = useRef<HTMLDialogElement>(null);
  const [days, setDays] = useState("7");
  const valid = Number.isInteger(+days) && +days >= 1 && +days <= 90;
  useLayoutEffect(() => {
    const el = modal.current!;
    if (el.showModal) el.showModal();
    else el.open = true;
    return () => el.close?.();
  }, []);

  const action = dialog.mode === "revoke" || dialog.mode === "reissue";
  const title = dialog.mode === "revoke" ? c("revoke") + " · " + dialog.ids.length :
    dialog.mode === "issued" ? c("links") : t(dialog.mode);
  return <dialog className="modal-card slm-dialog" aria-labelledby="slm-title" ref={modal}
    onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <div className="sc-stack">
      <h2 id="slm-title">{title}</h2>
      {dialog.mode === "details" && <CollectionData load={signal => api.details(dialog.row.id, signal)} onDenied={onDenied}>
        {data => <Details row={dialog.row} data={data} campaigns={campaigns} responses={responses} />}
      </CollectionData>}
      {dialog.mode === "issued" && <PrivateLink issued={dialog.issued} hide={close} />}
      {dialog.mode === "revoke" && <>
        <p>{dialog.ids.length === 1 ? c("confirmRevoke") : t("confirm")}</p>
        <div className="slm-ids">{dialog.ids.map(id => id.slice(0, 8)).join(" · ")}</div>
      </>}
      {dialog.mode === "reissue" && <>
        <p>{dialog.id.slice(0, 8)} · v{dialog.version}</p>
        <p>{t("reissueHelp")}</p>
        <label>{c("lifetime")}
          <input type="number" min="1" max="90" required value={days} disabled={busy} onChange={e => setDays(e.target.value)} />
        </label>
      </>}
      {dialog.mode !== "issued" && <div className="sv-actions">
        <button className="secondary-button small-button" disabled={busy} onClick={close}>
          {common(action ? "cancel" : "close")}
        </button>
        {action && <button className="small-button" disabled={busy || !valid} onClick={() => confirm(+days)}>
          {busy ? common("saving") : dialog.mode === "revoke" ? c("revoke") : c("create")}
        </button>}
      </div>}
    </div>
  </dialog>;
}

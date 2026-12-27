import { useEffect, useRef, useState } from "react";
import type { Translate } from "./AdminNavigation";
import "./pbxPartners.css";

type Carrier = "ucom" | "viva";
export type PartnerSubscription = { enabled: boolean; trialDays: number; audioMinutes: number; revision: string };
type SubscriptionUpdate = Omit<PartnerSubscription, "revision"> & { expectedRevision: string };
type Draft = { enabled: boolean; days: string; minutes: string };
type Partner = { partner: Carrier; configured: boolean; revision: string; updatedAt: string | null; subscription?: PartnerSubscription };
export type PartnerDirectory = { partners: Partner[]; smtpConfigured: boolean };
type Props = {
  data: PartnerDirectory;
  busy: boolean;
  locale: string;
  endpoint: string;
  t: Translate;
  dirty: { current: boolean };
  saveSubscription: (partner: Carrier, update: SubscriptionUpdate) => Promise<boolean>;
  save: (row: Partner, revoke: boolean) => Promise<string | undefined>;
  refresh: () => void;
};
const carriers = { ucom: "Ucom", viva: "Viva" };
const draftOf = (s: PartnerSubscription): Draft => ({
  enabled: s.enabled, days: String(s.trialDays), minutes: String(s.audioMinutes)
});

export function PbxPartners({ data, t, locale, busy, endpoint, save, refresh, dirty, saveSubscription }: Props) {
  const [selected, select] = useState<{ row: Partner; revoke: boolean }>();
  const [drafts, setDrafts] = useState<Partial<Record<Carrier,Draft>>>({});
  const [saved, setSaved] = useState<Carrier>();
  const editing = Object.keys(drafts).length > 0;
  function edit(partner: Carrier, draft?: Draft) {
    const next = { ...drafts };
    if (draft) next[partner] = draft;
    else delete next[partner];
    dirty.current = Object.keys(next).length > 0;
    setDrafts(next);
    setSaved(undefined);
  }
  const issue = t("Generate token", "Ստեղծել բանալի", "Создать токен");
  const rotate = t("Rotate token", "Փոխարինել բանալին", "Заменить токен");
  const revoke = t("Revoke token", "Չեղարկել բանալին", "Отозвать токен");
  return <div className="pbx-partners">
    <div className="pa-row">
      <h2>{t("PBX activation", "Ակտիվացում հեռախոսակայանից", "Активация через АТС")}</h2>
      {data.smtpConfigured && <span className="pa-badge active">{t("SMTP configured","SMTP-ն կարգավորված է","SMTP настроен")}</span>}
    </div>
    <p>{t("Defaults apply only to new companies. Trials start when the first administrator accepts the invitation and count calendar days in Yerevan. They never convert to paid subscriptions automatically.",
      "Կարգավորումները վերաբերում են միայն նոր ընկերություններին։ Փորձաշրջանը սկսվում է, երբ առաջին ադմինիստրատորն ընդունում է հրավերը։ Օրերը հաշվվում են Երևանի ժամանակով՝ օրացուցային օրերով։ Վճարովի բաժանորդագրությունն ինքնաշխատ չի միանում։",
      "Настройки действуют только для новых компаний. Пробный период начинается, когда первый администратор принимает приглашение. Срок считается в календарных днях по ереванскому времени. Автоматического перехода на платную подписку нет.")}</p>
    {!data.smtpConfigured && <p role="alert">{t("Configure SMTP for Company 1 to send invitations.",
      "Հրավերներ ուղարկելու համար կարգավորեք առաջին ընկերության SMTP-ն։",
      "Для отправки приглашений настройте SMTP компании 1.")}</p>}
    <div className="pbx-carriers">
      {data.partners.map(row => <section className="pbx-carrier" role="group" aria-label={carriers[row.partner]} key={row.partner}>
        <h3>{carriers[row.partner]}</h3>
        {row.subscription ? <DefaultSubscription t={t} busy={busy} value={row.subscription}
          draft={drafts[row.partner]} saved={saved===row.partner}
          change={draft=>edit(row.partner,draft)}
          submit={async update=>{
            if (await saveSubscription(row.partner,update)) {
              edit(row.partner);
              setSaved(row.partner);
            }
          }}/> : <p role="alert">{t("Refresh to load subscription defaults.",
            "Թարմացրեք էջը՝ բաժանորդագրության կարգավորումները բեռնելու համար։",
            "Обновите страницу для загрузки настроек подписки.")}</p>}
        <div className="pa-row pbx-key">
          <div>
            <div className="pa-actions">
              <b>{t("API token","API բանալի","Токен API")}</b>
              <span className={"pa-badge "+(row.configured ? "active" : "pending")}>
                {row.configured ? t("Active","Ակտիվ","Активен") : t("No token","Բանալի չկա","Нет токена")}
              </span>
            </div>
            {row.updatedAt && <small>{t("Last changed","Վերջին փոփոխությունը","Изменено")} · <time dateTime={row.updatedAt}>
              {new Date(row.updatedAt).toLocaleString(locale,{ dateStyle: "medium", timeStyle: "short" })}
            </time></small>}
          </div>
          <div className="pa-actions">
            <button type="button" disabled={busy || editing}
              onClick={() => select({ row, revoke:false })}>{row.configured ? rotate : issue}</button>
            {row.configured && <button type="button" className="pa-danger" disabled={busy || editing}
              onClick={() => select({ row, revoke:true })}>{revoke}</button>}
          </div>
        </div>
      </section>)}
    </div>
    {editing && <small>{t("Save or discard your changes before managing tokens.",
      "Բանալիները կառավարելուց առաջ պահպանեք կամ չեղարկեք փոփոխությունները։",
      "Сохраните или отмените изменения, прежде чем управлять токенами.")}</small>}
    <div className="pbx-guide">
      <b>{t("Partner API","Գործընկերների API","API партнёра")}</b>
      <code dir="ltr">POST {endpoint}</code>
      <code dir="ltr">Authorization: Bearer &lt;token&gt;</code>
      <code dir="ltr">Content-Type: application/json</code>
      <code dir="ltr">{'{"pbxCompanyId":"pbx-123","companyName":"Example","email":"admin@example.com"}'}</code>
      <p>{t("Send this request from the PBX server. Use a stable company ID and the administrator’s email.",
        "Հարցումն ուղարկեք հեռախոսակայանի սերվերից։ Օգտագործեք ընկերության մշտական ID-ն և ադմինիստրատորի էլ. հասցեն։",
        "Отправьте запрос с сервера АТС. Укажите постоянный ID компании и электронную почту администратора.")}</p>
    </div>
    {selected && <TokenDialog {...selected} t={t} busy={busy} save={save}
      action={selected.revoke ? revoke : selected.row.configured ? rotate : issue}
      close={changed => { select(undefined); if (changed) refresh(); }}/>}
  </div>;
}

function DefaultSubscription({ t, busy, value, draft, saved, change, submit }: Pick<Props, "t" | "busy"> & {
  value: PartnerSubscription; draft?: Draft; saved: boolean;
  change: (draft?: Draft) => void; submit: (update: SubscriptionUpdate) => Promise<void>;
}) {
  const initial = draftOf(value);
  const fields = draft ?? initial;
  const days = Number(fields.days);
  const minutes = Number(fields.minutes);
  const invalidDays = !Number.isInteger(days) || days < 1 || days > 365;
  const invalidMinutes = !Number.isInteger(minutes) || minutes < 1 || minutes > 100000;
  const invalid = fields.enabled && (invalidDays || invalidMinutes);
  function update(patch: Partial<Draft>) {
    const next = { ...fields, ...patch };
    change(next.enabled===initial.enabled && next.days===initial.days && next.minutes===initial.minutes ? undefined : next);
  }
  return <form className="pbx-defaults" onSubmit={e=>{
    e.preventDefault();
    if (!draft || busy || invalid) return;
    void submit({
      enabled: fields.enabled,
      trialDays: fields.enabled ? days : value.trialDays,
      audioMinutes: fields.enabled ? minutes : value.audioMinutes,
      expectedRevision: value.revision
    });
  }}>
    <label>{t("Default subscription","Սկզբնական բաժանորդագրություն","Подписка по умолчанию")}
      <select value={fields.enabled ? "trial" : "none"} disabled={busy}
        onChange={e=>update({enabled:e.target.value==="trial"})}>
        <option value="trial">{t("Call Analytics free trial","Զանգերի վերլուծության անվճար փորձաշրջան","Бесплатный пробный период аналитики звонков")}</option>
        <option value="none">{t("No automatic subscription","Առանց ինքնաշխատ բաժանորդագրության","Без автоматической подписки")}</option>
      </select>
    </label>
    {fields.enabled ? <div className="pbx-limits">
      <label>{t("Trial days","Փորձաշրջան (օր)","Срок в днях")}
        <input type="number" min={1} max={365} required disabled={busy} value={fields.days}
          aria-invalid={invalidDays} onChange={e=>update({days:e.target.value})}/>
      </label>
      <label>{t("Total trial minutes","Ընդհանուր րոպեներ","Всего минут")}
        <input type="number" min={1} max={100000} required disabled={busy} value={fields.minutes}
          aria-invalid={invalidMinutes} onChange={e=>update({minutes:e.target.value})}/>
      </label>
    </div> : <p>{t("New companies receive an invitation. An owner assigns a subscription manually.",
      "Նոր ընկերությունները ստանում են հրավեր։ Բաժանորդագրությունը նշանակում է հարթակի սեփականատերը։",
      "Новые компании получают приглашение. Владелец назначает подписку вручную.")}</p>}
    {invalid && <p role="alert">{t("Enter whole numbers from 1 to 365 days and 1 to 100,000 minutes.",
      "Մուտքագրեք ամբողջ թվեր՝ 1–365 օր և 1–100 000 րոպե։",
      "Введите целые числа от 1 до 365 дней и от 1 до 100 000 минут.")}</p>}
    <div className="pa-actions">
      <button type="submit" className="pa-primary" disabled={busy || !draft || invalid}>
        {t("Save defaults","Պահպանել կարգավորումները","Сохранить настройки")}
      </button>
      {draft && <button type="button" disabled={busy} onClick={()=>change()}>
        {t("Discard changes","Չեղարկել փոփոխությունները","Отменить изменения")}
      </button>}
      {saved && <span role="status">{t("Saved","Պահպանված է","Сохранено")}</span>}
    </div>
  </form>;
}

// The generated secret lives only in this mounted dialog. Closing, locking or navigating drops it.
function TokenDialog({ row, revoke, t, busy, save, action, close }: Pick<Props, "t" | "busy" | "save"> & {
  row: Partner; revoke: boolean; action: string; close: (changed: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [token, showToken] = useState("");
  const [copied, setCopied] = useState<"ok" | "failed">();
  const dismiss = () => close(!!token);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  async function confirm() {
    const value = await save(row, revoke);
    if (value) showToken(value);
    else close(false);
  }
  async function copy() {
    try { await navigator.clipboard.writeText(token); setCopied("ok"); }
    catch { setCopied("failed"); }
  }
  const closeLabel = t("Close", "Փակել", "Закрыть");
  return <dialog ref={dialog} aria-labelledby="pbx-token-title"
    onCancel={e => { e.preventDefault(); if (!busy) dismiss(); }}>
    <div className="pa-row">
      <h2 id="pbx-token-title">{carriers[row.partner]} · {token ? t("API token","API բանալի","Токен API") : action}</h2>
      <button type="button" className="pa-close" aria-label={closeLabel} onClick={dismiss} disabled={busy}>×</button>
    </div>
    {token ? <>
      <p>{t("Save this token now. You can only see it once. Share it securely with this carrier.",
        "Պահպանեք բանալին հիմա։ Այն ցուցադրվում է միայն մեկ անգամ։ Ապահով եղանակով փոխանցեք այն այս օպերատորին։",
        "Сохраните токен сейчас. Он отображается один раз. Передайте его этому оператору по защищённому каналу.")}</p>
      <code className="pbx-token" dir="ltr">{token}</code>
      {copied === "failed" && <p role="alert">{t("Select and copy the token manually.", "Ընտրեք և պատճենեք բանալին ձեռքով։", "Выделите и скопируйте токен вручную.")}</p>}
      <div className="pa-actions">
        <button type="button" onClick={dismiss}>{t("Done","Պատրաստ է","Готово")}</button>
        <button type="button" className="pa-primary" onClick={copy}>
          {copied === "ok" ? t("Copied","Պատճենված է","Скопировано") : t("Copy token","Պատճենել բանալին","Скопировать токен")}
        </button>
      </div>
    </> : <>
      <p>{revoke ? t("This token will stop working immediately. New requests will fail until you issue a replacement.",
        "Բանալին անմիջապես կդադարի գործել։ Նոր հարցումները չեն ընդունվի մինչև նոր բանալի ստեղծելը։",
        "Токен сразу перестанет действовать. Новые запросы не пройдут до выпуска нового токена.") :
        row.configured ? t("The current token will stop working immediately. Update the PBX server with the new token.",
          "Հին բանալին անմիջապես կդադարի գործել։ Թարմացրեք բանալին հեռախոսակայանի սերվերում։",
          "Текущий токен сразу перестанет действовать. Обновите токен на сервере АТС.") :
        t("The token will appear once. Save it in a secure place.",
          "Բանալին կցուցադրվի մեկ անգամ։ Պահեք այն ապահով տեղում։",
          "Токен появится один раз. Сохраните его в безопасном месте.")}</p>
      <div className="pa-actions">
        <button type="button" disabled={busy} onClick={dismiss}>{t("Cancel","Չեղարկել","Отмена")}</button>
        <button type="button" disabled={busy} className={revoke ? "pa-danger" : "pa-primary"} onClick={confirm}>{action}</button>
      </div>
    </>}
  </dialog>;
}

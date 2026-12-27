import { useEffect, useRef, useState } from "react";
import type { Translate } from "./AdminNavigation";

type Partner = { partner: "ucom" | "viva"; configured: boolean; revision: string; updatedAt: string | null };
export type PartnerDirectory = { partners: Partner[]; smtpConfigured: boolean };
type Props = {
  data: PartnerDirectory;
  busy: boolean;
  locale: string;
  endpoint: string;
  t: Translate;
  save: (row: Partner, revoke: boolean) => Promise<string | undefined>;
  refresh: () => void;
};
const carriers = { ucom: "Ucom", viva: "Viva" };

export function PbxPartners({ data, t, locale, busy, endpoint, save, refresh }: Props) {
  const [selected, select] = useState<{ row: Partner; revoke: boolean }>();
  const issue = t("Generate token", "Ստեղծել բանալի", "Создать токен");
  const rotate = t("Rotate token", "Փոխարինել բանալին", "Заменить токен");
  const revoke = t("Revoke token", "Չեղարկել բանալին", "Отозвать токен");
  return <div className="pbx-partners">
    <div className="pa-row">
      <h2>{t("PBX activation", "Ակտիվացում հեռախոսակայանից", "Активация через АТС")}</h2>
      {data.smtpConfigured && <span className="pa-badge active">{t("SMTP configured","SMTP-ն կարգավորված է","SMTP настроен")}</span>}
    </div>
    <p>{t("Each carrier uses its own token to request a company invitation from its PBX.",
      "Յուրաքանչյուր օպերատոր իր բանալիով կարող է հեռախոսակայանից ընկերության հրավեր խնդրել։",
      "Каждый оператор использует свой токен для запроса приглашений через АТС.")}</p>
    {!data.smtpConfigured && <p role="alert">{t("Configure SMTP for Company 1 to send invitations.",
      "Հրավերներ ուղարկելու համար կարգավորեք առաջին ընկերության SMTP-ն։",
      "Для отправки приглашений настройте SMTP компании 1.")}</p>}
    <div>
      {data.partners.map(row => <div className="pa-row pa-entry" role="group" aria-label={carriers[row.partner]} key={row.partner}>
        <div>
          <div className="pa-actions"><b>{carriers[row.partner]}</b>
            <span className={"pa-badge "+(row.configured ? "active" : "pending")}>
              {row.configured ? t("Active","Ակտիվ","Активен") : t("No token","Բանալի չկա","Нет токена")}
            </span>
          </div>
          {row.updatedAt && <small>{t("Last changed","Վերջին փոփոխությունը","Изменено")} · <time dateTime={row.updatedAt}>
            {new Date(row.updatedAt).toLocaleString(locale,{ dateStyle: "medium", timeStyle: "short" })}
          </time></small>}
        </div>
        <div className="pa-actions">
          <button type="button" className={row.configured ? "" : "pa-primary"} disabled={busy}
            onClick={() => select({ row, revoke:false })}>{row.configured ? rotate : issue}</button>
          {row.configured && <button type="button" className="pa-danger" disabled={busy}
            onClick={() => select({ row, revoke:true })}>{revoke}</button>}
        </div>
      </div>)}
    </div>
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

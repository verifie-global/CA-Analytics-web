import { useEffect, useState, type FormEvent } from "react";
import { AuthenticatorSetup } from "./AuthenticatorSetup";
import { useI18n } from "./i18n";
import type { AppSettings } from "./types";

type Props = { settings: AppSettings; onChanged: () => void; onUnauthorized: () => void };
type Setup = { key: string; enrollment: string };

export function SignInMfa({ settings, onChanged, onUnauthorized }: Props) {
  const { locale } = useI18n();
  const t = (en: string, hy: string, ru: string) => ({ en, hy, ru })[locale];
  const [enabled, setEnabled] = useState<boolean>();
  const [editing, setEditing] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<Setup>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const url = settings.baseUrl.replace(/\/+$/, "") + "/api/auth/mfa";
  const authorization = "Bearer " + settings.accessToken;
  const unavailable = t("MFA is unavailable. Reload to retry.", "MFA-ն անհասանելի է։ Թարմացրեք էջը։", "MFA недоступна. Обновите страницу.");
  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { headers: { authorization }, signal: controller.signal, cache: "no-store" })
      .then(async r => {
        if (r.status === 401) return onUnauthorized();
        if (!r.ok) throw new Error();
        const data = await r.json();
        if (typeof data.enabled !== "boolean") throw new Error();
        if (!controller.signal.aborted) setEnabled(data.enabled);
      }).catch(() => { if (!controller.signal.aborted) setError(unavailable); });
    return () => controller.abort();
  }, [url, authorization]);

  function cancel() {
    setEditing(false);
    setPassword("");
    setCode("");
    setSetup(undefined);
    setError("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    const action = enabled ? "disable" : setup ? "enable" : "setup";
    try {
      const r = await fetch(url + "/" + action, {
        method: "POST", headers: { authorization, "Content-Type": "application/json" },
        body: JSON.stringify({ password, code, enrollment: setup?.enrollment }),
      });
      if (r.status === 401) return onUnauthorized();
      if (r.status === 400 || r.status === 409) {
        cancel();
        setError(t("Setup expired or changed. Reload and start again.", "Թարմացրեք էջը և սկսեք նորից։", "Обновите страницу и начните заново."));
      } else if (r.status === 429) {
        cancel();
        setError(t("Try again in 10 minutes.", "Փորձեք կրկին 10 րոպեից։", "Повторите через 10 минут."));
      } else if (r.status === 403) {
        setError(t("Check your password and use a fresh code.", "Ստուգեք գաղտնաբառը և օգտագործեք նոր կոդ։", "Проверьте пароль и используйте новый код."));
      } else if (!r.ok) setError(unavailable);
      else if (action === "setup") setSetup(await r.json());
      else { cancel(); onChanged(); }
    } catch { setError(unavailable); }
    finally { setBusy(false); setCode(""); }
  }

  const actionLabel = enabled ? t("Disable MFA","Անջատել MFA-ն","Отключить MFA") : t("Enable MFA","Միացնել MFA-ն","Включить MFA");
  return <section className="account-card" aria-labelledby="mfa-heading" style={{ marginBottom: 20 }}>
    <h3 id="mfa-heading">{t("Sign-in MFA","Մուտքի MFA","MFA при входе")}</h3>
    {enabled !== undefined && <p>{enabled
      ? t("On · Sign-in requires your password and an authenticator code.", "Միացված է։ Մուտքի համար անհրաժեշտ են գաղտնաբառ և կոդ։", "Включена. Для входа нужны пароль и код из приложения.")
      : t("Off · Add a second step with Google Authenticator or another authenticator app.", "Անջատված է։ Ավելացրեք երկրորդ քայլ Google Authenticator-ի միջոցով։", "Отключена. Добавьте второй шаг через Google Authenticator или другое приложение.")}</p>}
    {error && <div className="form-message error-message" role="alert">{error}</div>}
    {enabled !== undefined && (!editing ? <button type="button" onClick={() => setEditing(true)}>{actionLabel}</button> :
      <form onSubmit={submit} className="grid-form password-form">
        <label className="full-width">{t("Current password","Ընթացիկ գաղտնաբառ","Текущий пароль")}
          <input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} />
        </label>
        {setup && <div className="full-width pa" style={{ minWidth: 0 }}>
          <AuthenticatorSetup signin secret={setup.key} userId={settings.companyId + "-" + settings.userId} t={t} />
        </div>}
        {(enabled || setup) && <label className="full-width">{t("6-digit authenticator code","Նույնականացման վեցանիշ կոդ","Код из приложения (6 цифр)")}
          <input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e => setCode(e.target.value)} />
        </label>}
        <small className="full-width">{t("Changing MFA signs you out on all devices. Use a new code when signing back in.", "Փոփոխությունից հետո նորից մուտք գործեք բոլոր սարքերում՝ նոր կոդով։", "Изменение MFA завершит все сеансы. При входе используйте новый код.")}</small>
        <div className="password-form-actions full-width">
          <button disabled={busy} type="submit">{enabled || setup ? actionLabel : t("Show QR code","Ցույց տալ QR կոդը","Показать QR-код")}</button>
          <button disabled={busy} type="button" className="secondary" onClick={cancel}>{t("Cancel","Չեղարկել","Отмена")}</button>
        </div>
      </form>)}
  </section>;
}

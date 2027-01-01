import { useEffect, useRef, useState, type FormEvent } from "react";
import type { LocaleCode } from "./types";
import "./companyActivation.css";

type Props = { token: string; baseUrl: string };
type Preview = {
  companyName: string; fullName?: string | null; locale: string; expiresAt: string;
  agreementRequired: boolean; agreementVersion: string | null; contractVersion: number | null;
  timeZone?: string | null; services?: string[] | null;
  partner?: string | null; plan: string | null; trialDays: number | null; audioMinutes: number | null;
};
type Agreement = {
  version: string; language: LocaleCode; effectiveDate: string; title: string; acceptance: string;
  sections: { heading: string; paragraphs: string[] }[];
};
export type AgreementRecord = {
  agreementVersion?: string | null;
  agreementAcceptedAt?: string | null;
  agreementLanguage?: LocaleCode | null;
};
type Result = AgreementRecord & { companyId: number; email: string; signerName?: string; receiptId?: string; agreementDigest?: string };

const languages = { hy: "Հայերեն", en: "English", ru: "Русский" };
const translate = (locale: LocaleCode) => (en: string, hy: string, ru: string) => locale === "hy" ? hy : locale === "ru" ? ru : en;
function localeCode(value: string): LocaleCode {
  const lang = value?.slice(0, 2).toLowerCase();
  return lang === "hy" || lang === "ru" ? lang : "en";
}

function formatDate(value: string, locale: LocaleCode, onlyDate = false) {
  return new Intl.DateTimeFormat(locale, onlyDate
    ? { dateStyle: "medium", timeZone: "UTC" }
    : { dateStyle: "medium", timeStyle: "long" }).format(new Date(value));
}

export function AgreementReceipt({ record, locale }: { record: AgreementRecord; locale: LocaleCode }) {
  const { agreementVersion, agreementLanguage, agreementAcceptedAt } = record;
  if (!agreementVersion || !agreementAcceptedAt) return null;
  return <p className="company-accepted" data-i18n-skip>
    {translate(locale)("Agreement accepted", "Պայմանագիրն ընդունվել է", "Договор принят")} · v{agreementVersion}
    {agreementLanguage && " · " + languages[agreementLanguage]} · <time dateTime={agreementAcceptedAt}>
      {formatDate(agreementAcceptedAt, locale)}
    </time>
  </p>;
}

async function request<T>(url: string, body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    signal, cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
    ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {})
  });
  if (!response.ok) throw new Error((await response.json().catch(() => null))?.code || "failed");
  return response.json();
}

function downloadCopy(lines: string[], agreement: Agreement) {
  const blob = new Blob(["\uFEFF", lines.join("\r\n\r\n")], { type: "text/plain;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "SatisfAI-" + agreement.version + "-" + agreement.language + ".txt";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

const initialDetails = { taxId: "", position: "", authority: "", registrationNumber: "", registeredAddress: "" };
type Details = typeof initialDetails;
function detailLabels(t: ReturnType<typeof translate>): Details {
  return {
    taxId: t("Company tax ID", "Ընկերության ՀՎՀՀ", "ИНН компании"),
    position: t("Job title", "Պաշտոն", "Должность"),
    authority: t("Basis of authority (charter or mandate)", "Լիազորության հիմք (կանոնադրություն կամ լիազորագիր)", "Основание полномочий (устав или доверенность)"),
    registrationNumber: t("Registration number", "Գրանցման համար", "Регистрационный номер"),
    registeredAddress: t("Registered address", "Իրավաբանական հասցե", "Юридический адрес")
  };
}

function AgreementReader({ preview, agreement, result, details }: {
  preview: Preview; agreement: Agreement; result?: Result; details?: Details
}) {
  const body = useRef<HTMLDivElement>(null);
  const locale = agreement.language;
  const t = translate(locale);
  const meta = t("Version", "Տարբերակ", "Версия") + " " + agreement.version + " · " +
    formatDate(agreement.effectiveDate, locale, true) + " · " + languages[locale];
  const services: Record<string, string> = {
    analytics: "Call Analytics", voice: "Voice Agents", api: "Agent Studio API", widget: "Web widget",
    autoQa: "AutoQA", alerts: t("Alerts", "Ահազանգեր", "Оповещения"),
    knowledge: t("Knowledge checks", "Գիտելիքի ստուգումներ", "Проверка знаний"),
    workflows: t("Workflows", "Աշխատանքային հոսքեր", "Рабочие процессы")
  };
  const labels = detailLabels(t);
  const identity = details ? (Object.keys(details) as (keyof Details)[]).filter(key => details[key].trim())
    .map(key => labels[key] + " — " + details[key].trim()) : [];
  const order = [
    preview.companyName,
    preview.partner && !preview.plan?.toLowerCase().startsWith(preview.partner.toLowerCase()) && preview.partner,
    preview.plan || t("Account setup only", "Միայն հաշվի ստեղծում", "Только создание аккаунта"),
    preview.contractVersion ? t("Order version", "Պատվերի տարբերակ", "Версия заказа") + " " + preview.contractVersion : null,
    preview.trialDays ? t("Free trial (days)", "Անվճար փորձաշրջան (օր)", "Пробный период (дней)") + " " + preview.trialDays : null,
    preview.audioMinutes != null ? t("Audio minutes", "Ձայնանյութի րոպեներ", "Минуты аудио") + " " + preview.audioMinutes : null,
    preview.timeZone,
    preview.services?.map(code => services[code]).filter(Boolean).join(", "),
    preview.trialDays ? t("No charge or automatic paid conversion", "Առանց վճարի և վճարովի ավտոմատ անցման", "Без оплаты и автоматического перехода на платный тариф")
      : t("Activation creates no charge", "Ակտիվացումն անվճար է", "Активация бесплатна")
  ].filter(Boolean).join(" · ");
  const scope = !details ? [] : [
    preview.trialDays
      ? t("This PBX trial starts on acceptance. The minutes cover the entire trial. No add-ons are included.",
          "PBX փորձաշրջանը սկսվում է ընդունման օրը։ Րոպեները ամբողջ փորձաշրջանի համար են։ Հավելումներ ներառված չեն։",
          "Пробный период АТС начинается при акцепте. Минуты даны на весь срок. Дополнительные услуги не включены.")
      : preview.plan
        ? t("Your assigned subscription keeps its separately agreed terms.",
            "Ձեր բաժանորդագրության առանձին համաձայնեցված պայմանները պահպանվում են։",
            "Ранее согласованные условия вашей подписки сохраняются.")
        : t("This invitation opens an account only. No plan or trial starts.",
            "Այս հրավերով ստեղծվում է միայն հաշիվ։ Փաթեթ կամ փորձաշրջան չի ակտիվացվում։",
            "Приглашение открывает только учётную запись. Тариф и пробный период не активируются."),
    t("No payment, overage or renewal is authorised. Complete Annex 3 before using real personal data.",
      "Վճարում, գերածախս կամ երկարաձգում չի հաստատվում։ Մինչև իրական անձնական տվյալներ օգտագործելը լրացրեք Հավելված 3-ը։",
      "Оплата, превышение лимита и продление не разрешаются. До использования реальных персональных данных оформите Приложение 3.")
  ];
  const terms = [
    agreement.title, meta, order, ...scope, ...identity,
    ...agreement.sections.flatMap(section => [section.heading, ...section.paragraphs]),
    agreement.acceptance
  ];
  const signature = result?.agreementAcceptedAt
    ? [[result.signerName, result.email, "ID " + result.companyId].filter(Boolean).join(" · "),
        t("Accepted", "Ընդունված է", "Принято") + " " + result.agreementAcceptedAt,
        ...(result.receiptId ? [t("Receipt", "Ստացական", "Квитанция") + " " + result.receiptId] : []),
        ...(result.agreementDigest ? ["SHA-256 " + result.agreementDigest] : [])]
    : [];
  return <article className="company-document" aria-labelledby="agreement-title">
    <header>
      <h2 id="agreement-title">{agreement.title}</h2>
      <p>{meta}</p>
      <div className="company-document-tools">
        <button type="button" onClick={() => downloadCopy([...terms, ...signature], agreement)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></svg>
          {t("Download copy", "Ներբեռնել պատճենը", "Скачать копию")}
        </button>
        <button type="button" onClick={() => window.print()}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zM17 11h1"/></svg>
          {t("Print", "Տպել", "Печать")}
        </button>
      </div>
      {details && <select className="company-jump" value="" aria-label={t("Go to section", "Անցնել բաժնին", "Перейти к разделу")}
        onChange={event => {
          const region = body.current;
          if (!region || !event.target.value) return;
          const target = region.querySelectorAll("h3")[Number(event.target.value)];
          region.scrollTop = target ? region.scrollTop + target.getBoundingClientRect().top - region.getBoundingClientRect().top - 12 : 0;
          region.focus({preventScroll: true});
        }}>
        <option value="" disabled>{t("Sections and annexes", "Բաժիններ և հավելվածներ", "Разделы и приложения")}</option>
        <option value="-1">{t("Your order", "Ձեր պատվերը", "Ваш заказ")}</option>
        {agreement.sections.map((section, i) => <option key={i} value={i}>{section.heading}</option>)}
      </select>}
    </header>
    <div ref={body} className="company-terms" role="region" tabIndex={0} aria-labelledby="agreement-title">
      <p className="company-order">{[order, ...scope].join("\n")}</p>
      {identity.length > 0 && <p className="company-identity">{identity.join("\n")}</p>}
      {agreement.sections.map((section, i) => <section key={i}>
        <h3>{section.heading}</h3>
        {section.paragraphs.map((text, j) => <p key={j}>{text}</p>)}
      </section>)}
      <div className="company-statement">
        <p>{agreement.acceptance}</p>
        {signature.map(line => <p key={line}>{line}</p>)}
      </div>
    </div>
  </article>;
}

function validAgreement(data: Agreement, preview: Preview, locale: LocaleCode) {
  return data.version === preview.agreementVersion && data.language === locale &&
    typeof data.title === "string" && !!data.title.trim() && typeof data.acceptance === "string" &&
    !!data.acceptance.trim() && Number.isFinite(Date.parse(data.effectiveDate)) &&
    Array.isArray(data.sections) && data.sections.length > 0 && (data.version !== "2.0" || data.sections.length === 16) &&
    data.sections.every(section => typeof section.heading === "string" && !!section.heading.trim() && Array.isArray(section.paragraphs) &&
      section.paragraphs.length && section.paragraphs.every(line => typeof line === "string" && !!line.trim()));
}

export function InvitationPage(props: Props) {
  return <Activation key={props.baseUrl + ":" + props.token} {...props}/>;
}

function Activation({ token, baseUrl }: Props) {
  const api = baseUrl.replace(/\/+$/, "") + "/api/platform";
  const [preview, setPreview] = useState<Preview>();
  const [agreement, setAgreement] = useState<Agreement>();
  const [accepted, setAccepted] = useState(false);
  const [preference, setPreference] = useState<LocaleCode>();
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const locale = preference ?? localeCode(preview?.locale || navigator.language);
  const t = translate(locale);
  const required = preview?.agreementRequired;
  const v2 = required && preview.agreementVersion === "2.0";
  const [details, setDetails] = useState(initialDetails);
  const labels = detailLabels(t);
  const detailsValid = !v2 || (/[\p{L}\p{N}]/u.test(details.taxId) && !!details.position.trim() && !!details.authority.trim());
  const eligible = detailsValid && !!preview && (!required || (!!agreement && accepted && agreement.language === locale));

  useEffect(() => {
    window.history.replaceState(null, "", window.location.pathname);
    const control = new AbortController();
    request<Preview>(api + "/invitations/preview", { token }, control.signal).then(data => {
      if (control.signal.aborted) return;
      if (typeof data.agreementRequired !== "boolean" || !data.companyName || !Number.isFinite(Date.parse(data.expiresAt)) ||
          (data.agreementRequired && (!data.agreementVersion || !Number.isInteger(data.contractVersion)))) throw new Error("failed");
      setPreview(data);
    }).catch(e => { if (!control.signal.aborted) setLoadError(e.message || "failed"); });
    return () => control.abort();
  }, [api, token, attempt]);

  useEffect(() => {
    if (!preview?.agreementRequired || !preview.agreementVersion) return;
    const control = new AbortController();
    request<Agreement>(api + "/agreement/" + encodeURIComponent(preview.agreementVersion) + "/" + locale, undefined, control.signal)
      .then(data => {
        if (control.signal.aborted) return;
        if (!validAgreement(data, preview, locale)) throw new Error("agreement");
        setAgreement(data);
      })
      .catch(() => { if (!control.signal.aborted) setLoadError("agreement"); });
    return () => control.abort();
  }, [api, preview, locale]);

  function detailInput(key: keyof Details, optional = false) {
    return <label>{labels[key]}
      <input name={key} required={!optional} disabled={busy} maxLength={key === "taxId" ? 40 : 200}
        value={details[key]} onChange={event => {
          setAccepted(false);
          setDetails({ ...details, [key]: event.target.value });
        }}/>
    </label>;
  }

  function refresh(reason = "") {
    setPreview(undefined);
    setAgreement(undefined);
    setAccepted(false);
    setLoadError("");
    setError(reason);
    setAttempt(n => n + 1);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !preview || !eligible || result) return;
    const form = new FormData(e.currentTarget);
    const fullName = String(form.get("fullName") ?? "").trim();
    if (required && !fullName) return setError("details");
    if (form.get("password") !== form.get("confirm")) return setError("mismatch");
    setBusy(true);
    setError("");
    try {
      const response = await request<Result>(api + "/accept-invitation", {
        token, password: form.get("password"), fullName: fullName || undefined,
        ...(required && agreement ? {
          agreementAccepted: true, agreementVersion: agreement.version, agreementLanguage: agreement.language,
          companyName: preview.companyName, contractVersion: preview.contractVersion,
          ...(v2 ? {
            taxId: details.taxId.trim(), position: details.position.trim(), authority: details.authority.trim(),
            registrationNumber: details.registrationNumber.trim() || undefined,
            registeredAddress: details.registeredAddress.trim() || undefined
          } : {})
        } : {})
      });
      setResult({ ...response, signerName: fullName });
    } catch (e) {
      const code = (e as Error).message;
      if (code === "agreement_changed" || code === "agreement_required") refresh(code);
      else setError(code || "failed");
    } finally { setBusy(false); }
  }

  const submitTitle = !required ? t("Activate account", "Ակտիվացնել հաշիվը", "Активировать")
    : preview?.trialDays ? t("Start free trial", "Սկսել անվճար փորձաշրջանը", "Начать бесплатный пробный период")
    : t("Activate company", "Ակտիվացնել ընկերությունը", "Активировать компанию");
  const messages: Record<string, string> = {
    expired: t("This link is unavailable. Request a new invitation.", "Հղումն անհասանելի է։ Խնդրեք նոր հրավեր։", "Ссылка недоступна. Запросите новое приглашение."),
    mismatch: t("Passwords do not match.", "Գաղտնաբառերը չեն համընկնում։", "Пароли не совпадают."),
    details: t("Check your name and password.", "Ստուգեք անունն ու գաղտնաբառը։", "Проверьте имя и пароль."),
    agreement: t("The agreement could not be loaded. Try again.", "Չհաջողվեց բեռնել պայմանագիրը։ Կրկին փորձեք։", "Не удалось загрузить договор. Повторите попытку."),
    representative_required: t("Check your company tax ID, title and authority.", "Ստուգեք ՀՎՀՀ-ն, պաշտոնն ու լիազորության հիմքը։", "Проверьте ИНН, должность и основание полномочий."),
    agreement_required: t("You must accept the agreement to activate your company.", "Ընկերությունն ակտիվացնելու համար ընդունեք պայմանագիրը։", "Для активации компании примите договор."),
    agreement_changed: t("The terms or company details changed. Review them again before accepting.", "Պայմանները կամ ընկերության տվյալները փոխվել են։ Կրկին ծանոթացեք դրանց նախքան ընդունելը։", "Условия или данные компании изменились. Ознакомьтесь с ними ещё раз."),
    activation_pending: t("Your company administrator must activate the company first.", "Նախ ադմինիստրատորը պետք է ակտիվացնի ընկերությունը։", "Сначала администратор должен активировать компанию.")
  };
  const fallback = t("Unable to proceed. Check the link or try again.", "Չհաջողվեց շարունակել։ Ստուգեք հղումը կամ կրկին փորձեք։", "Не удалось продолжить. Проверьте ссылку или попробуйте ещё раз.");
  const name = t("Full name", "Անուն և ազգանուն", "Имя и фамилия");
  const loading = t("Loading…", "Բեռնվում է…", "Загрузка…");
  return <main className="auth-shell pa company-activation" lang={locale} data-i18n-skip>
    <section className={"auth-card pa-card company-card" + (required ? " with-terms" : "")}>
      <header className="company-top">
        <strong>SatisfAI</strong>
        <select aria-label={t("Language", "Լեզու", "Язык")} value={locale} disabled={busy || !!result}
          onChange={event => {
            setAccepted(false);
            setAgreement(undefined);
            if (preview) setLoadError("");
            setPreference(localeCode(event.target.value));
          }}>
          {Object.entries(languages).map(([code, text]) => <option lang={code} key={code} value={code}>{text}</option>)}
        </select>
      </header>
      {!preview && !loadError && <p role="status">{loading}</p>}
      {loadError && <div className="company-retry">
        <p role="alert">{messages[loadError] ?? fallback}</p>
        <button type="button" onClick={() => refresh()}>{t("Retry", "Կրկին փորձել", "Повторить")}</button>
      </div>}
      {preview && <form onSubmit={submit}>
        <div className="company-fields">
          <div>
            <h1>{result ? t("Your account is ready.", "Ձեր հաշիվը պատրաստ է։", "Аккаунт готов.")
              : required ? t("Company activation", "Ընկերության ակտիվացում", "Активация компании")
              : t("Company invitation", "Ընկերության հրավեր", "Приглашение в компанию")}</h1>
            <p className="company-name">{preview.companyName}</p>
            {!result && <small>{t("Link expires", "Հղումն ուժի մեջ է մինչև", "Ссылка действует до")} <time dateTime={preview.expiresAt}>{formatDate(preview.expiresAt, locale)}</time></small>}
          </div>
          {result ? <>
            <p>{t("Company ID", "Ընկերության ID", "ID компании")} <b>{result.companyId}</b> · {result.email}</p>
            <AgreementReceipt record={result} locale={locale}/>
            <a className="company-sign-in" href={"/?signIn=" + result.companyId}>{t("Sign in", "Մուտք", "Войти")} →</a>
          </> : <>
            <label>{required ? name : t("Full name (optional)", "Անուն և ազգանուն (ըստ ցանկության)", "Имя и фамилия (необязательно)")}
              <input name="fullName" onChange={() => setAccepted(false)} defaultValue={preview.fullName ?? ""} required={required} maxLength={200} autoComplete="name" disabled={busy}/>
            </label>
            {v2 && <>
              <div className="company-representative">{detailInput("taxId")}{detailInput("position")}</div>
              {detailInput("authority")}
              <details className="company-optional">
                <summary>{t("Registration details, if applicable", "Գրանցման տվյալներ՝ ըստ անհրաժեշտության", "Регистрационные данные при наличии")}</summary>
                {detailInput("registrationNumber", true)}
                {detailInput("registeredAddress", true)}
              </details>
            </>}
            <label>{t("New password · 12+ characters", "Նոր գաղտնաբառ · առնվազն 12 նիշ", "Новый пароль · от 12 символов")}
              <input type="password" name="password" required minLength={12} maxLength={256} autoComplete="new-password" disabled={busy}/>
            </label>
            <label>{t("Confirm password", "Հաստատել գաղտնաբառը", "Повторите пароль")}
              <input name="confirm" type="password" required maxLength={256} autoComplete="new-password" disabled={busy}/>
            </label>
          </>}
        </div>
        {required && (agreement ? <AgreementReader key={locale} preview={preview} agreement={agreement} result={result} details={v2 ? details : undefined}/>
          : !loadError && <p className="company-document" role="status">{loading}</p>)}
        {!result && <div className="company-confirm">
          {error && <p role="alert">{messages[error] ?? fallback}</p>}
          {v2 && agreement && <small className="company-evidence">
            {t("We record your details, invitation email, IP address, acceptance time and document version as evidence. Save your copy after activation.",
              "Որպես հաստատման ապացույց պահպանում ենք ձեր տվյալները, հրավերի էլ. հասցեն, IP հասցեն, ժամը և փաստաթղթի խմբագրությունը։ Ակտիվացումից հետո պահպանեք ձեր օրինակը։",
              "Для подтверждения акцепта мы сохраняем ваши данные, адрес приглашения, IP-адрес, время и версию документа. Сохраните копию после активации.")}
          </small>}
          {required && agreement && <label className="company-check">
            <input type="checkbox" name="agreementAccepted" checked={accepted} required disabled={busy}
              onChange={event => setAccepted(event.target.checked)}/>
            <span>{agreement.acceptance}</span>
          </label>}
          <button type="submit" className="pa-primary" disabled={busy || !eligible}>{busy ? t("Activating…", "Ակտիվացվում է…", "Активация…") : submitTitle}</button>
        </div>}
      </form>}
    </section>
  </main>;
}

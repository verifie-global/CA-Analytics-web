import { useEffect, useState, useRef, type FormEvent, type ReactNode } from "react";
import type { AppSettings, LocaleCode } from "./types";
import "./platform.css";
import { FinancialOverview, CostManagement, defaultFinance, type FinanceReport, type FinanceQuery, type CostView } from "./Finance";
import { TariffManagement, type Catalog } from "./TariffManagement";
import { Invoices, type BillingView } from "./Billing";
import { UsageLedger, type Ledger, type LedgerQuery, type LedgerDetail } from "./UsageLedger";
import { Monitoring, type MonitoredCompany } from "./UsageMonitor";
import { MemberPanel, Usage, type Members, type Statement } from "./Commercial";
import { AuthenticatorSetup } from "./AuthenticatorSetup";
import { ContractEditor, Subscriptions, type Contract, type Summary } from "./Subscriptions";

type Access = { allowed: boolean; enrolled: boolean; role: string };
type Company = { id: number; name: string; isActive: boolean; createdAt: string; users: number; admins: number; invitation?: string };
type Operator = { id: number; email: string; fullName?: string; role?: string; enrolled: boolean };
type Directory = { subscriptions?: Summary[]; companies: Company[]; operators?: Operator[]; role: string; actorId: number };
type Audit = { items: { id: number; actorId?: number; targetId: number; action: string; detail: string; occurredAt: string }[]; more: boolean };
type Issue = { token: string; companyId: number };
type Session = { proof: string; expiresAt: string };
type Props = { settings: AppSettings; locale: LocaleCode; access: Access; onUnauthorized: () => void };
const tr = (locale: string) => (en: string, hy: string, ru: string) => locale === "hy" ? hy : locale === "ru" ? ru : en;
export const platformHeading = (locale: string) => tr(locale)("Platform Administration", "Հարթակի կառավարում", "Управление платформой");
export const platformTitle = (locale: string) => tr(locale)("Administration", "Կառավարում", "Администрирование");
const root = (base: string) => base.replace(/\/+$/, "") + "/api/platform";
class Failure extends Error { constructor(readonly status: number, code: string) { super(code); } }
async function call<T>(settings: AppSettings, path: string, proof?: string, data?: unknown, method = "POST"): Promise<T> {
  const res = await fetch(root(settings.baseUrl) + path, {
    method: data === undefined ? "GET" : method, cache: "no-store", redirect: "error",
    headers: { Authorization: "Bearer " + settings.accessToken, ...(proof ? { "X-Platform-Proof": proof } : {}),
      ...(data === undefined ? {} : { "Content-Type": "application/json" }) },
    body: data === undefined ? undefined : JSON.stringify(data)
  });
  if (!res.ok) throw new Failure(res.status, (await res.json().catch(() => null))?.code || "failed");
  return res.status === 204 ? undefined as T : res.json();
}

export function usePlatformAccess(settings: AppSettings, enabled: boolean) {
  const [state, setState] = useState<{ identity: string; access: Access }>();
  const identity = JSON.stringify([settings.baseUrl, settings.userId, settings.accessToken]);
  useEffect(() => {
    let cancelled = false;
    setState(undefined);
    if (enabled) void call<Access>(settings, "/access").then(access => {
      if (access?.allowed && !cancelled) setState({ identity, access });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [enabled, identity]);
  return enabled && state?.identity === identity ? state.access : undefined;
}

export function InvitationPage({ token, baseUrl }: { token: string; baseUrl: string }) {
  const [result, setResult] = useState<{ companyId: number; email: string }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const t = tr(navigator.language.slice(0,2));
  useEffect(() => { window.history.replaceState(null, "", window.location.pathname); }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    if (form.get("password") !== form.get("confirm")) return setError(t("Passwords do not match.", "Գաղտնաբառերը չեն համընկնում։", "Пароли не совпадают."));
    setBusy(true); setError("");
    try {
      const res = await fetch(root(baseUrl) + "/accept-invitation", { method: "POST", redirect: "error",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, password: form.get("password") }) });
      if (!res.ok) throw new Error();
      setResult(await res.json());
    } catch { setError(t("Unable to activate. Check the link or request a new invitation.", "Ստուգեք հղումը կամ խնդրեք նոր հրավեր։", "Проверьте ссылку или запросите новое приглашение.")); }
    finally { setBusy(false); }
  }
  return <main className="auth-shell pa"><section className="auth-card pa-card">
    <div className="pa-tag">SatisfAI</div>
    <h1>{t("Company invitation","Ընկերության հրավեր","Приглашение в компанию")}</h1>
    {result ? <><p>{t("Your account is ready.","Ձեր հաշիվը պատրաստ է։","Аккаунт готов.")}</p>
      <p>Company ID <b>{result.companyId}</b> · {result.email}</p><a href="/">{t("Sign in","Մուտք","Войти")}</a></> :
      <form onSubmit={submit}><label>{t("New password · 12+ characters","Նոր գաղտնաբառ · առնվազն 12 նիշ","Новый пароль · от 12 символов")}<input type="password" name="password" required minLength={12} maxLength={256} autoComplete="new-password"/></label>
        <label>{t("Confirm password","Հաստատել գաղտնաբառը","Повторите пароль")}<input name="confirm" type="password" required autoComplete="new-password"/></label>
        {error && <p role="alert">{error}</p>}<button className="pa-primary" disabled={busy}>{t("Activate account","Ակտիվացնել","Активировать")}</button></form>}
  </section></main>;
}

function Modal({ title, close, children, busy }: { title: string; close: () => void; children: ReactNode; busy: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current!; dialog.showModal(); return () => dialog.close(); }, []);
  return <dialog ref={ref} onCancel={e => { e.preventDefault(); if (!busy) close(); }} aria-labelledby="pa-heading">
    <div className="pa-row"><h2 id="pa-heading">{title}</h2><button className="pa-close" disabled={busy} type="button" onClick={close} aria-label="Close">×</button></div>{children}</dialog>;
}

type Action = { type: "create" } | { type: "rename" | "status" | "invite"; company: Company } |
  { type: "operator"; member: Operator; role: string } | { type: "link"; issue: Issue };

export function PlatformPage({ settings, locale, access, onUnauthorized }: Props) {
  const t = tr(locale);
  const [session, setSession] = useState<Session>();
  const [directory, setDirectory] = useState<Directory>();
  const [audit, setAudit] = useState<Audit>();
  const [tab, setTab] = useState("companies");
  const [enrolled, setEnrolled] = useState(access.enrolled);
  const [setup, setSetup] = useState<{ key: string; enrollment: string }>();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [action, setAction] = useState<Action>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const authForm = useRef<HTMLFormElement>(null);
  const [contract,setContract] = useState<Contract>();
  const [panel,setPanel] = useState<{id:number;usage?:Statement;members?:Members;billing?:BillingView}>();
  const [finance,setFinance]=useState<{query:FinanceQuery;report?:FinanceReport;cost?:CostView;saved?:boolean}>();
  const [catalog,setCatalog]=useState<Catalog>();
  const [catalogSaved,setCatalogSaved]=useState(false);
  const [billingSaved,setBillingSaved]=useState(false);
  const [ledger,setLedger]=useState<{query:LedgerQuery;data:Ledger;saved:boolean}>();
  const [monitoring,setMonitoring]=useState<MonitoredCompany[]>();
  const [budgetSaved,setBudgetSaved]=useState(false);
  const [priced,setPriced] = useState(false);
  const [saved,setSaved] = useState(false);
  useEffect(() => {
    if (!setup) return;
    const timeout = setTimeout(() => {
      setSetup(undefined);
      authForm.current?.reset();
      setError(t("Setup expired. Start again for a new QR code.","Ժամկետը լրացել է։ Ստացեք նոր QR կոդ։","Время истекло. Начните заново для получения нового QR-кода."));
    }, 300000);
    return () => clearTimeout(timeout);
  }, [setup]);
  const heading = platformHeading(locale);
  const labels: Record<string, string> = {
    subscriptions: t("Subscriptions","Բաժանորդագրություններ","Подписки"), subscription: t("Subscription","Բաժանորդագրություն","Подписка"),
    budget:t("Budget updated","Բյուջեն թարմացվել է","Бюджет изменён"),
    ledger:t("Usage Ledger","Օգտագործման մատյան","Журнал использования"),
    ledger_edit:t("Billing correction","Հաշվարկի ուղղում","Корректировка начисления"),
    monitoring:t("Usage Monitoring","Օգտագործման մշտադիտարկում","Мониторинг использования"),
    finance:t("Financial Overview","Ֆինանսական ակնարկ","Финансовый обзор"),
    costs:t("Cost Management","Ծախսերի կառավարում","Управление затратами"),
    finance_cost:t("Cost version saved","Ծախսերը պահպանվել են","Затраты сохранены"),
    finance_export:t("Financial export","Ֆինանսական արտահանում","Финансовая выгрузка"),
    catalog:t("Tariff Management","Սակագների կառավարում","Управление тарифами"),
    service_save:t("Add-on saved","Ծառայությունը պահպանված է","Дополнение сохранено"),
    service_approve:t("Add-on approved","Ծառայությունը հաստատված է","Дополнение одобрено"),
    service_reject:t("Request declined","Հարցումը մերժված է","Запрос отклонён"),
    service_disable:t("Add-on disabled","Ծառայությունն անջատված է","Дополнение отключено"),
    plan_save:t("Tariff saved","Սակագինը պահպանված է","Тариф сохранён"),
    plan_archive:t("Tariff archived","Սակագինն արխիվացված է","Тариф в архиве"),
    plan_assign:t("Tariff assigned","Սակագինը նշանակված է","Тариф назначен"),
    usage:t("Tariffs & usage","Սակագներ և օգտագործում","Тарифы и расходы"),
    billing:t("Billing & invoices","Վճարումներ և հաշիվներ","Расчёты и счета"),
    billing_config:t("Billing settings","Վճարման տվյալներ","Настройки счетов"),
    invoice_draft:t("Invoice draft","Սևագիր հաշիվ","Черновик счёта"),
    invoice_issued:t("Invoice issued","Հաշիվը դուրս է գրվել","Счёт выставлен"),
    invoice_payment:t("Payment recorded","Վճարում","Платёж"),
    invoice_credit:t("Credit note","Ճշգրտում","Корректировка"),
    invoice_email:t("Invoice email queued","Նամակը հերթում է","Письмо в очереди"),
    invoice_delivery:t("Email status","Նամակի կարգավիճակ","Статус письма"),
    members:t("Company users","Ընկերության օգտատերեր","Пользователи компаний"),
    member_invited:t("User invited","Հրավեր","Приглашение"),member_revoked:t("Invitation revoked","Հրավերը չեղարկվեց","Приглашение отозвано"),
    member_accepted:t("User activated","Օգտատերն ակտիվացվեց","Пользователь активирован"), tariff:t("Tariff","Սակագին","Тариф"),
    companies: t("Companies","Ընկերություններ","Компании"), operators: t("Platform access","Հարթակի հասանելիություն","Доступ к платформе"),
    audit: t("Audit log","Գործողությունների մատյան","Журнал действий"),
    Owner: t("Owner","Սեփականատեր","Владелец"), Operations: t("Operations","Կառավարիչ","Оператор"), None: t("No access","Առանց մուտքի","Нет доступа"),
    create: t("New company","Նոր ընկերություն","Новая компания"), rename: t("Rename","Վերանվանել","Переименовать"),
    invite: t("Replace invitation","Փոխարինել հրավերը","Заменить приглашение"),
    operator: t("Change platform access","Փոխել հասանելիությունը","Изменить доступ"), link: t("Company invitation","Ընկերության հրավեր","Приглашение в компанию"),
    active: t("Active","Ակտիվ","Активна"), suspended: t("Suspended","Կասեցված","Приостановлена"),
    pending: t("Invited","Հրավիրված","Приглашение"), expired: t("Expired","Ժամկետանց","Истекло"),
    suspend: t("Suspend","Կասեցնել","Приостановить"), restore: t("Restore","Վերականգնել","Восстановить"),
    created: t("Company created","Ընկերությունը ստեղծվել է","Компания создана"), renamed: t("Renamed","Վերանվանվել է","Переименована"),
    invited: t("Invitation issued","Հրավերն ուղարկման համար պատրաստ է","Приглашение создано"), accepted: t("Invitation accepted","Հրավերն ընդունվել է","Приглашение принято"),
    restored: t("Restored","Վերականգնված","Восстановлена"), grant: t("Access changed","Հասանելիությունը փոխվել է","Доступ изменён"),
    enrolled: t("MFA enabled","MFA միացված է","MFA включена"), setup: t("MFA setup","MFA կարգավորում","Настройка MFA"),
    unlocked: t("Console unlocked","Մուտք հարթակ","Вход в панель"), denied: t("Verification failed","Ստուգումը ձախողվել է","Ошибка проверки"),
    bootstrap: t("Initial setup","Նախնական կարգավորում","Инициализация")
  };
  function clear() { setLedger(undefined);setMonitoring(undefined);setBudgetSaved(false);setFinance(undefined); setCatalog(undefined); setCatalogSaved(false); setPanel(undefined); setPriced(false); setContract(undefined); setSaved(false); setSession(undefined); setSetup(undefined); setDirectory(undefined); setAudit(undefined); setAction(undefined); setTab("companies"); setError(""); }
  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(clear, Math.max(0, Date.parse(session.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [session]);
  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError("");
    try { await task(); }
    catch (e) {
      if (e instanceof Failure && e.status === 401) { clear(); onUnauthorized(); return; }
      if (e instanceof Failure && e.status === 403 && e.message !== "invalid") clear();
      const messages: Record<string, string> = {
        ledger_input:t("Check the correction and reason.","Ստուգեք ուղղումը և պատճառը։","Проверьте исправление и причину."),
        ledger_locked:t("Invoice issued. Use a credit note.","Հաշիվը թողարկված է։ Կիրառեք վարկային փաստաթուղթ։","Счёт выставлен. Используйте кредит-ноту."),
        ledger_link:t("Check the session, tariff and month. Remove any previous link first.","Ստուգեք սեսիան, սակագինը և ամիսը։ Նախ հեռացրեք նախորդ կապը։","Проверьте сессию, тариф и месяц. Сначала удалите прежнюю связь."),
        ledger_size:t("More than 10,000 rows. Narrow the filters to export.","Ավելի քան 10 000 տող։ Սահմանափակեք զտիչները։","Более 10 000 строк. Уточните фильтры для выгрузки."),
        cost_input:t("Check the cost values, source and month. Actual costs need a company contract.","Ստուգեք ծախսերը, աղբյուրը և ամիսը։ Փաստացի ծախսերի համար հարկավոր է պայմանագիր։","Проверьте значения, источник и месяц. Для фактических затрат нужен договор."),
        billing_details:t("Check the seller details and tax rate.","Ստուգեք վաճառողի տվյալներն ու հարկի դրույքաչափը։","Проверьте данные продавца и налог."),
        no_usage:t("No positive amount is due for this month. Check the tariff and rated usage.","Այս ամսվա վճարման ենթակա գումար չկա։ Ստուգեք սակագինը։","Нет суммы к оплате. Проверьте тариф и использование."),
        meter_review:t("Check missing durations or tariff mismatches before closing this month.","Ստուգեք տևողությունները և սակագները։","Проверьте длительности и расхождения в тарифах."),
        contract_review:t("Multiple billing identities or contract terms require review.","Ստուգեք պայմանագրի և գնորդի տվյալները։","Проверьте данные плательщика и условия договора."),
        not_closed:t("This month is still open.","Այս ամիսը դեռ բաց է։","Этот месяц ещё не закрыт."),
        refresh_draft:t("The totals or settings changed. Rebuild the draft before issuing.","Տվյալները փոխվել են։ Վերահաշվեք սևագիրը։","Данные изменились. Пересчитайте черновик."),
        entry_invalid:t("Check the amount, date and reference against the outstanding balance.","Ստուգեք գումարը, ամսաթիվը և համարը։","Проверьте сумму, дату и номер платежа."),
        payment_duplicate:t("This payment reference has already been recorded.","Այս վճարումն արդեն գրանցված է։","Платёж с этим номером уже внесён."),
        recipient_changed:t("The company or billing contact has changed. Verify the recipient.","Ստուգեք ընկերության և ստացողի տվյալները։","Данные компании изменились. Проверьте получателя."),
        mail_config:t("Configure Company 1 SMTP before sending invoices.","Կարգավորեք 1-ին ընկերության SMTP-ն։","Настройте SMTP компании 1."),
        member_exists:t("A user or pending invitation already exists for this email.","Այս հասցեով օգտատեր կամ հրավեր արդեն կա։","Пользователь или приглашение с этой почтой уже существует."),
        plan_name:t("Choose a different tariff name.","Ընտրեք մեկ այլ անուն։","Выберите другое имя тарифа."),
        targets:t("Check company eligibility and select up to 100 different companies.","Ընտրեք մինչև 100 հասանելի ընկերություն։","Выберите до 100 подходящих компаний."),
        currency_mismatch:t("The tariff and contract currencies must match.","Սակագնի և պայմանագրի արժույթները պետք է համընկնեն։","Валюты тарифа и договора должны совпадать."),
        prices:t("Check prices, units and discount.","Ստուգեք գները և զեղչը։","Проверьте цены, единицы и скидку."),
        currency_locked:t("Currency is fixed once a tariff exists.","Սակագինը սահմանելուց հետո արժույթը չի փոխվում։","Валюту нельзя менять после назначения тарифа."),
        contract_required:t("Assign a subscription first.","Նախ նշանակեք բաժանորդագրություն։","Сначала назначьте подписку."),
        contract_invalid: t("Check the contract fields, dates and limits.","Ստուգեք պայմանագրի տվյալները, ժամկետները և սահմանաչափերը։","Проверьте данные договора, даты и лимиты."),
        bundle_locked:t("Manage this bundle in Tariff Management. Check its parent products.","Փաթեթը կառավարեք սակագների բաժնում։ Ստուգեք հիմնական ապրանքները։","Управляйте набором в тарифах. Проверьте основные продукты."),
        service_invalid:t("Check the add-on rates and versions. Churn requires Alerts. Save the tariff again if the catalog changed.","Ստուգեք գները և տարբերակները։ Հեռացման կանխատեսումը պահանջում է ահազանգեր։ Կրկին պահպանեք սակագինը։","Проверьте ставки и версии. Прогноз оттока требует оповещений. Сохраните тариф заново после изменения каталога."),
        addon_tariff: t("Assign a tariff in the contract currency before activating paid add-ons.","Վճարովի ծառայությունները միացնելուց առաջ նշանակեք սակագին պայմանագրի արժույթով։","Перед подключением платных услуг назначьте тариф в валюте договора."),
      zone_locked: t("The usage time zone is fixed after activation.","Ակտիվացումից հետո ժամային գոտին չի փոխվում։","После активации часовой пояс изменить нельзя."),
        invalid: t("Check your password or use a fresh authenticator code.","Ստուգեք գաղտնաբառը կամ մուտքագրեք նոր կոդ։","Проверьте пароль или введите новый код."),
        locked: t("Unlock the console again.","Նորից բացեք հարթակը։","Войдите в панель снова."),
        duplicate: t("This company already exists.","Ընկերությունն արդեն կա։","Компания уже существует."),
        invalid_budget:t("Check your spending limit and grace period.","Ստուգեք բյուջեն և արտոնյալ ժամկետը։","Проверьте лимит расходов и льготный период."),
        stale: t("This record changed. Refresh and try again.","Թարմացրեք էջը և կրկին փորձեք։","Данные изменились. Обновите страницу."),
        details: t("Check the name and email address.","Ստուգեք անունը և էլ. հասցեն։","Проверьте имя и адрес почты."),
        throttled: t("Too many attempts. Try again in 10 minutes.","Փորձեք կրկին 10 րոպեից։","Повторите через 10 минут."),
        key: t("Server encryption is unavailable.","Սերվերի գաղտնագրումն անհասանելի է։","Шифрование сервера недоступно.")
      };
      setError((e instanceof Failure && messages[e.message]) || t("Could not complete the request. Refresh and try again.","Սխալ առաջացավ։ Կրկին փորձեք։","Ошибка запроса. Попробуйте ещё раз."));
    } finally { setBusy(false); }
  }
  async function refresh(proof = session?.proof) { setDirectory(await call<Directory>(settings, "/directory", proof)); }
  function unlock(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    void run(async () => {
      const result = await call<Session | { key: string; enrollment: string }>(settings, "/unlock", undefined,
        { password: data.get("password"), enrollment: setup?.enrollment, code: data.get("code") });
      if ("key" in result) { setSetup(result); return; }
      setSetup(undefined); setEnrolled(true); setSession(result); authForm.current?.reset();
      await refresh(result.proof);
    });
  }
  const alert = error && <p role="alert">{error}</p>;
  const reload = t("Refresh","Թարմացնել","Обновить");
  if (!session) return <section className="pa"><h1>{heading}</h1>
    <div className="pa-card pa-lock"><div className="pa-tag">SatisfAI · {labels[access.role]}</div>
      <h2>{enrolled ? t("Verify your identity","Հաստատեք ձեր ինքնությունը","Подтвердите личность") : t("Set up two-factor authentication","Կարգավորեք երկփուլ հաստատումը","Настройте двухфакторную аутентификацию")}</h2>
      {!setup && <p>{t("Use Google Authenticator or another compatible app. Access lasts 15 minutes.","Օգտագործեք Google Authenticator կամ համատեղելի այլ հավելված։ Մուտքը գործում է 15 րոպե։","Используйте Google Authenticator или совместимое приложение. Доступ действует 15 минут.")}</p>}
      <form ref={authForm} onSubmit={unlock}>
        {!enrolled && <label style={setup ? {display:"none"} : undefined}>{t("Current password","Ընթացիկ գաղտնաբառ","Текущий пароль")}<input type="password" name="password" required autoComplete="current-password" maxLength={1024}/></label>}
        {setup && <AuthenticatorSetup secret={setup.key} userId={String(settings.userId)} t={t}/>}
        {(setup || enrolled) && <label>{t("6-digit code","6-նիշ կոդ","Код из 6 цифр")}<input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" required/></label>}
        {alert}<div className="pa-row">{setup && <button type="button" disabled={busy} onClick={() => { authForm.current?.reset(); setSetup(undefined); setError(""); }}>{t("Start over","Սկսել նորից","Начать заново")}</button>}
        <button className="pa-primary" disabled={busy}>{setup || enrolled ? t("Unlock","Մուտք","Войти") : t("Continue","Շարունակել","Продолжить")}</button></div>
      </form></div></section>;
  const proof = session.proof;
  const list = directory?.companies || [];
  function openContract(id:number) {
    void run(async () => {
      const next = await call<Contract>(settings,"/companies/"+id+"/subscription",proof);
      setTab("subscriptions"); setContract(next); setSaved(false);
    });
  }
  const company = list.find(c => c.id === contract?.companyId);
  if (contract && company && directory?.role === "Owner") return <section className="pa">
    <h1>{labels.subscriptions}</h1>
    <div className="pa-card"><ContractEditor key={contract.companyId} company={company} record={contract} t={t} busy={busy} error={error}
      close={()=>{setContract(undefined);setError("");}}
      onSave={data=>void run(async()=>{
        await call(settings,"/companies/"+contract.companyId+"/subscription",proof,data,"PUT");
        setContract(undefined); setSaved(true); await refresh();
      })}/></div>
  </section>;
  const counts = { companies: list.length, active: list.filter(c => c.isActive).length, pending: list.filter(c => c.invitation).length, suspended: list.filter(c => !c.isActive).length };
  const results = list.filter(c => (!status || (status === "pending" ? c.invitation : c.isActive === (status === "active"))) &&
    (c.name.toLowerCase().includes(query.trim().toLowerCase()) || String(c.id) === query.replace("#", "")));
  const selected = list.find(c=>c.id===panel?.id);
  async function loadPanel(next:string,id:number,period?:number) {
    const path="/companies/"+id;
    const data=next==="billing" ? {billing:await call<BillingView>(settings,path+"/billing",proof)} :
      next==="members" ? {members:await call<Members>(settings,path+"/members",proof)} :
      {usage:await call<Statement>(settings,path+"/usage"+(period?"?period="+period:""),proof)};
    setBudgetSaved(false); setBillingSaved(false); setTab(next); setPanel({id,...data}); setPriced(false);
  }
  function openPanel(next:string,id:number,period?:number) {
    void run(()=>loadPanel(next,id,period));
  }
  async function loadCatalog(saved=false) {
    setCatalog(await call<Catalog>(settings,"/tariffs",proof));
    setCatalogSaved(saved);
  }
  const financeParams=(q:FinanceQuery)=>"?period="+q.period+"&currency="+encodeURIComponent(q.currency);
  async function loadFinance(next:string,q:FinanceQuery,saved=false) {
    const data=next==="costs"
      ? {cost:await call<CostView>(settings,"/finance/costs"+financeParams(q)+"&companyId="+q.companyId+"&kind="+q.kind,proof)}
      : {report:await call<FinanceReport>(settings,"/finance"+financeParams(q),proof)};
    setFinance({query:q,...data,saved});
    setTab(next);
  }
  function goFinance(next:string,q:FinanceQuery) { void run(()=>loadFinance(next,q)); }
  async function exportFinance(q:FinanceQuery) {
    const response=await fetch(root(settings.baseUrl)+"/finance/export"+financeParams(q),{
      cache:"no-store",redirect:"error",headers:{Authorization:"Bearer "+settings.accessToken,"X-Platform-Proof":proof}});
    if(!response.ok)throw new Failure(response.status,"failed");
    const a=document.createElement("a");
    a.href=URL.createObjectURL(await response.blob());
    a.download="SatisfAI-finance-"+q.period+"-"+q.currency+".xlsx";
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
  }
  function ledgerPath(q:LedgerQuery) {
    const params=new URLSearchParams();
    for(const [k,v] of Object.entries(q))if(k!=="id"&&v)params.set(k,String(v));
    return "/companies/"+q.id+"/ledger?"+params;
  }
  async function loadLedger(q:LedgerQuery,updated=false){
    const data=await call<Ledger>(settings,ledgerPath(q),proof);
    setLedger({query:{...q,period:data.period},data,saved:updated});
  }
  async function downloadLedger(q:LedgerQuery){
    const response=await fetch(root(settings.baseUrl)+ledgerPath(q)+"&export=true",{
      cache:"no-store",redirect:"error",headers:{Authorization:"Bearer "+settings.accessToken,"X-Platform-Proof":proof}});
    if(!response.ok)throw new Failure(response.status,response.status===400?"ledger_size":"failed");
    const a=document.createElement("a");
    a.href=URL.createObjectURL(await response.blob());
    a.download="SatisfAI-ledger-"+q.id+"-"+q.period+".xlsx";
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
  }
  async function loadMonitoring(){
    setMonitoring(await call<MonitoredCompany[]>(settings,"/monitoring",proof));
  }
  async function reloadAll() {
    if(tab==="ledger"&&ledger)return loadLedger(ledger.query);
    if(tab==="monitoring")return loadMonitoring();
    if(tab==="finance"||tab==="costs")return loadFinance(tab,finance?.query??defaultFinance());
    if(tab==="catalog") return loadCatalog();
    if(tab==="audit") return historyPage();
    await refresh();
    if(panel && (tab==="members" || tab==="usage" || tab==="billing")) await loadPanel(tab,panel.id,panel.usage?.period);
  }
  function show(a?: Action) { setError(""); setAction(a); setCopied(false); }
  async function historyPage(before?: number) {
    const page = await call<Audit>(settings, "/audit" + (before ? "?before=" + before : ""), proof);
    setAudit(before && audit ? { items: [...audit.items, ...page.items], more: page.more } : page);
  }
  function switchTab(next: string) {
    setLedger(undefined);
    setMonitoring(undefined);setBudgetSaved(false);
    if(next==="monitoring") void run(loadMonitoring);
    setPanel(undefined); setPriced(false); setTab(next); setSaved(false); setError("");
    setCatalog(undefined); setCatalogSaved(false);
    const fq=finance?.query??defaultFinance();
    setFinance(undefined);
    if(next==="finance"||next==="costs")goFinance(next,{...fq,period:Math.min(defaultFinance().period,fq.period)});
    if(next==="catalog") void run(()=>loadCatalog());
    if (next === "audit") void run(() => historyPage());
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    if (!action) return;
    void run(async () => {
      if (action.type === "create" || action.type === "invite") {
        const issue = await call<Issue>(settings, action.type === "create" ? "/companies" : "/companies/" + action.company.id + "/invite", proof,
          action.type === "create" ? { name: form.get("name"), email: form.get("email"), fullName: form.get("fullName"), locale: form.get("locale") } : {});
        show({ type: "link", issue });
      } else if (action.type === "operator") {
        await call(settings, "/operators/" + action.member.id, proof, { role: action.role }, "PUT");
        show();
      } else if (action.type !== "link") {
        const c = action.company;
        await call(settings, "/companies/" + c.id, proof, {
          name: form.get("name") ?? c.name, previousName: c.name, previousActive: c.isActive,
          active: action.type === "status" ? !c.isActive : c.isActive
        }, "PUT");
        show();
      }
      await refresh();
    });
  }
  const link = action?.type === "link" ? window.location.origin + "/#accept-company=" + action.issue.token : "";
  const actionTitle = action && (action.type === "status" ? (action.company.isActive ? labels.suspend : labels.restore) : labels[action.type]);
  const name = t("Company name","Ընկերության անվանում","Название компании");
  const date = (s: string) => new Date(s).toLocaleDateString(locale);
  const empty = t("No results","Արդյունք չկա","Нет результатов");
  return <section className="pa">
    <div className="pa-row"><div><h1>{heading}</h1><p>{labels[access.role]} · {t("Company","Ընկերություն","Компания")} 1</p></div>
      <div className="pa-actions">
        <button disabled={busy} onClick={() => void run(reloadAll)}>{reload}</button>
        <button disabled={busy} onClick={() => { clear(); void call(settings,"/lock",proof,{}).catch(() => {}); }}>{t("Lock","Կողպել","Заблокировать")}</button>
        <button className="pa-primary" disabled={busy} onClick={() => show({type:"create"})}>＋ {labels.create}</button>
      </div>
    </div>
    {directory && <div className="pa-stats">{Object.entries(counts).map(([key,value]) => <button key={key} disabled={busy}
      aria-pressed={tab==="companies" && (status || "companies") === key}
      onClick={() => {switchTab("companies"); setStatus(key === "companies" ? "" : key); setQuery("");}}>
      <span className={"pa-symbol " + key} aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {key==="companies" ? <path d="M3 21h18M5 21V5l10-2v18M15 9h5v12M9 8h2m-2 4h2m-2 4h2"/> :
       key==="pending" ? <path d="M3 5h18v14H3z M3 6l9 7 9-7"/> : <><circle cx="12" cy="12" r="9"/><path d={key==="active"?"M8 12l3 3 5-6":"M10 9v6m4-6v6"}/></>}</svg></span>
      <span><small>{labels[key]}</small><strong>{value}</strong></span></button>)}</div>}
    <div className="pa-card">
      <div className="pa-row"><div className="pa-tabs">{["companies", ...(directory?.role==="Owner" ? ["subscriptions","catalog","usage","monitoring","ledger","billing","finance","costs","members"] : []), ...(directory?.operators ? ["operators"] : []), "audit"].map(k =>
        <button type="button" key={k} disabled={busy} onClick={() => switchTab(k)} aria-pressed={tab===k}>{labels[k]}</button>)}</div>
        {tab === "companies" && <input type="search" value={query} onChange={e => setQuery(e.target.value)}
          aria-label={name} placeholder={t("Search by name or ID","Որոնել անունով կամ ID-ով","Поиск по названию или ID")}/>}</div>
      {!action && alert}
      {tab==="ledger" && directory?.role==="Owner" &&
        <UsageLedger key={JSON.stringify(ledger?.query)} t={t} companies={list} busy={busy} query={ledger?.query} data={ledger?.data}
          saved={ledger?.saved} load={q=>void run(()=>loadLedger(q))}
          inspect={(source,done)=>ledger&&void run(async()=>done(await call<LedgerDetail>(settings,
            ledgerPath(ledger.query)+"&source="+encodeURIComponent(source),proof)))}
          amend={input=>ledger&&void run(async()=>{
            await call(settings,"/companies/"+ledger.query.id+"/ledger",proof,{...input,period:ledger.query.period},"PUT");
            await loadLedger({...ledger.query,page:0},true);
          })}
          download={()=>ledger&&void run(()=>downloadLedger(ledger.query))}/>}
      {tab==="monitoring" && directory?.role==="Owner" && monitoring &&
        <Monitoring rows={monitoring} t={t} busy={busy} open={id=>openPanel("usage",id)}/>}
      {tab==="finance" && directory?.role==="Owner" && finance?.report &&
        <FinancialOverview key={JSON.stringify(finance.query)} report={finance.report} t={t} busy={busy} query={finance.query}
          change={q=>goFinance("finance",q)} exportFile={()=>void run(()=>exportFinance(finance.query))}
          costs={companyId=>goFinance("costs",{...finance.query,companyId,kind:"rates"})}
          bill={id=>openPanel("billing",id)}/>}
      {tab==="costs" && directory?.role==="Owner" && finance?.cost &&
        <CostManagement key={JSON.stringify([finance.query,finance.cost.revision,finance.cost.effective?.revision])}
          view={finance.cost} companies={list} t={t} busy={busy} query={finance.query} saved={!!finance.saved}
          change={q=>goFinance("costs",q)} overview={()=>goFinance("finance",{...finance.query,period:Math.min(defaultFinance().period,finance.query.period)})}
          compare={(values,done)=>void run(async()=>done(await call<Parameters<typeof done>[0]>(settings,"/finance/compare",proof,{...finance.query,...values})))}
          save={values=>void run(async()=>{
            await call(settings,"/finance/costs",proof,values,"PUT");
            await loadFinance("costs",finance.query,true);
          })}/>}
      {tab==="catalog" && directory?.role==="Owner" && <>
        {catalogSaved && <p className="pa-hint" role="status">{t("Tariff changes saved.","Փոփոխությունները պահպանված են։","Изменения тарифов сохранены.")}</p>}
        {catalog && <TariffManagement key={JSON.stringify([catalog.plans.map(p=>[p.planId,p.revision]),catalog.companies.map(c=>[c.id,c.version,c.contractVersion,c.current,c.isActive])])}
          data={catalog} busy={busy} t={t} usage={id=>openPanel("usage",id)} subscribe={openContract}
          save={(path,body)=>void run(async()=>{
            setCatalogSaved(false);
            await call(settings,"/tariffs"+path,proof,body);
            await loadCatalog(true);
          })}/>}
      </>}
      {(tab==="usage" || tab==="members" || tab==="billing") && directory?.role==="Owner" && <>
        <div className="pa-row cm-toolbar"><select aria-label={name} value={panel?.id || ""} disabled={busy} onChange={e=>openPanel(tab,Number(e.target.value))}>
          <option disabled value="">{t("Choose company","Ընտրեք ընկերություն","Выберите компанию")}</option>
          {list.filter(c=>c.id>1).map(c=><option key={c.id} value={c.id}>{c.name} · #{c.id}</option>)}</select>
          {selected && !selected.isActive && <span className="pa-badge suspended">{labels.suspended}</span>}</div>
        {budgetSaved && <p role="status" className="pa-hint">{t("Budget saved.","Բյուջեն պահպանվեց։","Бюджет сохранён.")}</p>}
        {priced && <p role="status" className="pa-hint">{t("Tariff saved.","Սակագինը պահպանվեց։","Тариф сохранён.")}</p>}
        {panel?.billing && selected && <>
          {billingSaved && <p className="pa-hint" role="status">{t("Billing updated.","Պահպանված է։","Данные обновлены.")}</p>}
          <Invoices key={panel.id} refresh={()=>loadPanel("billing",panel.id)} view={panel.billing} t={t} settings={settings} busy={busy} proof={proof}
            submit={({period,body})=>void run(async()=>{
              const path="/companies/"+panel.id+"/billing";
              await call(settings,period?path+"/"+period:path,proof,body,period?"POST":"PUT");
              await loadPanel("billing",panel.id);setBillingSaved(true);
            })}/>
        </>}
        {panel?.usage && selected && <Usage key={panel.id+"-"+panel.usage.version} s={panel.usage} busy={busy} t={t}
          budget={data=>void run(async()=>{
            await call(settings,"/companies/"+panel.id+"/budget",proof,data,"PUT");
            await loadPanel("usage",panel.id); setBudgetSaved(true);
          })}
          load={period=>openPanel("usage",panel.id,period)} save={data=>void run(async()=>{
            await call(settings,"/companies/"+panel.id+"/tariff",proof,data,"PUT");
            await loadPanel("usage",panel.id); setPriced(true);
          })}/>}
        {panel?.members && selected && <MemberPanel key={panel.id+"-"+panel.members.invitations.length}
          data={panel.members} busy={busy} t={t} active={selected.isActive}
          create={data=>void run(async()=>{
            const issue=await call<Issue>(settings,"/companies/"+panel.id+"/members",proof,data);
            show({type:"link",issue}); await loadPanel("members",panel.id);
          })}
          revoke={id=>void run(async()=>{
            await call(settings,"/companies/"+panel.id+"/members/"+id+"/revoke",proof,{});
            await loadPanel("members",panel.id);
          })}/>}
      </>}
      {tab==="subscriptions" && directory?.role==="Owner" && <>
        {saved && <p role="status" className="pa-hint">{t("Subscription saved.","Բաժանորդագրությունը պահպանվեց։","Подписка сохранена.")}</p>}
        <Subscriptions companies={list} summaries={directory.subscriptions || []} busy={busy} open={openContract} t={t}/>
      </>}
      {tab === "companies" && directory && <div className="pa-scroll"><table><thead><tr><th>{name}</th><th>{t("Status","Կարգավիճակ","Статус")}</th>
        <th>{t("Users / Admins","Օգտատերեր / Ադմիններ","Пользователи / Админы")}</th><th>{t("Created","Ստեղծվել է","Создана")}</th><th>{t("Actions","Գործողություններ","Действия")}</th></tr></thead>
        <tbody>{results.map(c => <tr key={c.id}><td><b>{c.name}</b><small>#{c.id}{c.id===1 && " · SatisfAI"}</small></td>
        <td><span className={"pa-badge " + (c.isActive ? "active" : "suspended")}>{c.isActive ? labels.active : labels.suspended}</span>
        {c.invitation && <small>{Date.parse(c.invitation) < Date.now() ? labels.expired : labels.pending}</small>}</td>
        <td data-label={t("Users / Admins","Օգտատերեր / Ադմիններ","Пользователи / Админы")}>{c.users} / {c.admins}</td><td>{date(c.createdAt)}</td><td>{c.id === 1 ? <small>{t("Platform operator","Հարթակի օպերատոր","Владелец платформы")}</small> :
        <div className="pa-actions"><button disabled={busy} onClick={() => show({type:"rename",company:c})}>{labels.rename}</button>
            {c.id !== 1 && directory.role==="Owner" && <button disabled={busy} onClick={()=>openContract(c.id)}>{labels.subscription}</button>}
            {directory.role==="Owner" && <button disabled={busy} onClick={()=>openPanel("members",c.id)}>{t("Users","Օգտատերեր","Пользователи")}</button>}
        {c.invitation && c.isActive && <button disabled={busy} onClick={() => show({type:"invite",company:c})}>{labels.invite}</button>}
        <button disabled={busy} className={c.isActive ? "pa-danger" : ""} onClick={() => show({type:"status",company:c})}>{c.isActive ? labels.suspend : labels.restore}</button></div>}</td></tr>)}</tbody></table>
        {!results.length && <p>{empty}</p>}</div>}
      {tab === "operators" && <><p className="pa-hint">{t("Owners manage access. Operations can manage companies and view the audit log. Each operator must set up MFA.",
        "Սեփականատերերը կառավարում են հասանելիությունը։ Կառավարիչները կարող են կառավարել ընկերությունները և դիտել մատյանը։ MFA-ն պարտադիր է։",
        "Владельцы управляют доступом. Операторы управляют компаниями и видят журнал. MFA обязательна.")}</p>
        {directory?.operators?.map(m => <div className="pa-row pa-entry" key={m.id}><div><b>{m.fullName || m.email}</b><small>#{m.id} · {m.email}{m.role && (m.enrolled ? " · MFA ✓" : " · MFA —")}</small></div>
          <select aria-label={m.email} value={m.role || "None"} disabled={busy || m.id === directory.actorId}
            onChange={e => show({type:"operator", member:m, role:e.target.value})}>{["None","Operations","Owner"].map(r => <option key={r} value={r}>{labels[r]}</option>)}</select></div>)}</>}
      {tab === "audit" && audit && <>{audit.items.map(a => <div className="pa-row pa-entry" key={a.id}>
        <div><b>{labels[a.action] || a.action}</b> · {t("Company","Ընկերություն","Компания")} #{a.targetId}<small>{a.detail}</small></div>
        <div>{new Date(a.occurredAt).toLocaleString(locale)}<small>{a.actorId ? t("User","Օգտատեր","Пользователь") + " #" + a.actorId : "SatisfAI"}</small></div></div>)}
        {audit.more && <button disabled={busy} onClick={() => void run(() => historyPage(audit.items.at(-1)?.id))}>{t("Load more","Ցույց տալ ավելին","Ещё")}</button>}</>}
    </div>
    {action && <Modal busy={busy} title={actionTitle!} close={() => show()}>
      {action.type === "link" ? <><p>{t("Share this private, single-use link with the invited user. It expires in 24 hours. No email was sent.",
        "Այս մեկանգամյա հղումը փոխանցեք հրավիրված անձին։ Այն գործում է 24 ժամ։ Նամակ չի ուղարկվել։",
        "Передайте эту одноразовую ссылку приглашённому пользователю. Срок действия 24 часа. Письмо не отправлено.")}</p>
        <label>Company ID · {action.issue.companyId}<input readOnly value={link} onFocus={e=>e.target.select()}/></label>
        <button className="pa-primary" onClick={() => void navigator.clipboard.writeText(link).then(()=>setCopied(true)).catch(()=>setError(t("Select and copy the link.","Պատճենեք հղումը։","Скопируйте ссылку вручную.")))}>{copied ? "✓" : t("Copy link","Պատճենել հղումը","Копировать ссылку")}</button>{alert}</> :
        <form onSubmit={save}>
          {action.type === "create" || action.type === "rename" ? <label>{name}<input required name="name" maxLength={200} defaultValue={action.type === "rename" ? action.company.name : ""}/></label> : null}
          {action.type === "create" && <><label>{t("First administrator","Առաջին ադմինիստրատոր","Первый администратор")}<input required name="fullName" maxLength={200} autoComplete="off"/></label>
            <label>{t("Administrator email","Էլ. հասցե","Почта администратора")}<input required name="email" type="email" maxLength={254} autoComplete="off"/></label>
            <label>{t("Interface language","Ինտերֆեյսի լեզու","Язык интерфейса")}<select name="locale" defaultValue={locale}><option value="en">English</option><option value="hy">Հայերեն</option><option value="ru">Русский</option></select></label>
        <p>{t("Creates a company and a private invitation link. An owner must assign a subscription to activate products.","Ստեղծվում է ընկերություն և հրավերի հղում։ Ծառայություններն ակտիվացնելու համար սեփականատերը պետք է նշանակի բաժանորդագրություն։","Будет создана компания и ссылка-приглашение. Для активации продуктов владелец должен назначить подписку.")}</p></>}
          {action.type==="operator" && <p>{action.member.email} → <b>{labels[action.role]}</b></p>}
          {action.type==="status" && <><b>{action.company.name} · #{action.company.id}</b><p>{action.company.isActive ?
            t("Block company access and invalidate pending invitations? Data will be preserved.","Արգելափակե՞լ հասանելիությունը և չեղարկե՞լ հրավերները։ Տվյալները կպահպանվեն։","Закрыть доступ и аннулировать приглашения? Данные сохранятся.") :
            t("Restore access for active users and integrations?","Վերականգնե՞լ ակտիվ օգտատերերի և ինտեգրումների մուտքը։","Восстановить доступ пользователям и интеграциям?")}</p></>}
          {action.type==="invite" && <p>{action.company.name} · {t("The previous link will stop working.","Նախորդ հղումը կչեղարկվի։","Предыдущая ссылка перестанет работать.")}</p>}
          {alert}<button disabled={busy} className="pa-primary">{action.type === "create" ? t("Create company","Ստեղծել ընկերություն","Создать компанию") : t("Confirm","Հաստատել","Подтвердить")}</button>
        </form>}
    </Modal>}
  </section>;
}

import { AdminNav, navigation, financeQuery, useAdminHistory, companyViews, type Route } from "./AdminNavigation";
import { AuditTrail } from "./AuditTrail";
import { PbxPartners, type PartnerDirectory, type PartnerSubscription } from "./PbxPartners";
import "./adminWorkspace.css";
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

const glyphs = {
  refresh: "M20 10a8 8 0 1 0-.7 5M20 4v6h-6",
  lock: "M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zM12 14v3",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6",
  plus: "M5 12h14M12 5v14",
  open: "M5 12h14m-6-6 6 6-6 6",
  edit: "m4 16 12-12a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4",
  people: "M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM16 4a3.5 3.5 0 0 1 0 6.6M18 14a5 5 0 0 1 4 5v2",
  mail: "M3 5h18v14H3zM3 6l9 7 9-7",
  pause: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM10 9v6m4-6v6",
  restore: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 12l3 3 5-6",
  menu: "M3 6h18M3 12h18M3 18h18"
};

function Icon({name}:{name:keyof typeof glyphs}) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={glyphs[name]}/>
  </svg>;
}

function CompanyActions({label,busy,children}:{label:string;busy:boolean;children:ReactNode}) {
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [placement,setPlacement] = useState<"above"|"below">();
  useEffect(() => {
    if (!placement) return;
    const outside = (event:Event) => {
      if (!anchor.current?.contains(event.target as Node)) setPlacement(undefined);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  },[placement]);
  return <div className="aw-more" ref={anchor} onKeyDown={event=>{
    if (event.key==="Escape" && placement) {
      event.stopPropagation();
      setPlacement(undefined);
      trigger.current?.focus();
    }
  }}>
    <button type="button" ref={trigger} aria-label={label} aria-expanded={!!placement} disabled={busy}
      onClick={e=>{
        const rect = e.currentTarget.getBoundingClientRect();
        setPlacement(placement ? undefined : window.innerHeight-rect.bottom<200 && rect.top>200 ? "above" : "below");
      }}><Icon name="menu"/></button>
    {placement&&<div role="group" aria-label={label} className={"aw-pop " + placement}
      onClick={e=>{ if ((e.target as Element).closest("button")) setPlacement(undefined); }}>
      {children}
    </div>}
  </div>;
}

type Access = { allowed: boolean; enrolled: boolean; canResume?: boolean; role: string };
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
async function call<T>(settings: AppSettings, path: string, proof?: string, data?: unknown, method = data === undefined ? "GET" : "POST", signal?:AbortSignal): Promise<T> {
  const res = await fetch(root(settings.baseUrl) + path, {
    signal, method, cache: "no-store", redirect: "error",
    ...(path === "/session" ? { credentials: "include" as const, keepalive: method === "DELETE" } : {}),
    headers: { Authorization: "Bearer " + settings.accessToken, ...(proof ? { "X-Platform-Proof": proof } : {}),
      ...(data === undefined ? {} : { "Content-Type": "application/json" }) },
    body: data === undefined ? undefined : JSON.stringify(data)
  });
  if (!res.ok) throw new Failure(res.status, (await res.json().catch(() => null))?.code || "failed");
  return res.status === 204 ? undefined as T : res.json();
}

// Only a deadline is kept per tab. The API verifies the HTTP-only cookie against
// the current login, role and original expiry before returning the proof.
const deadlineKey = "ca-platform-until";
function rememberDeadline(value?: string) {
  try {
    if (value) sessionStorage.setItem(deadlineKey, value);
    else sessionStorage.removeItem(deadlineKey);
  } catch { /* Unavailable storage leaves this unlock in memory only. */ }
}
function hasDeadline() {
  try { return Date.parse(sessionStorage.getItem(deadlineKey) ?? "") > Date.now(); }
  catch { return false; }
}

export function endPlatformSession(settings: AppSettings, proof?: string, browser = hasDeadline()) {
  rememberDeadline();
  if (browser && settings.accessToken) {
    void call(settings, "/session", proof, {}, "DELETE").catch(() => {});
  } else if (proof) {
    void call(settings, "/lock", proof, {}).catch(() => {});
  }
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
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, password: form.get("password"),
          fullName: String(form.get("fullName") ?? "").trim() || undefined }) });
      if (!res.ok) throw new Error();
      setResult(await res.json());
    } catch { setError(t("Unable to activate. Check the link or request a new invitation.", "Ստուգեք հղումը կամ խնդրեք նոր հրավեր։", "Проверьте ссылку или запросите новое приглашение.")); }
    finally { setBusy(false); }
  }
  return <main className="auth-shell pa"><section className="auth-card pa-card">
    <div className="pa-tag">SatisfAI</div>
    <h1>{t("Company invitation","Ընկերության հրավեր","Приглашение в компанию")}</h1>
    {result ? <><p>{t("Your account is ready.","Ձեր հաշիվը պատրաստ է։","Аккаунт готов.")}</p>
      <p>Company ID <b>{result.companyId}</b> · {result.email}</p><a href={`/?signIn=${result.companyId}`}>{t("Sign in","Մուտք","Войти")}</a></> :
      <form onSubmit={submit}>
        <label>{t("Full name (optional)","Անուն և ազգանուն (ըստ ցանկության)","Имя и фамилия (необязательно)")}<input name="fullName" maxLength={200} autoComplete="name"/></label>
        <label>{t("New password · 12+ characters","Նոր գաղտնաբառ · առնվազն 12 նիշ","Новый пароль · от 12 символов")}<input type="password" name="password" required minLength={12} maxLength={256} autoComplete="new-password"/></label>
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
  const [restoring, setRestoring] = useState(() => !!access.canResume && hasDeadline());
  const [directory, setDirectory] = useState<Directory>();
  const [audit, setAudit] = useState<Audit>();
  const [partners, setPartners] = useState<PartnerDirectory>();

  const [enrolled, setEnrolled] = useState(access.enrolled);
  const [setup, setSetup] = useState<{ key: string; enrollment: string }>();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [action, setAction] = useState<Action>();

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
  const nav=useAdminHistory(directory,session?.expiresAt,t);
  const {route,go}=nav;
  const tab=route.view;
  const [revision,reloadPage]=useState(0);
  const [loading,setLoading]=useState(false);
  const [saving,setBusy]=useState(false);
  const busy=loading||saving;
  const [assignment,rememberPlan]=useState<string>();
  const [subscriptionFilter,filterSubscriptions]=useState({query:"",status:""});
  const [invoiceMonth,setInvoiceMonth]=useState<number>();
  const [loaded,markLoaded]=useState<Route>();
  const [origin,backTo]=useState<Route>();
  const currentMonth=tab==="usage"?panel?.usage?.period:tab==="billing"?invoiceMonth:route.period;
  const ready=!!session&&!!directory;
  useEffect(()=>{
    if(!ready||!session||!directory)return;
    const abort=new AbortController();
    const get=<T,>(path:string)=>call<T>(settings,path,session.proof,undefined,"GET",abort.signal);
    setAction(undefined);setError("");setPanel(undefined);setContract(undefined);setLedger(undefined);
    setMonitoring(undefined);setFinance(undefined);setAudit(undefined);setCatalog(undefined);
    setPartners(undefined);
    setInvoiceMonth(route.period);
    setBillingSaved(false);setBudgetSaved(false);setPriced(false);setCatalogSaved(false);
    if(tab!=="subscriptions")setSaved(false);
    if(!navigation(directory).flat().includes(tab))return;
    const id=route.id;
    async function load(){
      const path="/companies/"+id;
      if(companyViews.includes(tab)&&(!id||id===1||!directory!.companies.some(c=>c.id===id)))return;
      switch(tab){
        case "subscription":{
          const record=await get<Contract>(path+"/subscription");
          if(!abort.signal.aborted&&record.companyId===id)setContract(record);
          break;
        }
        case "usage":case "billing":case "members":{
          const data=tab==="billing"?{billing:await get<BillingView>(path+"/billing")}:
            tab==="members"?{members:await get<Members>(path+"/members")}:
            {usage:await get<Statement>(path+"/usage"+(route.period?"?period="+route.period:""))};
          if(!abort.signal.aborted)setPanel({id:id!,...data});
          break;
        }
        case "ledger":{
          if(!id||!directory!.companies.some(c=>c.id===id))break;
          const q=route.ledger||{id,period:route.period};
          const data=await get<Ledger>(ledgerPath(q));
          if(!abort.signal.aborted)setLedger({query:{...q,period:data.period},data,saved:false});
          break;
        }
        case "monitoring":{
          const rows=await get<MonitoredCompany[]>("/monitoring");
          if(!abort.signal.aborted)setMonitoring(rows);
          break;
        }
        case "catalog":{
          const plans=await get<Catalog>("/tariffs");
          if(!abort.signal.aborted)setCatalog(plans);
          break;
        }
        case "costs":case "finance":{
          const q=financeQuery(route);
          const data=tab==="costs"?{cost:await get<CostView>("/finance/costs"+financeParams(q)+"&companyId="+q.companyId+"&kind="+q.kind)}
            :{report:await get<FinanceReport>("/finance"+financeParams(q))};
          if(!abort.signal.aborted)setFinance({query:q,...data});
          break;
        }
        case "partners":{
          if(!access.allowed || access.role!=="Owner" || directory!.role!=="Owner") break;
          const data=await get<PartnerDirectory>("/partners");
          if(!abort.signal.aborted)setPartners(data);
          break;
        }
        case "audit":{
          const events=await get<Audit>("/audit");
          if(!abort.signal.aborted)setAudit(events);
        }
      }
    }
    setLoading(true);
    void load().catch(e=>{
      if(abort.signal.aborted)return;
      if(e instanceof Failure&&(e.status===401||e.status===403)){clear();if(e.status===401)onUnauthorized();}
      else setError(t("Unable to load this page. Try Refresh.","Չհաջողվեց բեռնել էջը։ Թարմացրեք այն։","Не удалось загрузить страницу. Обновите её."));
    }).finally(()=>{if(!abort.signal.aborted){setLoading(false);markLoaded(route);}});
    return ()=>abort.abort();
  },[ready,route,revision,directory?.role]);
  useEffect(()=>{
    if(loaded!==route||loading||nav.restore.current===undefined)return;
    const y=nav.restore.current;
    nav.restore.current=undefined;
    if(window.scrollY!==y)window.scrollTo(0,y);
  },[loaded,route,loading]);
  function ledgerLink(q:LedgerQuery,replace=false){go({view:"ledger",id:q.id,period:q.period,ledger:q},replace)}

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
    partners: t("PBX partners","Հեռախոսակայանների գործընկերներ","Партнёры АТС"),
    partner_subscription: t("PBX subscription defaults changed","Փոխվել են հեռախոսակայանի բաժանորդագրության սկզբնական կարգավորումները","Изменены настройки подписки по умолчанию для АТС"),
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
  function clear() { rememberDeadline(); setLedger(undefined);setMonitoring(undefined);setBudgetSaved(false);setFinance(undefined); setCatalog(undefined); setCatalogSaved(false); setPanel(undefined); setPriced(false); setContract(undefined); setSaved(false); setSession(undefined); setSetup(undefined); setDirectory(undefined); setAudit(undefined); setAction(undefined); setQuery(""); setStatus(""); setLoading(false); markLoaded(undefined); backTo(undefined); rememberPlan(undefined); filterSubscriptions({query:"",status:""}); setError(""); }
  useEffect(() => {
    if (!restoring) return;
    const controller = new AbortController();
    const {signal} = controller;
    async function resume() {
      try {
        const saved = await call<Session | undefined>(settings,"/session",undefined,undefined,"GET",signal);
        if (signal.aborted) return;
        if (!saved?.proof || !(Date.parse(saved.expiresAt)>Date.now()) || !hasDeadline()) {
          rememberDeadline();
          return;
        }
        const data = await call<Directory>(settings,"/directory",saved.proof,undefined,"GET",signal);
        if (signal.aborted || !hasDeadline() || Date.parse(saved.expiresAt)<=Date.now()) return;
        setDirectory(data);
        setSession(saved);
        setEnrolled(true);
      } catch (e) {
        if (signal.aborted) return;
        if (e instanceof Failure && (e.status===401 || e.status===403)) {
          rememberDeadline();
          if (e.status===401) onUnauthorized();
        } else {
          setError(t("Could not restore access. Refresh to retry.","Չհաջողվեց վերականգնել մուտքը։ Թարմացրեք էջը։","Не удалось восстановить доступ. Обновите страницу."));
        }
      } finally {
        if (!signal.aborted) setRestoring(false);
      }
    }
    void resume();
    return () => controller.abort();
  },[restoring,settings.accessToken,settings.baseUrl,settings.userId]);
  useEffect(() => {
    if (!session) return;
    const deadline = Date.parse(session.expiresAt);
    const check = () => { if (Date.now() >= deadline) clear(); };
    const timer = setTimeout(clear, Math.max(0,deadline-Date.now()));
    window.addEventListener("pageshow",check);
    document.addEventListener("visibilitychange",check);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pageshow",check);
      document.removeEventListener("visibilitychange",check);
    };
  },[session]);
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
        subscription_invalid: t("Check the trial duration and minute allowance.","Ստուգեք փորձաշրջանի տևողությունն ու րոպեների սահմանաչափը։","Проверьте срок пробного периода и лимит минут."),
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
      const result = await call<Session | { key: string; enrollment: string }>(settings, access.canResume ? "/session" : "/unlock", undefined,
        { password: data.get("password"), enrollment: setup?.enrollment, code: data.get("code") });
      if ("key" in result) { setSetup(result); return; }
      if (access.canResume) rememberDeadline(result.expiresAt);
      setSetup(undefined); setEnrolled(true); setSession(result); authForm.current?.reset();
      await refresh(result.proof);
    });
  }
  const alert = error && <p role="alert">{error}</p>;
  const reload = t("Refresh","Թարմացնել","Обновить");
  if (restoring) return <section className="pa"><h1>{heading}</h1><p role="status">{t("Checking access…","Մուտքի ստուգում…","Проверка доступа…")}</p></section>;
  if (!session) return <section className="pa"><h1>{heading}</h1>
    <div className="pa-card pa-lock"><div className="pa-tag">SatisfAI · {labels[access.role]}</div>
      <h2>{enrolled ? t("Verify your identity","Հաստատեք ձեր ինքնությունը","Подтвердите личность") : t("Set up two-factor authentication","Կարգավորեք երկփուլ հաստատումը","Настройте двухфакторную аутентификацию")}</h2>
      {!setup && <p>{t("Use Google Authenticator or another compatible app. Access lasts 15 minutes.","Օգտագործեք Google Authenticator կամ համատեղելի այլ հավելված։ Մուտքը գործում է 15 րոպե։","Используйте Google Authenticator или совместимое приложение. Доступ действует 15 минут.")}</p>}
      <form ref={authForm} onSubmit={unlock}>
        {!enrolled && <label style={setup ? {display:"none"} : undefined}>{t("Current password","Ընթացիկ գաղտնաբառ","Текущий пароль")}<input type="password" name="password" required autoComplete="current-password" maxLength={1024}/></label>}
        {setup && <AuthenticatorSetup secret={setup.key} userId={String(settings.userId)} t={t}/>}
        {(setup || enrolled) && <label>{t("6-digit code","6-նիշ կոդ","Код из 6 цифр")}<input autoFocus name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" required/></label>}
        {alert}<div className="pa-row">{setup && <button type="button" disabled={busy} onClick={() => { authForm.current?.reset(); setSetup(undefined); setError(""); }}>{t("Start over","Սկսել նորից","Начать заново")}</button>}
        <button className="pa-primary" disabled={busy}>{setup || enrolled ? t("Unlock","Մուտք","Войти") : t("Continue","Շարունակել","Продолжить")}</button></div>
      </form></div></section>;
  const proof = session.proof;
  const list = directory?.companies || [];
  function openContract(id:number,plan?:string) {
    backTo(route);
    rememberPlan(plan);
    go({view:"subscription",id,period:currentMonth});
  }
  function closeContract(){
    if(assignment)go({view:"catalog",plan:assignment});
    else go(origin||{view:"subscriptions"});
  }
  const company=list.find(c=>c.id===contract?.companyId);
  const counts = { companies: list.length, active: list.filter(c => c.isActive).length, pending: list.filter(c => c.invitation).length, suspended: list.filter(c => !c.isActive).length };
  const results = list.filter(c => (!status || (status === "pending" ? c.invitation : c.isActive === (status === "active"))) &&
    (c.name.toLowerCase().includes(query.trim().toLowerCase()) || String(c.id) === query.replace("#", "")));
  const selected = list.find(c=>c.id===panel?.id);
  async function loadPanel(next:string,id:number,period?:number) {
    const path="/companies/"+id;
    const data=next==="billing" ? {billing:await call<BillingView>(settings,path+"/billing",proof)} :
      next==="members" ? {members:await call<Members>(settings,path+"/members",proof)} :
      {usage:await call<Statement>(settings,path+"/usage"+(period?"?period="+period:""),proof)};
    setBudgetSaved(false); setBillingSaved(false); nav.dirty.current=false; setPanel({id,...data}); setPriced(false);
  }
  function openPanel(next:string,id:number,period?:number) {
    go({view:next,id,period});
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
    nav.dirty.current=false;
  }
  function goFinance(view:string,q:FinanceQuery){go({view,id:q.companyId,period:q.period,kind:q.kind,currency:q.currency});}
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
  function refreshPage(){
    if(!nav.allow())return;
    void run(async()=>{await refresh();reloadPage(n=>n+1);});
  }
  function show(a?: Action) { setError(""); setAction(a); setCopied(false); }
  async function older(before:number,signal:AbortSignal){
    try{return await call<Audit>(settings,"/audit?before="+before,proof,undefined,"GET",signal);}
    catch(e){if(!signal.aborted&&e instanceof Failure&&(e.status===403||e.status===401)){clear();if(e.status===401)onUnauthorized();}throw e;}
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
  const owner = directory?.role==="Owner";
  const statusLabel = t("Status","Կարգավիճակ","Статус");
  const planLabel = t("Plan","Փաթեթ","Тариф");
  const usersLabel = t("Users / admins","Օգտատերեր / ադմիններ","Пользователи / админы");
  const createdLabel = t("Created","Ստեղծվել է","Создана");
  const actionsLabel = t("Actions","Գործողություններ","Действия");
  const date = (s:string) => new Date(s).toLocaleDateString(locale, locale==="en" ? {month:"short",day:"numeric",year:"numeric"} : undefined);
  const empty = t("No results","Արդյունք չկա","Нет результатов");
  return <section className="pa pa-workspace">
    <div className="pa-row aw-top"><div><h1>{platformTitle(locale)}</h1><small>{labels[access.role]} · SatisfAI</small></div>
      <div className="pa-actions">
        <button disabled={busy} onClick={refreshPage}><Icon name="refresh"/>{reload}</button>
        <button disabled={saving} onClick={() => {if(!nav.allow())return; endPlatformSession(settings,proof,!!access.canResume); clear(); }}><Icon name="lock"/>{t("Lock","Կողպել","Заблокировать")}</button>
      </div>
    </div>
    {nav.warning&&<div className="aw-expiry" role="alert">{t("Administration will lock soon. Finish your edits before it locks.","Բաժինը շուտով կկողպվի։ Ավարտեք խմբագրումը։","Раздел скоро заблокируется. Завершите редактирование.")}</div>}
    {directory&&loaded&&<AdminNav d={directory} route={route} go={go} period={currentMonth} t={t} labels={labels} busy={saving}>
      {tab==="companies"&&<div className="aw-toolbar">
        <div className="aw-search">
          <Icon name="search"/>
          <input type="search" value={query} onChange={e=>setQuery(e.target.value)} aria-label={name}
            placeholder={t("Search by name or ID","Որոնել անունով կամ ID-ով","Поиск по имени или ID")}/>
        </div>
        <select className="aw-filter" aria-label={statusLabel} disabled={busy} value={status} onChange={e=>setStatus(e.target.value)}>
          {Object.entries(counts).map(([key,value])=><option key={key} value={key==="companies"?"":key}>
            {key==="companies"?t("All statuses","Բոլորը","Все статусы"):labels[key]} ({value})
          </option>)}
        </select>
        <button className="pa-primary" disabled={busy} onClick={()=>show({type:"create"})}><Icon name="plus"/>{labels.create}</button>
      </div>}
    </AdminNav>}
    {(!directory||loading||route!==loaded)&&!error&&<p role="status" className="aw-wait">{t("Loading…","Բեռնվում է…","Загрузка…")}</p>}
    {!action&&alert}
    {directory&&loaded===route&&!loading&&<div className={"pa-card aw-card"+(tab==="companies"?" aw-directory-card":"")} onChangeCapture={e=>{
      if((e.target as Element).closest("form, .sub-editor fieldset")&&!(e.target as Element).closest(".fn-sim, .svc-compare, [type=search]"))nav.dirty.current=true;
    }}>
    {tab==="subscription"&&company&&contract&&directory.role==="Owner"&&<>
      <ContractEditor key={company.id} company={company} record={contract} t={t} busy={busy} error=""
        close={closeContract} onSave={data=>void run(async()=>{
          await call(settings,"/companies/"+company.id+"/subscription",proof,data,"PUT");
          nav.dirty.current=false;
          await refresh();
          setSaved(true);
          go(assignment?{view:"catalog",plan:assignment}:{view:"subscriptions"});
        })}/>
    </>}
    {tab==="ledger"&&ledger&&<div className="aw-links">
      <button disabled={busy} onClick={()=>openPanel("usage",ledger.query.id,ledger.data.period)}>{labels.usage}</button>
      <button disabled={busy} onClick={()=>openPanel("billing",ledger.query.id,ledger.data.period)}>{labels.billing}</button>
    </div>}
      {tab==="ledger" && directory?.role==="Owner" &&
        <UsageLedger key={JSON.stringify(ledger?.query)} t={t} companies={list} busy={busy} query={ledger?.query} data={ledger?.data}
          saved={ledger?.saved} load={q=>ledgerLink(q,q.id===route.id&&q.period===route.period)}
          inspect={(source,done)=>ledger&&void run(async()=>done(await call<LedgerDetail>(settings,
            ledgerPath(ledger.query)+"&source="+encodeURIComponent(source),proof)))}
          amend={input=>ledger&&void run(async()=>{
            await call(settings,"/companies/"+ledger.query.id+"/ledger",proof,{...input,period:ledger.query.period},"PUT");
            nav.dirty.current=false; await loadLedger({...ledger.query,page:0},true);
          })}
          download={()=>ledger&&void run(()=>downloadLedger(ledger.query))}/>}
      {tab==="monitoring" && directory?.role==="Owner" && monitoring &&
        <Monitoring rows={monitoring} t={t} busy={busy} open={id=>openPanel("usage",id)}
          ledger={(id,period,review)=>ledgerLink({id,period,status:review?"review":undefined})}/>} 
      {tab==="finance" && directory?.role==="Owner" && finance?.report &&
        <FinancialOverview key={JSON.stringify(finance.query)} report={finance.report} t={t} busy={busy} query={finance.query}
          change={q=>goFinance("finance",q)} exportFile={()=>void run(()=>exportFinance(finance.query))}
          costs={companyId=>goFinance("costs",{...finance.query,companyId,kind:"rates"})}
          bill={(id,allMonths)=>openPanel("billing",id,allMonths?undefined:finance.query.period)}/>} 
      {tab==="costs" && directory?.role==="Owner" && finance?.cost &&
        <CostManagement key={JSON.stringify([finance.query,finance.cost.revision,finance.cost.effective?.revision])}
          view={finance.cost} companies={list} t={t} busy={busy} query={finance.query} saved={!!finance.saved}
          change={q=>goFinance("costs",q)} overview={()=>goFinance("finance",{...finance.query,period:Math.min(defaultFinance().period,finance.query.period)})}
          compare={(values,done)=>void run(async()=>done(await call<Parameters<typeof done>[0]>(settings,"/finance/compare",proof,{...finance.query,...values})))}
          saveAddon={values=>void run(async()=>{
            const {companyId,currency,period}=finance.query;
            await call(settings,"/finance/addons",proof,{...values,companyId,currency,period},"PUT");
            await loadFinance("costs",finance.query,true);
          })}
          save={values=>void run(async()=>{
            await call(settings,"/finance/costs",proof,values,"PUT");
            await loadFinance("costs",finance.query,true);
          })}/>}
      {tab==="catalog" && directory?.role==="Owner" && <>
        {catalogSaved && <p className="pa-hint" role="status">{t("Tariff changes saved.","Փոփոխությունները պահպանված են։","Изменения тарифов сохранены.")}</p>}
        {catalog && <TariffManagement key={JSON.stringify([catalog.plans.map(p=>[p.planId,p.revision]),catalog.companies.map(c=>[c.id,c.version,c.contractVersion,c.current,c.isActive])])}
          data={catalog} busy={busy} t={t} usage={id=>openPanel("usage",id)} subscribe={openContract}
          initialPage={route.mode} initialAssignment={route.plan} navigate={mode=>go({view:"catalog",mode})}
          save={(path,body)=>void run(async()=>{
            setCatalogSaved(false);
            await call(settings,"/tariffs"+path,proof,body);
            nav.dirty.current=false; await loadCatalog(true);
          })}/>}
      </>}
      {(tab==="usage" || tab==="members" || tab==="billing") && directory?.role==="Owner" && <>
        {tab==="usage"&&panel?.usage&&<div className="aw-links"><button disabled={busy} onClick={()=>ledgerLink({id:panel.id,period:panel.usage?.period})}>{labels.ledger}</button></div>}
        {budgetSaved && <p role="status" className="pa-hint">{t("Budget saved.","Բյուջեն պահպանվեց։","Бюджет сохранён.")}</p>}
        {priced && <p role="status" className="pa-hint">{t("Tariff saved.","Սակագինը պահպանվեց։","Тариф сохранён.")}</p>}
        {panel?.billing && selected && <>
          {billingSaved && <p className="pa-hint" role="status">{t("Billing updated.","Պահպանված է։","Данные обновлены.")}</p>}
          <Invoices selectedMonth={invoiceMonth} onMonth={setInvoiceMonth} setup={()=>openContract(panel.id)} key={panel.id} refresh={()=>loadPanel("billing",panel.id)} view={panel.billing} t={t} settings={settings} busy={busy} proof={proof}
            submit={({period,body})=>void run(async()=>{
              const path="/companies/"+panel.id+"/billing";
              await call(settings,period?path+"/"+period:path,proof,body,period?"POST":"PUT");
              await loadPanel("billing",panel.id);setBillingSaved(true);
            })}/>
        </>}
        {panel?.usage && selected && <Usage setup={()=>openContract(panel.id)} key={panel.id+"-"+panel.usage.version} s={panel.usage} busy={busy} t={t}
          budget={data=>void run(async()=>{
            await call(settings,"/companies/"+panel.id+"/budget",proof,data,"PUT");
            await loadPanel("usage",panel.id,route.period); setBudgetSaved(true);
          })}
          load={period=>openPanel("usage",panel.id,period)} save={data=>void run(async()=>{
            await call(settings,"/companies/"+panel.id+"/tariff",proof,data,"PUT");
            await loadPanel("usage",panel.id,route.period); setPriced(true);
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
        <Subscriptions filters={subscriptionFilter} onFilter={filterSubscriptions} companies={list} summaries={directory.subscriptions || []} busy={busy} open={openContract} t={t}/>
      </>}
      {tab==="companies" && <div className="aw-directory">
        <table aria-label={labels.companies}>
          <colgroup>
            <col/><col className="aw-state-col"/>
            {owner&&<col className="aw-plan-col"/>}
            <col className="aw-users-col"/><col className="aw-date-col"/><col className="aw-tools-col"/>
          </colgroup>
          <thead><tr>
            <th scope="col">{name}</th><th scope="col">{statusLabel}</th>
            {owner&&<th scope="col">{planLabel}</th>}
            <th scope="col" className="aw-people">{usersLabel}</th>
            <th scope="col">{createdLabel}</th><th scope="col">{actionsLabel}</th>
          </tr></thead>
          <tbody>{results.map(c => {
            const plan=owner ? directory.subscriptions?.find(s=>s.companyId===c.id)?.plan : undefined;
            const initials=c.name.trim().split(/\s+/).slice(0,2).map(word=>Array.from(word)[0]).join("").toUpperCase();
            return <tr key={c.id}>
              <td className="aw-identity">
                <div className="aw-company">
                  <span className="aw-avatar" aria-hidden="true" data-color={c.id%5}>{initials}</span>
                  <div>{c.id>1&&owner
                    ? <button className="aw-name" disabled={busy} onClick={()=>openContract(c.id)}>{c.name}</button>
                    : <b>{c.name}</b>}
                    <span className="aw-id">#{c.id}</span>
                  </div>
                </div>
              </td>
              <td className="aw-status">
                <span className={"pa-badge "+(c.isActive?"active":"suspended")}>{c.isActive?labels.active:labels.suspended}</span>
                {c.invitation && <small>{Date.parse(c.invitation)<Date.now()?labels.expired:labels.pending}</small>}
              </td>
              {owner&&<td data-label={planLabel}>{c.id===1?"—":plan||<span className="aw-secondary">{t("No plan","Առանց պլանի","Без плана")}</span>}</td>}
              <td data-label={usersLabel} className="aw-people">{c.users} <span className="aw-slash">/</span> {c.admins}</td>
              <td data-label={createdLabel} className="aw-date"><time dateTime={c.createdAt}>{date(c.createdAt)}</time></td>
              <td className="aw-tools">{c.id===1
                ? <span className="aw-secondary">{t("Platform operator","Հարթակի օպերատոր","Владелец платформы")}</span>
                : <div className="aw-row-tools">
                  {owner&&<button className="aw-open" disabled={busy} onClick={()=>openContract(c.id)}>{t("Open","Բացել","Открыть")}<Icon name="open"/></button>}
                  <CompanyActions label={actionsLabel+" · "+c.name} busy={busy}>
                    <button disabled={busy} onClick={()=>show({type:"rename",company:c})}><Icon name="edit"/>{labels.rename}</button>
                    {owner&&<button disabled={busy} onClick={()=>openPanel("members",c.id)}><Icon name="people"/>{t("Users","Օգտատերեր","Пользователи")}</button>}
                    {c.invitation&&c.isActive&&<button disabled={busy} onClick={()=>show({type:"invite",company:c})}><Icon name="mail"/>{labels.invite}</button>}
                    <button disabled={busy} className={c.isActive?"pa-danger":""} onClick={()=>show({type:"status",company:c})}>
                      <Icon name={c.isActive?"pause":"restore"}/>{c.isActive?labels.suspend:labels.restore}
                    </button>
                  </CompanyActions>
                </div>}
              </td>
            </tr>;
          })}</tbody>
        </table>
        {!results.length&&<div className="aw-empty" role="status">
          <p>{empty}</p>
          {(query||status)&&<button onClick={()=>{setQuery("");setStatus("");}}>{t("Clear filters","Մաքրել զտիչները","Сбросить фильтры")}</button>}
        </div>}
      </div>}
      {tab === "operators" && <><p className="pa-hint">{t("Owners manage access. Operations can manage companies and view the audit log. Each operator must set up MFA.",
        "Սեփականատերերը կառավարում են հասանելիությունը։ Կառավարիչները կարող են կառավարել ընկերությունները և դիտել մատյանը։ MFA-ն պարտադիր է։",
        "Владельцы управляют доступом. Операторы управляют компаниями и видят журнал. MFA обязательна.")}</p>
        {directory?.operators?.map(m => <div className="pa-row pa-entry" key={m.id}><div><b>{m.fullName || m.email}</b><small>#{m.id} · {m.email}{m.role && (m.enrolled ? " · MFA ✓" : " · MFA —")}</small></div>
          <select aria-label={m.email} value={m.role || "None"} disabled={busy || m.id === directory.actorId}
            onChange={e => show({type:"operator", member:m, role:e.target.value})}>{["None","Operations","Owner"].map(r => <option key={r} value={r}>{labels[r]}</option>)}</select></div>)}</>}
      {tab==="partners"&&owner&&access.allowed&&access.role==="Owner"&&partners&&
        <PbxPartners data={partners} t={t} locale={locale} busy={busy}
          dirty={nav.dirty}
          saveSubscription={async (partner,update)=>{
            let saved=false;
            await run(async()=>{
              const subscription=await call<PartnerSubscription>(settings,"/partners/"+partner+"/subscription",proof,update,"PUT");
              setPartners(current=>current===partners ? {...current,partners:current.partners.map(row=>
                row.partner===partner ? {...row,subscription} : row)} : current);
              saved=true;
            });
            return saved;
          }}
          endpoint={settings.baseUrl.replace(/\/+$/, "")+"/api/partners/v1/activate"}
          refresh={()=>reloadPage(n=>n+1)}
          save={async (row,revoke)=>{
            const path="/partners/"+row.partner+"/token";
            let issued:string|undefined;
            await run(async()=>{
              if(revoke){
                await call(settings,path+"?expectedRevision="+encodeURIComponent(row.revision),proof,undefined,"DELETE");
                reloadPage(n=>n+1);
              }else{
                issued=(await call<{token:string;revision:string}>(settings,path,proof,{expectedRevision:row.revision})).token;
              }
            });
            return issued;
          }}/>}
      {tab==="audit"&&audit&&<AuditTrail key={revision} first={audit} older={older} companies={directory.companies} actors={directory.operators||[]} labels={labels} t={t} locale={locale}/>}
    </div>}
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

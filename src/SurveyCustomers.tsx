import { useEffect, useRef, useState } from "react";
import { permits } from "./permissions";
import { surveyMessages } from "./surveyMessages";
import "./surveyCustomers.css";
import { request } from "./api";
import { useI18n } from "./i18n";
import type { AppSettings, LocaleCode } from "./types";

export const customerText = (locale: LocaleCode) => locale === "hy"
  ? ["Հաճախորդներ","Բաց թողնել կարանտինում գտնվողներին","Ուղարկելուց հետո սահմանել կարանտին","Տևողություն (րոպե)","Անուն, էլ․ հասցե, հեռախոս կամ ID","Միայն կարանտինում","Հաճախորդ","Վերջին ուղարկումը","Կարանտինի ավարտ","Տվյալներ չկան","Բեռնում…","Բեռնումը ձախողվեց","Բաց է թողնվել","Անտեսել կարանտինը","Նախորդ","Հաջորդ"]
  : locale === "ru"
  ? ["Клиенты","Пропускать клиентов на карантине","Назначать карантин после отправки","Длительность (мин)","Имя, почта, телефон или ID","Только на карантине","Клиент","Последняя отправка","Карантин до","Нет клиентов","Загрузка…","Ошибка загрузки","Пропущено","Игнорировать карантин","Назад","Далее"]
  : ["Customers","Skip quarantined customers","Quarantine after sending","Duration (minutes)","Name, email, phone or ID","Quarantined only","Customer","Last sent","Quarantined until","No customers found","Loading…","Could not load customers","Skipped in quarantine","Bypass quarantine","Previous","Next"];

const icons = {
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6",
  history: "M4 10a8 8 0 1 1 2 8M4 4v6h6M12 8v5l3 2",
  set: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM10 9v6m4-6v6",
  release: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM8 12l3 3 5-6",
  close: "M6 6l12 12M6 18 18 6",
  user: "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2",
};
function Icon({ name }: { name: keyof typeof icons }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24"><path d={icons[name]} /></svg>;
}

function Contact({ customer }: { customer: Customer }) {
  return <div className="sv-contact">
    <span className="svc-avatar" aria-hidden="true">{customer.name.trim().slice(0, 1).toUpperCase() || <Icon name="user" />}</span>
    <div><strong>{customer.name || customer.contactKey}</strong>
      {customer.name && <small>{customer.contactKey}</small>}</div>
  </div>;
}

function Stamp({ value }: { value?: string | null }) {
  const { intlLocale } = useI18n();
  if (!value) return <span className="svc-missing">—</span>;
  const date = new Date(value);
  return <time className="svc-time" dateTime={value} title={date.toLocaleString(intlLocale)}>
    {date.toLocaleDateString(intlLocale, { dateStyle: "medium" })}
    <small>{date.toLocaleTimeString(intlLocale, { timeStyle: "short" })}</small>
  </time>;
}

const labels = {
  en: { status: "Status", available: "Active", held: "Quarantined", history: "Sent surveys", set: "Quarantine", release: "Remove from quarantine", actions: "Actions",
    survey: "Survey", campaign: "Campaign", channel: "Channel", sent: "Sent", reminder: "Reminder",
    none: "No surveys have been sent to this customer.", failed: "Could not load sent surveys.",
    confirm: "Allow future campaigns to reach this customer again? Previously skipped surveys will stay skipped.",
    hint: "Campaigns that respect quarantine will skip this customer until the selected time has elapsed.",
    conflict: "The quarantine changed or a delivery is in progress. Close and try again.",
    error: "Could not update quarantine.", added: "Customer quarantined.", removed: "Quarantine removed." },
  hy: { status: "Կարգավիճակ", available: "Ակտիվ", held: "Կարանտինում", history: "Ուղարկված հարցումներ", set: "Կարանտին սահմանել", release: "Հանել կարանտինից", actions: "Գործողություններ",
    survey: "Հարցում", campaign: "Արշավ", channel: "Ալիք", sent: "Ուղարկվել է", reminder: "Հիշեցում",
    none: "Այս հաճախորդին դեռ հարցում չի ուղարկվել։", failed: "Չհաջողվեց բեռնել ուղարկված հարցումները։",
    confirm: "Թույլատրե՞լ նոր հարցումների ուղարկումը։ Նախկինում բաց թողնված հարցումները չեն ուղարկվի։",
    hint: "Կարանտինը հաշվի առնող արշավները նշված ժամանակահատվածում բաց կթողնեն այս հաճախորդին։",
    conflict: "Կարանտինը փոխվել է կամ ուղարկումն ընթացքի մեջ է։ Փակեք և կրկին փորձեք։",
    error: "Չհաջողվեց փոխել կարանտինը։", added: "Կարանտինը սահմանված է։", removed: "Կարանտինը հանված է։" },
  ru: { status: "Статус", available: "Активен", held: "На карантине", history: "Отправленные опросы", set: "В карантин", release: "Снять карантин", actions: "Действия",
    survey: "Опрос", campaign: "Кампания", channel: "Канал", sent: "Отправлено", reminder: "Напоминание",
    none: "Этому клиенту ещё не отправляли опросы.", failed: "Не удалось загрузить отправленные опросы.",
    confirm: "Снова разрешить отправку опросов? Пропущенные опросы не будут отправлены повторно.",
    hint: "Кампании с учётом карантина будут пропускать этого клиента в течение указанного времени.",
    conflict: "Карантин изменился или идёт отправка. Закройте окно и повторите попытку.",
    error: "Не удалось обновить карантин.", added: "Клиент помещён в карантин.", removed: "Карантин снят." },
};

type Customer = { contactKey: string; name: string; lastSentAt?: string; quarantineUntil?: string | null };
type Page = { more: boolean; items: Customer[] };
type HistoryPage = { more: boolean; items: { id: string; survey: string; surveyVersion: number;
  campaign: string; channel: string; sentAt: string; remindedAt?: string }[] };
type Selection = { customer: Customer; action: "history" | "set" | "release" };
const root = (s: AppSettings) => "/api/companies/" + encodeURIComponent(s.companyId) + "/surveys/customers";
const json = { "Content-Type": "application/json" };

function CustomerDialog({ settings, selection, close }: { settings: AppSettings; selection: Selection;
  close: (message?: string) => void }) {
  const { locale, intlLocale } = useI18n();
  const t = customerText(locale), l = labels[locale], common = surveyMessages(locale);
  const { customer, action } = selection;
  const ref = useRef<HTMLDialogElement>(null);
  const [page, go] = useState(1);
  const [history, setHistory] = useState<HistoryPage | null>();
  const [minutes, duration] = useState("15");
  const [busy, saving] = useState(false);
  const [error, fail] = useState("");
  const valid = Number.isInteger(+minutes) && +minutes >= 1 && +minutes <= 525600;
  const time = (value?: string | null) => value ? new Date(value).toLocaleString(intlLocale) : "—";
  useEffect(() => {
    const el = ref.current!;
    if (el.showModal) el.showModal(); else el.open = true;
    el.querySelector("input")?.focus();
    return () => el.close?.();
  }, []);
  useEffect(() => {
    if (action !== "history") return;
    const controller = new AbortController(), signal = controller.signal;
    setHistory(undefined);
    request<HistoryPage>(settings, root(settings) + "/history", { method: "POST", signal, headers: json,
      cache: "no-store", body: JSON.stringify({ contactKey: customer.contactKey, page }) })
      .then(result => { if (!signal.aborted) setHistory(result); })
      .catch(() => { if (!signal.aborted) setHistory(null); });
    return () => controller.abort();
  }, [settings, customer.contactKey, action, page]);

  async function submit() {
    if (busy || !valid || action === "history") return;
    saving(true);
    fail("");
    try {
      const body = { contactKey: customer.contactKey, action,
        ...(action === "set" ? { minutes: +minutes } : { expectedUntil: customer.quarantineUntil }) };
      await request(settings, root(settings) + "/quarantine", { method: "PUT", headers: json, body: JSON.stringify(body) });
      close(action === "set" ? l.added : l.removed);
    } catch (e) {
      fail((e as { status?: number }).status === 409 ? l.conflict : l.error);
      saving(false);
    }
  }

  return <dialog className={"modal-card sv-dialog sv-customer-dialog " + (action === "history" ? "sv-sent" : "")}
    ref={ref} aria-labelledby="customer-action" onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <header className="modal-heading">
      <h2 id="customer-action"><Icon name={action} />{l[action]}</h2>
      <button className="secondary-button sv-icon" aria-label={common("close")} disabled={busy} onClick={() => close()}><Icon name="close" /></button>
    </header>
    <Contact customer={customer} />
    {action === "history" ? <>
      {!history?.items.length ? <p role="status">{history === null ? l.failed : history ? l.none : t[10]}</p> :
        <div className="sv-sent-scroll"><table>
          <thead><tr><th>{l.survey}</th><th>{l.campaign}</th><th>{l.channel}</th><th>{l.sent}</th><th>{l.reminder}</th></tr></thead>
          <tbody>{history.items.map(item => <tr key={item.id}>
            <td>{item.survey} · v{item.surveyVersion}</td><td>{item.campaign}</td><td><span className="sv-language">{item.channel}</span></td>
            <td><Stamp value={item.sentAt} /></td><td><Stamp value={item.remindedAt} /></td>
          </tr>)}</tbody>
        </table></div>}
      {(page > 1 || history?.more) && <footer className="sv-actions">
        <button className="secondary-button small-button" disabled={page === 1} onClick={() => go(page - 1)}>{t[14]}</button>{page}
        <button className="secondary-button small-button" disabled={!history?.more} onClick={() => go(page + 1)}>{t[15]}</button>
      </footer>}
    </> : <form onSubmit={e => { e.preventDefault(); void submit(); }}>
      {action === "set" ? <>
        <label>{t[3]}<input disabled={busy} type="number" required min={1} max={525600} step={1}
          value={minutes} onChange={e => duration(e.target.value)} /></label>
        <small>{l.hint}</small>
      </> : <><strong>{t[8]} · {time(customer.quarantineUntil)}</strong><div>{l.confirm}</div></>}
      {error && <p role="alert">{error}</p>}
      <footer className="sv-actions">
        <button className="secondary-button" type="button" disabled={busy} onClick={() => close()}>{common("cancel")}</button>
        <button type="submit" disabled={busy || !valid || error === l.conflict}>{busy ? common("saving") : l[action]}</button>
      </footer>
    </form>}
  </dialog>;
}

export function SurveyCustomers({ settings }: { settings: AppSettings }) {
  const { locale, intlLocale } = useI18n();
  const t = customerText(locale);
  const l = labels[locale];
  const canWrite = !!settings.userId && !settings.apiToken && permits(settings, "surveys", "write") &&
    permits(settings, "surveyCampaigns", "write");
  const [selection, choose] = useState<Selection>();
  const [notice, notify] = useState("");
  const [q, search] = useState("");
  const [active, filter] = useState(false);
  const [page, go] = useState(1);
  const [data, set] = useState<Page | null>();
  const [refresh, tick] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ q: q.trim(), active: String(active), page: String(page) });
      request<Page>(settings, root(settings),
        { signal, cache: "no-store" }, params).then(result => { if (signal.aborted) return;
          if (page > 1 && !result.items.length) go(page - 1);
          else set(result); })
        .catch(() => { if (!signal.aborted) set(null); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [settings,q,active,page,refresh]);
  useEffect(() => {
    const expiry = Math.min(...(data?.items ?? []).map(x => Date.parse(x.quarantineUntil ?? "")).filter(x => x > Date.now()));
    if (!Number.isFinite(expiry)) return;
    const timer = window.setTimeout(() => tick(x => x + 1), Math.min(2147483647, expiry - Date.now() + 100));
    return () => clearTimeout(timer);
  }, [data]);
  function jump(n: number) { go(n); set(undefined); notify(""); }
  return <section className="svc">
    <div className="svc-tools">
      <div className="svc-search"><Icon name="search" />
      <input type="search" aria-label={t[4]} placeholder={t[4]} maxLength={254}
        value={q} onChange={e => { search(e.target.value); jump(1); }} />
      </div>
      <label className="svc-filter"><input type="checkbox" checked={active} onChange={e => { filter(e.target.checked); jump(1); }} /> {t[5]}</label>
    </div>
    {notice && <p role="status" className="sv-saved">{notice}</p>}
    {selection && <CustomerDialog settings={settings} selection={selection} close={message => {
      choose(undefined);
      if (selection.action !== "history") {
        notify(message ?? "");
        set(undefined);
        tick(x => x + 1);
      }
    }} />}
    {!data?.items.length ? <p className="sv-empty" role="status">{data === null ? t[11] : data ? t[9] : t[10]}</p> :
      <table className="sv-table svc-grid">
        <thead><tr><th scope="col">{t[6]}</th><th scope="col">{t[7]}</th>
          <th scope="col">{l.status}</th><th scope="col">{l.actions}</th></tr></thead>
        <tbody>{data.items.map(c => {
          const held = !!c.quarantineUntil && Date.parse(c.quarantineUntil) > Date.now();
          const action = held ? "release" : "set";
          return <tr key={c.contactKey}>
            <td><Contact customer={c} /></td>
            <td><small className="svc-mobile-label">{t[7]}</small><Stamp value={c.lastSentAt} /></td>
            <td><small className="svc-mobile-label">{l.status}</small>
              <span className="svc-status" data-held={held}>{held ? l.held : l.available}</span>
              {held && <small className="svc-until">{t[8]} · {new Date(c.quarantineUntil!).toLocaleString(intlLocale,
                { dateStyle: "medium", timeStyle: "short" })}</small>}
            </td>
            <td><div className="sv-actions">
              <button className="secondary-button small-button button-with-icon sv-design-button"
                onClick={() => choose({ customer: c, action: "history" })}>
                <Icon name="history" />{l.history}
              </button>
              {canWrite && <button className="secondary-button small-button button-with-icon"
                onClick={() => choose({ customer: c, action })}>
                <Icon name={action} />{l[action]}
              </button>}
            </div></td>
          </tr>;
        })}</tbody>
      </table>}
    {(page > 1 || data?.more) && <div className="sv-actions sv-pagination">
      <button className="secondary-button small-button" disabled={page === 1} onClick={() => jump(page-1)}>{t[14]}</button>{page}
      <button className="secondary-button small-button" disabled={!data?.more} onClick={() => jump(page+1)}>{t[15]}</button>
    </div>}
  </section>;
}


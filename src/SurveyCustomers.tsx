import { useEffect, useState } from "react";
import { request } from "./api";
import { useI18n } from "./i18n";
import type { AppSettings, LocaleCode } from "./types";

export const customerText = (locale: LocaleCode) => locale === "hy"
  ? ["Հաճախորդներ","Բաց թողնել կարանտինում գտնվողներին","Ուղարկելուց հետո սահմանել կարանտին","Տևողություն (րոպե)","Անուն, էլ․ հասցե, հեռախոս կամ ID","Միայն կարանտինում","Հաճախորդ","Վերջին ուղարկումը","Կարանտինի ավարտ","Տվյալներ չկան","Բեռնում…","Բեռնումը ձախողվեց","Բաց է թողնվել","Անտեսել կարանտինը","Նախորդ","Հաջորդ"]
  : locale === "ru"
  ? ["Клиенты","Пропускать клиентов на карантине","Назначать карантин после отправки","Длительность (мин)","Имя, почта, телефон или ID","Только на карантине","Клиент","Последняя отправка","Карантин до","Нет клиентов","Загрузка…","Ошибка загрузки","Пропущено","Игнорировать карантин","Назад","Далее"]
  : ["Customers","Skip quarantined customers","Quarantine after sending","Duration (minutes)","Name, email, phone or ID","Quarantined only","Customer","Last sent","Quarantined until","No customers found","Loading…","Could not load customers","Skipped in quarantine","Bypass quarantine","Previous","Next"];

type Page = { more: boolean; items: { contactKey: string; name: string; lastSentAt?: string; quarantineUntil?: string }[] };

export function SurveyCustomers({ settings }: { settings: AppSettings }) {
  const { locale, intlLocale } = useI18n();
  const t = customerText(locale);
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
      request<Page>(settings, "/api/companies/" + encodeURIComponent(settings.companyId) + "/surveys/customers",
        { signal, cache: "no-store" }, params).then(result => { if (!signal.aborted) set(result); })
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
  const time = (value?: string) => value ? new Date(value).toLocaleString(intlLocale) : "—";
  function jump(n: number) { go(n); set(undefined); }
  return <section>
    <div className="sv-actions">
      <input type="search" style={{width:"min(100%, 24rem)"}} aria-label={t[4]} placeholder={t[4]} maxLength={254}
        value={q} onChange={e => { search(e.target.value); jump(1); }} />
      <label><input type="checkbox" checked={active} onChange={e => { filter(e.target.checked); jump(1); }} /> {t[5]}</label>
    </div>
    {!data?.items.length ? <p role="status">{data === null ? t[11] : data ? t[9] : t[10]}</p> :
      <div style={{overflowX:"auto"}}><table className="sv-table">
        <thead><tr><th>{t[6]}</th><th>{t[7]}</th><th>{t[8]}</th></tr></thead>
        <tbody>{data.items.map(c => <tr key={c.contactKey}>
          <td><strong>{c.name}</strong><div>{c.contactKey}</div></td><td>{time(c.lastSentAt)}</td>
          <td>{c.quarantineUntil && Date.parse(c.quarantineUntil) > Date.now()
            ? <span className="sc-badge">{time(c.quarantineUntil)}</span> : "—"}</td>
        </tr>)}</tbody>
      </table></div>}
    {(page > 1 || data?.more) && <div className="sv-actions">
      <button disabled={page === 1} onClick={() => jump(page-1)}>{t[14]}</button>{page}
      <button disabled={!data?.more} onClick={() => jump(page+1)}>{t[15]}</button>
    </div>}
  </section>;
}


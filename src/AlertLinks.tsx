import { useEffect, useState } from "react";
import { request } from "./api";
import { useI18n } from "./i18n";
import type { AppSettings, CallFilters } from "./types";
import type { AlertItem } from "./alertsApi";
import { fetchAlertRules } from "./alertsApi";
import { permits } from "./permissions";
import "./alertLinks.css";

type Marker = Pick<AlertItem, "id" | "name" | "severity" | "status" | "conversationId" | "ruleId">;
type Summary = {unread: number; latestId: number | null};
const labels = {
  alerts: ["Alerts", "Ահազանգեր", "Оповещения"],
  status: ["Alert status", "Ահազանգի կարգավիճակ", "Статус оповещения"],
  severity: ["Alert severity", "Կարևորություն", "Важность"],
  rule: ["Alert rule", "Ահազանգի կանոն", "Правило оповещения"],
  all: ["With alerts", "Ահազանգերով", "С оповещениями"],
  active: ["Active", "Ակտիվ", "Активные"],
  open: ["New", "Նոր", "Новые"],
  acknowledged: ["Acknowledged", "Ընդունված", "Принятые"],
  overdue: ["Overdue", "Ժամկետանց", "Просроченные"],
  resolved: ["Resolved", "Լուծված", "Закрытые"],
  falsePositive: ["False positive", "Կեղծ ահազանգ", "Ложные"],
  critical: ["Critical", "Կրիտիկական", "Критическая"],
  high: ["High", "Բարձր", "Высокая"],
  medium: ["Medium", "Միջին", "Средняя"],
  low: ["Low", "Ցածր", "Низкая"],
  failed: ["Alerts unavailable", "Ահազանգերն անհասանելի են", "Оповещения недоступны"],
  none: ["No alerts", "Ահազանգեր չկան", "Нет оповещений"],
};
export const alertLabel = (locale: string, key: keyof typeof labels = "alerts") =>
  labels[key][locale === "hy" ? 1 : locale === "ru" ? 2 : 0];
const root = (s: AppSettings) => "/api/companies/" + encodeURIComponent(s.companyId) + "/alerts";

export function AlertBell({settings, revision, open}: {
  settings: AppSettings; revision: number; open: (id?: number) => void;
}) {
  const { locale } = useI18n();
  const [summary, setSummary] = useState<Summary>();
  useEffect(() => {
    const controller = new AbortController();
    const update = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const value = await request<Summary>(settings, root(settings) + "/summary",
          {signal:controller.signal, cache:"no-store"});
        if (!controller.signal.aborted) setSummary(value);
      } catch { if (!controller.signal.aborted) setSummary(undefined); }
    };
    void update();
    const timer = window.setInterval(update, 30000);
    document.addEventListener("visibilitychange", update);
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener("visibilitychange", update); };
  }, [settings, revision]);
  const count = summary?.unread ?? 0;
  const text = alertLabel(locale) + (count ? " · " + count : "");
  return <button type="button" className="ca-alert-bell" title={text} aria-label={text}
    onClick={() => open(summary?.latestId ?? undefined)}>
    <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 9a6 6 0 0 0-12 0C6 16 3.5 16 3.5 17.5h17C20.5 16 18 16 18 9ZM10 21h4M12 2v1" />
    </svg>
    {count > 0 && <b>{count > 99 ? "99+" : count}</b>}
  </button>;
}

export function useAlertMarkers(settings: AppSettings, enabled: boolean, ids: string[], revision: number) {
  const [markers, setMarkers] = useState<Marker[] | null | undefined>();
  const key = JSON.stringify(ids);
  useEffect(() => {
    setMarkers(undefined);
    if (!enabled || key === "[]") return;
    const c = new AbortController();
    void request<Marker[]>(settings, root(settings) + "/grid", {
      method:"POST", body:key, headers:{"Content-Type":"application/json"}, signal:c.signal,
    }).then(rows => {
      if (!c.signal.aborted) setMarkers(Array.isArray(rows) ? rows : null);
    }).catch(() => { if (!c.signal.aborted) setMarkers(null); });
    return () => c.abort();
  }, [settings, enabled, key, revision]);
  return markers;
}
const rank = ["critical", "high", "medium", "low"];
export function AlertMarkers({markers, conversationId, open, expanded}: {
  markers: Marker[] | null | undefined; conversationId: string; open: (id: number) => void; expanded?: boolean;
}) {
  const { locale } = useI18n();
  const rows = markers?.filter(x => x.conversationId === conversationId)
    .sort((a,b) => rank.indexOf(a.severity) - rank.indexOf(b.severity)) ?? [];
  if (!rows.length) return <span className="ca-alert-empty" title={markers === null ? alertLabel(locale,"failed") : undefined}>
    {markers === null ? "!" : markers === undefined ? "…" : expanded ? alertLabel(locale,"none") : "—"}
  </span>;
  return <span data-i18n-skip className={"ca-alert-links" + (expanded ? " expanded" : "")}>
    {rows.slice(0, expanded ? rows.length : 1).map(row =>
      <button key={row.id} type="button" className={"ca-alert-link level-" + row.severity}
        title={row.name + " · " + alertLabel(locale,row.severity) + " · " + alertLabel(locale,row.status)}
        onClick={e => {e.stopPropagation(); open(row.id);}} onKeyDown={e => e.stopPropagation()}>
        <span>{row.name}</span>{!expanded && rows.length > 1 && <b>+{rows.length-1}</b>}
      </button>)}
  </span>;
}

export function AlertFilters({filters, update, settings}: {
  filters: CallFilters; update: (patch: Partial<CallFilters>) => void; settings: AppSettings;
}) {
  const {locale} = useI18n();
  const [rules, setRules] = useState<{id: number; name: string}[]>([]);
  const canList = permits(settings, "alerts.rules");
  useEffect(() => {
    setRules([]);
    if (!canList) return;
    const controller = new AbortController();
    void fetchAlertRules(settings, controller.signal).then(result => {
      if (!controller.signal.aborted && Array.isArray(result.rules))
        setRules(result.rules.map(({id, name}) => ({id, name})));
    }).catch(() => { /* Calls are still usable if the rule directory is unavailable. */ });
    return () => controller.abort();
  }, [settings, canList]);
  return <>
    {canList && (rules.length > 0 || !!filters.alertRuleId) &&
      <select data-i18n-skip aria-label={alertLabel(locale,"rule")} value={filters.alertRuleId ?? ""}
        onChange={e => update({alertRuleId:Number(e.target.value) || undefined})}>
        <option value="">{alertLabel(locale,"rule")}</option>
        {rules.map(rule => <option value={rule.id} key={rule.id}>{rule.name}</option>)}
      </select>}
    <select data-i18n-skip aria-label={alertLabel(locale,"status")} value={filters.alertStatus ?? ""}
      onChange={e => update({alertStatus:e.target.value})}>
      <option value="">{alertLabel(locale,"status")}</option>
      {(["all","active","open","overdue","acknowledged","resolved","falsePositive"] as const).map(k =>
        <option value={k} key={k}>{alertLabel(locale,k)}</option>)}
    </select>
    <select data-i18n-skip aria-label={alertLabel(locale,"severity")} value={filters.alertSeverity ?? ""}
      onChange={e => update({alertSeverity:e.target.value})}>
      <option value="">{alertLabel(locale,"severity")}</option>
      {(["critical","high","medium","low"] as const).map(k =>
        <option value={k} key={k}>{alertLabel(locale,k)}</option>)}
    </select>
  </>;
}

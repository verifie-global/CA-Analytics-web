import { useEffect, useRef, useState } from "react";
import { request, type RequestError } from "./api";
import type { AppSettings, LocaleCode } from "./types";
import { concernCopy } from "./qaConcernCopy";
import "./ConcernCards.css";

type Item = Record<string, unknown>;
type Controls = { revision: string; version: number; reanalyze: boolean; track: boolean };
type Result = { customerConcerns: Item[]; concernControls: Controls };
type Props = {
  settings: AppSettings;
  locale: LocaleCode;
  conversationId: string;
  controls: unknown;
  items: Item[];
  onUpdated: (items: Item[], controls: Controls) => void;
  onUnauthorized: () => void;
};

const labels = {
  resolved: "resolved", follow_up_agreed: "followUpAgreed", partially_resolved: "partiallyResolved",
  unresolved: "unresolved", not_applicable: "notApplicable", unknown: "unknown",
} as const;
const tracking = ["pending", "completed", "overdue"] as const;
const text = (v: unknown) => typeof v === "string" ? v.trim() : "";
function stateFor(item: Item) {
  const status = text(item.status);
  if (status) return Object.hasOwn(labels, status) ? status as keyof typeof labels : "unknown";
  if (item.resolved === true || item.resolved === "true") return "resolved";
  if (item.resolved === false || item.resolved === "false") return "unresolved";
  return "unknown";
}
const valid = (value: unknown): value is Controls => {
  const control = value as Controls | undefined;
  return !!control && typeof control.revision === "string" && Number.isSafeInteger(control.version);
};

export function ConcernCards({ settings, locale, conversationId, controls, items, onUpdated, onUnauthorized }: Props) {
  const copy = concernCopy(locale);
  const c = (en: string, hy: string, ru: string) => locale === "hy" ? hy : locale === "ru" ? ru : en;
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), [settings.accessToken, settings.companyId, conversationId]);
  const update = async (index?: number, followUpStatus?: string) => {
    if (!valid(controls) || active.current) return;
    const again = index === undefined;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setMessage("");
    setConfirm(false);
    try {
      const url = "/api/companies/" + Number(settings.companyId) + "/customer-concerns/" + (again ? "reanalyze" : "follow-up");
      const result = await request<Result>(settings, url, {
        method: again ? "POST" : "PUT", signal: controller.signal, credentials: "omit", redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId, revision: controls.revision, version: controls.version, index, followUpStatus }),
      });
      if (controller.signal.aborted) return;
      if (!Array.isArray(result.customerConcerns) || !valid(result.concernControls)) throw Error();
      onUpdated(result.customerConcerns, result.concernControls);
      setMessage(c("Saved", "Պահպանված է", "Сохранено"));
    } catch (e) {
      if (controller.signal.aborted) return;
      const error = e as RequestError;
      if (error.status === 401) { onUnauthorized(); return; }
      setMessage(error.code === "tracking_conflict"
        ? c("A tracked promise changed. The existing review was kept.", "Հետևման ենթակա խոստումը փոխվել է։ Նախորդ արդյունքը պահպանվել է։", "Обещание изменилось. Сохранена предыдущая оценка.")
        : error.status === 409
          ? c("The call or rules changed. Reopen this call.", "Զանգը կամ կանոնները փոխվել են։ Վերաբացեք զանգը։", "Звонок или правила изменились. Откройте звонок заново.")
          : c("Could not confirm the update. Refresh the call before retrying.", "Չհաջողվեց հաստատել փոփոխությունը։ Թարմացրեք զանգը։", "Не удалось подтвердить изменение. Обновите звонок перед повтором."));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      active.current = null;
    }
  };
  return (
    <section className="detail-section concern-view" data-i18n-skip="">
      <div className="concern-heading">
        <h4>{c("Customer Concerns", "Հաճախորդի հարցերը", "Обращения клиента")}</h4>
        {valid(controls) && controls.reanalyze && !confirm &&
          <button type="button" className="secondary-button small-button" disabled={busy} onClick={() => setConfirm(true)}>
            {c("Reanalyze concerns", "Վերավերլուծել հարցերը", "Повторить анализ обращений")}
          </button>}
      </div>
      {confirm && <div className="concern-confirm">
        <p>{c("Replace this call’s concerns using the current rules and transcript? AI usage may incur charges. The transcript and QA score stay unchanged.",
          "Վերավերլուծե՞լ այս զանգի հարցերը գործող կանոններով։ ԱԲ-ի օգտագործումը կարող է վճարովի լինել։ Վերծանումն ու որակի գնահատականը չեն փոխվի։",
          "Заменить оценку обращений по текущим правилам? Возможна плата за ИИ. Расшифровка и оценка качества не изменятся.")}</p>
        <button type="button" className="secondary-button small-button" onClick={() => setConfirm(false)}>{c("Cancel", "Չեղարկել", "Отмена")}</button>
        <button type="button" className="primary-button small-button" onClick={() => void update()}>{c("Reanalyze", "Վերավերլուծել", "Запустить")}</button>
      </div>}
      {(busy || message) && <p role="status">{busy ? c("Updating…", "Թարմացվում է…", "Обновление…") : message}</p>}
      <div className="scroll-panel concern-panel figma-concern-panel">
        {!items.length && <p>{c("No customer concerns available.", "Հաճախորդի հարցեր չկան։", "Нет обращений клиента.")}</p>}
        {items.map((item, index) => {
          if (!item || typeof item !== "object") return null;
          const state = stateFor(item);
          const step = tracking.find(v => v === item.followUpStatus) ?? "pending";
          const question = text(item.customerQuestion);
          const actions = Array.isArray(item.actionsTaken) ? item.actionsTaken.map(text).filter(Boolean) : [];
          const response = actions.join(" ") || text(item.solution) || text(item.resolution);
          const evidence = text(item.evidence);
          const lines = [
            [c("Topic", "Թեմա", "Тема"), text(item.concern)],
            [c("Customer", "Հաճախորդ", "Клиент"), question],
            [c("Agent response", "Մասնագետի պատասխան", "Ответ специалиста"), response],
            [c("Evidence", "Հիմնավորում", "Цитата"), evidence && evidence !== question && !actions.includes(evidence) ? evidence : ""],
            [c("Reason", "Պատճառ", "Причина"), text(item.reason)],
          ];
          return <article key={index} className="concern-card figma-concern-card">
            <div className="concern-outcome">
              <span className={"concern-label cc-" + state}>{copy(labels[state])}</span>
              {state === "follow_up_agreed" && <label className="concern-progress">
                {c("Follow-up", "Հաջորդ քայլ", "Действие")}
                {valid(controls) && controls.track
                  ? <select disabled={busy || confirm} value={step} onChange={event => void update(index, event.target.value)}>
                      {tracking.map(option => <option key={option} value={option}>{copy(option)}</option>)}
                    </select>
                  : <strong>{copy(step)}</strong>}
              </label>}
            </div>
            <dl>{lines.map(([label, value]) => value && <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          </article>;
        })}
      </div>
    </section>
  );
}

import { useLayoutEffect, useRef, useState } from "react";
import { request, type RequestError } from "./api";
import type { AppSettings, LocaleCode } from "./types";
import { concernCopy } from "./qaConcernCopy";
import "./ConcernCards.css";

type Item = Record<string, unknown>;
type Controls = { revision: string; version: number; reanalyze: boolean; track: boolean; preview?: boolean };
type Result = { customerConcerns: Item[]; concernControls: Controls; preview?: boolean };
type AnalysisAction = "preview" | "reanalyze";
type Props = {
  settings: AppSettings;
  locale: LocaleCode;
  conversationId: string;
  controls: unknown;
  showAnalysisActions?: boolean;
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

export function ConcernCards({ settings, locale, conversationId, controls, items, onUpdated, onUnauthorized, showAnalysisActions = false }: Props) {
  const copy = concernCopy(locale);
  const c = (en: string, hy: string, ru: string) => locale === "hy" ? hy : locale === "ru" ? ru : en;
  const [confirm, setConfirm] = useState<AnalysisAction | null>(null);
  const [busy, setBusy] = useState<AnalysisAction | "follow-up" | null>(null);
  const [preview, setPreview] = useState<Item[] | null>(null);
  const [message, setMessage] = useState("");
  const active = useRef<AbortController | null>(null);
  const current = valid(controls) ? controls : null;
  const canReanalyze = showAnalysisActions && current?.reanalyze === true;
  const canPreview = canReanalyze && current?.preview === true;
  useLayoutEffect(() => {
    setMessage("");
  }, [settings.baseUrl, settings.accessToken, settings.companyId, conversationId, current?.version, canPreview]);
  // A comparison belongs to one session, saved review and rules version only.
  useLayoutEffect(() => {
    setPreview(null);
    setConfirm(null);
    setBusy(null);
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [settings.baseUrl, settings.accessToken, settings.companyId, conversationId, current?.revision, current?.version, canPreview, canReanalyze]);
  const ask = (action: AnalysisAction) => {
    setMessage("");
    setConfirm(action);
  };
  const changed = c("The call or rules changed. Reopen this call.", "Զանգը կամ կանոնները փոխվել են։ Վերաբացեք զանգը։", "Звонок или правила изменились. Откройте звонок заново.");
  const unavailable = (reason: string, status?: number) => {
    const http = typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599
      ? " (HTTP " + status + ")" : "";
    setMessage(c("Preview unavailable", "Նախադիտումը հասանելի չէ", "Предпросмотр недоступен") + http + " · " + reason + " " +
      c("The saved analysis is unchanged.", "Պահպանված վերլուծությունը չի փոխվել։", "Сохранённый анализ не изменился."));
  };
  const invalid = c("Invalid preview response.", "Նախադիտման պատասխանը վավեր չէ։", "Некорректный ответ на запрос предпросмотра.");
  const previewFailure = (error: RequestError) => {
    // Only display known reasons. Provider error text can contain call details.
    if (error.status === 409) return unavailable(changed, error.status);
    if (error.code === "preview_evidence" || error.status === 422)
      return unavailable(c("Could not verify the quotes against the transcript.", "Չհաջողվեց հաստատել մեջբերումները վերծանման հիման վրա։", "Не удалось подтвердить цитаты по расшифровке."), error.status);
    if (error.code === "preview_timeout" || error.status === 504)
      return unavailable(c("The analysis timed out.", "Վերլուծության ժամանակը սպառվել է։", "Время ожидания анализа истекло."), error.status);
    if (error.code === "preview_provider")
      return unavailable(c("The AI provider is unavailable.", "ԱԲ ծառայությունը հասանելի չէ։", "Сервис ИИ недоступен."), error.status);
    if (error.code === "preview_failed")
      return unavailable(c("The server could not complete the preview.", "Սերվերը չկարողացավ ավարտել նախադիտումը։", "Сервер не смог подготовить предпросмотр."), error.status);
    if (error instanceof SyntaxError) return unavailable(invalid, error.status);
    if (error instanceof TypeError)
      return unavailable(c("Could not connect to the server.", "Չհաջողվեց միանալ սերվերին։", "Не удалось подключиться к серверу."), error.status);
    unavailable(c("The preview request failed.", "Նախադիտման հարցումը ձախողվեց։", "Запрос предпросмотра завершился ошибкой."), error.status);
  };
  const run = async (action: AnalysisAction | "follow-up", index?: number, followUpStatus?: string) => {
    if (!current || active.current || preview !== null) return;
    if (action === "preview" && !canPreview) return;
    if (action === "reanalyze" && !canReanalyze) return;
    if (action === "follow-up" && !current.track) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(action);
    setMessage("");
    setConfirm(null);
    try {
      const url = "/api/companies/" + Number(settings.companyId) + "/customer-concerns/" + action;
      const result = await request<Result>(settings, url, {
        method: action === "follow-up" ? "PUT" : "POST", signal: controller.signal, credentials: "omit", redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId, revision: current.revision, version: current.version, index, followUpStatus }),
      });
      if (controller.signal.aborted) return;
      if (action === "preview") {
        if (result == null) return unavailable(c("No preview response received.", "Նախադիտման պատասխան չի ստացվել։", "Нет ответа на запрос предпросмотра."));
        if (result.preview !== true || !Array.isArray(result.customerConcerns) || !valid(result.concernControls) ||
          result.customerConcerns.some(item => !item || typeof item !== "object" || Array.isArray(item))) return unavailable(invalid);
        if (result.concernControls.revision !== current.revision || result.concernControls.version !== current.version)
          return unavailable(changed);
        setPreview(result.customerConcerns);
        return;
      }
      if (!Array.isArray(result?.customerConcerns) || !valid(result.concernControls) || result.preview) throw Error();
      onUpdated(result.customerConcerns, result.concernControls);
      setMessage(c("Saved", "Պահպանված է", "Сохранено"));
    } catch (e) {
      if (controller.signal.aborted) return;
      const error = (e ?? {}) as RequestError;
      if (error.status === 401) { onUnauthorized(); return; }
      if (action === "preview") {
        previewFailure(error);
      } else if (error.code === "tracking_conflict") {
        setMessage(c("A tracked promise changed. The existing review was kept.", "Հետևման ենթակա խոստումը փոխվել է։ Նախորդ արդյունքը պահպանվել է։", "Обещание изменилось. Сохранена предыдущая оценка."));
      } else if (error.status === 409) {
        setMessage(changed);
      } else {
        setMessage(c("Could not confirm the update. Refresh the call before retrying.", "Չհաջողվեց հաստատել փոփոխությունը։ Թարմացրեք զանգը։", "Не удалось подтвердить изменение. Обновите звонок перед повтором."));
      }
    } finally {
      if (active.current === controller) {
        setBusy(null);
        active.current = null;
      }
    }
  };
  const panel = (entries: Item[]) => (
      <div className="scroll-panel concern-panel figma-concern-panel">
        {!entries.length && <p>{c("No customer concerns available.", "Հաճախորդի հարցեր չկան։", "Нет обращений клиента.")}</p>}
        {entries.map((item, index) => {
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
                {preview === null && current?.track
                  ? <select disabled={!!busy || !!confirm} value={step} onChange={event => void run("follow-up", index, event.target.value)}>
                      {tracking.map(option => <option key={option} value={option}>{copy(option)}</option>)}
                    </select>
                  : <strong>{copy(step)}</strong>}
              </label>}
            </div>
            <dl>{lines.map(([label, value]) => value && <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          </article>;
        })}
      </div>
  );
  const savedTitle = c("Saved analysis", "Պահպանված վերլուծություն", "Сохранённый анализ");
  const previewTitle = c("Preview · Unsaved", "Նախադիտում · Չպահպանված", "Предпросмотр · Не сохранено");
  return (
    <section className="detail-section concern-view" data-i18n-skip="">
      <div className="concern-heading">
        <h4>{c("Customer Concerns", "Հաճախորդի հարցերը", "Обращения клиента")}</h4>
        {preview !== null
          ? <button type="button" className="secondary-button small-button" onClick={() => setPreview(null)}>
              {c("Close preview", "Փակել նախադիտումը", "Закрыть предпросмотр")}
            </button>
          : canReanalyze && !confirm && <div className="concern-actions">
              {canPreview && <button type="button" className="secondary-button small-button concern-preview-button" disabled={!!busy} onClick={() => ask("preview")}>
                {c("Preview concerns", "Նախադիտել հարցերը", "Предпросмотр обращений")}
              </button>}
              <button type="button" className="secondary-button small-button" disabled={!!busy} onClick={() => ask("reanalyze")}>
                {c("Reanalyze concerns", "Վերավերլուծել հարցերը", "Повторить анализ обращений")}
              </button>
            </div>}
      </div>
      {confirm && <div className="concern-confirm">
        <p>{confirm === "preview"
          ? c("Compare this call using the current rules? AI usage may incur charges. The preview won’t change the saved analysis, QA score or follow-ups.",
            "Համեմատե՞լ այս զանգի արդյունքները գործող կանոններով։ ԱԲ-ի օգտագործումը կարող է վճարովի լինել։ Նախադիտումը չի փոխի պահպանված վերլուծությունը, որակի գնահատականը կամ հաջորդ քայլերը։",
            "Сравнить результаты по текущим правилам? Возможна плата за ИИ. Сохранённый анализ, оценка качества и дальнейшие действия не изменятся.")
          : c("Replace this call’s concerns using the current rules and transcript? AI usage may incur charges. The transcript and QA score stay unchanged.",
            "Վերավերլուծե՞լ այս զանգի հարցերը գործող կանոններով։ ԱԲ-ի օգտագործումը կարող է վճարովի լինել։ Վերծանումն ու որակի գնահատականը չեն փոխվի։",
            "Заменить оценку обращений по текущим правилам? Возможна плата за ИИ. Расшифровка и оценка качества не изменятся.")}</p>
        <button type="button" className="secondary-button small-button" onClick={() => setConfirm(null)}>{c("Cancel", "Չեղարկել", "Отмена")}</button>
        <button type="button" className="primary-button small-button" onClick={() => void run(confirm)}>
          {confirm === "preview" ? c("Run preview", "Սկսել նախադիտումը", "Запустить предпросмотр") : c("Reanalyze", "Վերավերլուծել", "Запустить")}
        </button>
      </div>}
      {(busy || message) && <p role="status">{busy === "preview"
        ? c("Running preview…", "Նախադիտումը պատրաստվում է…", "Подготовка предпросмотра…")
        : busy ? c("Updating…", "Թարմացվում է…", "Обновление…") : message}</p>}
      {preview === null ? panel(items) : <div className="concern-comparison">
        <section aria-label={savedTitle}>
          <h5>{savedTitle}<span>{items.length}</span></h5>
          {panel(items)}
        </section>
        <section aria-label={previewTitle}>
          <h5>{previewTitle}<span>{preview.length}</span></h5>
          {panel(preview)}
        </section>
      </div>}
    </section>
  );
}

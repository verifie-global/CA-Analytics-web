import { useCallback, useEffect, useRef, useState } from "react";
import { request } from "./api";
import { useI18n } from "./i18n";
import type { AppSettings } from "./types";
import "./KnowledgeCallReview.css";

type Props = { settings: AppSettings; version: number; canRun: boolean; summaryOnly?: boolean };
type IssueProps = { settings: AppSettings; conversationId: string };
type Status = "not_checked" | "pending" | "running" | "completed" | "failed" | "skipped";
type Verdict = "contradicted" | "unverified" | "supported";
type Finding = {
  turn: number;
  startMs: number | null;
  endMs: number | null;
  quote: string;
  verdict: Verdict;
  sourceTitle: string | null;
  sourceQuote: string | null;
  explanation: string;
};
type Check = { conversationId: string; status: Status; isStale: boolean };
type Result = Check & {
  knowledgeVersion: number;
  checkedAt: string | null;
  message: string | null;
  findings: Finding[];
};
type Call = Check & {
  conversationName: string | null;
  agentName: string | null;
  createdAt: string;
  contradictionCount: number;
};
type Page = { total: number; items: Call[] };

const text = {
  en: {
    calls: "Completed calls", only: "Contradictions only", refresh: "Refresh calls",
    previous: "Previous", next: "Next", empty: "No completed calls.", noMatches: "No contradictions found.",
    id: "Conversation ID", open: "Open call", choose: "Select a call or enter its ID to review agent statements.",
    invalid: "Enter a valid conversation ID.", mismatch: "The returned call ID does not match your selection.",
    loading: "Loading…", error: "Could not load data. Try again.", refreshResult: "Refresh result",
    check: "Check now", retry: "Check again", replace: "Checking again replaces these findings.",
    not_checked: "Not checked", pending: "Queued", running: "Checking", completed: "Completed",
    failed: "Failed", skipped: "Skipped", contradictions: "Contradictions", outdated: "Outdated",
    stale: "The call or knowledge base has changed since this check.", version: "Knowledge base v",
    noStatements: "No checkable agent statements found.", turn: "Agent · Turn",
    contradicted: "Contradicted", showAll: "Clear the filter to see all completed calls.",
  },
  hy: {
    calls: "Ավարտված զանգեր", only: "Միայն հակասություններով", refresh: "Թարմացնել զանգերը",
    previous: "Նախորդ", next: "Հաջորդ", empty: "Ավարտված զանգեր չկան։", noMatches: "Հակասություններ չեն հայտնաբերվել։",
    id: "Զրույցի ID", open: "Բացել զանգը", choose: "Ընտրեք զանգը կամ մուտքագրեք դրա ID-ն՝ օպերատորի խոսքը դիտելու համար։",
    invalid: "Մուտքագրեք զրույցի վավեր ID։", mismatch: "Ստացված զանգի ID-ն չի համընկնում ձեր ընտրության հետ։",
    loading: "Բեռնվում է…", error: "Չհաջողվեց բեռնել տվյալները։ Կրկին փորձեք։", refreshResult: "Թարմացնել արդյունքը",
    check: "Ստուգել հիմա", retry: "Կրկին ստուգել", replace: "Կրկնակի ստուգումը կփոխարինի այս արդյունքները։",
    not_checked: "Չի ստուգվել", pending: "Հերթում է", running: "Ստուգվում է", completed: "Ավարտված",
    failed: "Ձախողվել է", skipped: "Բաց է թողնվել", contradictions: "Հակասություններ", outdated: "Հնացած",
    stale: "Այս ստուգումից հետո զանգը կամ գիտելիքների բազան փոխվել է։", version: "Բազայի տարբերակ ",
    noStatements: "Օպերատորի խոսքում ստուգելի պնդումներ չեն հայտնաբերվել։", turn: "Օպերատոր · Հատված",
    contradicted: "Հակասող", showAll: "Բոլոր ավարտված զանգերը տեսնելու համար անջատեք զտիչը։",
  },
  ru: {
    calls: "Завершённые звонки", only: "Только с противоречиями", refresh: "Обновить список",
    previous: "Назад", next: "Далее", empty: "Нет завершённых звонков.", noMatches: "Противоречий не найдено.",
    id: "ID разговора", open: "Открыть звонок", choose: "Выберите звонок или введите его ID для просмотра реплик оператора.",
    invalid: "Введите корректный ID разговора.", mismatch: "Полученный ID звонка не совпадает с выбранным.",
    loading: "Загрузка…", error: "Не удалось загрузить данные. Повторите попытку.", refreshResult: "Обновить результат",
    check: "Проверить", retry: "Проверить снова", replace: "Повторная проверка заменит эти результаты.",
    not_checked: "Без проверки", pending: "В очереди", running: "Проверяется", completed: "Проверено",
    failed: "Ошибка", skipped: "Пропущено", contradictions: "Противоречия", outdated: "Устарело",
    stale: "После проверки изменились данные звонка или база знаний.", version: "Версия базы знаний ",
    noStatements: "В речи оператора не найдено утверждений для проверки.", turn: "Оператор · Реплика",
    contradicted: "Противоречит", showAll: "Снимите фильтр, чтобы увидеть все завершённые звонки.",
  },
};

const options = { cache: "no-store", redirect: "error", credentials: "omit" } as const;
const pageSize = 8;
const waiting = (result?: Result) => result?.status === "running" || result?.status === "pending";
const current = (check: Check) => check.status === "completed" && check.isStale === false;
const contradictions = (result: Result) => current(result)
  ? result.findings.filter(item => item.verdict === "contradicted") : [];
const validId = (id: string) => !!id.trim() && id.length <= 100 && id.trim() !== "." && id.trim() !== "..";

function companyRoot(settings: AppSettings) {
  const id = Number(settings.companyId);
  if (!Number.isSafeInteger(id) || id <= 0 || !settings.accessToken || settings.apiToken) return null;
  return "/api/companies/" + id + "/";
}

function requestCheck(settings: AppSettings, root: string, id: string, signal: AbortSignal, version?: number) {
  return request<Result>(settings, root + "calls/" + encodeURIComponent(id) + "/knowledge-check", {
    ...options, signal,
    ...(version !== undefined && {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version }),
    }),
  });
}

function timeRange({ startMs, endMs }: Finding) {
  if (startMs === null || !Number.isFinite(startMs) || startMs < 0) return "";
  const stamp = (ms: number) => [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60]
    .map(part => String(part).padStart(2, "0")).join(":");
  return " · " + stamp(startMs) + (endMs !== null && endMs > startMs ? "–" + stamp(endMs) : "");
}

export function KnowledgeCallReview(props: Props) {
  const { settings, version } = props;
  const root = companyRoot(settings);
  if (!root) return null;
  // Forget the selected call, pending requests and findings on every session or policy change.
  const key = JSON.stringify([root, settings.baseUrl, settings.userId, settings.accessToken, version]);
  return <Review key={key} {...props} root={root} />;
}

export function KnowledgeIssues(props: IssueProps) {
  const { settings, conversationId } = props;
  const root = companyRoot(settings);
  if (!root) return null;
  const key = JSON.stringify([root, settings.baseUrl, settings.userId, settings.accessToken, conversationId]);
  return <CallIssues key={key} {...props} root={root} />;
}

function CallIssues({ settings, conversationId, root }: IssueProps & { root: string }) {
  const { locale } = useI18n();
  const t = text[locale];
  const [session] = useState(settings);
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState<"mismatch" | "error">();

  useEffect(() => {
    if (!validId(conversationId)) return;
    const controller = new AbortController();
    const { signal } = controller;
    requestCheck(session, root, conversationId, signal).then(data => {
      if (signal.aborted) return;
      if (data.conversationId !== conversationId) setError("mismatch");
      else if (!Array.isArray(data.findings)) setError("error");
      else setResult(data);
    }).catch(() => { if (!signal.aborted) setError("error"); });
    return () => controller.abort();
  }, [session, root, conversationId, refresh]);

  if (!validId(conversationId)) return <p role="alert">{t.invalid}</p>;
  const items = result ? contradictions(result) : [];
  return (
    <section className="knowledge-review kr-issues" aria-label={t.contradictions}>
      <div className="kr-controls">
        <strong>{t.contradictions}{result && current(result) && " · " + items.length}</strong>
        <button type="button" className="secondary-button small-button" disabled={!result && !error}
          onClick={() => { setResult(undefined); setError(undefined); setRefresh(value => value + 1); }}>
          {t.refreshResult}
        </button>
      </div>
      {error ? <p role="alert">{t[error]}</p> : !result ? <p role="status">{t.loading}</p>
        : result.isStale ? <p className="kr-stale" role="status">{t.stale}</p>
        : !current(result) ? <p role="status">{t[result.status]}</p>
        : !items.length ? <p role="status">{t.noMatches}</p>
        : <>
          <small>{[result.checkedAt && new Date(result.checkedAt).toLocaleString(locale),
            t.version + result.knowledgeVersion].filter(Boolean).join(" · ")}</small>
          <Findings items={items} />
        </>}
    </section>
  );
}

function Review({ settings, version, canRun, root, summaryOnly }: Props & { root: string }) {
  const { locale } = useI18n();
  const t = text[locale];
  const date = (value: string) => new Date(value).toLocaleString(locale);
  const [page, setPage] = useState(1);
  const [only, setOnly] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [calls, setCalls] = useState<Page>();
  const [listError, setListError] = useState("");
  const [lookup, setLookup] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [selected, setSelected] = useState("");
  const [result, setResult] = useState<Result>();
  const [resultError, setResultError] = useState("");
  const active = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setCalls(undefined);
    setListError("");
    const path = root + "knowledge-checks?page=" + page + "&pageSize=" + pageSize + "&onlyContradicted=" + only;
    request<Page>(settings, path, { ...options, signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      const lastPage = Math.max(1, Math.ceil(data.total / pageSize));
      if (lastPage < page) setPage(lastPage);
      else setCalls(data);
    }).catch(error => {
      if (!controller.signal.aborted) setListError(error.message || t.error);
    });
    return () => controller.abort();
  }, [settings, root, page, only, refresh, t]);

  const load = useCallback(async (id: string, action: "open" | "run" | "poll") => {
    if (!validId(id)) {
      setInvalid(true);
      return;
    }
    if (action === "run" && !canRun) return;
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setResultError("");
    if (action !== "poll") {
      setInvalid(false);
      setLookup(id);
      setSelected(id);
      setResult(undefined);
    }
    try {
      const data = await requestCheck(settings, root, id, controller.signal, action === "run" ? version : undefined);
      if (controller.signal.aborted) return;
      if (data.conversationId !== id) throw new Error(t.mismatch);
      if (!Array.isArray(data.findings)) throw new Error(t.error);
      const stale = data.isStale || (data.status === "completed" && data.knowledgeVersion !== version);
      setResult({ ...data, isStale: stale });
      // Refresh the page once on completion, including calls that dropped out of the filter.
      if (action !== "open" && !waiting(data)) setRefresh(value => value + 1);
      else setCalls(current => current && {
        ...current, items: current.items.map(item => item.conversationId === id
          ? { ...item, status: data.status, isStale: stale, contradictionCount: stale ? 0 : contradictions(data).length } : item),
      });
    } catch (error) {
      if (!controller.signal.aborted) setResultError(error instanceof Error ? error.message : t.error);
    }
  }, [settings, root, version, canRun, t]);

  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!result || resultError || !waiting(result)) return;
    const current = active.current;
    const timer = window.setTimeout(() => {
      if (active.current === current) void load(result.conversationId, "poll");
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [result, resultError, load]);

  const pages = Math.ceil((calls?.total ?? 0) / pageSize);
  const loading = !result && !resultError;
  const visibleCalls = calls?.items.filter(call => !only || (current(call) && call.contradictionCount > 0));
  const items = result ? contradictions(result) : [];
  return (
    <div className="knowledge-review">
      <section aria-label={t.calls}>
        <div className="kr-controls">
          <strong>{t.calls}</strong>
          <button className="secondary-button small-button" type="button"
            onClick={() => setRefresh(value => value + 1)}>{t.refresh}</button>
        </div>
        <label className="kr-filter">
          <input type="checkbox" checked={only} onChange={event => {
            setOnly(event.target.checked);
            setPage(1);
          }} />{t.only}
        </label>
        {listError ? <p role="alert">{listError}</p> : !calls ? <p role="status">{t.loading}</p>
          : !visibleCalls?.length && <>
            <p>{only ? t.noMatches : t.empty}</p>
            {only && <small>{t.showAll}</small>}
          </>}
        <div className="kr-list">
          {visibleCalls?.map(call => (
            <button type="button" className="secondary-button" key={call.conversationId}
              disabled={summaryOnly} aria-current={selected === call.conversationId} onClick={() => void load(call.conversationId, "open")}>
              <strong>{call.conversationName || call.conversationId}</strong>
              <span>{[call.agentName, date(call.createdAt)].filter(Boolean).join(" · ")}</span>
              <span data-verdict={current(call) && call.contradictionCount ? "contradicted" : undefined}>
                {t[call.status]}{current(call) && " · " + t.contradictions + " " + call.contradictionCount}
                {call.isStale && " · " + t.outdated}
              </span>
            </button>
          ))}
        </div>
        {pages > 1 && <div className="kr-controls">
          <button type="button" className="secondary-button small-button" disabled={page <= 1}
            onClick={() => setPage(page - 1)}>{t.previous}</button>
          <span>{page} / {pages}</span>
          <button type="button" className="secondary-button small-button" disabled={page >= pages}
            onClick={() => setPage(page + 1)}>{t.next}</button>
        </div>}
      </section>
      {!summaryOnly && <section aria-label={t.open}>
        <form className="kr-controls" onSubmit={event => { event.preventDefault(); void load(lookup.trim(), "open"); }}>
          <input aria-label={t.id} placeholder={t.id} maxLength={100} value={lookup} aria-invalid={invalid}
            onChange={event => { setLookup(event.target.value); setInvalid(false); }} />
          <button className="secondary-button small-button" type="submit">{t.open}</button>
        </form>
        {invalid && <p role="alert">{t.invalid}</p>}
        {!selected ? <p>{t.choose}</p> : <>
          <strong>{t.id} · {selected}</strong>
          <div className="kr-controls">
            <button type="button" className="secondary-button small-button" disabled={loading}
              onClick={() => void load(selected, "open")}>{t.refreshResult}</button>
            {canRun && <button type="button" className="small-button" disabled={!result || waiting(result)}
              onClick={() => void load(selected, "run")}>{result?.checkedAt || result?.status === "failed" ? t.retry : t.check}</button>}
          </div>
          {resultError && <p role="alert">{resultError}</p>}
          <p role="status">
            {loading ? t.loading : result && [t[result.status], result.message, result.checkedAt && date(result.checkedAt),
              result.checkedAt && t.version + result.knowledgeVersion].filter(Boolean).join(" · ")}
          </p>
          {result?.isStale && <p className="kr-stale">{t.stale}</p>}
          {result && current(result) && (items.length ? <>
            {canRun && <small>{t.replace}</small>}
            <Findings items={items} />
          </> : <p>{result.findings.length ? t.noMatches : t.noStatements}</p>)}
        </>}
      </section>}
    </div>
  );
}

function Findings({ items }: { items: Finding[] }) {
  const t = text[useI18n().locale];
  return <>
    {items.map((item, index) => (
      <article key={index}>
        <div className="kr-controls">
          <strong data-verdict={item.verdict}>{t.contradicted}</strong>
          <span>{t.turn} {item.turn}{timeRange(item)}</span>
        </div>
        <blockquote data-i18n-skip>{item.quote}</blockquote>
        <p data-i18n-skip>{item.explanation}</p>
        {item.sourceTitle && item.sourceQuote && <div className="kr-source" data-i18n-skip>
          <strong>{item.sourceTitle}</strong>
          <p>{item.sourceQuote}</p>
        </div>}
      </article>
    ))}
  </>;
}

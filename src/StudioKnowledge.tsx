import { useStudioConfirm } from "./useStudioConfirm";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { permits } from "./permissions";
import { useI18n } from "./i18n";
import type { AppSettings } from "./types";
import { StudioError, type StudioAgent } from "./agentStudioApi";
import { studioMessages } from "./agentStudioMessages";
import { knowledgeText, type KnowledgeLabel } from "./studioKnowledgeMessages";
import {
  studioKnowledgeApi, type Base, type BaseInput, type KnowledgeMatch, type Source, type SourceInput, type Version,
} from "./studioKnowledgeApi";
import { BaseForm, SourceForm, SourceSearch, SourceUrl } from "./StudioKnowledgeForms";
import { StudioFaqBuilder, faqText } from "./StudioFaqBuilder";
import "./studioKnowledge.css";

type Props = {
  agent: StudioAgent;
  settings: AppSettings;
  onExit: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onUnauthorized: () => void;
};

type Preview = { mode: "preview"; versions: Version[]; selected: number };
type Page = { mode: "sources" | "settings" | "create" | "search" } | Preview | { mode: "edit"; from?: Preview }
  | { mode: "generate"; newBase: boolean; from?: Preview };
type Task = (signal: AbortSignal) => Promise<void>;

function SourceStatus({ doc }: { doc: Source }) {
  const t = knowledgeText(useI18n().locale);
  return <span className="sk-status">
    <span className="sk-pill" data-status={doc.status}>{t(doc.status)} · v{doc.revision}</span>
    {doc.approvedRevision != null && doc.approvedRevision !== doc.revision &&
      <small>{t("indexed")} · v{doc.approvedRevision}</small>}
  </span>;
}

function sourceTag(tag: string, base: Base, line: string) {
  const ref = /^FAQ ([a-f0-9]{32})\/(\d+)\/(\d+)$/.exec(tag);
  if (!ref) return tag;
  const name = base.documents.find(d => d.id.replace(/-/g, "") === ref[1])?.title;
  return [name || "FAQ", "v" + ref[2], line + " " + ref[3]].join(" · ");
}

function SourceList({ base, busy, add, generate, open }: {
  base: Base; busy: boolean; add?: () => void; generate?: () => void; open: (id: string) => void;
}) {
  const { locale } = useI18n();
  const t = knowledgeText(locale);
  const s = studioMessages(locale);
  const [filter, setFilter] = useState("");
  const term = filter.trim().toLowerCase();
  const rows = base.documents.filter(doc => (doc.title + " " + doc.tag).toLowerCase().includes(term));
  return <div className="as-body">
    {!base.assigned && <p className="as-notice">{t("detachedHint")}</p>}
    <div className="as-row">
      <h3>{t("sources")} · {base.documents.length}</h3>
      {add && <div className="as-actions">
        {generate && <button disabled={busy} onClick={generate}>{faqText(locale)("generate")}</button>}
        <button className="as-primary" disabled={busy} onClick={add}><span aria-hidden="true">+</span>{t("add")}</button>
      </div>}
    </div>
    {base.documents.length === 0 ? <p className="as-hint">{t("empty")}</p> : <>
      <input type="search" aria-label={t("find")} placeholder={t("find")} value={filter}
        onChange={e => setFilter(e.target.value)} />
      {rows.length === 0 && <p role="status">{t("noSources")}</p>}
      <div className="sk-rows">
        {rows.map(doc => <button key={doc.id} disabled={busy} onClick={() => open(doc.id)}>
          <span className="sk-label">
            <strong>{doc.title}</strong>
            <small>{[t(doc.kind), s(doc.language), sourceTag(doc.tag, base, faqText(locale)("line"))].filter(Boolean).join(" · ")}</small>
          </span>
          <SourceStatus doc={doc} />
        </button>)}
      </div>
    </>}
  </div>;
}

function Review({ page, base, busy, select, edit, review, generate }: {
  base: Base; generate?: () => void;
  page: Preview; busy: boolean; select: (revision: number) => void; edit?: () => void;
  review?: (action: "approve" | "withdraw") => void;
}) {
  const { locale, formatDate } = useI18n();
  const t = knowledgeText(locale);
  const s = studioMessages(locale);
  const latest = page.versions[0];
  const current = page.versions.find(v => v.revision === page.selected) ?? latest;
  const active = latest.approvedRevision;
  return <>
    <div className="as-body">
      <div className="as-row"><h3>{t("preview")}</h3><SourceStatus doc={latest} /></div>
      <label>{s("history")}
        <select value={current.revision} disabled={busy} onChange={e => select(Number(e.target.value))}>
          {page.versions.map(item => <option key={item.revision} value={item.revision}>
            {s("revision")} {item.revision} · {formatDate(item.updatedAt, { dateStyle: "medium", timeStyle: "short" })}
            {active === item.revision && " · " + t("indexed")}
          </option>)}
        </select>
      </label>
      <div className="sk-meta">
        <h3>{current.title}</h3>
        <small>{[t(current.kind), s(current.language), sourceTag(current.tag, base, faqText(locale)("line")), t(active === current.revision ? "indexed" : "notIndexed")]
          .filter(Boolean).join(" · ")}</small>
        <SourceUrl value={current.sourceUrl} />
      </div>
      {current.question && <strong lang={current.language}>{current.question}</strong>}
      <div className="sk-text" tabIndex={0} role="region" aria-label={t("text")} lang={current.language}>{current.text}</div>
      {review && current === latest && latest.status === "draft" && <p className="as-hint">{t("reviewHint")}</p>}
    </div>
    {(edit || review) && current === latest && <footer className="as-footer">
      <div className="as-actions">
        {review && latest.status === "draft" && <button disabled={busy} className="as-primary" onClick={() => review("approve")}>
          {t("approve")}
        </button>}
        {edit && <button disabled={busy} onClick={edit}>{t("newRevision")}</button>}
        {generate && latest.kind !== "faq" && latest.status !== "withdrawn" &&
          <button disabled={busy} onClick={generate}>{faqText(locale)("generate")}</button>}
        {review && latest.status !== "withdrawn" && <button disabled={busy} className="sk-withdraw" onClick={() => review("withdraw")}>
          {t("withdraw")}
        </button>}
      </div>
    </footer>}
  </>;
}

export function StudioKnowledge(props: Props) {
  const { baseUrl, companyId, userId } = props.settings;
  return <Workspace key={JSON.stringify([baseUrl, companyId, userId, props.agent.companyId, props.agent.id])} {...props} />;
}

export default StudioKnowledge;

function Workspace({ settings, agent, onUnauthorized, onExit, onDirtyChange }: Props) {
  const { locale } = useI18n();
  const t = knowledgeText(locale);
  const s = studioMessages(locale);
  const api = studioKnowledgeApi(settings, agent);
  const canWrite = !agent.archived && permits(settings, "studioKnowledge", "write");
  const canApprove = !agent.archived && permits(settings, "studioKnowledge.approval", "write");
  const [bases, setBases] = useState<Base[]>();
  const [baseId, setBaseId] = useState("");
  const [page, setPage] = useState<Page>({ mode: "sources" });
  const [matches, setMatches] = useState<KnowledgeMatch[]>();
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState<KnowledgeLabel>();
  const [error, setError] = useState<KnowledgeLabel | "denied" | "load">();
  const pending = useRef<AbortController | null>(null);
  const base = bases?.find(b => b.id === baseId);
  const blocked = error === "conflict" || error === "uncertain" || error === "denied";
  const editing = page.mode === "edit" || page.mode === "create" || page.mode === "settings" || page.mode === "generate";

  function show(next: Page, selected = baseId, message?: KnowledgeLabel) {
    setPage(next);
    setBaseId(selected);
    setDirty(false);
    setMatches(undefined);
    setError(undefined);
    setNotice(message);
  }

  const { ask, discard, dialog } = useStudioConfirm();
  function leave(proceed: () => void) {
    if (!pending.current) discard(dirty, proceed);
  }

  function navigate(next: Page, id = baseId) {
    leave(() => show(next, id));
  }

  async function run(task: Task, write = false) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setNotice(undefined);
    setError(undefined);
    try {
      await task(controller.signal);
    } catch (reason) {
      if (controller.signal.aborted) return;
      const { code, status } = reason instanceof StudioError ? reason : { code: "", status: 0 };
      if (status === 401 || status === 403) {
        setError("denied");
        if (status === 401) onUnauthorized();
      } else if (status === 413 || code === "invalid_file") setError("invalidFile");
      else if (code === "knowledge_limit") setError("limit");
      else if (code === "duplicate_name") setError("duplicate");
      else if (status === 404 || status === 409 || status === 412) setError("conflict");
      else if (status === 400) setError("invalid");
      else setError(write ? "uncertain" : "load");
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  async function fetchPreview(current: Base, id: string, signal: AbortSignal, revision?: number): Promise<Preview> {
    const { versions } = await api.history(current, id, signal);
    signal.throwIfAborted();
    if (!versions.length || versions.some(item => item.id !== id) ||
        (revision != null && !versions.some(item => item.revision === revision)))
      throw new StudioError(409, "stale_version");
    return { mode: "preview", versions, selected: revision ?? versions[0].revision };
  }

  async function refresh(signal: AbortSignal, id = baseId, documentId?: string, message?: KnowledgeLabel) {
    const { bases: rows } = await api.list(signal);
    signal.throwIfAborted();
    const current = rows.find(b => b.id === id) ?? rows.find(b => b.assigned) ?? rows[0];
    const next: Page = current && documentId && current.id === id
      ? await fetchPreview(current, documentId, signal)
      : { mode: current ? "sources" : "create" };
    signal.throwIfAborted();
    setBases(rows);
    show(next, current?.id ?? "", message);
  }

  const load = useEffectEvent(() => { void run(signal => refresh(signal)); });
  useEffect(() => {
    load();
    return () => { pending.current?.abort(); pending.current = null; };
  }, []);
  useEffect(() => {
    onDirtyChange(dirty || busy);
    return () => onDirtyChange(false);
  }, [dirty, busy, onDirtyChange]);

  function saveBase(input: BaseInput) {
    if (!canWrite || blocked) return;
    const existing = page.mode === "create" ? undefined : base;
    void run(async signal => {
      const saved = await api.saveBase(existing, input, signal);
      await refresh(signal, existing?.id ?? saved.id, undefined, "baseSaved");
    }, true);
  }

  function saveSource(input: SourceInput) {
    if (!canWrite || !base || page.mode !== "edit" || blocked) return;
    const original = page.from?.versions[0];
    void run(async signal => {
      const saved = await api.saveSource(base, original, input, signal);
      await refresh(signal, base.id, original?.id ?? saved.id);
    }, true);
  }

  function review(action: "approve" | "withdraw") {
    if (!canApprove || !base || page.mode !== "preview" || blocked || pending.current) return;
    const latest = page.versions[0];
    ask(t(action === "approve" ? "confirmApproval" : "confirmWithdrawal"), t(action), () => {
      void run(async signal => {
        await api.review(base, latest, action, signal);
        await refresh(signal, base.id, latest.id, action === "approve" ? "approvalSaved" : "withdrawalSaved");
      }, true);
    });
  }

  function open(id: string, revision?: number) {
    if (!base) return;
    leave(() => void run(async signal => {
      const preview = await fetchPreview(base, id, signal, revision);
      if (!signal.aborted) show(preview);
    }));
  }

  const alert = error && <div className="as-alert" role="alert">
    {error === "denied" ? s("noAccess") : error === "load" ? s("loadError") : t(error)}
    {(blocked || !bases || error === "load") && <button type="button" disabled={busy}
      onClick={() => leave(() => void run(signal => refresh(signal)))}>{s("reload")}</button>}
  </div>;
  const editor = {
    dirty, busy, blocked, alert,
    cancel: base ? () => navigate(page.mode === "edit" && page.from ? page.from : { mode: "sources" }) : undefined,
    changed: (value: boolean) => { setDirty(value); if (!blocked) setError(undefined); },
  };
  const language = agent.draft.defaultLanguage;
  const generating = page.mode === "generate";
  const creating = page.mode === "create" || generating && page.newBase;
  const f = faqText(locale);
  const activeTab = page.mode === "edit" || page.mode === "preview" ? "sources" : page.mode;
  return <div className="sk-knowledge">
    {dialog}
    <header className="as-row as-top">
      <div className="as-identity">
        <button disabled={busy} onClick={() => leave(onExit)}>
          <span aria-hidden="true">←</span>{t("back")}
        </button>
        <div className="as-truncate">
          <h1>{t("heading")}</h1>
          <small>{agent.draft.name} · {t("scope")}</small>
        </div>
      </div>
      {canWrite && bases && <div className="as-actions">
        <button disabled={busy || generating && creating} onClick={() => navigate({ mode: "generate", newBase: true })}>{f("build")}</button>
        {bases.length > 0 && <button className="as-primary" disabled={busy || creating}
          onClick={() => navigate({ mode: "create" })}><span aria-hidden="true">+</span>{t("newBase")}</button>}
      </div>}
    </header>
    {!bases ? alert || <p role="status">{s("loading")}</p> :
      <div className={bases.length ? "as-layout" : "sk-first"}>
        {bases.length > 0 && <aside className="as-catalog" aria-label={t("catalog")}>
          <h3>{t("catalog")} · {bases.length}</h3>
          <div className="as-list">
            {bases.map(item => <button key={item.id} disabled={busy} aria-current={!creating && base?.id === item.id}
              onClick={() => navigate({ mode: "sources" }, item.id)}>
              <span className="as-truncate">
                <strong>{item.name}</strong>
                <small>{t(item.assigned ? "assigned" : "detached")} · {t("sources")} {item.documents.length}</small>
              </span>
            </button>)}
          </div>
        </aside>}
        <div className="as-editor" key={baseId} aria-busy={busy}>
          <header className="as-row as-editor-head">
            <h2>{generating ? creating ? f("build") : base?.name + " · " + f("generate") :
              creating ? t(canWrite ? "newBase" : "catalog") : base?.name}</h2>
            {base && !creating && <span className={base.assigned ? "as-badge" : "sk-pill"}>
              {t(base.assigned ? "assigned" : "detached")}
            </span>}
          </header>
          {base && !creating && <div className="as-tabs" role="group" aria-label={base.name}>
            {(["sources", "search", "settings"] as const).filter(mode => canWrite || mode !== "settings").map(mode => <button key={mode}
              disabled={busy} aria-pressed={activeTab === mode}
              onClick={() => { if (page.mode !== mode) navigate({ mode }); }}>
              {mode === "settings" ? s("settings") : t(mode)}
            </button>)}
          </div>}
          {(notice || !editing && (error || busy)) && <div className="sk-feedback">
            {!editing && alert}
            {(notice || busy) && <span role="status" className="as-hint">{busy ? s("loading") : notice && t(notice)}</span>}
          </div>}
          {canWrite && (page.mode === "create" || page.mode === "settings") && <BaseForm key={page.mode} {...editor}
            base={creating ? undefined : base} save={saveBase} />}
          {canWrite && generating && (creating || base) && <StudioFaqBuilder {...editor} key={creating ? "new" : base?.id}
            language={language} base={creating ? undefined : base} source={page.from?.versions[0]?.id}
            cancel={() => navigate(page.from ?? (base ? { mode: "sources" } : { mode: "create" }))}
            run={run} preview={api.previewFaqs} save={(input, selected) => {
              if (blocked) return;
              void run(async signal => {
                const result = await api.saveFaqs(input, selected, signal);
                await refresh(signal, result.id, undefined, "faqSaved");
              }, true);
            }} />}
          {base && page.mode === "sources" && <SourceList base={base} busy={busy}
            generate={canWrite ? () => navigate({ mode: "generate", newBase: false }) : undefined}
            add={canWrite ? () => navigate({ mode: "edit" }) : undefined} open={open} />}
          {canWrite && base && page.mode === "edit" && <SourceForm {...editor} language={language} save={saveSource} source={page.from?.versions[0]} />}
          {base && page.mode === "preview" && <Review page={page} base={base} busy={busy || blocked}
            generate={canWrite ? () => navigate({ mode: "generate", newBase: false, from: page }) : undefined}
            edit={canWrite ? () => navigate({ mode: "edit", from: page }) : undefined} review={canApprove ? review : undefined}
            select={selected => { setPage({ ...page, selected }); setNotice(undefined); }} />}
          {base && page.mode === "search" && <SourceSearch base={base} busy={busy} language={language}
            matches={matches} reset={() => { setMatches(undefined); setError(undefined); }} open={open}
            run={input => {
              setMatches(undefined);
              void run(async signal => {
                const result = await api.search(base, input, signal);
                if (!signal.aborted) setMatches(result.matches);
              });
            }} />}
        </div>
      </div>}
  </div>;
}

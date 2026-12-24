import { useI18n } from "./i18n";
import { studioMessages } from "./agentStudioMessages";
import { apiText } from "./studioApiMessages";
import type { ToolDraft } from "./studioToolsApi";
import { flowText } from "./studioFlowMessages";
import { knowledgeText } from "./studioKnowledgeMessages";
import { kindTitle, portTitle, type FlowNode, type FlowVariable, type WorkflowDocument } from "./studioFlowModel";
import { generatorText } from "./studioGeneratorMessages";
import type { Proposal } from "./studioGeneratorApi";

type Step = { node: FlowNode; doc: WorkflowDocument };

function StepContent({ node, doc }: Step) {
  const { locale } = useI18n();
  const t = generatorText(locale);
  const title = kindTitle(node.kind, locale);
  const { text, ref, field, op, value } = node.config;
  return <div className="sg-stack sg-step">
    <strong>{node.label || title} {node.label && node.label !== title && <small>· {title}</small>}</strong>
    {text && <p>{text}</p>}
    {ref && <code>{ref}</code>}
    {field && <span>
      <code>{[field, op, value].filter(Boolean).join(" ")}</code>
      {(node.kind === "collect_data" || node.kind === "wait_for_input") && <small> · {t("required")}</small>}
    </span>}
    <div className="sg-paths">
      {doc.edges.filter(edge => edge.from === node.id).map(edge => {
        const target = doc.nodes.find(n => n.id === edge.to);
        return <span key={edge.port} data-failure={["error", "invalid", "unavailable"].includes(edge.port)}>
          {portTitle(edge.port, locale, node)} → {target?.label || (target && kindTitle(target.kind, locale)) || edge.to}
        </span>;
      })}
    </div>
  </div>;
}

// Position-only changes are not behaviour changes. Compare ports by name, not the order of edges.
function signature({ node, doc }: Step) {
  const cfg = node.config;
  const exits = doc.edges.filter(e => e.from === node.id).map(e => [e.port, e.to]).sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify([node.kind, node.label, cfg.text, cfg.ref, cfg.field, cfg.op, cfg.value, cfg.cases, exits]);
}

type Comparison = Pick<Proposal, "document" | "previous">;

function Steps({ document: doc, previous }: Comparison) {
  const { locale } = useI18n();
  const t = generatorText(locale);
  const f = flowText(locale);
  const removed = previous?.nodes.filter(old => !doc.nodes.some(node => old.id === node.id)) || [];
  return <section className="sg-stack">
    <div className="as-row"><h2>{f("workflow")}</h2><small>{f("nodes")} · {doc.nodes.length}</small></div>
    <ol className="sg-steps">
      {doc.nodes.map((node, index) => {
        const old = previous?.nodes.find(o => o.id === node.id);
        const before = previous && old && { node: old, doc: previous };
        const changed = before && signature(before) !== signature({ node, doc });
        return <li key={node.id}>
          <span className="sg-number">{String(index + 1).padStart(2, "0")}</span>
          <div className="sg-stack">
            {previous && !old && <b className="sg-diff">{t("added")}</b>}
            {changed && <>
              <b className="sg-diff">{t("changed")}</b>
              <div className="sg-before"><small>{t("before")}</small><StepContent {...before} /></div>
              <small>{t("after")}</small>
            </>}
            <StepContent node={node} doc={doc} />
          </div>
        </li>;
      })}
      {previous && removed.map(node => <li key={node.id}>
        <span className="sg-number">−</span>
        <div className="sg-before"><small>{t("removed")}</small><StepContent node={node} doc={previous} /></div>
      </li>)}
    </ol>
  </section>;
}

function Variables({ variables, previous }: { variables: FlowVariable[]; previous?: FlowVariable[] }) {
  const t = generatorText(useI18n().locale);
  function label(v: FlowVariable) {
    return [v.type, v.sensitive && t("sensitive")].filter(Boolean).join(" · ");
  }
  return <div className="sg-stack sg-fields">
    {variables.map(field => {
      const old = previous?.find(o => o.name === field.name);
      return <div key={field.name} className="as-row">
        <code>{field.name}</code>
        <small>
          {previous && !old && t("added") + " · "}
          {old && label(old) !== label(field) && <><del>{label(old)}</del> → </>}
          {label(field)}
        </small>
      </div>;
    })}
    {previous?.filter(old => !variables.some(v => v.name === old.name)).map(old =>
      <div key={old.name} className="as-row"><del>{old.name} · {label(old)}</del><small>{t("removed")}</small></div>)}
  </div>;
}

function RequestMappings({ draft }: { draft?: ToolDraft }) {
  const { locale } = useI18n();
  const a = apiText(locale);
  const t = generatorText(locale);
  if (!draft) return null;
  return <>
    <code>{draft.baseUrl}{draft.path}</code>
    {draft.auth === "basic" && <small>{t("basic")}</small>}
    <details className="sg-dialog">
      <summary>{a("request")}</summary>
      <dl className="sg-profile">
        <dt>{a("authType")}</dt><dd>{draft.auth} {draft.headerName}</dd>
        {(["headers", "query", "outputs"] as const).map(key => draft[key].length > 0 && <div key={key}>
          <dt>{a(key)}</dt>
          {draft[key].map(pair => <dd key={pair.name}><code>{pair.name} = {pair.value}</code></dd>)}
        </div>)}
        {draft.body && <><dt>{a("requestBody")}</dt><dd><code>{draft.body}</code></dd></>}
        <dt>{a("mockBody")} · {draft.mockStatus}</dt><dd><code>{draft.mockBody}</code></dd>
      </dl>
    </details>
  </>;
}

export function GeneratorPreview({ proposal, mappings }: { proposal: Proposal; mappings: ToolDraft[] }) {
  const { locale } = useI18n();
  const t = generatorText(locale);
  const f = flowText(locale);
  const s = studioMessages(locale);
  const k = knowledgeText(locale);
  const { draft, document: doc, previous, intents, tools, bases, examples, documentPreview } = proposal;
  const languages = draft.supportedLanguages;
  const confirmations = doc.nodes.filter(node => node.kind === "confirmation");
  const failures = doc.edges.filter(edge => ["invalid", "error", "unavailable"].includes(edge.port));
  return <div className="as-body">
    <div className="as-row">
      <div>
        <h2>{draft.name}</h2>
        <small>{languages.map(s).join(" · ")}</small>
      </div>
      <span className="as-badge">{t(proposal.engine === "model" ? "company" : "local")}</span>
    </div>
    <div className="sg-columns">
      <Steps document={doc} previous={previous} />
      <div className="sg-stack sg-overview">
        <section className="sg-stack">
          <h3>{t("checks")}</h3>
          <div className="as-row"><span>{t("confirmations")}</span><b>{confirmations.length}</b></div>
          <div className="as-row"><span>{t("failures")}</span><b>{failures.length}</b></div>
          <small>{t("mock")}</small>
        </section>
        <details open={!previous}>
          <summary>{s("profile")}</summary>
          <dl className="sg-profile">
            {draft.description && <><dt>{s("description")}</dt><dd>{draft.description}</dd></>}
            {draft.businessObjective && <><dt>{s("objective")}</dt><dd>{draft.businessObjective}</dd></>}
            {draft.personality && <><dt>{s("personality")}</dt><dd>{draft.personality}</dd></>}
            <dt>{s("instructions")}</dt><dd>{draft.systemInstructions}</dd>
            {languages.map(language => <div key={language} lang={language}>
              <dt>{s("greeting")} · {s(language)}</dt><dd>{draft.greeting[language]}</dd>
              <dt>{s("goodbye")} · {s(language)}</dt><dd>{draft.goodbye[language]}</dd>
            </div>)}
            <dt>{s("fallback")}</dt><dd>{[s(draft.fallback), draft.transferTarget].filter(Boolean).join(" · ")}</dd>
            <dt>{s("mode")}</dt><dd>{s(draft.processingMode === "localOnly" ? "local" : "approved")}</dd>
            <dt>{s("record")}</dt><dd>{s(draft.recordingPolicy === "off" ? "off" : "consent")}</dd>
          </dl>
        </details>
        {intents.length > 0 && <section className="sg-stack">
          <h3>{t("intents")}</h3>
          <ul>{intents.map((intent, i) => <li key={i}>{intent}</li>)}</ul>
        </section>}
        {(doc.variables.length > 0 || !!previous?.variables.length) && <section className="sg-stack">
          <h3>{f("variables")} · {doc.variables.length}</h3>
          <Variables variables={doc.variables} previous={previous?.variables} />
        </section>}
        {tools.length > 0 && <section className="sg-stack">
          <h3>{t("tools")} · {tools.length}</h3>
          {tools.map(tool => <div className="sg-stack" key={tool.alias}>
            <strong><code>{tool.method}</code> {tool.alias}</strong>
            {tool.description && <small>{tool.description}</small>}
            <RequestMappings draft={mappings.find(item => item.alias === tool.alias)} />
            <Variables variables={tool.inputs} />
          </div>)}
        </section>}
        {bases.length > 0 && <section className="sg-stack">
          <h3>{k("heading")}</h3>
          <ul>{bases.map((base, i) => <li key={i}>{base}</li>)}</ul>
        </section>}
        {documentPreview && <details open>
          <summary>{t("document")} · {k("draft")}</summary>
          <p className="sg-excerpt" tabIndex={0}>{documentPreview}</p>
          <small>{t("unapproved")}</small>
        </details>}
        {examples.length > 0 && <section className="sg-stack">
          <h3>{t("examples")}</h3>
          {examples.map((example, i) => <details className="sg-dialog" key={i} open={i === 0}>
            <summary>{example.title}</summary>
            {example.turns.map((turn, j) => <p key={j}>{turn}</p>)}
          </details>)}
        </section>}
      </div>
    </div>
  </div>;
}

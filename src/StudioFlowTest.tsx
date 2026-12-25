import { useState } from "react";
import type { StudioLanguage } from "./agentStudioApi";
import { studioMessages } from "./agentStudioMessages";
import { kindTitle, ports, portTitle, type FlowSimulation, type WorkflowDocument } from "./studioFlowModel";
import { flowText } from "./studioFlowMessages";

export function FlowTest({ doc, locale, language, onLanguage, result, cursor, disabled, onCursor, onReply, onReset }: {
  doc: WorkflowDocument; locale: StudioLanguage; result: FlowSimulation | null; cursor: number; disabled: boolean;
  language: StudioLanguage; onLanguage: (language: StudioLanguage) => void;
  onCursor: (value: number) => void; onReply: (value: string) => void; onReset: () => void;
}) {
  const t = flowText(locale);
  const names = studioMessages(locale);
  const [input, setInput] = useState("");
  const step = result?.steps[cursor];
  const node = doc.nodes.find(n => n.id === step?.nodeId);
  const atEnd = result && cursor === result.steps.length - 1;
  const buttonReply = node && ["confirmation", "api_request", "human_transfer"].includes(node.kind);
  const variable = doc.variables.find(v => v.name === node?.config.field);
  const secret = variable?.sensitive || variable?.type === "email" || variable?.type === "phone";
  return <div className="wf-stack">
    <p className="as-hint">{t("safe")}</p>
    <label>{t("testLanguage")}
      <select value={language} disabled={disabled} onChange={e => onLanguage(e.target.value as StudioLanguage)}>
        {(["en", "hy", "ru"] as const).map(code => <option key={code} value={code}>{names(code)}</option>)}
      </select>
    </label>
    <button type="button" onClick={onReset} disabled={disabled}>{result ? t("restart") : t("run")}</button>
    {result && <>
      <div className="wf-pager">
        <button type="button" aria-label={t("previous")} title={t("previous")} disabled={cursor <= 0}
          onClick={() => onCursor(cursor - 1)}>←</button>
        <span>{cursor + 1} / {result.steps.length}</span>
        <button type="button" aria-label={t("next")} title={t("next")} disabled={!!atEnd}
          onClick={() => onCursor(cursor + 1)}>→</button>
      </div>
      {node && <div className="wf-preview" role="status">
        <strong>{node.config.labels?.[language] || node.label || kindTitle(node.kind, locale)}</strong>
        {step?.text && <p lang={language}>{step.text}</p>}
        {atEnd ? <small>{t(result.status)}</small> : step?.port && <small>{portTitle(step.port, locale, node)}</small>}
      </div>}
      {node && atEnd && result.status === "waiting" && (result.consumed >= 64 ? <p role="alert">{t("limit")}</p>
        : buttonReply ? <>
          {node.kind !== "confirmation" && <small>{t("mock")}</small>}
          <div className="wf-replies">{ports(node).map((p, i) => <button type="button" key={p} disabled={disabled}
            className={i ? "" : "as-primary"} onClick={() => onReply(node.kind === "confirmation" ? String(!i) : p)}>
            {portTitle(p, locale, node)}
          </button>)}</div>
        </> : <form className="wf-stack" autoComplete="off" onSubmit={e => {
          e.preventDefault();
          if (!disabled && input.trim()) { onReply(input); setInput(""); }
        }}>
          <label>{t("input")}<input autoComplete="off" value={input} onChange={e => setInput(e.target.value)}
            maxLength={2048} type={secret ? "password" : "text"} disabled={disabled} /></label>
          <button type="submit" disabled={disabled || !input.trim()} className="as-primary">{t("send")}</button>
        </form>)}
      <ol className="wf-trace">
        {result.steps.map((s, i) => {
          const n = doc.nodes.find(entry => entry.id === s.nodeId);
          return n && <li key={i}><button type="button" aria-current={cursor === i} onClick={() => onCursor(i)}>
            <span>{i + 1}</span><span>{n.label || kindTitle(n.kind, locale)}</span>
            {s.port && <small>{portTitle(s.port, locale, n)}</small>}
          </button></li>;
        })}
      </ol>
    </>}
  </div>;
}

import { memo, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  Background, BaseEdge, Controls, getSmoothStepPath, Handle, MarkerType, MiniMap, Position, ReactFlow,
  useReactFlow, useNodesInitialized, type EdgeProps,
  useUpdateNodeInternals, type Node, type NodeProps,
} from "@xyflow/react";
import type { StudioLanguage } from "./agentStudioApi";
import { flowText } from "./studioFlowMessages";
import {
  kinds, kindTitle, link, ports, portTitle, type FlowIssue, type FlowKind, type FlowNode,
  type FlowPosition, type FlowStep, type WorkflowDocument,
} from "./studioFlowModel";
import "@xyflow/react/dist/style.css";

const colors: Record<FlowKind, string> = {
  start: "var(--green-ink)", send_message: "var(--blue-ink)", collect_data: "var(--blue-ink)", wait_for_input: "var(--blue-ink)",
  condition: "var(--purple-ink)", switch: "var(--purple-ink)", set_variable: "var(--purple-ink)", confirmation: "var(--green-ink)",
  api_request: "var(--warning)", human_transfer: "var(--warning)", end: "var(--ink-soft)",
};
const paths: Record<FlowKind, string> = {
  start: "M7 4l13 8-13 8z", end: "M6 6h12v12H6z",
  send_message: "M4 4h16v12H9l-5 4zM8 9h8M8 12h5", collect_data: "M5 4h14v16H5zM9 9h6M9 13h6M9 17h3",
  wait_for_input: "M3 12h3l2-6 3 13 3-15 3 11 2-3h2", set_variable: "M8 4Q5 4 5 7v2q0 3-3 3 3 0 3 3v2q0 3 3 3M16 4Q19 4 19 7v2q0 3 3 3-3 0-3 3v2q0 3-3 3",
  condition: "M12 2l10 10-10 10L2 12zM8 12h8", switch: "M3 12h6l5-7h7m-12 7 5 7h7M9 12h12",
  confirmation: "M4 12l5 5L20 6", api_request: "M8 6l-6 6 6 6M16 6l6 6-6 6M14 4l-4 16",
  human_transfer: "M4 16v-6a8 8 0 0 1 16 0v6q0 5-7 5M4 11h4v6H4zM20 11h-4v6h4",
};
function StepIcon({ kind }: { kind: FlowKind }) {
  return <span className="wf-symbol" style={{ color: colors[kind] }}>
    <svg viewBox="0 0 24 24" height="17" width="17" fill="none" stroke="currentColor" strokeLinecap="round"
      strokeLinejoin="round" strokeWidth={2} aria-hidden="true"><path d={paths[kind]} /></svg>
  </span>;
}

type Card = Node<{
  node: FlowNode; locale: StudioLanguage; active: boolean; issue: boolean; selected: boolean; visited: boolean;
}, "step">;

const Step = memo(function Step({ id, data, isConnectable }: NodeProps<Card>) {
  const { node, locale } = data;
  const options = ports(node);
  const refresh = useUpdateNodeInternals();
  useEffect(() => { refresh(id); }, [id, options.length, refresh]);
  const c = node.config;
  const title = kindTitle(node.kind, locale);
  const detail = c.text || c.ref || [c.field, c.op, c.value].filter(Boolean).join(" ") || (node.label && title);
  const className = ["wf-card", data.selected && "selected", data.visited && "visited", data.active && "active", data.issue && "invalid"]
    .filter(Boolean).join(" ");
  return <div className={className}>
    {node.kind !== "start" && <Handle type="target" position={Position.Left} isConnectable={isConnectable} />}
    <div className="wf-card-head"><StepIcon kind={node.kind} /><strong>{node.label || title}</strong></div>
    {detail && <p title={detail}>{detail}</p>}
    {options.map(port => <div className="wf-port" key={port}>
      <span>{portTitle(port, locale, node)}</span>
      <Handle type="source" position={Position.Right} id={port} isConnectable={isConnectable} />
    </div>)}
  </div>;
});
const nodeTypes = { step: Step };
// Route long return links through the gap before the next row of steps.
function Connection(props: EdgeProps) {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition } = props;
  const returning = targetX < sourceX && targetY - sourceY > 170;
  const [path] = getSmoothStepPath({
    sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition,
    centerY: returning ? targetY - 88 : undefined, borderRadius: 8,
    offset: props.sourceHandleId === "no" || props.sourceHandleId === "invalid" ? 32 : 20,
  });
  return <BaseEdge id={props.id} path={path} markerEnd={props.markerEnd} style={props.style} />;
}
const edgeTypes = { route: Connection };
const dragKey = "application/x-satisfai-step";

type CanvasProps = {
  doc: WorkflowDocument; locale: StudioLanguage; selected: string; disabled: boolean;
  issues: FlowIssue[]; steps: FlowStep[]; fit: number;
  onChange: (doc: WorkflowDocument) => void; onSelect: (id: string) => void;
  onAdd: (kind: FlowKind, point?: FlowPosition) => void;
};

export function StudioFlowCanvas({ doc, locale, selected, disabled, issues, steps, fit, onChange, onSelect, onAdd }: CanvasProps) {
  const t = flowText(locale);
  const { screenToFlowPosition, fitView, getNode, setCenter, getZoom } = useReactFlow<Card>();
  const [drag, setDrag] = useState<{ id: string; position: FlowPosition } | null>(null);
  const [line, setLine] = useState<string | null>(null);
  const [measured, setMeasured] = useState<Record<string, { width: number; height: number }>>({});
  const initialized = useNodesInitialized();
  const last = steps.at(-1);
  const fitRequested = useRef(0);
  useEffect(() => {
    if (fitRequested.current === fit || !initialized) return;
    const frame = requestAnimationFrame(() => {
      fitRequested.current = fit;
      void fitView({ padding: .12, maxZoom: 1, duration: 200 });
    });
    return () => cancelAnimationFrame(frame);
  }, [fit, fitView, initialized]);
  useEffect(() => {
    if (!last) return;
    const node = getNode(last.nodeId);
    if (node) void setCenter(node.position.x + 96, node.position.y + 54, { zoom: Math.max(getZoom(), .78), duration: 250 });
  }, [last, getNode, setCenter, getZoom]);
  const nodes = useMemo<Card[]>(() => doc.nodes.map((node, i) => ({
    id: node.id, type: "step", ariaLabel: node.label || kindTitle(node.kind, locale),
    measured: measured[node.id], initialWidth: 198, initialHeight: 58 + ports(node).length * 24,
    data: { node, locale, issue: issues.some(e => e.nodeId === node.id), selected: selected === node.id,
      active: last?.nodeId === node.id, visited: steps.some(s => s.nodeId === node.id) },
    position: drag?.id === node.id ? drag.position : doc.positions[node.id] ?? { x: (i % 4) * 270, y: Math.floor(i / 4) * 210 },
  })), [doc, locale, issues, steps, selected, last, drag, measured]);
  const edges = doc.edges.map(edge => {
    const id = edge.from + ":" + edge.port;
    const visited = steps.some(s => s.nodeId === edge.from && s.port === edge.port);
    const stroke = id === line ? "var(--blue)" : visited ? "var(--green-ink)" : "var(--muted)";
    return { id, source: edge.from, sourceHandle: edge.port, target: edge.to, type: "route",
      style: { stroke, strokeWidth: visited || id === line ? 3 : 1.8 },
      markerEnd: { type: MarkerType.ArrowClosed, color: stroke }, animated: visited && last?.nodeId === edge.to };
  });
  function drop(e: DragEvent) {
    e.preventDefault();
    const kind = e.dataTransfer.getData(dragKey) as FlowKind;
    if (disabled || !kinds.includes(kind) || kind === "start") return;
    const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
    onAdd(kind, { x: Math.round(p.x - 93), y: Math.round(p.y - 30) });
  }
  return <div className="wf-board">
    <div className="wf-palette" role="group" aria-label={t("nodes")}>
      {kinds.filter(kind => kind !== "start").map(kind =>
        <button key={kind} type="button" title={kindTitle(kind, locale)} disabled={disabled}
          draggable={!disabled} onDragStart={e => { e.dataTransfer.setData(dragKey, kind); e.dataTransfer.effectAllowed = "copy"; }}
          onClick={() => onAdd(kind)}><StepIcon kind={kind} />{kindTitle(kind, locale)}</button>)}
    </div>
    <div className="wf-surface" onDrop={drop} onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }}>
      <ReactFlow<Card> nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} minZoom={.15} maxZoom={2}
        fitView fitViewOptions={{ padding: .17, maxZoom: 1 }} nodesDraggable={!disabled} nodesConnectable={!disabled}
        elementsSelectable={false} deleteKeyCode={null} panOnDrag zoomOnDoubleClick={false}
        onNodesChange={changes => {
          const entries = changes.flatMap(c => c.type === "dimensions" && c.dimensions ? [[c.id, c.dimensions] as const] : []);
          if (entries.length) setMeasured(prev => {
            if (entries.every(([id, size]) => prev[id]?.width === size.width && prev[id]?.height === size.height)) return prev;
            return { ...prev, ...Object.fromEntries(entries) };
          });
        }}
        onNodeClick={(_, n) => { setLine(null); onSelect(n.id); }}
        onNodeDrag={(_, n) => setDrag({ id: n.id, position: n.position })}
        onNodeDragStop={(_, n) => {
          setDrag(null);
          if (!disabled) onChange({ ...doc, positions: { ...doc.positions, [n.id]: { x: Math.round(n.position.x), y: Math.round(n.position.y) } } });
        }}
        onConnect={e => {
          if (!disabled && e.sourceHandle) onChange(link(doc, e.source, e.sourceHandle, e.target));
        }}
        onEdgeClick={(_, e) => setLine(e.id)} onPaneClick={() => setLine(null)}
      >
        <Background gap={18} size={1.3} color="var(--line-strong)" />
        <Controls showInteractive={false} fitViewOptions={{padding: .14, maxZoom: 1}} />
        <MiniMap<Card> pannable zoomable nodeColor={n => colors[n.data.node.kind]}
          style={{ width: 126, height: 76 }} maskColor="color-mix(in srgb, var(--muted) 18%, transparent)" />
      </ReactFlow>
      {line && edges.some(e => e.id === line) && !disabled &&
        <button className="wf-disconnect" type="button" onClick={() => {
          onChange({ ...doc, edges: doc.edges.filter(e => e.from + ":" + e.port !== line) });
          setLine(null);
        }}>{t("disconnect")}</button>}
    </div>
    <p className="as-hint wf-caption">{t("help")}</p>
  </div>;
}

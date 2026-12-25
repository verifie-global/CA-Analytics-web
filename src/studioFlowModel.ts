import type { StudioLanguage } from "./agentStudioApi";

export type FlowVariable = {
  name: string;
  type: "string" | "integer" | "boolean" | "date" | "time" | "phone" | "email";
  sensitive: boolean;
};
export type FlowTranslations = Partial<Record<StudioLanguage, string>>;
export type FlowConfig = {
  text?: string; field?: string; value?: string; op?: string; ref?: string; cases?: string[];
  texts?: FlowTranslations; labels?: FlowTranslations; displayValues?: FlowTranslations;
};
export type FlowNode = { id: string; kind: FlowKind; label: string; config: FlowConfig };
export type FlowEdge = { from: string; port: string; to: string };
export type FlowPosition = { x: number; y: number };
export type WorkflowDocument = {
  schemaVersion: "1.0"; start: string; variables: FlowVariable[];
  nodes: FlowNode[]; edges: FlowEdge[]; positions: Record<string, FlowPosition>;
};
export type FlowIssue = { code: string; nodeId?: string; detail?: string };
export type FlowStep = { nodeId: string; port?: string | null; text?: string | null };
export type FlowSimulation = {
  steps: FlowStep[]; status: "waiting" | "completed" | "limit" | "error"; consumed: number;
};
export type FlowVersion = {
  revision: number; action: "saved" | "published" | "rolledBack"; actorUserId: number; occurredAt: string;
};
export type FlowRecord = { document: WorkflowDocument | null; revision: number; versions: FlowVersion[] };

export const locales = { en: 0, ru: 1, hy: 2 } as const;
const names = {
  start: ["Start", "Начало", "Սկիզբ"],
  send_message: ["Message", "Сообщение", "Հաղորդագրություն"],
  wait_for_input: ["Wait for input", "Ждать ответ", "Սպասել պատասխանի"],
  collect_data: ["Collect data", "Сбор данных", "Տվյալների հավաքում"],
  set_variable: ["Set variable", "Задать значение", "Սահմանել արժեք"],
  condition: ["Condition", "Условие", "Պայման"],
  switch: ["Switch", "Выбор ветки", "Ճյուղավորում"],
  confirmation: ["Confirmation", "Подтверждение", "Հաստատում"],
  api_request: ["API request", "Запрос к API", "API հարցում"],
  human_transfer: ["Transfer", "Перевод на оператора", "Փոխանցել օպերատորին"],
  end: ["End", "Завершение", "Ավարտ"],
};
export type FlowKind = keyof typeof names;
export const kinds = Object.keys(names) as FlowKind[];
export const kindTitle = (kind: FlowKind, locale: StudioLanguage) => names[kind][locales[locale]];
const portNames: Record<string, string[]> = {
  next: ["Next", "Далее", "Հաջորդ"],
  yes: ["Yes", "Да", "Այո"], no: ["No", "Нет", "Ոչ"],
  received: ["Received", "Получено", "Ստացված է"], complete: ["Complete", "Готово", "Պատրաստ է"],
  invalid: ["Invalid", "Ошибка ввода", "Սխալ մուտք"], default: ["Other", "Иначе", "Այլ"],
  accepted: ["Accepted", "Подтверждено", "Հաստատված է"], declined: ["Declined", "Отказ", "Մերժված է"],
  success: ["Success", "Успех", "Հաջողվել է"], error: ["Error", "Ошибка", "Սխալ"],
  transferred: ["Transferred", "Переведено", "Փոխանցված է"], unavailable: ["Unavailable", "Недоступно", "Անհասանելի է"],
};
export function portTitle(port: string, locale: StudioLanguage, node: FlowNode): string {
  if (/^case\d+$/.test(port)) return node.config.cases?.[Number(port.slice(4))] || port;
  return portNames[port]?.[locales[locale]] ?? port;
}
export function ports(node: FlowNode): string[] {
  switch (node.kind) {
    case "wait_for_input": return ["received", "invalid"];
    case "collect_data": return ["complete", "invalid"];
    case "condition": return ["yes", "no"];
    case "switch": return [...(node.config.cases ?? []).map((_, i) => "case" + i), "default"];
    case "confirmation": return ["accepted", "declined"];
    case "api_request": return ["success", "error"];
    case "human_transfer": return ["transferred", "unavailable"];
    case "end": return [];
    default: return ["next"];
  }
}
export function link(doc: WorkflowDocument, from: string, port: string, to: string): WorkflowDocument {
  const source = doc.nodes.find(n => n.id === from);
  if (!source || !ports(source).includes(port) || !doc.nodes.some(n => n.id === to && n.kind !== "start")) return doc;
  const edges = doc.edges.filter(e => e.from !== from || e.port !== port);
  return { ...doc, edges: [...edges, { from, port, to }] };
}
export function removeNode(doc: WorkflowDocument, id: string): WorkflowDocument {
  if (id === doc.start) return doc;
  const positions = { ...doc.positions };
  delete positions[id];
  return { ...doc, positions, nodes: doc.nodes.filter(n => n.id !== id), edges: doc.edges.filter(e => e.from !== id && e.to !== id) };
}
export function newNode(doc: WorkflowDocument, kind: FlowKind, source?: FlowNode): FlowNode {
  const id = "n" + crypto.randomUUID().replaceAll("-", "").slice(0, 16);
  if (source) return { ...source, id, config: { ...source.config } };
  const literal = ["set_variable", "condition", "switch"].includes(kind);
  const field = doc.variables.find(v => !literal || (!v.sensitive && v.type !== "email" && v.type !== "phone"))?.name ?? "";
  const config: FlowConfig = {};
  if (["collect_data", "wait_for_input", "set_variable", "condition", "switch"].includes(kind)) config.field = field;
  if (kind === "condition") config.op = "eq";
  if (kind === "switch") config.cases = [""];
  return { id, kind, label: "", config };
}

// Breadth-first levels keep branch siblings together. Back edges do not affect depth.
export function arrange(doc: WorkflowDocument): WorkflowDocument {
  const outgoing = new Map<string, string[]>();
  for (const e of doc.edges) outgoing.set(e.from, [...(outgoing.get(e.from) ?? []), e.to]);
  const levels = new Map([[doc.start, 0]]);
  for (const [id, level] of levels) {
    for (const next of outgoing.get(id) ?? []) if (!levels.has(next)) levels.set(next, level + 1);
  }
  const last = Math.max(...levels.values()) + 1;
  const columns: FlowNode[][] = [];
  for (const node of doc.nodes) (columns[levels.get(node.id) ?? last] ??= []).push(node);
  const positions: WorkflowDocument["positions"] = {};
  // Put a shared terminal below a long chain instead of stretching the canvas horizontally.
  const exits = doc.nodes.filter(n => n.kind === "end" && doc.edges.filter(e => e.to === n.id).length > 1);
  const levelsInRow = columns.length > 4 ? Math.max(3, Math.ceil(Math.sqrt(columns.length * 1.35))) : 4;
  let top = 0;
  for (let i = 0; i < columns.length; i += levelsInRow) {
    let bottom = top;
    columns.slice(i, i + levelsInRow).forEach((column, x) => {
      let y = top;
      for (const node of column) {
        if (exits.includes(node)) continue;
        positions[node.id] = { x: x * 275, y };
        y += 138 + 26 * ports(node).length;
      }
      bottom = Math.max(bottom, y);
    });
    top = bottom + 25;
  }
  exits.forEach((node, i) => {
    positions[node.id] = { x: ((i + 1) % levelsInRow) * 275, y: top + Math.floor(i / levelsInRow) * 145 };
  });
  return { ...doc, positions };
}
export function emptyWorkflow(): WorkflowDocument {
  return arrange({
    schemaVersion: "1.0", start: "start", variables: [], positions: {},
    nodes: [{ id: "start", kind: "start", label: "", config: {} }, { id: "end", kind: "end", label: "", config: {} }],
    edges: [{ from: "start", port: "next", to: "end" }],
  });
}

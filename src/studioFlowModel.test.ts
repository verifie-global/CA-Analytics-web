import { describe, it, expect, vi, afterEach } from "vitest";
import { arrange, emptyWorkflow, link, newNode, ports, removeNode, type FlowNode } from "./studioFlowModel";
import { template, templates } from "./studioFlowTemplates";
import { workflowApi } from "./studioFlowApi";
import { newAgentDraft, type StudioAgent } from "./agentStudioApi";

describe("Agent workflow authoring", () => {
  it.each(templates)("provides connected, layout-ready %s examples in each language", name => {
    for (const locale of ["en", "hy", "ru"] as const) {
      const doc = template(name, locale);
      const ids = new Set(doc.nodes.map(n => n.id));
      expect(doc.nodes.filter(n => n.kind === "start")).toHaveLength(1);
      expect(ids.has(doc.start)).toBe(true);
      for (const node of doc.nodes) {
        expect(doc.positions[node.id]).toBeDefined();
        if (node.config.text || node.kind === "api_request") {
          const translations = node.kind === "api_request" ? node.config.labels : node.config.texts;
          for (const language of ["en", "ru", "hy"] as const) {
            if (language === locale) expect(translations?.[language]).toBeUndefined();
            else expect(translations?.[language]).toBeTruthy();
          }
        }
        const outgoing = doc.edges.filter(edge => edge.from === node.id);
        expect(outgoing.map(e => e.port).sort()).toEqual(ports(node).sort());
        expect(outgoing.every(e => ids.has(e.to))).toBe(true);
      }
      const occupied = Object.values(doc.positions).map(p => [p.x, p.y].join(","));
      expect(new Set(occupied).size).toBe(ids.size);
      expect(arrange(doc)).toEqual(doc);
    }
  });
  it("replaces one connection, prevents links to start, and removes incident links on deletion", () => {
    const doc = template("reservation", "en");
    const revised = link(doc, "ask", "complete", "review");
    expect(revised.edges).toHaveLength(doc.edges.length);
    expect(link(revised, "ask", "invalid", "start")).toBe(revised);
    expect(link(revised, "ask", "other", "ok")).toBe(revised);
    expect(removeNode(revised, "start")).toBe(revised);
    const removed = removeNode(revised, "review");
    expect(removed.edges.some(e => e.from === "review" || e.to === "review")).toBe(false);
    expect(removed.positions.review).toBeUndefined();
    expect(doc.positions.review).toBeDefined();
  });
  it("does not preselect protected variables for use with literal values", () => {
    const doc = template("order", "hy");
    for (const type of ["condition", "set_variable", "switch"] as const) {
      expect(newNode(doc, type).config.field).toBe("");
    }
    expect(newNode(doc, "wait_for_input").config.field).toBe("orderId");
  });
  it("arranges cyclic and disconnected drafts without losing any node", () => {
    const doc = template("appointment", "en");
    const extra: FlowNode = { id: "spare", kind: "switch", label: "", config: { cases: ["a", "b"] } };
    expect(ports(extra)).toEqual(["case0", "case1", "default"]);
    const cyclic = link(doc, "ask", "invalid", "ask");
    const result = arrange({ ...cyclic, nodes: [...doc.nodes, extra] });
    expect(Object.keys(result.positions)).toHaveLength(result.nodes.length);
    expect(result.edges).toEqual(cyclic.edges);
  });
});

afterEach(() => vi.unstubAllGlobals());
it("scopes requests to the selected company and preserves the raw import body for duplicate checks", async () => {
  const agent: StudioAgent = { id: "flow", companyId: 42, archived: false, draft: newAgentDraft("en"), revision: 2, createdAt: "", updatedAt: "" };
  const settings = { baseUrl: "https://studio.test", companyId: "1", accessToken: "test", apiToken: "" };
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response("{}"));
  vi.stubGlobal("fetch", fetchMock);
  const api = workflowApi(settings, agent);
  const signal = new AbortController().signal;
  const body = '{"nodes":[],"nodes":[]}';
  await api.validate(signal, body);
  await api.save(signal, emptyWorkflow(), 0);
  await api.publish(signal, 1);
  await api.rollback(signal, 2, 1);
  expect(fetchMock.mock.calls[0][1].body).toBe(body);
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/validate", "", "/publish", "/rollback"]
    .map(s => "https://studio.test/api/companies/42/agent-studio/agents/flow/workflow" + s));
  for (const [index, [, options]] of fetchMock.mock.calls.entries()) {
    expect(options).toMatchObject({ credentials: "omit", redirect: "error", cache: "no-store" });
    expect(options.headers).toHaveProperty("Authorization", "Bearer test");
    if (index) expect(options.headers).toHaveProperty("If-Match", '"' + (index - 1) + '"');
  }
  const document = template("appointment", "en");
  await api.simulate(signal, document, [], "hy");
  expect(JSON.parse(String(fetchMock.mock.calls[4][1].body))).toEqual({ document, inputs: [], language: "hy" });
});

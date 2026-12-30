// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import StudioGenerator from "./StudioGenerator";
import { newAgentDraft, type StudioAgent, type StudioLanguage } from "./agentStudioApi";
import type { WorkflowDocument } from "./studioFlowModel";
import type { GeneratorOptions, Proposal } from "./studioGeneratorApi";

const ui = vi.hoisted(() => ({ locale: "en" as StudioLanguage }));
vi.mock("./i18n", () => ({ useI18n: () => ({ locale: ui.locale, formatDate: (value: string) => value }) }));
const settings = {
  baseUrl: "https://studio.invalid", companyId: "1", userId: 8, userRole: "Admin",
  accessToken: "test-only", apiToken: "",
};
const saved: StudioAgent = {
  id: "a1", companyId: 7, archived: false, revision: 3, createdAt: "", updatedAt: "",
  draft: { ...newAgentDraft("en"), name: "Reception", systemInstructions: "Help customers" },
};
const options: GeneratorOptions = {
  agentRevision: 0, workflowRevision: 0, modelReady: true, external: true, model: "company-model",
  bases: [{ id: "b1", name: "Visiting hours", revision: 2, approved: 3 }],
};
const document: WorkflowDocument = {
  schemaVersion: "1.0", start: "start", positions: {}, variables: [{ name: "insured", type: "boolean", sensitive: true }],
  nodes: [
    { id: "start", kind: "start", label: "Begin", config: {} },
    { id: "ask", kind: "collect_data", label: "Insurance", config: { text: "Are you insured?", field: "insured" } },
    { id: "end", kind: "end", label: "Finish", config: {} },
  ],
  edges: [{ from: "start", port: "next", to: "ask" }, { from: "ask", port: "complete", to: "end" },
    { from: "ask", port: "invalid", to: "end" }],
};
const proposal: Proposal = {
  proposalId: "preview-1", expiresAt: new Date(Date.now() + 600000).toISOString(), draft: saved.draft, document,
  previous: null, intents: ["Check coverage"], examples: [{ title: "Ask for coverage", turns: ["A test turn"] }],
  tools: [], bases: [], documentPreview: null, engine: "local",
};
const root = "/api/companies/7/agent-studio/agents/generator";
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json" },
});
type Call = { path: string; data?: Record<string, unknown>; signal: AbortSignal };
function mount(existing?: StudioAgent, handler?: (call: Call) => Response | Promise<Response> | undefined) {
  const calls: Call[] = [];
  const props = { settings, companyId: 7, agent: existing, onApplied: vi.fn(), onUnauthorized: vi.fn(),
    onExit: vi.fn(), onDirtyChange: vi.fn() };
  vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) => {
    const target = new URL(url);
    if (target.origin !== settings.baseUrl) throw Error("Unexpected request");
    const call: Call = { path: target.pathname + target.search, signal: init.signal!,
      data: init.body && JSON.parse(String(init.body)) };
    calls.push(call);
    const overridden = handler?.(call);
    if (overridden) return overridden;
    if (call.path.startsWith(root + "/options")) return response(options);
    if (call.path === root + "/preview") return response(proposal);
    if (call.path === root + "/apply") return response(saved);
    return response({}, 404);
  }));
  const view = render(<StudioGenerator {...props} />);
  return { calls, ...props, switchCompany: () => view.rerender(<StudioGenerator {...props} companyId={8} />) };
}
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const click = (name: string) => fireEvent.click(button(name));
const fill = (name: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const shown = (text: string) => screen.findByText(text, {}, { timeout: 10000 });
const upload = (title: string, file: File) => fireEvent.change(screen.getByLabelText(title), { target: { files: [file] } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); ui.locale = "en"; });

describe("Studio draft generation", () => {
  it("templates a read-only phone workflow without a prompt, a tool or an external call", async () => {
    const { calls } = mount();
    await shown("Use this example");
    fill("Agent name", "Guide");
    click("Company model");
    fireEvent.click(screen.getByLabelText("Create a phone FAQ agent"));
    expect(button("Preview draft").disabled).toBe(true);
    expect(screen.queryByLabelText("Swagger / OpenAPI")).toBeNull();
    expect(screen.queryByLabelText(/I agree/)).toBeNull();
    fireEvent.click(screen.getByLabelText(/Visiting hours/));
    click("Preview draft");
    await shown("Review proposal");
    expect(calls[1].data).toMatchObject({ name: "Guide", faqMode: true, useModel: false,
      externalConsent: false, bases: ["b1"], tools: [] });
    expect(calls[1].data).not.toHaveProperty("model");
  });

  it("passes only the chosen line numbers with a reviewed generator proposal", async () => {
    const question = "Is parking available?";
    const { calls, onApplied } = mount(undefined, call => call.path.endsWith("/preview") ? response({
      ...proposal, documentPreview: "Parking policy", faqPreview: {
        items: [{ line: 7, question, answer: "Parking is available in the courtyard." }],
        duplicates: 0, conflicts: 0, omitted: 0,
      },
    }) : undefined);
    await shown("Use this example");
    click("Use this example");
    upload("Business document", new File(["Parking policy"], "parking.txt", { type: "text/plain" }));
    click("Preview draft");
    await shown("Review proposal");
    const option = screen.getByLabelText(question) as HTMLInputElement;
    expect(option.checked).toBe(false);
    fireEvent.click(option);
    click("Accept and save draft");
    await waitFor(() => expect(onApplied).toHaveBeenCalledWith(saved));
    expect(calls[2].data).toEqual({ proposalId: proposal.proposalId, faqLines: [7] });
  });

  it("preserves an edited brief on backdrop dismissal and exits only after confirmation", async () => {
    const { calls, onExit } = mount();
    await shown("Use this example");
    fill("Agent name", "Local brief");
    click("Back to agents");
    fireEvent.click(screen.getByRole("dialog", { name: "Discard changes" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByDisplayValue("Local brief")).toBeTruthy();
    expect(onExit).not.toHaveBeenCalled();
    click("Back to agents");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Discard changes" }));
    expect(onExit).toHaveBeenCalledOnce();
    expect(calls.map(call => call.path)).toEqual([root + "/options"]);
  });

  it("defaults to local rules and applies exactly the reviewed proposal once", async () => {
    const { calls, onApplied, onDirtyChange } = mount();
    await shown("Use this example");
    expect(button("Preview draft").disabled).toBe(true);
    fill("Agent name", "Reception");
    click("Use this example");
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    click("Preview draft");
    await shown("Review proposal");
    expect(calls.map(call => call.path)).toEqual([root + "/options", root + "/preview"]);
    expect(calls[1].data).toMatchObject({ name: "Reception", useModel: false, externalConsent: false, tools: [], bases: [] });
    expect(calls[1].data).not.toHaveProperty("model");
    expect(screen.getByText("Are you insured?")).toBeTruthy();
    expect(screen.getByText("Invalid → Finish")).toBeTruthy();
    expect(screen.getByText("A test turn")).toBeTruthy();
    expect(onApplied).not.toHaveBeenCalled();
    click("Accept and save draft");
    await waitFor(() => expect(onApplied).toHaveBeenCalledWith(saved), { timeout: 10000 });
    expect(calls[2].data).toEqual({ proposalId: "preview-1" });
  });

  it("requires current opt-in for the external model and clears consent on request edits and retries", async () => {
    const { calls } = mount();
    await shown("Use this example");
    click("Use this example");
    click("Company model");
    expect(button("Preview draft").disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/I agree/));
    fill("Agent name", "Edited brief");
    expect(button("Preview draft").disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/I agree/));
    click("Preview draft");
    await shown("Review proposal");
    expect(calls[1].data).toMatchObject({ externalConsent: true, model: "company-model", useModel: true });
    click("Edit request");
    expect(button("Preview draft").disabled).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it("parses Swagger locally and submits only selected mappings and synthetic examples", async () => {
    const { calls } = mount(undefined, call => call.path.endsWith("preview") ? response({ ...proposal,
      tools: [{ alias: "lookup", method: "GET", description: "Lookup", inputs: [] }], bases: ["Visiting hours"],
      documentPreview: "File excerpt",
    }) : undefined);
    await shown("Use this example");
    click("Use this example");
    fireEvent.click(screen.getByLabelText(/Visiting hours/));
    upload("Business document", new File(["hello"], "guide.txt", { type: "text/plain" }));
    const spec = { openapi: "3.0.0", components: { securitySchemes: { local: { type: "http", scheme: "basic" } } },
      paths: {
        "/list": { get: { operationId: "lookup", security: [{ local: [] }], responses: {
          "200": { content: { "application/json": { schema: { type: "object", properties: {
            response: { type: "string", example: "private-example" },
          } } } } },
        } } },
        "/other": { post: { operationId: "unselected" } },
      },
    };
    upload("Swagger / OpenAPI", new File([JSON.stringify(spec)], "api.json"));
    await shown("api.json");
    expect(calls).toHaveLength(1);
    expect(button("Preview draft").disabled).toBe(true);
    fill(/Base URL/, "https://api.example.com");
    fireEvent.click(screen.getByLabelText(/lookup/));
    click("Preview draft");
    await shown("File excerpt");
    expect(calls[1].data).toMatchObject({ fileName: "guide.txt", fileBase64: "aGVsbG8=", bases: ["b1"],
      tools: [{ alias: "lookup", auth: "basic", username: "mock", baseUrl: "https://api.example.com",
        mockBody: '{"response":"mock"}', outputs: [{ name: "response", value: "/response" }] }] });
    expect(JSON.stringify(calls[1].data)).not.toMatch(/private-example|unselected/);
    expect(screen.getByText("https://api.example.com/list")).toBeTruthy();
  });

  it("shows the previous branch and new field without creating an agent during workflow edits", async () => {
    const previous = { ...document, nodes: document.nodes.filter(n => n.id !== "ask"), variables: [],
      edges: [{ from: "start", port: "next", to: "end" }] };
    const { calls } = mount(saved, call => call.path.includes("/options")
      ? response({ ...options, workflowRevision: 5, agentRevision: 3 })
      : call.path.endsWith("/preview") ? response({ ...proposal, previous }) : undefined);
    await shown("Use this example");
    expect(calls[0].path).toBe(root + "/options?agentId=a1");
    expect(screen.queryByLabelText("Business document")).toBeNull();
    click("Use this example");
    click("Preview draft");
    await shown("Before");
    expect(screen.getByText("Next → Finish")).toBeTruthy();
    expect(screen.getByText("Next → Insurance")).toBeTruthy();
    expect(screen.getByText("Added")).toBeTruthy();
    expect(calls[1].data).toMatchObject({ agentId: "a1", agentRevision: 3, workflowRevision: 5, tools: [], bases: [] });
    expect(calls[1].data).not.toHaveProperty("name");
  });

  it("never applies an expired proposal and keeps the brief", async () => {
    const { calls, onApplied } = mount(undefined, call => call.path.endsWith("/preview")
      ? response({ ...proposal, expiresAt: "2020-01-01T00:00:00Z" }) : undefined);
    await shown("Use this example");
    click("Use this example");
    click("Preview draft");
    await shown("The preview expired. Create a fresh preview.");
    expect(button("Accept and save draft").disabled).toBe(true);
    click("Edit request");
    expect(button("Preview draft").disabled).toBe(false);
    expect(calls).toHaveLength(2);
    expect(onApplied).not.toHaveBeenCalled();
  });
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioApiBuilder } from "./StudioApiBuilder";
import { newAgentDraft, type StudioAgent, type StudioLanguage } from "./agentStudioApi";
import { emptyTool, sampleSpec, type StudioTool, type ToolDraft } from "./studioToolsApi";

const ui = vi.hoisted(() => ({ locale: "en" as StudioLanguage }));
vi.mock("./i18n", () => ({ useI18n: () => ({ locale: ui.locale }) }));
const settings = {
  baseUrl: "https://studio.invalid", companyId: "7", userId: 8, userRole: "Admin",
  accessToken: "test-only", apiToken: "",
};
const agent: StudioAgent = {
  id: "a1", companyId: 7, archived: false, revision: 1, createdAt: "", updatedAt: "",
  draft: { ...newAgentDraft("en"), name: "Test concierge" },
};
const serverTool: StudioTool = {
  id: "tool1", revision: 3, hasSecret: true, updatedAt: "",
  draft: { ...emptyTool(), alias: "availability", auth: "bearer", baseUrl: "https://example.org",
    path: "/slots/{{id}}", query: [{ name: "time", value: "{{time}}" }] },
};
const respond = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json" },
});
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const click = (name: string) => fireEvent.click(button(name));
const fill = (name: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const findButton = (name: string) => screen.findByRole("button", { name }, { timeout: 10000 });
type Call = { path: string; body?: { draft: ToolDraft; [key: string]: unknown }; method: string; signal: AbortSignal; revision?: string };
function mount(tools: StudioTool[] = [], handle?: (call: Call) => Response | Promise<Response> | void,
  permissions?: Record<string, "read" | "write">) {
  const calls: Call[] = [];
  const onDirtyChange = vi.fn();
  const onUnauthorized = vi.fn();
  const onExit = vi.fn();
  vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) => {
    const target = new URL(url);
    if (target.origin !== settings.baseUrl) throw Error("Unexpected request");
    const call: Call = { path: target.pathname, signal: init.signal!, method: init.method ?? "GET",
      body: init.body ? JSON.parse(String(init.body)) : undefined,
      revision: new Headers(init.headers).get("If-Match") ?? undefined };
    calls.push(call);
    const reply = handle?.(call);
    if (reply) return reply;
    if (call.path.endsWith("/test")) return respond({ outcome: "success", status: 201, elapsedMs: 10, attempts: 1,
      variables: { booking: "sample-ok" }, requestUrl: "/reservations", responseBody: "{}" });
    if (call.body?.draft) return respond({ ...serverTool, draft: call.body.draft, revision: 4 });
    return respond(tools);
  }));
  const view = (a: StudioAgent) => <StudioApiBuilder settings={permissions ? { ...settings, userRole: "User", permissions } : settings} agent={a}
    onExit={onExit} onUnauthorized={onUnauthorized} onDirtyChange={onDirtyChange} />;
  const rendered = render(view(agent));
  return { calls, onExit, onDirtyChange, onUnauthorized, switchAgent: () => rendered.rerender(view({ ...agent, id: "a2" })) };
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); ui.locale = "en"; });

describe("API Builder", () => {
  it("allows import previews without authorizing tool writes or tests", async () => {
    const { calls } = mount([], c => c.path.endsWith("/import-url") ? respond({ source: sampleSpec }) : undefined,
      { studioTools: "read", "studioTools.import": "write" });
    fireEvent.click(await findButton("URL"));
    fill(/Specification URL/, "https://example.org/openapi.yaml");
    click("Show operations");
    fireEvent.click(await findButton("GET /slots"));
    expect(button("Save").disabled).toBe(true);
    expect(button("Testing").disabled).toBe(true);
    expect(calls.map(c => c.method)).toEqual(["GET", "POST"]);
    expect(calls[1].path.endsWith("/import-url")).toBe(true);
  });

  it("does not infer import or test rights from tool write access", async () => {
    const { calls } = mount([serverTool], undefined, { studioTools: "write" });
    await findButton("Testing");
    expect(button("New operation").disabled).toBe(false);
    expect(button("Import Swagger").disabled).toBe(true);
    expect(button("Testing").disabled).toBe(true);
    expect(calls.map(c => c.method)).toEqual(["GET"]);
  });

  it("allows tests of a saved operation with no editing rights", async () => {
    const { calls } = mount([serverTool], undefined, { studioTools: "read", "studioTools.test": "write" });
    fireEvent.click(await findButton("Testing"));
    expect(button("New operation").disabled).toBe(true);
    expect(button("Import Swagger").disabled).toBe(true);
    fill("id", "123");
    fill("time", "18:00");
    click("Run test");
    await screen.findByText("sample-ok");
    expect(calls[1].path.endsWith("/test")).toBe(true);
  });

  it("previews the bundled OpenAPI locally, saves only one operation and tests with the imported variables", async () => {
    ui.locale = "ru";
    const { calls } = mount();
    fireEvent.click(await findButton("Загрузить пример"));
    fireEvent.click(await findButton("POST /reservations"));
    expect(calls.map(c => c.path)).toEqual(["/api/companies/7/agent-studio/agents/a1/tools"]);
    click("Сохранить");
    await screen.findByText("Операция сохранена.");
    expect(calls[1].body?.draft.alias).toBe("reservation.request");
    click("Тестирование");
    click("Запустить тест");
    await screen.findByText("sample-ok");
    const test = calls.at(-1)!;
    expect(test.path).toBe("/api/companies/7/agent-studio/agents/a1/tools/tool1/test");
    expect(test.body).toMatchObject({ revision: 4, mode: "mock", confirmed: false,
      variables: { guests: "3", time: "19:00", date: "2027-01-15" } });
    expect(test.body).not.toHaveProperty("secret");
  }, 20000);

  it("imports a URL through the tenant API and never fetches a pasted URL directly", async () => {
    const { calls } = mount([], c => c.path.endsWith("/import-url") ? respond({ source: sampleSpec }) : undefined);
    fireEvent.click(await findButton("URL"));
    fill(/Specification URL/, "https://example.org/openapi.yaml");
    click("Show operations");
    await findButton("GET /slots");
    expect(calls[1]).toMatchObject({ method: "POST", path: "/api/companies/7/agent-studio/agents/a1/tools/import-url",
      body: { url: "https://example.org/openapi.yaml" } });
  }, 20000);

  it("shows a localized error for invalid pasted specifications without persisting content", async () => {
    ui.locale = "hy";
    const { calls } = mount();
    fireEvent.click(await findButton("Տեղադրել տեքստը"));
    fill("JSON կամ YAML", "{}");
    click("Ցուցադրել գործողությունները");
    expect((await screen.findByRole("alert", {}, { timeout: 10000 })).textContent).toContain("Ստուգեք");
    expect(calls).toHaveLength(1);
  }, 20000);

  it("requires inputs and new consent for each sandbox test", async () => {
    const { calls } = mount([serverTool]);
    fireEvent.click(await findButton("Testing"));
    click("Test server");
    const agree = () => fireEvent.click(screen.getByRole("checkbox"));
    agree();
    expect(button("Run test").disabled).toBe(true);
    fill("id", "123");
    fill("time", "18:00");
    expect(button("Run test").disabled).toBe(true);
    agree();
    click("Run test");
    await screen.findByText("sample-ok");
    expect(calls[1].body).toMatchObject({ confirmed: true, mode: "sandbox", variables: { id: "123", time: "18:00" } });
    expect(button("Run test").disabled).toBe(true);
    agree();
    click("Run test");
    await screen.findByText("sample-ok");
    expect(calls[1].body?.requestId).not.toBe(calls[2].body?.requestId);
  });

  it("keeps credential updates out of drafts, clears the field on success and sends If-Match", async () => {
    const { calls, onDirtyChange } = mount([serverTool]);
    fireEvent.click(await findButton("Authentication"));
    const secret = () => screen.getByLabelText("Access token") as HTMLInputElement;
    expect(secret().value).toBe("");
    fill("Access token", "test-credential");
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    click("Save");
    await screen.findByText("Operation saved.");
    expect(calls[1]).toMatchObject({ method: "PUT", revision: '"3"', body: { secret: "test-credential" } });
    expect(JSON.stringify(calls[1].body?.draft)).not.toContain("test-credential");
    expect(secret().value).toBe("");
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it("rejects stale writes and lets the administrator reload after discarding", async () => {
    const { calls } = mount([serverTool], c => c.body?.draft ? respond({ code: "stale_revision" }, 412) : undefined);
    fireEvent.click(await findButton("Request"));
    fill("Tool description for the model", "Other");
    click("Save");
    await screen.findByRole("alert");
    expect(button("Save").disabled).toBe(true);
    click("Reload");
    const dialog = screen.getByRole("dialog", { name: "Discard changes" });
    expect(calls.at(-1)?.method).toBe("PUT");
    fireEvent.click(within(dialog).getByRole("button", { name: "Discard changes" }));
    await waitFor(() => expect((screen.getByLabelText("Tool description for the model") as HTMLTextAreaElement).value).toBe(""));
    expect(calls.at(-1)?.method).toBe("GET");
  });

  it("does not send a credential entered for a different path", async () => {
    const { calls } = mount([serverTool]);
    fireEvent.click(await findButton("Authentication"));
    fill("Access token", "first-secret");
    click("Request");
    fill("Path", "/other");
    click("Save");
    expect((await screen.findByRole("alert")).textContent).toContain("credential again");
    expect((screen.getByLabelText("Access token") as HTMLInputElement).value).toBe("");
    expect(calls).toHaveLength(1);
  });

  it("builds a manual request, switches methods and binds an output", async () => {
    const { calls } = mount();
    await findButton("Load example");
    click("New operation");
    fill(/Operation ID/, "items.create");
    fill("Base URL", "https://example.org");
    fill("Path", "/items");
    fill("Method", "POST");
    fill(/Request body/, '{"item":"{{name}}"}');
    click("Response");
    click("Add · Output variables");
    fill("Variable 1", "itemId");
    fill("JSON Pointer 1", "/id");
    fill("Mock response (JSON)", '{"id":1}');
    expect((screen.getByLabelText("Retries") as HTMLInputElement).disabled).toBe(true);
    click("Save");
    await screen.findByText("Operation saved.");
    expect(calls[1].body?.draft).toMatchObject({ alias: "items.create", method: "POST", operation: "create",
      outputs: [{ name: "itemId", value: "/id" }], body: '{"item":"{{name}}"}' });
  });

  it("keeps a pending response scoped to the original agent", async () => {
    const { calls, switchAgent } = mount([serverTool], c => c.path.endsWith("/test")
      ? new Promise<Response>(() => {}) : undefined);
    fireEvent.click(await findButton("Testing"));
    fill("id", "1");
    fill("time", "19:00");
    click("Run test");
    switchAgent();
    await findButton("Request");
    expect(calls[1].signal.aborted).toBe(true);
    expect(calls.at(-1)?.path).toContain("/agents/a2/tools");
    expect(screen.queryByText("Running…")).toBeNull();
  });
});

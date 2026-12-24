// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioChat } from "./StudioChat";
import { newAgentDraft, type StudioAgent, type StudioLanguage } from "./agentStudioApi";
import type { ChatOptions, ChatReply } from "./studioChatApi";

const ui = vi.hoisted(() => ({ locale: "en" as StudioLanguage }));
vi.mock("./i18n", () => ({
  useI18n: () => ({
    locale: ui.locale, formatNumber: (n: number, options?: Intl.NumberFormatOptions) =>
      new Intl.NumberFormat(ui.locale, options).format(n),
  }),
}));

const settings = {
  baseUrl: "https://studio.invalid", companyId: "1", userId: 8, userRole: "Admin",
  accessToken: "test-only", apiToken: "",
};
const agent: StudioAgent = {
  id: "test-agent", companyId: 7, archived: false, revision: 3, createdAt: "", updatedAt: "",
  draft: { ...newAgentDraft("en"), name: "Test concierge", supportedLanguages: ["en", "hy", "ru"] },
};
const options: ChatOptions = {
  agentRevision: 3, workflowRevision: 2, workflowValid: true, llmReady: true, model: "Local Test",
  provider: "Local", external: false, reason: null,
};
const reply: ChatReply = {
  sessionId: "s1", turn: 0, language: "en", status: "waiting", intent: "start", messages: ["Welcome"],
  steps: [{ nodeId: "ask", label: "Your name", kind: "collect_data", port: null }],
  variables: {}, actions: [], source: "local", elapsedMs: 25, llmMs: 0, inputTokens: null, outputTokens: null, costUsd: null,
};
const response = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const click = (name: string) => fireEvent.click(button(name));
const input = () => screen.getByRole("textbox") as HTMLTextAreaElement;
const type = (value: string) => fireEvent.change(input(), { target: { value } });

type Call = { url: string; body: unknown; signal: AbortSignal };
function mount(handler: (call: Call) => Response | Promise<Response>, strict = false) {
  const calls: Call[] = [];
  const onUnauthorized = vi.fn();
  const onExit = vi.fn();
  vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) => {
    const call = { url: new URL(url).pathname, signal: init.signal!,
      body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    return handler(call);
  }));
  const view = (current: StudioAgent) => <StudioChat settings={settings} agent={current}
    onExit={onExit} onUnauthorized={onUnauthorized} />;
  const rendered = render(strict ? <StrictMode>{view(agent)}</StrictMode> : view(agent));
  return { calls, onExit, onUnauthorized, switchAgent: (other: StudioAgent) => rendered.rerender(view(other)),
    unmount: rendered.unmount };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  ui.locale = "en";
});

describe("StudioChat", () => {
  it("allows local questions from approved knowledge without a workflow or model", async () => {
    const { calls } = mount(({ url }) => url.endsWith("/chat")
      ? response({ ...options, workflowValid: false, workflowRevision: 0, llmReady: false, knowledgeReady: true })
      : response(reply));
    await screen.findByText("Ask about approved sources without using a language model.");
    click("Start chat");
    await screen.findByText("Welcome");
    expect(calls.at(-1)?.body).toMatchObject({ mode: "conversation", useLlm: false, externalConsent: false });
  });

  it("keeps an approved citation with its excerpt when the workflow resumes", async () => {
    const excerpt = "Աշխատում ենք 09:00–18:00։";
    mount(({ url }) => {
      if (url.endsWith("/chat")) return response(options);
      if (url.endsWith("/start")) return response(reply);
      return response({ ...reply, turn: 1, source: "knowledge", intent: "question",
        messages: [excerpt, "How many guests?"], citation: { title: "Visiting hours", language: "hy",
        sourceUrl: "https://example.org/hours", revision: 3, chunk: 2, excerpt, score: .85 } });
    });
    await screen.findByText("Session settings");
    click("Start chat");
    await screen.findByText("Welcome");
    type("What are your hours?");
    click("Send");
    const row = (await screen.findByText(excerpt)).parentElement!;
    expect(row.textContent).toContain("Version 3 · Section 2 · HY");
    expect(within(row).getByRole("link").getAttribute("href")).toBe("https://example.org/hours");
    expect(screen.getByText(excerpt).getAttribute("lang")).toBe("hy");
    expect(screen.getByText("How many guests?").parentElement?.textContent).not.toContain("Visiting hours");
  });

  it("starts explicitly with agent-scoped revisions, sends one Enter turn and renders only the returned echo", async () => {
    const { calls } = mount(({ url }) => {
      if (url.endsWith("/chat")) return response(options);
      if (url.endsWith("/start")) return response(reply);
      return response({ ...reply, turn: 1, messages: ["Confirm the request?"], actions: ["accepted", "declined"],
        visitorEcho: "Guest •••", source: "llm", intent: "inform", variables: { guest: "•••" },
        steps: [...reply.steps, { nodeId: "final", kind: "confirmation", label: "Review", port: null }],
        inputTokens: 14, outputTokens: 3, llmMs: 120, elapsedMs: 135, costUsd: 0.000015 });
    }, true);
    await screen.findByText("Session settings");
    expect(calls.every(c => c.url === "/api/companies/7/agent-studio/agents/test-agent/chat")).toBe(true);
    fireEvent.change(screen.getByLabelText("Chat language"), { target: { value: "hy" } });
    click("Start chat");
    await screen.findByText("Welcome");
    expect(calls.at(-1)?.body).toEqual({ agentRevision: 3, workflowRevision: 2, language: "hy",
      useLlm: true, externalConsent: false, mode: "workflow" });
    type("private test value");
    fireEvent.keyDown(input(), { key: "Enter", shiftKey: true });
    fireEvent.keyDown(input(), { key: "Enter", isComposing: true });
    expect(calls.some(c => c.url.endsWith("/turn"))).toBe(false);
    fireEvent.keyDown(input(), { key: "Enter" });
    fireEvent.keyDown(input(), { key: "Enter" });
    await screen.findByText("Confirm the request?");
    const turns = calls.filter(c => c.url.endsWith("/turn"));
    expect(turns).toHaveLength(1);
    expect(turns[0].body).toEqual({ sessionId: "s1", turn: 0, text: "private test value" });
    expect(document.body.textContent).not.toContain("private test value");
    expect(input().value).toBe("");
    expect(within(screen.getByRole("log")).getByText("Guest •••")).toBeTruthy();
    expect(screen.getByText("•••")).toBeTruthy();
    expect(screen.getByText("$0.000015")).toBeTruthy();
    expect(screen.getByText("120 ms")).toBeTruthy();
    expect(screen.getByText("135 ms")).toBeTruthy();
    expect(screen.getByText("14")).toBeTruthy();
    expect(screen.getByRole("list", { name: "Step history" }).querySelector("[aria-current=step]")?.textContent)
      .toContain("Review");
    expect(button("Confirm")).toBeTruthy();
  });

  it("requires new external consent for each model session and clears it when the model is switched off", async () => {
    const { calls } = mount(({ url }) => url.endsWith("/chat")
      ? response({ ...options, provider: "Remote Test", external: true, workflowValid: false, workflowRevision: 0 })
      : response({ ...reply, steps: [] }));
    await screen.findByText("Session settings");
    const model = () => screen.getByLabelText("Use language model") as HTMLInputElement;
    expect(model().checked).toBe(false);
    expect(button("Start chat").disabled).toBe(true);
    fireEvent.click(model());
    const consent = () => screen.getByLabelText(/I agree to send test messages/) as HTMLInputElement;
    expect(consent().checked).toBe(false);
    expect(button("Start chat").disabled).toBe(true);
    fireEvent.click(consent());
    fireEvent.click(model());
    fireEvent.click(model());
    expect(consent().checked).toBe(false);
    fireEvent.click(consent());
    click("Start chat");
    await screen.findByText("Welcome");
    expect(calls.at(-1)?.body).toEqual({ mode: "conversation", language: "en",
      useLlm: true, externalConsent: true, agentRevision: 3, workflowRevision: 0 });
    click("New session");
    await screen.findByText("Session settings");
    expect(calls.filter(c => c.url.endsWith("/close")).map(c => c.body)).toEqual([{ sessionId: "s1" }]);
    expect(model().checked).toBe(false);
    expect(screen.queryByRole("log")).toBeNull();
  });

  it("passes only server-approved actions, keeps mock results separate and stops after completion", async () => {
    const answers = [
      { messages: ["Approve?"], actions: ["accepted", "declined", "unsupported"] },
      { messages: ["Choose an outcome"], actions: ["success", "error"] },
      { messages: ["Mock handoff"], actions: ["transferred", "unavailable"] },
      { messages: ["Goodbye"], actions: [], status: "completed" },
    ];
    let n = 0;
    const { calls } = mount(({ url }) => url.endsWith("/chat") ? response(options)
      : response({ ...reply, turn: n, ...answers[n++] }));
    await screen.findByText("Session settings");
    click("Start chat");
    await screen.findByText("Approve?");
    expect(screen.queryByText("unsupported")).toBeNull();
    type("Do not send this");
    click("Confirm");
    await screen.findByText("Choose an outcome");
    click("API error");
    await screen.findByText("Mock handoff");
    click("Transfer accepted");
    await screen.findByText("Goodbye");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(calls.filter(c => c.url.endsWith("/turn")).map(c => c.body))
      .toEqual(["accepted", "error", "transferred"].map((action, turn) => ({ action, turn, sessionId: "s1" })));
  });

  it("retains unsent text on error, shows fallback without unknown cost and blocks stale turns", async () => {
    let count = 0;
    const { calls } = mount(({ url }) => {
      if (url.endsWith("/chat")) return response(options);
      if (url.endsWith("/start")) return response(reply);
      if (++count === 1) return response({ code: "untrusted server content" }, 500);
      if (count === 2) return response({ ...reply, turn: 1, messages: ["Try again?"], source: "fallback" });
      return response({ code: "stale_session" }, 409);
    });
    await screen.findByText("Session settings");
    click("Start chat");
    await screen.findByText("Welcome");
    type("sample");
    click("Send");
    expect((await screen.findByRole("alert")).textContent).toContain("Could not get a reply");
    expect(document.body.textContent).not.toContain("untrusted server content");
    expect(input().value).toBe("sample");
    expect(count).toBe(1);
    click("Send");
    await screen.findByText(/did not return a usable answer/);
    expect(screen.queryByText("Estimated cost")).toBeNull();
    type("another");
    click("Send");
    expect((await screen.findByRole("alert")).textContent).toContain("session has progressed");
    expect(calls.at(-1)?.body).toMatchObject({ turn: 1 });
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("aborts a pending turn and closes the old session when the selected agent changes", async () => {
    let resolve!: (value: Response) => void;
    const { calls, switchAgent } = mount(({ url }) => {
      if (url.endsWith("/turn")) return new Promise<Response>(done => { resolve = done; });
      return response(url.endsWith("/chat") ? options : reply);
    });
    await screen.findByText("Session settings");
    click("Start chat");
    await screen.findByText("Welcome");
    type("sample");
    click("Send");
    await waitFor(() => expect(calls.some(c => c.url.endsWith("/turn"))).toBe(true));
    switchAgent({ ...agent, id: "other", companyId: 8 });
    await screen.findByText("Session settings");
    expect(calls.find(c => c.url.endsWith("/turn"))?.signal.aborted).toBe(true);
    const close = calls.find(c => c.url.endsWith("/close"));
    expect(close?.url).toContain("/companies/7/");
    expect(close?.signal.aborted).toBe(false);
    await act(async () => resolve(response({ ...reply, messages: ["Ignore old reply"] })));
    expect(document.body.textContent).not.toContain("Ignore old reply");
    expect(screen.queryByText("Welcome")).toBeNull();
  });

  it("reports access loss and does not show a start control after a 401", async () => {
    const { onUnauthorized, onExit } = mount(() => response({ code: "unauthorized" }, 401));
    await screen.findByRole("alert");
    expect(onUnauthorized).toHaveBeenCalledOnce();
    expect(screen.queryByText("Start chat")).toBeNull();
    click("Back to agent");
    expect(onExit).toHaveBeenCalledOnce();
  });

  it.each([
    ["ru", "Начать чат", "Для компании не настроена модель."],
    ["hy", "Սկսել զրույցը", "Ընկերության համար մոդել չի կարգավորվել։"],
  ] as const)("explains unavailable settings in %s", async (locale, start, hint) => {
    ui.locale = locale;
    mount(() => response({ ...options, workflowValid: false, workflowRevision: 0, llmReady: false, reason: "unconfigured" }));
    await screen.findByText(hint);
    expect(button(start).disabled).toBe(true);
  });
});

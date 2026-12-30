// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import StudioKnowledge from "./StudioKnowledge";
import { newAgentDraft, type StudioAgent, type StudioLanguage } from "./agentStudioApi";
import { fileSupported, sourceLink, type Base, type Version } from "./studioKnowledgeApi";

const ui = vi.hoisted(() => ({ locale: "en" as StudioLanguage }));
vi.mock("./i18n", () => ({ useI18n: () => ({ locale: ui.locale, formatDate: (value: string) => value }) }));
const settings = {
  baseUrl: "https://studio.invalid", companyId: "7", userId: 8, userRole: "Admin",
  accessToken: "test-only", apiToken: "",
};
const agent: StudioAgent = {
  id: "a1", companyId: 7, archived: false, revision: 1, createdAt: "", updatedAt: "",
  draft: { ...newAgentDraft("en"), name: "Test concierge" },
};
const root = "/api/companies/7/agent-studio/agents/a1/knowledge";
const base: Base = { id: "b1", revision: 2, name: "Visitor policies", assigned: true, threshold: .65, documents: [] };
const faq: Version = {
  id: "d1", revision: 1, title: "Opening hours", language: "en", kind: "faq", tag: "hours",
  sourceUrl: null, status: "draft", approvedRevision: null, updatedAt: "2026-12-24T08:00:00Z",
  question: "When do you open?", text: "We open at 10 am.",
};
const respond = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json" },
});
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const click = (name: string | RegExp) => fireEvent.click(button(name));
function answerDialog(name: string, choice = name) {
  const dialog = screen.getByRole("dialog", { name });
  fireEvent.click(within(dialog).getByRole("button", { name: choice }));
  expect(screen.queryByRole("dialog")).toBeNull();
}
const fill = (name: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const findButton = (name: string | RegExp) => screen.findByRole("button", { name }, { timeout: 10000 });
type Call = { path: string; body?: Record<string, unknown>; method: string; signal: AbortSignal };

function mount(initial: Base[] = [base], handle?: (call: Call) => Response | Promise<Response> | void,
  permissions?: Record<string, "read" | "write">) {
  const calls: Call[] = [];
  const onDirtyChange = vi.fn();
  const onUnauthorized = vi.fn();
  const onExit = vi.fn();
  vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) => {
    const target = new URL(url);
    if (target.origin !== settings.baseUrl) throw Error("Unexpected request");
    const call: Call = { path: target.pathname, signal: init.signal!, method: init.method ?? "GET",
      body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    return handle?.(call) ?? respond({ bases: initial });
  }));
  const view = (a: StudioAgent) => <StudioKnowledge settings={permissions ? { ...settings, userRole: "User", permissions } : settings} agent={a}
    onExit={onExit} onUnauthorized={onUnauthorized} onDirtyChange={onDirtyChange} />;
  const rendered = render(view(agent));
  return { calls, onExit, onDirtyChange, onUnauthorized, switchAgent: () => rendered.rerender(view({ ...agent, id: "a2" })) };
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); ui.locale = "en"; });

describe("Agent Studio knowledge", () => {
  const preview = { items: [
    { line: 1, question: "Do you rent bikes?", answer: "Rentals are available at the reception desk." },
    { line: 4, question: "Are helmets included?", answer: "Helmets are included with every rental." },
  ], duplicates: 3, conflicts: 1, omitted: 2, filteredLines: [7, 13] };

  it("builds a first base from pasted text and saves only explicitly selected lines as drafts", async () => {
    let saved = false;
    const { calls, onDirtyChange } = mount([], call => {
      if (call.path === root + "/faq-preview") return respond(preview);
      if (call.path === root + "/faq-drafts") {
        saved = true;
        return respond({ id: base.id, count: 1 });
      }
      if (saved) return respond({ bases: [base] });
    });
    fireEvent.click(await findButton("Build from a document"));
    fill("Base name", "Visitor policies");
    fill("Source", "paste");
    fill("Title", "Rentals");
    const text = preview.items.map(item => item.question + "\n" + item.answer).join("\n\n");
    fill("Text", text);
    click("Preview FAQs");
    const select = await findButton("Select all");
    expect(button(/Save selected drafts/).disabled).toBe(true);
    expect(screen.getByText(/Duplicates 3 · Conflicts 1 · Skipped 2/)).toBeTruthy();
    expect(screen.getByText("Line 7, 13")).toBeTruthy();
    expect(screen.getByText(/original source retains this text/)).toBeTruthy();
    expect(calls.at(-1)?.body).toEqual({ name: "Visitor policies", assigned: true, language: "en", title: "Rentals", text });
    expect(saved).toBe(false);
    fireEvent.click(select);
    fireEvent.click(screen.getByLabelText(preview.items[0].question));
    click(/Save selected drafts/);
    await screen.findByText(/Drafts saved/);
    expect(calls.filter(call => call.method !== "GET").map(call => call.path)).toEqual([root + "/faq-preview", root + "/faq-drafts"]);
    expect(calls[2].body).toEqual({ ...calls[1].body, selected: [4] });
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it("uses the selected source revision and discards the old preview when switching inputs", async () => {
    const source = { ...faq, kind: "file" as const, revision: 8, title: "Rental policy" };
    const { calls } = mount([{ ...base, documents: [source] }], call =>
      call.path === root + "/faq-preview" ? respond(preview) : undefined);
    fireEvent.click(await findButton("Generate FAQs"));
    click("Preview FAQs");
    fireEvent.click(await findButton("Select all"));
    expect(calls.at(-1)?.body).toEqual({ baseId: "b1", baseRevision: 2, sourceId: "d1", sourceRevision: 8 });
    click("Change source");
    fill("Source", "file");
    fireEvent.change(screen.getByLabelText(/^File/, { selector: "input" }), { target: { files: [new File(["test"], "test.txt")] } });
    expect(button("Preview FAQs").disabled).toBe(false);
    fill("Source", "paste");
    fill("Source", "file");
    expect(button("Preview FAQs").disabled).toBe(true);
    fill("Source", "saved");
    click("Preview FAQs");
    await findButton("Select all");
    expect(button(/Save selected drafts/).disabled).toBe(true);
    expect(calls.some(call => call.path.includes("faq-drafts"))).toBe(false);
  });

  it("supports review by an approver who cannot edit source material", async () => {
    const { calls } = mount([{ ...base, documents: [faq] }], call =>
      call.path.endsWith("/d1") ? respond({ versions: [faq] }) : undefined,
      { studioKnowledge: "read", "studioKnowledge.approval": "write" });
    fireEvent.click(await findButton(/Opening hours/));
    await findButton("Approve revision");
    for (const name of ["Add source", "New revision", "Settings", "Generate FAQs", "Build from a document"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    click("Approve revision");
    answerDialog("Approve revision");
    await waitFor(() => expect(calls.some(c => c.path.endsWith("/approve"))).toBe(true));
    expect(calls.filter(c => c.method !== "GET")).toHaveLength(1);
  });

  it("does not let source editors approve or withdraw without approval rights", async () => {
    const { calls } = mount([{ ...base, documents: [faq] }], call =>
      call.path.endsWith("/d1") ? respond({ versions: [faq] }) : undefined, { studioKnowledge: "write" });
    fireEvent.click(await findButton(/Opening hours/));
    await findButton("New revision");
    expect(screen.queryByRole("button", { name: "Approve revision" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Withdraw source" })).toBeNull();
    expect(calls.every(c => c.method === "GET")).toBe(true);
  });

  it("creates a company base, opts in to assignment and saves settings against the loaded revision", async () => {
    let saved: Base[] = [];
    const { calls, onDirtyChange, onExit } = mount([], call => {
      if (call.method === "POST") { saved = [base]; return respond({ id: base.id }); }
      if (call.method === "PUT") { saved = [{ ...base, threshold: .79, assigned: false }]; return respond({}); }
      return respond({ bases: saved });
    });
    await findButton("Create base");
    expect(calls[0].path).toBe(root);
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    fill("Base name", base.name);
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    click("Back to agent");
    answerDialog("Discard changes", "Cancel");
    expect(onExit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox"));
    click("Create base");
    fireEvent.click(await findButton("Settings"));
    expect(calls[1]).toMatchObject({ path: root, method: "POST", body: { name: base.name, threshold: .65, assigned: true } });
    fill("Minimum match (%)", "34");
    expect(button("Save settings").disabled).toBe(true);
    fill("Minimum match (%)", "79");
    fireEvent.click(screen.getByRole("checkbox"));
    click("Save settings");
    await screen.findByText(/To use these sources/);
    expect(calls[3]).toMatchObject({ path: root + "/b1", method: "PUT",
      body: { name: base.name, threshold: .79, assigned: false, revision: 2 } });
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(false), { timeout: 5000 });
    click("Back to agent");
    expect(onExit).toHaveBeenCalledOnce();
  });

  it("previews a saved FAQ before approval, keeps the previous version live through edits and withdraws explicitly", async () => {
    let versions: Version[] = [];
    const { calls } = mount([], call => {
      if (call.method === "GET") return call.path.endsWith("/d1") ? respond({ versions })
        : respond({ bases: [{ ...base, documents: versions.slice(0, 1) }] });
      if (call.path.endsWith("/approve")) versions[0] = { ...faq, status: "approved", approvedRevision: 1 };
      if (call.path.endsWith("/withdraw")) versions[0] = { ...versions[0], status: "withdrawn", approvedRevision: null };
      if (call.path.endsWith("/documents")) versions.unshift(versions.length
        ? { ...faq, revision: 2, text: "We open at noon.", approvedRevision: 1 } : faq);
      return respond({ id: "d1" });
    });
    fireEvent.click(await findButton("Add source"));
    click("FAQ");
    fill("Title", faq.title);
    fill("Question", faq.question!);
    fill("Answer", faq.text);
    fill("Tag (optional)", faq.tag);
    click("Save draft");
    await findButton("Approve revision");
    expect(calls[1]).toMatchObject({ method: "POST", path: root + "/b1/documents" });
    expect(calls[1].body).toEqual({ title: faq.title, question: faq.question, text: faq.text,
      kind: "faq", language: "en", tag: "hours" });
    expect(screen.getByRole("region").textContent).toBe(faq.text);
    click("Approve revision");
    answerDialog("Approve revision", "Cancel");
    expect(calls.some(c => c.path.endsWith("/approve"))).toBe(false);
    click("Approve revision");
    answerDialog("Approve revision");
    await screen.findByText(/Revision approved/);
    expect(calls.find(c => c.path.endsWith("/approve"))?.body).toEqual({ revision: 1 });
    click("New revision");
    fill("Answer", "We open at noon.");
    click("Save draft");
    await screen.findByText("In search · v1");
    expect(calls.filter(c => c.path.endsWith("/documents")).at(-1)?.body)
      .toMatchObject({ id: "d1", revision: 1, text: "We open at noon." });
    fill("History", "1");
    expect(screen.queryByRole("button", { name: "Approve revision" })).toBeNull();
    expect(screen.getByRole("region").textContent).toBe(faq.text);
    fill("History", "2");
    click("Withdraw source");
    expect(calls.some(c => c.path.endsWith("/withdraw"))).toBe(false);
    answerDialog("Withdraw source");
    await screen.findByText("Source withdrawn from search.");
    expect(calls.find(c => c.path.endsWith("/withdraw"))).toMatchObject({
      path: root + "/b1/documents/d1/withdraw", body: { revision: 2 },
    });
    expect(screen.queryByRole("button", { name: "Withdraw source" })).toBeNull();
  });

  it("uploads only supported files as base64 and opens the server-extracted text without rendering HTML", async () => {
    const version = { ...faq, kind: "file", text: "<b>Sample</b>", question: null };
    const { calls } = mount([base], c => c.path.endsWith("/d1") ? respond({ versions: [version] })
      : c.method === "POST" ? respond({ id: version.id }) : undefined);
    fireEvent.click(await findButton("Add source"));
    click("File");
    const pick = (name: string) => fireEvent.change(screen.getByLabelText("File"),
      { target: { files: [new File(["hello"], name)] } });
    pick("terms.exe");
    expect(screen.getByRole("alert").textContent).toContain("Cannot read");
    expect(button("Save draft").disabled).toBe(true);
    expect(fileSupported(new File([new Uint8Array(4194305)], "terms.txt"))).toBe(false);
    pick("terms.TXT");
    expect(button("Save draft").disabled).toBe(false);
    // jsdom does not populate the native FileList when dispatching synthetic change events.
    fireEvent.submit(button("Save draft").form!);
    await findButton("Approve revision");
    expect(calls[1].body).toEqual({ title: "terms", language: "en", kind: "file", tag: "",
      fileName: "terms.TXT", fileBase64: "aGVsbG8=" });
    expect(screen.getByRole("region").textContent).toBe(version.text);
    expect(screen.getByRole("region").querySelector("b")).toBeNull();
    click("New revision");
    expect((screen.getByLabelText("Text") as HTMLTextAreaElement).value).toBe(version.text);
    expect(button("Article").getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps website snapshots local to the company API and never sends credentials, fragments or query strings", async () => {
    const { calls } = mount([base], c => c.method === "POST" ? respond({ code: "invalid_knowledge" }, 400) : undefined);
    fireEvent.click(await findButton("Add source"));
    click("Web page");
    fill("Title", "Hours");
    fill("Page text", "We open at noon.");
    for (const address of ["https://user:pw@example.org", "https://example.org/?token", "https://example.org/#a", "http://example.org"]) {
      fill("Source URL", address);
      expect(button("Save draft").disabled).toBe(true);
    }
    fill("Source URL", "https://example.org/hours");
    expect(calls).toHaveLength(1);
    click("Save draft");
    await screen.findByRole("alert");
    expect(calls[1].body).toEqual({ title: "Hours", language: "en", kind: "website", tag: "",
      text: "We open at noon.", sourceUrl: "https://example.org/hours" });
    expect(sourceLink("javascript:alert(1)")).toBeNull();
    expect(sourceLink("https://example.org/hours")).toBe("https://example.org/hours");
  });

  it("tests approved matches by language and tag, clears old answers and handles abstention", async () => {
    const hit = { documentId: faq.id, title: faq.title, revision: 1, chunk: 2, language: "en", score: .91,
      sourceUrl: "javascript:window.close()", excerpt: faq.text };
    const { calls } = mount([base], c => c.path.endsWith("/search")
      ? respond({ matches: c.body?.tag ? [hit] : [] }) : undefined);
    fireEvent.click(await findButton("Search"));
    fill("Customer question", "Ե՞րբ եք բացվում");
    fill("Preferred language", "hy");
    fill("Tag (optional)", "hours");
    click("Test search");
    await screen.findByText("91%");
    expect(calls[1]).toMatchObject({ path: root + "/b1/search", body: { language: "hy", tag: "hours", query: "Ե՞րբ եք բացվում" } });
    expect(screen.getByText(faq.text)).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
    fill("Tag (optional)", "");
    expect(screen.queryByText(faq.text)).toBeNull();
    click("Test search");
    await screen.findByText(/No reliable match/);
    expect(calls[2].body).not.toHaveProperty("tag");
  });

  it("blocks stale saves and protects a dirty editor when reloading", async () => {
    ui.locale = "ru";
    const { calls } = mount([base], c => c.method === "PUT" ? respond({ code: "stale_version" }, 409) : undefined);
    fireEvent.click(await findButton("Настройки"));
    fill("Название базы", "Служба поддержки");
    click("Сохранить настройки");
    await findButton("Загрузить заново");
    expect(button("Сохранить настройки").disabled).toBe(true);
    click("Загрузить заново");
    answerDialog("Отменить изменения", "Отмена");
    expect(calls).toHaveLength(2);
    click("Загрузить заново");
    answerDialog("Отменить изменения");
    await findButton("Добавить источник");
    expect(calls).toHaveLength(3);
  });

  it("aborts work on identity changes and routes expired sessions to sign-in", async () => {
    ui.locale = "hy";
    const { calls, onUnauthorized, switchAgent } = mount([base], call =>
      call.path.includes("/a2/") ? respond({}, 401) : call.path.endsWith("/search") ? new Promise<Response>(() => {}) : undefined);
    fireEvent.click(await findButton("Որոնում"));
    fill("Հաճախորդի հարց", "Ե՞րբ եք բացվում");
    click("Փորձարկել որոնումը");
    expect(calls[1].signal.aborted).toBe(false);
    switchAgent();
    await waitFor(() => expect(onUnauthorized).toHaveBeenCalledOnce());
    expect(calls[1].signal.aborted).toBe(true);
    expect(screen.queryByText(base.name)).toBeNull();
  });
});

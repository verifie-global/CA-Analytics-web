// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentStudioPage } from "./AgentStudioPage";
import { newAgentDraft, type StudioAgent } from "./agentStudioApi";
import { I18nProvider, LOCALE_STORAGE_KEY } from "./i18n";

const settings = {
  baseUrl: "https://studio.test", companyId: "7", userId: 23, userRole: "Admin",
  accessToken: "test-session", apiToken: "",
};
const home = { id: 7, name: "Home" };
const other = { id: 9, name: "Branch" };
const stamp = "2026-01-02T12:00:00Z";
const initial: StudioAgent = {
  id: "ec7b2cd0-1101-4643-b4bf-0abfdbe9c8a9", companyId: home.id,
  createdAt: stamp, updatedAt: stamp, revision: 3, archived: false,
  draft: { ...newAgentDraft("en"), name: "Help desk" },
};
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { "Content-Type": "application/json" },
});
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

function mount(agents: (url: string, init: RequestInit) => Response | Promise<Response>, companies = [home]) {
  const onUnauthorized = vi.fn();
  const onDirtyChange = vi.fn();
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const path = new URL(String(input)).pathname;
    if (path === "/api/companies/7/agent-studio/companies") return json(companies);
    return agents(path, init);
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<I18nProvider><AgentStudioPage settings={settings} onUnauthorized={onUnauthorized}
    onDirtyChange={onDirtyChange} /></I18nProvider>);
  return { fetchMock, onUnauthorized, onDirtyChange };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("Agent Studio", () => {
  it("opens the phone simulator for a saved agent and releases its ringing session on return", async () => {
    const root = "/api/companies/7/agent-studio/agents";
    const chat = root + "/" + initial.id + "/chat";
    const closed: string[] = [];
    const { onDirtyChange } = mount((path, init) => {
      if (path === root) return json([initial]);
      if (path === chat) return json({
        agentRevision: initial.revision, workflowRevision: 2, workflowValid: true, voiceReady: false,
      });
      if (path === chat + "/phone/start") return json({
        sessionId: "first", sequence: 0, direction: "inbound", state: "ringing", reason: null,
        remainingMs: 30000, ringMs: 0, talkMs: 0, turns: 0, reply: null,
      });
      if (path === chat + "/close") {
        closed.push(JSON.parse(String(init.body)).sessionId);
        return new Response(null, { status: 204 });
      }
      return json({}, 404);
    });
    await screen.findByDisplayValue("Help desk");
    change("Agent name", "Unsaved change");
    expect((button("Phone simulator") as HTMLButtonElement).disabled).toBe(true);
    change("Agent name", "Help desk");
    click("Phone simulator");
    fireEvent.click(await screen.findByRole("button", { name: "Simulate call" }, { timeout: 8000 }));
    await screen.findByRole("button", { name: "Answer" });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    click("Back to agent");
    await screen.findByDisplayValue("Help desk");
    await waitFor(() => expect(closed).toEqual(["first"]));
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it("creates a local-only multilingual draft using the current session and retries the same create safely", async () => {
    const writes: RequestInit[] = [];
    mount((url, init) => {
      if (url !== "/api/companies/7/agent-studio/agents") return json({}, 404);
      if (init.method !== "POST") return json([]);
      writes.push(init);
      if (writes.length === 1) return json({ code: "storage_unavailable" }, 503);
      return json({ ...initial, revision: 1, draft: JSON.parse(String(init.body)) }, 201);
    });
    await waitFor(() => expect((button("New agent") as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByLabelText("Company")).toBeNull();
    click("New agent");
    change("Agent name", "Travel");
    click("Languages & messages");
    fireEvent.click(screen.getByRole("checkbox", { name: "Armenian" }));
    change("Greeting", "Բարև");
    change("Goodbye", "Ցտեսություն");
    change("Default language", "hy");
    click("Save draft");
    expect((await screen.findByRole("alert")).textContent).toContain("storage is unavailable");
    click("Save draft");
    expect(await screen.findByText("Draft saved.")).toBeTruthy();
    expect(writes.length).toBe(2);
    expect(JSON.parse(String(writes[1].body))).toEqual({
      ...newAgentDraft("en"), name: "Travel", supportedLanguages: ["en", "hy"],
      defaultLanguage: "hy", greeting: { en: "", hy: "Բարև", ru: "" },
      goodbye: { en: "", hy: "Ցտեսություն", ru: "" },
      processingMode: "localOnly", recordingPolicy: "off", autoDetectLanguage: true,
    });
    const headers = new Headers(writes[0].headers);
    expect(headers.get("Authorization")).toBe("Bearer test-session");
    expect(headers.get("Idempotency-Key")).toBeTruthy();
    expect(new Headers(writes[1].headers).get("Idempotency-Key")).toBe(headers.get("Idempotency-Key"));
  });

  it("guards dirty edits across authorized companies and ignores late results for a previous tenant", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    let delayed!: (response: Response) => void;
    const { fetchMock, onDirtyChange } = mount(url => url.includes("/9/")
      ? new Promise<Response>(resolve => { delayed = resolve; })
      : json([initial]), [home, other]);
    await screen.findByDisplayValue("Help desk");
    change("Agent name", "Unpublished changes");
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    change("Company", "9");
    expect(screen.getByDisplayValue("Unpublished changes")).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/9/"))).toBe(false);
    change("Company", "9");
    expect(screen.queryByDisplayValue("Unpublished changes")).toBeNull();
    expect(confirm).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(delayed).toBeDefined());
    change("Company", "7");
    await screen.findByDisplayValue("Help desk");
    await act(async () => delayed(json([{ ...initial, companyId: 9, draft: { ...initial.draft, name: "Other tenant" } }])));
    expect(screen.queryByText("Other tenant")).toBeNull();
    expect(screen.getByDisplayValue("Help desk")).toBeTruthy();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it("keeps a conflicted edit visible and reloads only after confirmation", async () => {
    let writes = 0;
    let condition: string | null = null;
    mount((_url, init) => {
      if (init.method === "PUT") {
        writes++;
        condition = new Headers(init.headers).get("If-Match");
        return json({ code: "stale_revision" }, 412);
      }
      return json(writes ? [{ ...initial, revision: 4, draft: { ...initial.draft, name: "New revision" } }] : [initial]);
    });
    await screen.findByDisplayValue("Help desk");
    change("Agent name", "My revision");
    click("Save draft");
    expect((await screen.findByRole("alert")).textContent).toContain("changed elsewhere");
    expect(condition).toBe('"3"');
    expect(screen.getByDisplayValue("My revision")).toBeTruthy();
    expect((button("Save draft") as HTMLButtonElement).disabled).toBe(true);
    vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    click("Reload");
    expect(screen.getByDisplayValue("My revision")).toBeTruthy();
    click("Reload");
    expect(await screen.findByDisplayValue("New revision")).toBeTruthy();
    expect(writes).toBe(1);
  });

  it("uses server revisions to archive and restore and retrieves the saved activity", async () => {
    const conditions: Array<string | null> = [];
    vi.spyOn(window, "confirm").mockReturnValue(true);
    mount((url, init) => {
      if (url.endsWith("/history")) return json([{ revision: 5, action: "restored", actorUserId: 23, occurredAt: stamp }]);
      if (init.method !== "POST") return json([initial]);
      conditions.push(new Headers(init.headers).get("If-Match"));
      const archived = url.endsWith("/archive");
      return json({ ...initial, revision: archived ? 4 : 5, archived });
    });
    await screen.findByDisplayValue("Help desk");
    click("Archive agent");
    await screen.findByText("Agent archived");
    expect((screen.getByLabelText("Agent name") as HTMLInputElement).disabled ||
      screen.getByLabelText("Agent name").matches(":disabled")).toBe(true);
    click("Restore draft");
    await screen.findByText("Draft restored");
    expect(conditions).toEqual(['"3"', '"4"']);
    click("History");
    expect(await screen.findByText("User #23 · Revision 5")).toBeTruthy();
  });

  it("does not show another company's data or accept edits after a mismatched response", async () => {
    mount(() => json([{ ...initial, companyId: 9 }]));
    expect((await screen.findByRole("alert")).textContent).toContain("do not have access");
    expect(screen.queryByText("Help desk")).toBeNull();
    expect((button("New agent") as HTMLButtonElement).disabled).toBe(true);
  });

  it.each([["hy", "Նոր գործակալ"], ["ru", "Новый агент"]])("uses the %s interface locale", async (locale, label) => {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    mount(() => json([initial]));
    await screen.findByDisplayValue("Help desk");
    expect(button(label)).toBeTruthy();
  });
});

describe("Common phrases", () => {
  it("saves fixed multilingual replies and publishes only the saved agent revision", async () => {
    const edits: unknown[] = [];
    const posted: string[] = [];
    const draft = { ...initial.draft, processingMode: "approvedExternal", supportedLanguages: ["en", "hy"] };
    mount((path, init) => {
      if (init.method === "PUT") {
        const value = JSON.parse(String(init.body));
        edits.push(value.commonPhrases);
        return json({ ...initial, draft: value, revision: 4 });
      }
      if (path.endsWith("/phrases/publish")) {
        posted.push(path + " " + new Headers(init.headers).get("If-Match"));
        return json({ agentRevision: 4, states: ["ready", "failed"] });
      }
      if (path.endsWith("/phrases")) return json({ agentRevision: 4, states: ["draft", "draft"] });
      return json([{ ...initial, draft }]);
    });
    await screen.findByDisplayValue("Help desk");
    click("Common phrases");
    click("+ Add phrase");
    change("Phrase 1", "Hello!");
    click("+ Add phrase");
    change("Phrase 2", "Hello!");
    click("Save draft");
    expect((await screen.findByRole("alert")).textContent).toContain("distinct");
    expect(edits).toEqual([]);
    change("Phrase 2", "Բարև ձեզ։");
    const selects = screen.getAllByRole("combobox");
    fireEvent.change(selects[selects.length - 1], { target: { value: "hy" } });
    click("Save draft");
    fireEvent.click(await screen.findByText("Publish phrases"));
    expect(edits).toEqual([[{ language: "en", text: "Hello!" }, { language: "hy", text: "Բարև ձեզ։" }]]);
    await screen.findByText("Retry failed phrases");
    expect(posted).toEqual(['/api/companies/7/agent-studio/agents/' + initial.id + '/phrases/publish "4"']);
    expect(screen.getByText("Live speech")).toBeTruthy();
    expect(screen.getByText("Verified · 1/2")).toBeTruthy();
    click("Remove phrase 2");
    expect(screen.queryByText("Retry failed phrases")).toBeNull();
  });

  it("does not offer synthesis for local-only drafts or accept a template", async () => {
    const { fetchMock } = mount(() => json([{ ...initial, draft: { ...initial.draft,
      commonPhrases: [{ language: "en", text: "Hello!" }] } }]));
    await screen.findByDisplayValue("Help desk");
    click("Common phrases");
    expect(screen.getByText(/requires company voice access/)).toBeTruthy();
    change("Phrase 1", "Hello {customer}!");
    click("Save draft");
    expect((await screen.findByRole("alert")).textContent).toContain("variables");
    expect(fetchMock.mock.calls.some(([url, init]) => String(url).includes("/phrases") || init?.method === "PUT")).toBe(false);
  });
});

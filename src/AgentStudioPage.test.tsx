// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentStudioPage } from "./AgentStudioPage";
import { newAgentDraft, type StudioAgent } from "./agentStudioApi";
import { I18nProvider, LOCALE_STORAGE_KEY } from "./i18n";
import type { AppSettings } from "./types";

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
function answerDialog(name: string, choice = name) {
  const dialog = screen.getByRole("dialog", { name });
  fireEvent.click(within(dialog).getByRole("button", { name: choice }));
  expect(screen.queryByRole("dialog")).toBeNull();
}
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

function mount(agents: (url: string, init: RequestInit) => Response | Promise<Response>, companies = [home],
  session: AppSettings = settings) {
  const onUnauthorized = vi.fn();
  const onDirtyChange = vi.fn();
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const path = new URL(String(input)).pathname;
    if (path === "/api/companies/7/agent-studio/companies") return json(companies);
    return agents(path, init);
  });
  vi.stubGlobal("fetch", fetchMock);
  const page = (current: AppSettings) => <I18nProvider><AgentStudioPage settings={current} onUnauthorized={onUnauthorized}
    onDirtyChange={onDirtyChange} /></I18nProvider>;
  const { rerender } = render(page(session));
  return { fetchMock, onUnauthorized, onDirtyChange, switchSession: (next: AppSettings) => rerender(page(next)) };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("Agent Studio", () => {
  it.each([
    ["en", "Settings", "Adaptive · 100–700 ms"],
    ["ru", "Настройки", "Адаптивная · 100–700 мс"],
    ["hy", "Կարգավորումներ", "Հարմարվող · 100–700 մվ"],
  ])("renders the dedicated 100–700 ms range in %s only when reported by the server", async (locale, tab, label) => {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    const { onDirtyChange, fetchMock } = mount(url => url.endsWith("/agents") ? json([initial]) :
      json({ ...initial, liveQuestionPauseMs: 100 }));
    await screen.findByDisplayValue("Help desk");
    click(tab);
    const option = await screen.findByRole("option", { name: label }) as HTMLOptionElement;
    expect(option.selected).toBe(true);
    expect(option.value).toBe("adaptive");
    expect(screen.getByText(/Viva 900.*100–200.*280–360.*500–700/)).toBeTruthy();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(fetchMock.mock.calls.every(([, options]) => !options?.method || options.method === "GET")).toBe(true);
  });

  it.each([
    ["en", "Settings", "Adaptive · 200–700 ms"],
    ["ru", "Настройки", "Адаптивная · 200–700 мс"],
    ["hy", "Կարգավորումներ", "Հարմարվող · 200–700 մվ"],
  ])("shows the live question range in %s without changing the draft", async (locale, tab, label) => {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    const { onDirtyChange, fetchMock } = mount(url => url.endsWith("/agents") ? json([initial]) :
      json({ ...initial, liveQuestionPauseMs: 200 }));
    await screen.findByDisplayValue("Help desk");
    click(tab);
    const option = await screen.findByRole("option", { name: label }) as HTMLOptionElement;
    expect(option.selected).toBe(true);
    expect(option.value).toBe("adaptive");
    expect(await screen.findByText(/Viva 900.*200.*280–360.*500–700/)).toBeTruthy();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(fetchMock.mock.calls.every(([, options]) => !options?.method || options.method === "GET")).toBe(true);
  });

  it("keeps the active line visible when the generic profile is off or fixed and saves no live metadata", async () => {
    const legacy = { ...initial, draft: { ...initial.draft, voiceSettings: null } };
    let saved: Record<string, unknown> | undefined;
    mount((url, init) => {
      if (init.method === "PUT") {
        saved = JSON.parse(String(init.body));
        return json({ ...initial, revision: 4, draft: saved });
      }
      return url.endsWith("/agents") ? json([legacy]) : json({ ...legacy, liveQuestionPauseMs: 200 });
    });
    await screen.findByDisplayValue("Help desk");
    click("Settings");
    expect(await screen.findByText(/Viva 900 · Adaptive · 200–700 ms/)).toBeTruthy();
    const toggle = screen.getByLabelText("Use enhanced voice settings") as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    expect(screen.getByRole("option", { name: "Adaptive · 200–700 ms" })).toBeTruthy();
    change("End-of-speech pause", "standard");
    expect(screen.getByText(/Viva 900 · Adaptive · 200–700 ms/)).toBeTruthy();
    expect((screen.getByLabelText("End-of-speech pause") as HTMLSelectElement).value).toBe("standard");
    click("Save draft");
    await screen.findByText("Draft saved.");
    expect(saved).toEqual({ ...initial.draft, voiceSettings: { ...initial.draft.voiceSettings, pauseMode: "standard" } });
  });

  it.each([{}, {id: "different"}, {companyId: 2}, {archived: true}, {liveQuestionPauseMs: 160}])(
    "never infers a special line from the name or mismatched metadata %j", async override => {
      const named = { ...initial, draft: { ...initial.draft, name: "AnyTuff · Stone Consultant" } };
      const details = Object.keys(override).length ? { ...named, liveQuestionPauseMs: 100, ...override } : named;
      const { fetchMock } = mount(url => url.endsWith("/agents") ? json([named]) : json(details));
      await screen.findByDisplayValue(named.draft.name);
      await act(async () => click("Settings"));
      expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/agents/" + named.id))).toBe(true);
      expect(screen.getByRole("option", { name: "Adaptive · 200–700 ms" })).toBeTruthy();
      expect(screen.getByText(/^Wait at least 200 ms/)).toBeTruthy();
      expect(screen.queryByText(/Viva 900/)).toBeNull();
    });

  it("cancels an outdated lookup when switching agents and checks the binding again after reassignment", async () => {
    const next = { ...initial, id: "another-agent", draft: { ...initial.draft, name: "Sales" } };
    let finish!: (reply: Response) => void;
    let previous!: AbortSignal;
    let request = 0;
    mount((url, init) => {
      if (url.endsWith("/agents")) return json([initial, next]);
      if (url.endsWith("/another-agent")) return json(next);
      if (++request === 1) {
        previous = init.signal!;
        return new Promise<Response>(resolve => { finish = resolve; });
      }
      return json(request === 2 ? { ...initial, liveQuestionPauseMs: 100 } : initial);
    });
    await screen.findByDisplayValue("Help desk");
    click("Settings");
    click("Sales");
    click("Settings");
    expect(previous.aborted).toBe(true);
    await act(async () => finish(json({ ...initial, liveQuestionPauseMs: 100 })));
    expect(screen.queryByText(/Viva 900/)).toBeNull();
    click("Help desk");
    click("Settings");
    await screen.findByText("Adaptive · 100–700 ms");
    click("Profile");
    await act(async () => click("Settings"));
    expect(screen.getByText("Adaptive · 200–700 ms")).toBeTruthy();
    expect(screen.queryByText(/Viva 900/)).toBeNull();
  });

  it.each([
    ["en", "Settings", "Adaptive · 200–700 ms"],
    ["ru", "Настройки", "Адаптивная · 200–700 мс"],
    ["hy", "Կարգավորումներ", "Հարմարվող · 200–700 մվ"],
  ])("uses the shared adaptive timing in %s without any dedicated line metadata", async (locale, tab, label) => {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    const { onDirtyChange } = mount(url => json(url.endsWith("/agents") ? [initial] : initial));
    await screen.findByDisplayValue("Help desk");
    await act(async () => click(tab));
    const option = screen.getByRole("option", { name: label }) as HTMLOptionElement;
    expect(option.selected).toBe(true);
    expect(option.value).toBe("adaptive");
    expect(screen.getByText(/200.*280–360.*500–700/)).toBeTruthy();
    expect(screen.queryByText(/Viva 900/)).toBeNull();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it("preserves existing phone behavior until an editor enables and saves voice settings", async () => {
    const legacy = { ...initial.draft };
    delete legacy.voiceSettings;
    let saved: Record<string, unknown> | undefined;
    mount((_, init) => {
      if (init.method !== "PUT") return json([{ ...initial, draft: legacy }]);
      saved = JSON.parse(String(init.body));
      return json({ ...initial, revision: 4, draft: saved });
    });
    await screen.findByDisplayValue("Help desk");
    click("Settings");
    const check = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
    const toggle = check("Use enhanced voice settings");
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    expect(check("Let callers interrupt playback").checked).toBe(true);
    expect(check("Match paraphrases with the enabled model").checked).toBe(true);
    change("End-of-speech pause", "standard");
    fireEvent.click(check("Let callers interrupt playback"));
    fireEvent.click(check("Match paraphrases with the enabled model"));
    expect(saved).toBeUndefined();
    click("Save draft");
    await waitFor(() => expect(saved).toMatchObject({ voiceSettings: {
      pauseMode: "standard", allowInterruptions: false, knowledgeAnswers: true, cacheAnswers: true, matchWithModel: false,
    } }));
  });

  it.each(["en", "ru", "hy"] as const)("creates independent, provider-neutral defaults in %s", lang => {
    const a = newAgentDraft(lang);
    expect(a).toMatchObject({ processingMode: "localOnly", voiceEngine: "company", voiceSettings: {
      pauseMode: "adaptive", allowInterruptions: true, knowledgeAnswers: true, cacheAnswers: true, matchWithModel: true,
    } });
    a.voiceSettings!.matchWithModel = false;
    expect(newAgentDraft(lang).voiceSettings?.matchWithModel).toBe(true);
  });

  it.each(["tinyasr", "default", "tensorrt"] as const)("saves %s and a separate OpenRouter model on the draft", async engine => {
    let saved: Record<string, unknown> | undefined;
    mount((_, init) => {
      if (init.method !== "PUT") return json([initial]);
      saved = JSON.parse(String(init.body));
      return json({ ...initial, revision: 4, draft: saved });
    });
    await screen.findByDisplayValue("Help desk");
    click("Settings");
    expect(screen.getByRole("option", { name: "Triton + TensorRT FP16" }).getAttribute("value")).toBe("tensorrt");
    change("Speech recognition (ASR)", engine);
    change("Workflow + LLM · OpenRouter", "qwen/qwen3-30b-a3b-instruct-2507");
    click("Save draft");
    await waitFor(() => expect(saved).toMatchObject({
      asrEngine: engine, phoneModel: "qwen/qwen3-30b-a3b-instruct-2507", model: "",
    }));
    expect(saved).not.toHaveProperty("asrDecoder");
  });

  it.each([
    ["en", "Settings", "TensorRT decoder", "Default (Greedy)"],
    ["ru", "Настройки", "Декодер TensorRT", "По умолчанию (Greedy)"],
    ["hy", "Կարգավորումներ", "TensorRT ապակոդավորիչ", "Լռելյայն (Greedy)"],
  ])("keeps an unconfigured TensorRT draft unchanged in %s", async (locale, tab, label, fallback) => {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    const agent = { ...initial, draft: { ...initial.draft, asrEngine: "tensorrt" } };
    const { onDirtyChange } = mount(url => json(url.endsWith("/agents") ? [agent] : agent));
    await screen.findByDisplayValue("Help desk");
    await act(async () => click(tab));
    const select = screen.getByLabelText(label) as HTMLSelectElement;
    expect(select.selectedOptions[0].text).toBe(fallback);
    expect(Array.from(select.options, o => o.disabled)).toEqual([false, false, false, true, true]);
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it.each(["greedy", "beam4", "beam4_nlm", "beam8_nlm"])("saves and reopens the TensorRT decoder %s", async decoder => {
    const agent = { ...initial, draft: { ...newAgentDraft("hy"), name: "Help desk" } };
    let saved: Record<string, unknown> | undefined;
    mount((url, init) => {
      if (init.method !== "PUT") return json(url.endsWith("/agents") ? [agent] : agent);
      saved = JSON.parse(String(init.body));
      return json({ ...agent, revision: 4, draft: saved });
    });
    await screen.findByDisplayValue("Help desk");
    click("Settings");
    expect(screen.queryByLabelText("TensorRT decoder")).toBeNull();
    change("Speech recognition (ASR)", "tensorrt");
    const select = () => screen.getByLabelText("TensorRT decoder") as HTMLSelectElement;
    expect(select().value).toBe("");
    expect(Array.from(select().options, o => o.text)).toEqual([
      "Default (Greedy)", "A · Greedy", "B · Beam 4", "C · Beam 4 + NLM86M", "D · Beam 8 + NLM86M",
    ]);
    expect(Array.from(select().options).every(o => !o.disabled)).toBe(true);
    change("TensorRT decoder", decoder);
    click("Save draft");
    await screen.findByText("Draft saved.");
    expect(saved).toEqual({ ...agent.draft, asrEngine: "tensorrt", asrDecoder: decoder });
    expect(select().value).toBe(decoder);
  });

  it.each(["engine", "language", "default"])("clears an existing NLM decoder when changing %s", async action => {
    const agent = { ...initial, draft: { ...newAgentDraft("hy"), name: "Help desk",
      asrEngine: "tensorrt", asrDecoder: "beam8_nlm" } };
    let saved: Record<string, unknown> | undefined;
    const { onDirtyChange } = mount((url, init) => {
      if (init.method !== "PUT") return json(url.endsWith("/agents") ? [agent] : agent);
      saved = JSON.parse(String(init.body));
      return json({ ...agent, revision: 4, draft: saved });
    });
    await screen.findByDisplayValue("Help desk");
    click("Settings");
    expect((screen.getByLabelText("TensorRT decoder") as HTMLSelectElement).value).toBe("beam8_nlm");
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    if (action === "engine") {
      change("Speech recognition (ASR)", "tinyasr");
      expect(screen.queryByLabelText("TensorRT decoder")).toBeNull();
    } else if (action === "language") {
      click("Languages & messages");
      expect(screen.getByText(/Adding another language resets/)).toBeTruthy();
      fireEvent.click(screen.getByRole("checkbox", { name: "Russian" }));
      click("Settings");
      const decoder = screen.getByLabelText("TensorRT decoder") as HTMLSelectElement;
      expect(decoder.value).toBe("");
      expect(Array.from(decoder.options, o => o.disabled)).toEqual([false, false, false, true, true]);
    } else change("TensorRT decoder", "");
    click("Save draft");
    await screen.findByText("Draft saved.");
    expect(saved).toMatchObject({ asrEngine: action === "engine" ? "tinyasr" : "tensorrt", asrDecoder: null });
  });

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

  it("keeps even an admin in the authenticated company and guards dirty edits when changing agents", async () => {
    const next = { ...initial, id: "another-agent", draft: { ...initial.draft, name: "Sales" } };
    const { fetchMock, onDirtyChange } = mount(() => json([initial, next]), [home, other]);
    await screen.findByDisplayValue("Help desk");
    expect(screen.queryByLabelText("Company")).toBeNull();
    expect(screen.queryByText(home.name)).toBeNull();
    expect(screen.queryByText(other.name)).toBeNull();
    change("Agent name", "Unpublished changes");
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    click("Sales");
    answerDialog("Discard changes", "Cancel");
    expect(screen.getByDisplayValue("Unpublished changes")).toBeTruthy();
    click("Sales");
    answerDialog("Discard changes");
    expect(screen.queryByDisplayValue("Unpublished changes")).toBeNull();
    expect(screen.getByDisplayValue("Sales")).toBeTruthy();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/9/"))).toBe(false);
  });

  it("ignores the previous tenant's pending response after a different user signs in", async () => {
    let delayed!: (response: Response) => void;
    const { switchSession } = mount(url => {
      if (url.endsWith("/companies")) return json([other]);
      if (url.includes("/9/")) return new Promise<Response>(resolve => { delayed = resolve; });
      return json([initial]);
    }, [home], { ...settings, companyId: "9", userId: 29, accessToken: "previous-session" });
    await waitFor(() => expect(delayed).toBeDefined());
    switchSession(settings);
    await screen.findByDisplayValue("Help desk");
    await act(async () => delayed(json([{ ...initial, companyId: 9, draft: { ...initial.draft, name: "Other tenant" } }])));
    expect(screen.queryByText("Other tenant")).toBeNull();
    expect(screen.getByDisplayValue("Help desk")).toBeTruthy();
  });

  it("allows a non-admin to edit messages while keeping the profile read-only and other sections hidden", async () => {
    const { name, description, personality, businessObjective, systemInstructions, supportedLanguages,
      defaultLanguage, autoDetectLanguage, greeting, goodbye } = initial.draft;
    const draft = { name, description, personality, businessObjective, systemInstructions, supportedLanguages,
      defaultLanguage, autoDetectLanguage, greeting, goodbye };
    const writes: unknown[] = [];
    mount((_url, init) => {
      if (init.method !== "PUT") return json([{ ...initial, draft }]);
      const updated = JSON.parse(String(init.body));
      writes.push(updated);
      return json({ ...initial, revision: 4, draft: updated });
    }, [home], { ...settings, userRole: "User", permissions: {
      agentStudio: "read", "agentStudio.profile": "read", "agentStudio.messages": "write", studioPhone: "write",
    } });
    const profileName = await screen.findByDisplayValue("Help desk");
    expect(profileName.matches(":disabled")).toBe(true);
    for (const name of ["Save draft", "New agent", "Archive agent", "Phone simulator", "Settings", "Common phrases", "History"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    change("Agent name", "Forbidden change");
    click("Languages & messages");
    change("Greeting", "Welcome");
    click("Save draft");
    await screen.findByText("Draft saved.");
    expect(writes).toEqual([{ ...draft, greeting: { ...draft.greeting, en: "Welcome" } }]);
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
    click("Reload");
    answerDialog("Discard changes", "Cancel");
    expect(screen.getByDisplayValue("My revision")).toBeTruthy();
    click("Reload");
    answerDialog("Discard changes");
    expect(await screen.findByDisplayValue("New revision")).toBeTruthy();
    expect(writes).toBe(1);
  });

  it("uses server revisions to archive and restore and retrieves the saved activity", async () => {
    const conditions: Array<string | null> = [];
    mount((url, init) => {
      if (url.endsWith("/history")) return json([{ revision: 5, action: "restored", actorUserId: 23, occurredAt: stamp }]);
      if (init.method !== "POST") return json([initial]);
      conditions.push(new Headers(init.headers).get("If-Match"));
      const archived = url.endsWith("/archive");
      return json({ ...initial, revision: archived ? 4 : 5, archived });
    });
    await screen.findByDisplayValue("Help desk");
    click("Archive agent");
    const dialog = screen.getByRole("dialog", { name: "Archive agent" });
    expect(dialog.textContent).toContain("You can restore it later.");
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(conditions).toHaveLength(0);
    click("Archive agent");
    answerDialog("Archive agent");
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
    change("Message language 2", "hy");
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

  it("assigns each quick reply once per language and clears assignments without losing text", async () => {
    const edits: unknown[] = [];
    const draft = { ...initial.draft, supportedLanguages: ["en", "hy"], commonPhrases: [
      { language: "en", text: "Hi!", quickReply: "greeting" }, { language: "en", text: "Բարև։" },
    ] };
    mount((_path, init) => {
      if (init.method !== "PUT") return json([{ ...initial, draft }]);
      const value = JSON.parse(String(init.body));
      edits.push(value.commonPhrases);
      return json({ ...initial, draft: value, revision: initial.revision + edits.length });
    });
    await screen.findByDisplayValue("Help desk");
    click("Common phrases");
    const option = (label: string, name: string) =>
      within(screen.getByLabelText(label)).getByRole("option", { name }) as HTMLOptionElement;
    expect(option("Quick reply 1", "Greeting").selected).toBe(true);
    expect(option("Quick reply 2", "Audio only").selected).toBe(true);
    expect(option("Quick reply 2", "Greeting").disabled).toBe(true);
    expect(within(screen.getByLabelText("Quick reply 2")).getAllByRole("option")
      .map(item => (item as HTMLOptionElement).value))
      .toEqual(["", "greeting", "thanks", "soundCheck", "wellbeing", "identity"]);
    change("Message language 2", "hy");
    expect(option("Quick reply 2", "Greeting").disabled).toBe(false);
    change("Quick reply 2", "greeting");
    expect(option("Message language 1", "Armenian").disabled).toBe(true);
    expect(option("Message language 2", "English").disabled).toBe(true);
    change("Phrase 1", "Welcome!");
    click("Save draft");
    await screen.findByText("Draft saved.");
    expect(edits[0]).toEqual([
      { language: "en", text: "Welcome!", quickReply: "greeting" },
      { language: "hy", text: "Բարև։", quickReply: "greeting" },
    ]);
    expect(option("Quick reply 2", "Greeting").selected).toBe(true);
    change("Quick reply 2", "");
    expect(option("Message language 1", "Armenian").disabled).toBe(false);
    click("Save draft");
    await screen.findByText("Draft saved.");
    expect(edits[1]).toEqual([
      { language: "en", text: "Welcome!", quickReply: "greeting" }, { language: "hy", text: "Բարև։" },
    ]);
  });

  it.each(["thanks", "unsupported"])("blocks duplicate or unknown quick replies (%s) before saving", async quickReply => {
    const draft = { ...initial.draft, commonPhrases: [
      { language: "en", text: "My pleasure!", quickReply: "thanks" },
      { language: "en", text: "Anytime!", quickReply },
    ] };
    const { fetchMock } = mount(() => json([{ ...initial, draft }]));
    await screen.findByDisplayValue("Help desk");
    click("Common phrases");
    change("Phrase 2", "You're welcome!");
    click("Save draft");
    expect((await screen.findByRole("alert")).textContent).toContain("only once per language");
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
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

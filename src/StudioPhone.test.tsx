// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import StudioPhone from "./StudioPhone";
import type { AppSettings } from "./types";
import { AsrRelayNote, EarlyModelNote, QuickReplyNote, StudioPhoneCheck } from "./StudioPhoneCheck";
import { newAgentDraft, type QuickReply, type StudioAgent, type StudioLanguage } from "./agentStudioApi";
import { readSpeechTiming, type ChatOptions, type ChatReply } from "./studioChatApi";
import { phoneText } from "./studioPhoneMessages";
import type { EarlyModelTiming, PhoneCall, PhoneEvent } from "./studioPhoneApi";
import * as speechCheck from "./studioSpeechCheck";
import * as phoneReplay from "./studioPhoneReplay";
import * as microphone from "./studioMicrophone";
import * as asr from "./studioAsr";

const ui = vi.hoisted(() => ({ locale: "en" as StudioLanguage }));
vi.mock("./i18n", () => ({ useI18n: () => ({ locale: ui.locale }) }));

const settings = {
  baseUrl: "https://studio.invalid", companyId: "1", userId: 8, userRole: "Admin",
  accessToken: "test-only", apiToken: "",
};
const agent: StudioAgent = {
  id: "test-agent", companyId: 7, archived: false, revision: 3, createdAt: "", updatedAt: "",
  draft: { ...newAgentDraft("en"), name: "Test desk", supportedLanguages: ["en", "hy", "ru"] },
};
const options: ChatOptions = {
  agentRevision: 3, workflowRevision: 2, workflowValid: true, llmReady: true, external: true, model: "Model",
  reason: null, provider: "provider", voiceReady: true,
};
const gemini: ChatOptions = { ...options, provider: "openrouter", model: "google/gemini-3.5-flash-lite",
  consentRoute: "openrouter/google/gemini-3.5-flash-lite", voiceEngine: "pocket" };
const greeting: ChatReply = {
  sessionId: "s1", turn: 0, language: "en", status: "waiting", intent: "start", messages: ["Choose a time"],
  steps: [{ nodeId: "ask", label: "Time", kind: "collect_data", port: null }],
  variables: {}, actions: [], source: "local", elapsedMs: 25, llmMs: 0, inputTokens: null, outputTokens: null, costUsd: null,
};
const ring: PhoneCall = {
  sessionId: "s1", sequence: 0, direction: "inbound", state: "ringing", reason: null,
  remainingMs: 30000, ringMs: 0, talkMs: 0, turns: 0, reply: null,
};
const answered: PhoneCall = { ...ring, sequence: 1, state: "connected", ringMs: 2500, reply: greeting };
const ok = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
const spokenCall = (result: PhoneCall, metadata: string) => {
  const line = new TextEncoder().encode(JSON.stringify(result) + "\n" + metadata + "\n");
  const pcm = new Uint8Array(new Int16Array(960).fill(2048).buffer);
  const body = new Uint8Array(line.length + pcm.length);
  body.set(line);
  body.set(pcm, line.length);
  return new Response(body, { headers: { "Content-Type": "application/vnd.satisfai.phone-pcm" } });
};
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const click = (name: string) => fireEvent.click(button(name));
const appear = (name: string) => screen.findByRole("button", { name }, { timeout: 8000 });

type Request = { url: string; signal: AbortSignal; data?: Record<string, unknown> };
function mount(event: (input: PhoneEvent & { sequence: number }) => Response | Promise<Response>, opts = options,
  initial = ring, speech?: () => Response, session: AppSettings = settings, server?: () => Response | Promise<Response>,
  currentAgent = agent) {
  const calls: Request[] = [];
  const onUnauthorized = vi.fn();
  const onDirtyChange = vi.fn();
  vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    const data = init.body && JSON.parse(String(init.body));
    calls.push({ url: path, signal: init.signal!, data });
    if (path.endsWith("/chat")) return ok(opts);
    if (path.endsWith("/listen")) return ok({ticket: "test-only"});
    if (path.endsWith("/phone/server-check") && server) return server();
    if (path.endsWith("/phone/start")) return ok(initial);
    if (path.endsWith("/phone/event")) return event(data);
    if (path.endsWith("/speak") && speech) return speech();
    if (path.endsWith("/close") || path.endsWith("/speak")) return new Response(null, { status: 204 });
    throw new Error("Unexpected route");
  }));
  const view = (a: StudioAgent) => <StrictMode><StudioPhone settings={session} agent={a}
    onExit={vi.fn()} onUnauthorized={onUnauthorized} onDirtyChange={onDirtyChange} /></StrictMode>;
  const rendered = render(view(currentAgent));
  return {
    calls, onDirtyChange, onUnauthorized, switchAgent: () => rendered.rerender(view({ ...agent, id: "another" })),
    unmount: rendered.unmount, events: () => calls.filter(c => c.url.endsWith("/event")).map(c => c.data),
  };
}

async function connect() {
  fireEvent.click(await appear("Simulate call"));
  const answer = await appear("Answer");
  // Let React finish mounting the voice controls before feeding the first frame.
  await act(async () => { fireEvent.click(answer); });
  await appear("Transfer to operator");
}

async function enableConversation(voice: boolean) {
  fireEvent.change(await screen.findByLabelText("Mode"), { target: { value: "conversation" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "Use language model" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /I agree to send test messages/ }));
  if (voice) fireEvent.click(screen.getByRole("checkbox", { name: /Enable voice/ }));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  ui.locale = "en";
});

describe("Studio phone simulator", () => {
  const relay = {
    contextMs: 160, upstreamReadyMs: 380, packets: 18, audioMs: 1040, maxPacketMs: 80,
    partialsBeforeStop: 1, partialsAfterStop: 2, firstPartialAudioMs: 640,
    firstPartialFromStopMs: -95, stopToFinalMs: 210, finalToDoneMs: 7,
  };

  it.each([
    ["en", "Model lookahead", "First partial relative to stop", "ASR sent no partial transcripts", "ms"],
    ["ru", "Правый контекст модели", "Первый текст относительно остановки", "ASR не прислал промежуточный текст", "мс"],
    ["hy", "Մոդելի աջ համատեքստը", "Առաջին տեքստը կանգի պահի համեմատ", "ASR-ը նախնական տեքստ չի ուղարկել", "մվ"],
  ] as const)("shows late, missing and unavailable ASR measurements in %s", (locale, context, first, none, unit) => {
    ui.locale = locale;
    const { container, rerender } = render(<AsrRelayNote />);
    expect(container.textContent).toBe("");
    rerender(<AsrRelayNote relay={{ ...relay, contextMs: 0, partialsBeforeStop: 0,
      firstPartialAudioMs: null, firstPartialFromStopMs: 40 }} />);
    expect(container.textContent).toContain(context + " 0 " + unit);
    expect(container.textContent).toContain(first + " +40 " + unit);
    expect(container.textContent).not.toContain(none);
    expect(container.textContent).not.toMatch(/null|undefined/);
    rerender(<AsrRelayNote relay={{ ...relay, contextMs: null, partialsBeforeStop: 0,
      partialsAfterStop: 0, firstPartialAudioMs: null, firstPartialFromStopMs: null }} />);
    expect(container.textContent).toContain(none);
    expect(container.textContent).not.toContain(context);
    expect(container.textContent).not.toContain(first);
  });

  it.each([
    ["en", "Last partial before stop", "Audio position reported by ASR", "ms"],
    ["ru", "Последний текст перед остановкой", "Позиция аудио по данным ASR", "мс"],
    ["hy", "Վերջին նախնական տեքստը մինչև կանգը", "Ձայնի դիրքն ըստ ASR-ի", "մվ"],
  ] as const)("shows only reported pre-stop timing in %s", (locale, last, offset, unit) => {
    ui.locale = locale;
    const { container, rerender } = render(<AsrRelayNote relay={relay} />);
    expect(container.textContent).not.toContain(last);
    const sample = {...relay, partialsBeforeStop: 2, lastBeforeStopFromStopMs: -23, lastBeforeStopAudioMs: 910};
    rerender(<AsrRelayNote relay={sample} />);
    expect(container.textContent).toContain(last + " -23 " + unit + " · " + offset + " 910 " + unit);
    rerender(<AsrRelayNote relay={{...sample, lastBeforeStopFromStopMs: 0, lastBeforeStopAudioMs: null}} />);
    expect(container.textContent).toContain(last + " 0 " + unit);
    expect(container.textContent).not.toContain(offset);
  });

  const early = () => screen.queryByRole("checkbox", { name: /Allow the model to start/ }) as HTMLInputElement | null;

  it.each([
    ["en", "Local quick reply · Sound check"],
    ["ru", "Локальный быстрый ответ · Проверка связи"],
    ["hy", "Տեղային արագ պատասխան · Կապի ստուգում"],
  ] as const)("localizes only recognized quick reply kinds in %s", (locale, expected) => {
    ui.locale = locale;
    const { container, rerender } = render(<QuickReplyNote kind="soundCheck" />);
    expect(container.textContent).toBe(expected);
    rerender(<QuickReplyNote kind={"unrecognized" as QuickReply} />);
    expect(container.textContent).toBe("");
  });

  it("clears a local quick reply from live metrics on a model turn", async () => {
    mount(({ kind, sequence }) => kind === "answer" ? ok(answered)
      : ok({ ...answered, sequence: sequence + 1, turns: sequence, quickReply: "greeting",
        reply: { ...greeting, turn: sequence, source: sequence === 1 ? "local" : "llm", messages: ["Reply " + sequence] } }), gemini);
    await enableConversation(false);
    await connect();
    for (const turn of [1, 2]) {
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "Test " + turn } });
      click("Send");
      await screen.findByText("Reply " + turn);
      expect(!!screen.queryByText("Local quick reply · Greeting")).toBe(turn === 1);
    }
  });

  it("checks fixed phrases by ID only, numbers each run and leaves normal calls unchanged", async () => {
    const listenId = "af2d5acf-54bc-4409-b258-e758cd11d57e";
    const mic = vi.spyOn(microphone, "openVoiceMic");
    vi.spyOn(speechCheck, "samplesOf").mockResolvedValue(new Float32Array(320));
    vi.spyOn(phoneReplay, "replayPhoneSpeech").mockImplementation(async (_samples, _api, _opening, _signal, prepare) => {
      const endpoint = performance.now();
      prepare?.(listenId)?.();
      return { text: "Local final", speechEnd: endpoint - 480, endpoint, fallback: false, segmentMs: 460, draftMs: 140 };
    });
    let audio = 0;
    let run = 0;
    const { calls, events } = mount(({ kind }) => kind === "answer" ? ok(answered)
      : ok({ ...answered, sequence: 2, turns: 1, serverFinal: true, quickReply: ++run === 1 ? "greeting" : "soundCheck",
        reply: { ...greeting, turn: 1, messages: ["Test reply"] } }), gemini, ring, () => {
      if (++audio % 2) return new Response(new Uint8Array(256), { headers: { "Content-Type": "audio/wav" } });
      return new Response(new Int16Array(960).fill(2000), { headers: {
        "Content-Type": "application/octet-stream", "X-Studio-Speech": audio === 2 ? "prepared" : "live",
      } });
    });
    fireEvent.change(await screen.findByLabelText("Call language"), { target: { value: "hy" } });
    await enableConversation(true);
    fireEvent.click(early()!);
    const phrase = screen.getByLabelText("Test phrase") as HTMLSelectElement;
    expect(phrase.value).toBe("");
    expect(Array.from(phrase.options, o => o.text)).toEqual([
      "Agent greeting", "Բարև ձեզ։", "Ինձ լսո՞ւմ եք։", "Նոթբուքս շատ է տաքանում։",
    ]);
    const starts = () => calls.filter(c => c.url.endsWith("/phone/start"));
    for (const [n, quickProbe, label, source] of [
      [1, "greeting", "Greeting", /prepared audio/], [2, "soundCheck", "Sound check", /live synthesis/],
    ] as const) {
      fireEvent.change(phrase, { target: { value: quickProbe } });
      expect(screen.queryByText(/Check #/)).toBeNull();
      click("Check without microphone");
      expect(phrase.disabled).toBe(true);
      const result = within(await screen.findByRole("region", { name: "Speech end to first audio received" }));
      expect(screen.getByText("Check #" + n)).toBeTruthy();
      expect(result.getByText(/Last speech segment 460 ms.*\+140 ms/)).toBeTruthy();
      expect(result.queryByText(/API to ASR ready/)).toBeNull();
      expect(result.getByText(/recognized words differ/)).toBeTruthy();
      expect(calls.filter(c => c.url.endsWith("/listen"))).toHaveLength(n);
      expect(screen.getByText("Speech recognition and quick reply audio verified")).toBeTruthy();
      expect(result.getByText("Local quick reply · " + label)).toBeTruthy();
      expect(result.getByText(/final transcript directly/)).toBeTruthy();
      expect(result.getByText(/LLM —/)).toBeTruthy();
      expect(result.getByText(source)).toBeTruthy();
      expect(starts().at(-1)?.data).toMatchObject({ quickProbe, language: "hy", earlyModel: true });
      expect(events().at(-1)).toEqual({ sessionId: "s1", sequence: 1, kind: "speech", streamSpeech: true, listenId });
    }
    expect(mic).not.toHaveBeenCalled();
    click("Simulate call");
    await appear("Answer");
    expect(starts().at(-1)?.data).not.toHaveProperty("quickProbe");
  });

  it("offers only the localized device probe in a voice workflow and leaves model consent off", async () => {
    const listenId = "af2d5acf-54bc-4409-b258-e758cd11d57e";
    const mic = vi.spyOn(microphone, "openVoiceMic");
    vi.spyOn(speechCheck, "samplesOf").mockResolvedValue(new Float32Array(320));
    vi.spyOn(phoneReplay, "replayPhoneSpeech").mockImplementation(async (_samples, _api, _opening, _signal, prepare) => {
      const endpoint = performance.now();
      prepare?.(listenId)?.();
      return { text: "Նոթբուքս շատ է տաքանում։", speechEnd: endpoint - 420, endpoint, fallback: false,
        segmentMs: 490, draftMs: undefined };
    });
    const { calls, events } = mount(({ kind }) => kind === "answer" ? ok(answered)
      : spokenCall({ ...answered, sequence: 2, turns: 1, serverFinal: true,
        reply: { ...greeting, turn: 1, language: "hy", messages: ["Պատասխան"] } }, "prepared;voiced=0;parts=1;hits=1"),
      gemini, ring, () => new Response(new Uint8Array(256), { headers: { "Content-Type": "audio/wav" } }));
    const language = await screen.findByLabelText("Call language");
    for (const [code, phrase] of [["en", "My laptop is overheating."], ["ru", "Ноутбук сильно нагревается."],
      ["hy", "Նոթբուքս շատ է տաքանում։"]] as const) {
      fireEvent.change(language, { target: { value: code } });
      expect(screen.queryByRole("button", { name: "Check without microphone" })).toBeNull();
      fireEvent.click(screen.getByRole("checkbox", { name: /Enable voice/ }));
      expect(early()).toBeNull();
      const choices = screen.getByLabelText("Test phrase") as HTMLSelectElement;
      expect(Array.from(choices.options, option => option.text)).toEqual([phrase]);
    }
    expect(calls.every(c => c.url.endsWith("/chat"))).toBe(true);
    click("Check without microphone");
    await screen.findByText("Speech recognition and workflow reply audio verified");
    expect(screen.getByText(/final transcript directly/)).toBeTruthy();
    // The mode picker lists Workflow + LLM even when this probe uses the workflow alone.
    expect(screen.queryAllByText(/LLM/).filter(node => node.tagName !== "OPTION")).toHaveLength(0);
    expect(events()).toHaveLength(2);
    expect(calls.filter(c => c.url.endsWith("/speak"))).toHaveLength(1);
    const start = calls.find(c => c.url.endsWith("/phone/start"))?.data;
    expect(start).toEqual({ mode: "workflow", direction: "inbound", language: "hy", agentRevision: 3,
      workflowRevision: 2, quickProbe: "deviceIssue", voiceConsent: true });
    expect(events()[1]).toEqual({ sessionId: "s1", sequence: 1, kind: "speech", streamSpeech: true, preSpeak: true, listenId });
    expect(mic).not.toHaveBeenCalled();
  });

  const chooseHybrid = async () => fireEvent.change(await screen.findByLabelText("Mode"), { target: { value: "hybrid" } });
  const prepareWorkflow = () => screen.queryByRole("checkbox", { name: /Prepare fixed workflow/ }) as HTMLInputElement | null;
  const externalConsent = () => fireEvent.click(screen.getByRole("checkbox", { name: /I agree to send test messages/ }));
  const toggleVoice = () => fireEvent.click(screen.getByRole("checkbox", { name: /Enable voice/ }));

  const serverResult = {
    totalMs: 873, pauseMs: 315, asrMs: 163, replyMs: 335, audioMs: 60, fullMs: 1050,
    modelMs: 547, cacheHits: 2, contextMs: 320, stopToFinalMs: 161, source: "live",
    transcript: "Ноутбук сильно нагревается.", reply: "Всё верно?", reused: true, early: "reused:endpoint",
  };
  const serverButton = "Check on server";
  const readyForServer = async () => {
    await chooseHybrid();
    fireEvent.change(screen.getByLabelText("Call language"), { target: { value: "ru" } });
    externalConsent();
    toggleVoice();
    fireEvent.click(prepareWorkflow()!);
    expect(screen.queryByText(serverButton)).toBeNull();
    fireEvent.click(early()!);
  };

  it("sends only the selected synthetic server probe once with consent, and keeps local results separate", async () => {
    const mic = vi.spyOn(microphone, "openVoiceMic");
    const { calls } = mount(() => ok(answered), { ...gemini, serverCheck: true }, ring, undefined, settings, () => ok(serverResult));
    await readyForServer();
    fireEvent.change(screen.getByLabelText("Test phrase"), { target: { value: "detailedIssue" } });
    expect(calls.every(c => !c.data)).toBe(true);
    click(serverButton);
    const report = await screen.findByRole("region", { name: "Server check" });
    expect(report.textContent).toContain("873 ms");
    expect(report.textContent).toContain("Model lookahead 320 ms");
    expect(report.textContent).toContain("LLM 547 ms");
    expect(report.textContent).toContain("Reused test audio");
    expect(screen.getByText("Всё верно?")).toBeTruthy();
    expect(screen.queryByText(/Under 1 s in recent checks/)).toBeNull();
    expect(calls.filter(c => c.data).map(c => [c.url, c.data])).toEqual([
      ["/api/companies/7/agent-studio/agents/test-agent/chat/phone/server-check", {
        mode: "hybrid", workflowRevision: 2, agentRevision: 3, direction: "inbound", language: "ru",
        voiceConsent: true, useLlm: true, externalConsent: true, consentRoute: gemini.consentRoute,
        earlyModel: true, prepareWorkflow: true, quickProbe: "detailedIssue",
      }],
    ]);
    expect(mic).not.toHaveBeenCalled();
    fireEvent.click(early()!);
    expect(screen.queryByText("Всё верно?")).toBeNull();
    expect(screen.queryByText(serverButton)).toBeNull();
  });

  it("does not offer the server test without explicit server support", async () => {
    mount(() => ok(answered), gemini);
    await readyForServer();
    expect(button("Check without microphone").disabled).toBe(false);
    expect(screen.queryByText(serverButton)).toBeNull();
  });

  it("aborts the server check without retrying or rendering late results", async () => {
    let finish!: (r: Response) => void;
    const { calls } = mount(() => ok(answered), { ...gemini, serverCheck: true }, ring, undefined, settings,
      () => new Promise(resolve => { finish = resolve; }));
    await readyForServer();
    click(serverButton);
    expect(button("Simulate call").disabled).toBe(true);
    expect(screen.queryByText("Check without microphone")).toBeNull();
    expect(screen.queryByText(serverButton)).toBeNull();
    click("Stop check");
    expect(calls.at(-1)?.signal.aborted).toBe(true);
    await act(async () => finish(ok(serverResult)));
    expect(button(serverButton).disabled).toBe(false);
    expect(screen.queryByText("Всё верно?")).toBeNull();
    expect(calls.filter(c => c.data)).toHaveLength(1);
  });

  it.each([["ru", "Проверить на сервере", "Серверная проверка"], ["hy", "Ստուգել սերվերում", "Ստուգում սերվերում"]] as const)(
    "localizes server measurements in %s", async (locale, label, heading) => {
      ui.locale = locale;
      vi.stubGlobal("fetch", vi.fn(() => ok(serverResult)));
      render(<StudioPhoneCheck settings={settings} agent={agent} language={locale} enabled externalConsent
        consentRoute={gemini.consentRoute!} streamSpeech earlyModel workflowRevision={2} hybrid prepareWorkflow serverCheck
        onBusy={vi.fn()} onUnauthorized={vi.fn()} />);
      click(label);
      const report = await screen.findByRole("region", { name: heading });
      expect(report.textContent).toContain(phoneText(locale)("hits"));
      expect(report.textContent).not.toContain("Reply preparation");
    });

  it.each([{ workflowValid: false }, { workflowRevision: 0 }, { llmReady: false }, { external: false },
    { provider: "other" }, { model: "other" }, { consentRoute: null }, { consentRoute: "different" }])(
    "disables the hybrid route on incompatible setup %o", async override => {
      mount(() => ok(answered), { ...gemini, ...override });
      expect((await screen.findByRole("option", { name: "Workflow + LLM" }) as HTMLOptionElement).disabled).toBe(true);
    });

  it.each(["studioChat", "studioPhone"])("requires write permission for %s in hybrid mode", async missing => {
    mount(() => ok(answered), gemini, ring, undefined, { ...settings, userRole: "User",
      permissions: { agentStudio: "read", studioChat: "write", studioPhone: "write", [missing]: "read" } });
    expect((await screen.findByRole("option", { name: "Workflow + LLM" }) as HTMLOptionElement).disabled).toBe(true);
  });

  it.each(["qwen/qwen3-30b-a3b-instruct-2507", "openai/gpt-5.4-mini", "google/gemini-3.5-flash"])(
    "binds the selected hybrid route %s to its consent", async model => {
      const route = "openrouter/" + model;
      const { calls } = mount(() => ok(answered), { ...gemini, model, consentRoute: route });
      await chooseHybrid();
      expect((screen.getByRole("option", { name: "Workflow + LLM" }) as HTMLOptionElement).disabled).toBe(false);
      expect(screen.getByText(new RegExp(model))).toBeTruthy();
      expect(button("Simulate call").disabled).toBe(true);
      externalConsent();
      await connect();
      await waitFor(() => expect(calls.some(c => c.data?.consentRoute === route)).toBe(true));
    });

  it("allows a hybrid text call with consent only, including keypad and mock actions", async () => {
    const { calls, events } = mount(({ kind, sequence }) => kind === "answer" ? ok(answered) :
      ok({ ...answered, sequence: sequence + 1, turns: sequence, reply: { ...greeting, turn: sequence,
        actions: kind === "dtmf" ? ["success"] : [], messages: ["Response " + sequence] } }),
      { ...gemini, voiceEngine: "higgs" });
    await chooseHybrid();
    expect(screen.getByText(/Only simulated API actions/)).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: /Enable voice/ })).toBeNull();
    expect(button("Simulate call").disabled).toBe(true);
    expect(early()).toBeNull();
    expect(prepareWorkflow()).toBeNull();
    externalConsent();
    expect(calls.every(c => c.url.endsWith("/chat"))).toBe(true);
    await connect();
    expect(calls.find(c => c.url.endsWith("/phone/start"))?.data).toEqual({
      mode: "hybrid", workflowRevision: 2, agentRevision: 3, direction: "inbound", language: "en",
      voiceConsent: false, useLlm: true, externalConsent: true, consentRoute: gemini.consentRoute,
    });
    click("2");
    click("# · Send digits");
    fireEvent.click(await appear("API success"));
    await screen.findByText("Response 2");
    expect(events().map(e => e?.kind)).toEqual(["answer", "dtmf", "action"]);
    expect(events().every(e => !e?.preSpeak && !e?.streamSpeech)).toBe(true);
  });

  it("keeps warming opt-in for plain workflows and resets it on changes to voice and mode", async () => {
    const { calls } = mount(() => ok(answered), gemini);
    await appear("Simulate call");
    expect(prepareWorkflow()).toBeNull();
    toggleVoice();
    expect(prepareWorkflow()?.checked).toBe(false);
    expect(screen.getByText(/TTS Engine may charge.*never played/)).toBeTruthy();
    fireEvent.click(prepareWorkflow()!);
    toggleVoice();
    toggleVoice();
    expect(prepareWorkflow()?.checked).toBe(false);
    fireEvent.click(prepareWorkflow()!);
    await chooseHybrid();
    expect(prepareWorkflow()).toBeNull();
    toggleVoice();
    externalConsent();
    expect(prepareWorkflow()?.checked).toBe(false);
    fireEvent.click(prepareWorkflow()!);
    fireEvent.click(early()!);
    externalConsent();
    externalConsent();
    expect(prepareWorkflow()?.checked).toBe(false);
    expect(early()?.checked).toBe(false);
    fireEvent.change(screen.getByLabelText("Mode"), { target: { value: "workflow" } });
    toggleVoice();
    fireEvent.click(prepareWorkflow()!);
    expect(calls.every(c => c.url.endsWith("/chat"))).toBe(true);
    await connect();
    expect(calls.find(c => c.url.endsWith("/phone/start"))?.data).toEqual({
      workflowRevision: 2, agentRevision: 3, direction: "inbound", language: "en", voiceConsent: true, prepareWorkflow: true,
    });
  });

  it.each([["hy", "Նոթբուքս շատ է տաքանում։", true], ["ru", "Ноутбук сильно нагревается.", false]] as const)(
    "checks hybrid %s over direct ASR and reports actual Gemini use with Pocket timings", async (language, phrase, used) => {
      const listenId = "af2d5acf-54bc-4409-b258-e758cd11d57e";
      const mic = vi.spyOn(microphone, "openVoiceMic");
      vi.spyOn(speechCheck, "samplesOf").mockResolvedValue(new Float32Array(320));
      vi.spyOn(phoneReplay, "replayPhoneSpeech").mockImplementation(async (_samples, _api, _opening, _signal, prepare) => {
        const endpoint = performance.now();
        prepare?.(listenId)?.();
        return { text: phrase, speechEnd: endpoint - 300, endpoint, fallback: false, segmentMs: 490, draftMs: -30 };
      });
      const { calls, events } = mount(({ kind }) => kind === "answer" ? ok(answered)
        : spokenCall({ ...answered, sequence: 2, turns: 1, serverFinal: true,
          earlyModelStatus: "reused", earlyModelReason: "exact", earlyModelTrigger: "pause", earlyModelPauseMs: 80,
          reply: { ...greeting, turn: 1, language, source: used ? "llm" : "local", llmMs: used ? 284 : 0,
            messages: [used ? "Պատասխան" : "Ответ"] } }, "prepared;voiced=12;parts=2;hits=1"),
        gemini, ring, () => new Response(new Uint8Array(256), { headers: { "Content-Type": "audio/wav" } }));
      fireEvent.change(await screen.findByLabelText("Call language"), { target: { value: language } });
      await chooseHybrid();
      externalConsent();
      toggleVoice();
      expect(early()?.checked).toBe(false);
      expect(prepareWorkflow()?.checked).toBe(false);
      if (used) { fireEvent.click(early()!); fireEvent.click(prepareWorkflow()!); }
      const choices = screen.getByLabelText("Test phrase") as HTMLSelectElement;
      expect(choices.disabled).toBe(false);
      expect(choices.value).toBe("deviceIssue");
      expect(choices.selectedOptions[0].text).toBe(phrase);
      expect(screen.getByText(/saved workflow with the selected model/)).toBeTruthy();
      click("Check without microphone");
      await screen.findByText(used ? "Speech, language model and reply audio verified" : "Audio verified. The model did not supply this reply.");
      const result = within(screen.getByRole("region", { name: "Speech end to first audio received" }));
      expect(result.getByText(/final transcript directly/)).toBeTruthy();
      expect(result.getByText(/Last speech segment 490 ms.*-30 ms/)).toBeTruthy();
      expect(!!result.queryByText(/matched exactly.*80 ms/)).toBe(used);
      expect(result.getByText(used ? /LLM 284 ms/ : /LLM —/)).toBeTruthy();
      expect(result.getByText(/Reply and audio in one request.*prepared audio/)).toBeTruthy();
      expect(result.getByText("Cache hits")).toBeTruthy();
      expect(calls.filter(c => c.url.endsWith("/speak"))).toHaveLength(1);
      const settings = { mode: "hybrid", direction: "inbound", language, agentRevision: 3, workflowRevision: 2,
        voiceConsent: true, useLlm: true, externalConsent: true, consentRoute: gemini.consentRoute,
        ...(used ? { prepareWorkflow: true, earlyModel: true } : {}) };
      const starts = () => calls.filter(c => c.url.endsWith("/phone/start")).map(c => c.data);
      expect(starts()).toEqual([{ ...settings, quickProbe: "deviceIssue" }]);
      expect(events()[1]).toEqual({ sessionId: "s1", sequence: 1, kind: "speech", streamSpeech: true, preSpeak: true, listenId });
      expect(mic).not.toHaveBeenCalled();
      click("Simulate call");
      await appear("Answer");
      expect(starts()[1]).toEqual(settings);
    });

  it.each([
    ["ru", "Ноутбук сильно нагревается.", "У меня ноутбук, при открытии браузера экран мигает."],
    ["hy", "Նոթբուքս շատ է տաքանում։", "Նոթբուքս օգտագործելիս էկրանը երբեմն թարթում է։"],
  ] as const)("distinguishes a local workflow parse from a detailed Gemini reply in %s", async (language, simple, detailed) => {
    const listenId = "af2d5acf-54bc-4409-b258-e758cd11d57e";
    const decode = vi.spyOn(speechCheck, "samplesOf").mockResolvedValue(new Float32Array(320));
    let text = simple as string;
    vi.spyOn(phoneReplay, "replayPhoneSpeech").mockImplementation(async (_samples, _api, _opening, _signal, prepare) => {
      const endpoint = performance.now();
      prepare?.(listenId)?.();
      return { text, speechEnd: endpoint - 300, endpoint, fallback: false, segmentMs: 490, draftMs: -30 };
    });
    const { calls } = mount(({ kind }) => kind === "answer" ? ok(answered) :
      spokenCall({ ...answered, sequence: 2, turns: 1, serverFinal: true,
        earlyModelStatus: text === simple ? (language === "ru" ? "skipped" : "discarded") : "reused",
        earlyModelReason: text === simple ? "contextChanged" : "exact",
        reply: { ...greeting, turn: 1, language, source: text === simple ? "local" : "llm", intent: "inform",
          variables: { device_name: "laptop", issue: "test" }, llmMs: text === simple ? 0 : 352,
          messages: ["Test reply"] } }, "live;voiced=13"),
      gemini, ring, () => new Response(new Uint8Array(256), { headers: { "Content-Type": "audio/wav" } }));
    fireEvent.change(await screen.findByLabelText("Call language"), { target: { value: language } });
    await chooseHybrid();
    externalConsent();
    toggleVoice();
    fireEvent.click(early()!);
    const phrases = screen.getByLabelText("Test phrase") as HTMLSelectElement;
    expect(Array.from(phrases.options, option => option.text)).toEqual([simple, detailed]);
    click("Check without microphone");
    const local = "The workflow identified the device and issue locally. Reply audio verified.";
    await screen.findByText(local);
    expect(screen.getByText(/LLM —/)).toBeTruthy();
    expect(screen.getByText(/final transcript directly/)).toBeTruthy();
    expect(!!screen.queryByText(/conversation context changed/)).toBe(language === "hy");
    expect(!!screen.queryByText(/discarded the early reply/)).toBe(language === "hy");
    expect(screen.queryByText(/model did not start early/)).toBeNull();
    text = detailed;
    fireEvent.change(phrases, { target: { value: "detailedIssue" } });
    expect(screen.queryByText(local)).toBeNull();
    click("Check without microphone");
    await screen.findByText("Speech, language model and reply audio verified");
    expect(screen.getByText(/LLM 352 ms/)).toBeTruthy();
    expect(screen.getByText(/matched exactly.*final transcript directly/)).toBeTruthy();
    expect(screen.queryByText(/recognized words differ/)).toBeNull();
    expect(decode).toHaveBeenCalledTimes(2);
    expect(calls.filter(c => c.url.endsWith("/phone/start")).map(c => c.data?.quickProbe)).toEqual(["deviceIssue", "detailedIssue"]);
    fireEvent.change(screen.getByLabelText("Mode"), { target: { value: "workflow" } });
    toggleVoice();
    expect((screen.getByLabelText("Test phrase") as HTMLSelectElement).value).toBe("deviceIssue");
    expect(screen.queryByText(detailed)).toBeNull();
    await enableConversation(true);
    expect((screen.getByLabelText("Test phrase") as HTMLSelectElement).value).toBe("");
    expect(screen.queryByText(detailed)).toBeNull();
  });

  it("reuses the fixed clip only until consent changes and opens a new listening session on each run", async () => {
    const decode = vi.spyOn(speechCheck, "samplesOf").mockResolvedValue(new Float32Array(320));
    vi.spyOn(phoneReplay, "replayPhoneSpeech").mockImplementation(async () => {
      const endpoint = performance.now();
      return { text: "Hello!", speechEnd: endpoint - 320, endpoint, fallback: false, segmentMs: 440, draftMs: 100 };
    });
    let request = 0;
    const { calls } = mount(({ kind }) => kind === "answer" ? ok(answered)
      : ok({ ...answered, sequence: 2, turns: 1, quickReply: "greeting",
        reply: { ...greeting, turn: 1, messages: ["Hello!"] } }), gemini, ring, () => {
      if ([1, 4].includes(++request))
        return new Response(new Uint8Array(256), { headers: {"Content-Type":"audio/wav"} });
      return new Response(new Int16Array(960).fill(2000), { headers: {"Content-Type":"application/octet-stream"} });
    });
    await enableConversation(true);
    fireEvent.change(screen.getByLabelText("Test phrase"), {target:{value:"greeting"}});
    for (const step of [1, 2, 3]) {
      if (step === 3) fireEvent.click(early()!);
      click("Check without microphone");
      await screen.findByText("Check #" + step);
      const result = within(await screen.findByRole("region", {name: "Speech end to first audio received"}));
      expect(!!result.queryByText(/Same synthesized input/)).toBe(step === 2);
      expect(decode).toHaveBeenCalledTimes(step === 3 ? 2 : 1);
      expect(calls.filter(c => c.url.endsWith("/listen"))).toHaveLength(step);
    }
  });

  it.each([["adaptive", 10], ["standard", 30]] as const)(
    "uses the saved %s pause in hands-free calls and waits for a final before submission", async (mode, frames) => {
      vi.stubGlobal("AudioContext", class extends EventTarget {
        state = "running";
        close = vi.fn().mockResolvedValue(undefined);
      });
      let partial!: (text: string, endMs?: number) => void;
      let feed!: (frame: Float32Array) => void;
      const finish = vi.fn(() => new Promise<string>(() => {}));
      vi.spyOn(asr, "openAsr").mockImplementation((_api, _reply, _signal, onPartial) => {
        partial = onPartial;
        return { push: vi.fn(), finish };
      });
      vi.spyOn(microphone, "openVoiceMic").mockImplementation(async (_signal, frame, ready) => {
        feed = frame;
        ready();
      });
      const profile = { ...agent, draft: { ...agent.draft, voiceSettings: { ...agent.draft.voiceSettings!, pauseMode: mode } } };
      const { events } = mount(() => ok(answered), gemini, ring, undefined, settings, undefined, profile);
      fireEvent.click(await screen.findByRole("checkbox", { name: /Enable voice/ }));
      await connect();
      click("Hands-free");
      const voice = Float32Array.from({length: 320}, (_, i) => .1 * Math.sin(i * .18));
      const quiet = new Float32Array(320);
      await act(async () => {
        for (let i = 0; i < 50; i++) feed(voice);
        partial("When do you close?", 1000);
        for (let i = 1; i < frames; i++) feed(quiet);
      });
      expect(finish).not.toHaveBeenCalled();
      await act(async () => feed(quiet));
      expect(finish).toHaveBeenCalledTimes(1);
      expect(events()).toHaveLength(1);
      click("Stop");
    });

  it.each(["direct", "stop", "lost final", "muted", "dictate", "no opt-in",
    "workflow", "workflow muted", "workflow no id", "workflow higgs", "hybrid", "hybrid no id"])(
    "submits only the authorized voice turn in %s mode", async mode => {
      const workflow = mode.startsWith("workflow");
      const hybrid = mode.startsWith("hybrid");
      vi.stubGlobal("AudioContext", class extends EventTarget {
        state = "running";
        close = vi.fn().mockResolvedValue(undefined);
      });
      const listenId = "af2d5acf-54bc-4409-b258-e758cd11d57e";
      let finish!: (text: string) => void;
      let fail!: (error: Error) => void;
      const final = new Promise<string>((resolve, reject) => { finish = resolve; fail = reject; });
      vi.spyOn(asr, "openAsr").mockReturnValue({ push: vi.fn(), finish: prepare => {
        if (!mode.endsWith("no id")) prepare?.(listenId)?.();
        return final;
      } });
      vi.spyOn(microphone, "openVoiceMic").mockImplementation(async (_signal, frame, ready) => {
        ready();
        const voiced = Float32Array.from({ length: 320 }, (_, i) => .1 * Math.sin(i * .18));
        for (let i = 0; i < 12; ++i) frame(voiced);
        for (let i = 0; i < 60; ++i) frame(new Float32Array(320));
      });
      const direct = ["direct", "stop", "lost final", "workflow", "hybrid"].includes(mode);
      const { events, calls } = mount(({ kind }) => kind === "answer" ? ok(answered)
        : ok({ ...answered, sequence: 2, turns: 1, serverFinal: direct, earlyModelStatus: "reused",
          reply: { ...greeting, source: workflow ? "local" : "llm", turn: 1, visitorEcho: "Server echo", messages: ["Direct reply"] } }),
        mode === "workflow higgs" ? { ...gemini, voiceEngine: "higgs" } : gemini);
      if (hybrid) {
        await chooseHybrid();
        externalConsent();
        toggleVoice();
        expect(early()?.checked).toBe(false);
      } else if (workflow) {
        fireEvent.click(await screen.findByRole("checkbox", { name: /Enable voice/ }));
        expect(early()).toBeNull();
      } else {
        await enableConversation(true);
        if (mode !== "no opt-in") fireEvent.click(early()!);
      }
      await connect();
      if (workflow) expect(calls.find(c => c.url.endsWith("/phone/start"))?.data).toEqual({
        direction: "inbound", language: "en", agentRevision: 3, voiceConsent: true, workflowRevision: 2,
      });
      if (mode.endsWith("muted")) fireEvent.click(screen.getByRole("checkbox", { name: "Read replies aloud" }));
      click(mode === "dictate" ? "Dictate" : "Hands-free");
      await screen.findByText("Transcribing…");
      expect(events()).toHaveLength(direct ? 2 : 1);
      if (direct) expect(events()[1]).toEqual({ sessionId: "s1", sequence: 1, kind: "speech", streamSpeech: true,
        listenId, ...(workflow || hybrid ? { preSpeak: true } : {}) });
      expect(screen.queryByText("Direct reply")).toBeNull();
      if (mode === "stop") click("Stop");
      await act(async () => { if (mode === "lost final") fail(new Error("Disconnected")); else finish("Local final"); });
      if (mode === "stop" || mode === "lost final") {
        await waitFor(() => expect(calls.some(c => c.url.endsWith("/close"))).toBe(true));
        expect(calls.find(c => c.data?.kind === "speech")?.signal.aborted).toBe(true);
        expect(screen.queryByText("Direct reply")).toBeNull();
      } else if (mode === "dictate") {
        expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("Local final");
      } else {
        await screen.findByText("Direct reply", {}, { timeout: 8000 });
        if (direct) {
          expect(screen.getByText(/final transcript directly/)).toBeTruthy();
          expect(screen.queryByText("Local final")).toBeNull();
          if (workflow) expect(screen.queryByText(/Gemini/)).toBeNull();
        } else {
          expect(events()[1]?.value).toBe("Local final");
          if (hybrid) expect(events()[1]).toMatchObject({ preSpeak: true, streamSpeech: true });
          if (workflow) {
            expect(events()[1]?.preSpeak).toBe(mode === "workflow no id" ? true : undefined);
            expect(screen.queryByText(/final transcript directly/)).toBeNull();
          }
        }
      }
      expect(events()).toHaveLength(mode === "dictate" ? 1 : 2);
    });

  it.each([
    ["en", /final transcript directly/],
    ["ru", /итоговый текст напрямую/],
    ["hy", /վերջնական տեքստը ստացավ անմիջապես/],
  ] as const)("describes direct delivery without a browser lead in %s", (locale, expected) => {
    ui.locale = locale;
    render(<EarlyModelNote timing={{ serverFinal: true, earlyModelStatus: "reused", modelLeadMs: 987 }} />);
    expect(screen.getByText(expected)).toBeTruthy();
    expect(screen.queryByText(/987/)).toBeNull();
  });

  it("requires separate consent for sending drafts and resets it when related choices change", async () => {
    const { calls } = mount(() => ok(answered), gemini);
    await enableConversation(false);
    expect(early()).toBeNull();
    const voice = () => fireEvent.click(screen.getByRole("checkbox", { name: /Enable voice/ }));
    const external = () => fireEvent.click(screen.getByRole("checkbox", { name: /I agree to send test messages/ }));
    const model = () => fireEvent.click(screen.getByRole("checkbox", { name: "Use language model" }));
    voice();
    expect(screen.getByText(/OpenRouter may receive a stable draft.*second request may cost extra/)).toBeTruthy();
    for (const change of [external, voice, model]) {
      expect(early()?.checked).toBe(false);
      fireEvent.click(early()!);
      expect(early()?.checked).toBe(true);
      change();
      expect(early()).toBeNull();
      change();
      if (change === model) external();
    }
    fireEvent.click(early()!);
    fireEvent.change(screen.getByLabelText("Mode"), { target: { value: "workflow" } });
    expect(early()).toBeNull();
    await enableConversation(true);
    expect(early()?.checked).toBe(false);
    await connect();
    expect(calls.find(c => c.url.endsWith("/phone/start"))?.data).not.toHaveProperty("earlyModel");
  });

  it("opts in at call start only and refreshes live model timing on every turn", async () => {
    const { calls, events } = mount(({ kind, sequence }) => kind === "answer" ? ok(answered)
      : ok({ ...answered, sequence: sequence + 1, turns: sequence,
        ...(sequence === 1 ? { earlyModelStatus: "reused", earlyModelReason: "formatting", modelLeadMs: 345,
          earlyModelTrigger: "pause", earlyModelPauseMs: 260 } : { earlyModelStatus: "reused", earlyModelReason: "exact" }),
        reply: { ...greeting, turn: sequence, source: "llm", llmMs: 510, messages: ["Reply " + sequence] } }), gemini);
    await enableConversation(true);
    fireEvent.click(early()!);
    await connect();
    expect(calls.find(c => c.url.endsWith("/phone/start"))?.data).toMatchObject({
      earlyModel: true, voiceConsent: true, useLlm: true, externalConsent: true, consentRoute: gemini.consentRoute,
    });
    for (const turn of [1, 2]) {
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "Test " + turn } });
      click("Send");
      await screen.findByText("Reply " + turn);
      expect(!!screen.queryByText(/used the early reply.*during a pause.*260 ms of silence.*345 ms/)).toBe(turn === 1);
      expect(!!screen.queryByText(/overlap speech recognition/)).toBe(turn === 2);
      expect(!!screen.queryByText(/260 ms of silence|345 ms/)).toBe(turn === 1);
      expect(!!screen.queryByText(/words matched.*spelling or formatting/)).toBe(turn === 1);
    }
    expect(events().every(e => !e?.earlyModel)).toBe(true);
  });

  it.each([
    ["en", "partialChanged", "addedWords", /draft changed during recognition.*Words were added/],
    ["ru", "finalChanged", "differentWords", /Итоговый текст отличался.*Изменились слова/],
    ["hy", "finalChanged", "question", /Վերջնական տեքստը տարբերվում էր.*Հարցական նշանը փոխվեց/],
  ] as const)("localizes the mismatch stage and change type in %s", (locale, earlyModelReason, earlyModelChange, expected) => {
    ui.locale = locale;
    render(<EarlyModelNote timing={{ earlyModelStatus: "discarded", earlyModelReason, earlyModelChange }} />);
    expect(screen.getByText(expected)).toBeTruthy();
  });

  it.each([
    ["en", /after recognition finished.*420 ms of silence.*request reached the server 145 ms/],
    ["ru", /после завершения распознавания.*420 мс тишины.*через 145 мс/],
    ["hy", /խոսքի ճանաչման ավարտից հետո.*420 մվ լռություն.*145 մվ անց/],
  ] as const)("distinguishes an ASR final from a draft in %s", (locale, expected) => {
    ui.locale = locale;
    render(<EarlyModelNote timing={{ earlyModelStatus: "reused", earlyModelReason: "exact",
      earlyModelTrigger: "final", earlyModelPauseMs: 420, modelLeadMs: 145 }} />);
    expect(screen.getByText(expected)).toBeTruthy();
    expect(screen.queryByText(/overlap speech recognition|совпадать с распознаванием|համընկնել խոսքի ճանաչման/)).toBeNull();
  });

  it("hides invalid and skipped launch diagnostics", () => {
    const show = (trigger: unknown, pause: unknown, status = "discarded") =>
      <EarlyModelNote timing={{ earlyModelStatus: status, earlyModelTrigger: trigger,
        earlyModelPauseMs: pause, modelLeadMs: -4 } as EarlyModelTiming} />;
    const { container, rerender } = render(show("constructor", 320));
    expect(container.textContent).toBe("The agent discarded the early reply.");
    rerender(show("raw transcript", 420));
    expect(container.textContent).toBe("The agent discarded the early reply.");
    for (const value of [-1, 1.5, "private", NaN, Infinity]) {
      rerender(show("pause", value));
      expect(container.textContent).toBe("The agent discarded the early reply. The model started during a pause in speech.");
    }
    rerender(show("endpoint", 320, "skipped"));
    expect(container.textContent).toBe("The model did not start early.");
  });

  it("falls back to the status for unknown reasons and suppresses unrelated changes", () => {
    const show = (reason: unknown, change: unknown) =>
      <EarlyModelNote timing={{ earlyModelStatus: "discarded", earlyModelReason: reason, earlyModelChange: change } as EarlyModelTiming} />;
    const { container, rerender } = render(show("raw transcript", "differentWords"));
    expect(container.textContent).toBe("The agent discarded the early reply.");
    rerender(show("eventChanged", "addedWords"));
    expect(container.textContent).toContain("The submitted text differed");
    expect(container.textContent).not.toContain("Words were added");
    rerender(show("finalChanged", "raw transcript"));
    expect(container.textContent).toContain("The final transcript differed");
    expect(container.textContent).not.toContain("raw transcript");
    rerender(show("constructor", "toString"));
    expect(container.textContent).toBe("The agent discarded the early reply.");
    rerender(<EarlyModelNote timing={{ earlyModelReason: "formatting" }} />);
    expect(container.textContent).toBe("");
  });

  it("keeps only bounded numeric speech diagnostics and accepts cached audio without upstream times", () => {
    expect(readSpeechTiming("voiced=0;lead=231; parts=2;hits=2")).toEqual({ voiced: 0, lead: 231, parts: 2, hits: 2 });
    for (const bad of [null, "", "parts=1;hits=2", "parts=0", "lead=-2", "headers=1.5", "pcm=23456789",
      "start=5;start=10", "voiced=300;issue=customer text", "__proto__=2", "a".repeat(257)])
      expect(readSpeechTiming(bad)).toBeUndefined();
    expect((["en", "ru", "hy"] as const).map(locale => phoneText(locale)("speechTiming")))
      .toEqual(["Speech timing", "Время озвучки", "Ձայնարկման ժամանակը"]);
  });

  it.each([true, false])("uses one device and keeps workflow timings accurate (combined %s)", async combined => {
    const opened = vi.fn();
    const played = vi.fn();
    const closed = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("AudioContext", class extends EventTarget {
      constructor(opts: AudioContextOptions) { super(); opened(opts); }
      state = "running";
      currentTime = 0;
      destination = {};
      close = closed;
      createBuffer(_channels: number, samples: number) {
        return { getChannelData: () => new Float32Array(samples) };
      }
      createBufferSource() {
        return {
          onended: null as (() => void) | null,
          connect() {}, disconnect() {}, stop() {},
          start() { played(); queueMicrotask(() => this.onended?.()); },
        };
      }
    });
    let playedTurns = 0;
    const first = "start=0;headers=23;pcm=33;voiced=50;lead=8;parts=2;hits=1";
    const last = "start=16;unknown=customer text";
    const spoken = (result: PhoneCall) => combined ? spokenCall(result, "live;" + (result.turns ? last : first)) : ok(result);
    const { calls, unmount, events } = mount(({ kind }) => kind === "answer" ? spoken(answered)
      : spoken({ ...answered, sequence: 2, state: "ended", reason: "completed", remainingMs: 0, turns: 1,
        reply: { ...greeting, turn: 1, status: "completed", language: "ru", messages: ["Спасибо"] } }),
      gemini, ring, () => new Response(new Int16Array(480).fill(2048), { headers: {
        "Content-Type": "application/octet-stream",
        "X-Studio-Timing": ++playedTurns === 1 ? first : last,
      } }));
    fireEvent.click(await screen.findByRole("checkbox", { name: /Enable voice/ }));
    click("Simulate call");
    await appear("Answer");
    expect(opened).not.toHaveBeenCalled();
    click("Answer");
    expect(opened).toHaveBeenCalledWith({ latencyHint: "interactive" });
    await waitFor(() => expect(played).toHaveBeenCalledOnce());
    expect(events()[0]).toMatchObject({ kind: "answer", preSpeak: true });
    const summary = await screen.findByText("Speech timing");
    expect(summary.textContent?.includes("Text and audio in one response")).toBe(combined);
    const timing = summary.closest("details")!;
    expect(timing.open).toBe(false);
    fireEvent.click(summary);
    const details = within(timing);
    await details.findByText("Request to sound");
    for (const label of ["Send to text", "Request to headers", "Request to first PCM block", "Request to sound"])
      expect(details.getByText(label).nextElementSibling?.textContent).toMatch(/^\d+ ms$/);
    expect(details.getByText("TTS Engine headers").nextElementSibling?.textContent).toBe("23 ms");
    expect(details.getByText("First speech frame").nextElementSibling?.textContent).toBe("50 ms");
    expect(details.getByText("Cache hits").nextElementSibling?.textContent).toBe("1");
    expect(closed).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "noon" } });
    click("Send");
    await waitFor(() => expect(played).toHaveBeenCalledTimes(2));
    expect(events()[1]).toMatchObject({ kind: "speech", preSpeak: true });
    expect(screen.getByText("Send to audio")).toBeTruthy();
    expect(screen.getByText("Спасибо").lang).toBe("ru");
    expect(calls.filter(c => c.url.endsWith("/speak"))).toHaveLength(combined ? 0 : 2);
    if (combined) {
      expect(details.getByText("Request to sound").nextElementSibling?.textContent)
        .toBe(screen.getByText("Send to audio").nextElementSibling?.textContent);
    }
    expect(details.queryByText("Cache hits")).toBeNull();
    expect(timing.textContent).not.toContain("customer text");
    expect(calls.find(c => c.data?.kind === "speech")?.data).not.toHaveProperty("streamSpeech");
    await waitFor(() => expect(closed).toHaveBeenCalledOnce());
    expect(opened).toHaveBeenCalledOnce();
    expect(calls.some(c => /listen|transcribe/.test(c.url))).toBe(false);
    unmount();
    expect(closed).toHaveBeenCalledOnce();
  });

  it.each(["enabled", "muted", "no voice", "hidden", "WAV", "higgs"])(
    "only pre-synthesizes spoken Pocket workflow steps with active playback (%s)", async mode => {
      vi.stubGlobal("AudioContext", mode === "WAV" ? undefined : class extends EventTarget {
        state = "running";
        close = vi.fn().mockResolvedValue(undefined);
      });
      if (mode === "hidden") vi.spyOn(document, "hidden", "get").mockReturnValue(true);
      const { events } = mount(({ kind, sequence }) => kind === "answer" ? ok(answered) :
        kind === "hangup" ? ok({ ...ring, sequence: sequence + 1, state: "ended", reason: "hangup" }) :
        ok({ ...answered, sequence: sequence + 1, turns: sequence, reply: { ...greeting, turn: sequence,
          actions: kind === "dtmf" ? ["success"] : [], messages: ["Response " + sequence] } }),
        mode === "higgs" ? { ...gemini, voiceEngine: "higgs" } : gemini);
      if (mode !== "no voice") fireEvent.click(await screen.findByRole("checkbox", { name: /Enable voice/ }));
      await connect();
      if (mode === "muted") fireEvent.click(screen.getByRole("checkbox", { name: "Read replies aloud" }));
      click("2");
      click("# · Send digits");
      fireEvent.click(await appear("API success"));
      await screen.findByText("Response 2");
      click("Hang up");
      await appear("New call");
      expect(events().map(e => e?.preSpeak)).toEqual([
        mode === "enabled" || mode === "muted" ? true : undefined,
        mode === "enabled" ? true : undefined, mode === "enabled" ? true : undefined, undefined,
      ]);
    });

  it("closes suspended output on a scope change even if resume finishes later", async () => {
    const resume = Promise.withResolvers<void>();
    const closed = vi.fn().mockResolvedValue(undefined);
    const watch = vi.fn();
    vi.stubGlobal("AudioContext", class {
      state = "suspended";
      resume = () => resume.promise;
      close = closed;
      addEventListener = watch;
    });
    const { switchAgent } = mount(() => new Promise<Response>(() => {}));
    fireEvent.click(await screen.findByRole("checkbox", { name: /Enable voice/ }));
    click("Simulate call");
    fireEvent.click(await appear("Answer"));
    switchAgent();
    await appear("Simulate call");
    expect(closed).toHaveBeenCalledOnce();
    resume.resolve();
    await resume.promise;
    expect(watch).not.toHaveBeenCalled();
    expect(closed).toHaveBeenCalledOnce();
  });

  it("releases interrupted output and leaves call controls usable", async () => {
    const closed = vi.fn().mockResolvedValue(undefined);
    let device!: EventTarget & { state: string };
    vi.stubGlobal("AudioContext", class extends EventTarget {
      constructor() { super(); device = this; }
      state = "running";
      close = closed;
    });
    mount(({ kind }) => kind === "answer" ? ok(answered) :
      ok({ ...ring, sequence: 2, state: "ended", reason: "hangup" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: /Enable voice/ }));
    await connect();
    device.state = "suspended";
    device.dispatchEvent(new Event("statechange"));
    expect(closed).toHaveBeenCalledOnce();
    click("Hang up");
    await appear("New call");
    expect(closed).toHaveBeenCalledOnce();
  });

  it("displays the phone route and sends it back only after explicit consent", async () => {
    const consentRoute = "openrouter/google/gemini-3.5-flash-lite";
    const { calls } = mount(() => ok(answered), { ...options, provider: "openrouter",
      model: "google/gemini-3.5-flash-lite", consentRoute });
    await appear("Simulate call");
    expect(vi.mocked(fetch).mock.calls[0][0]).toContain("/chat?phone=true");
    fireEvent.change(screen.getByLabelText("Mode"), { target: { value: "conversation" } });
    expect(screen.getByText(/openrouter · google\/gemini-3.5-flash-lite/)).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Use language model" }));
    expect(button("Simulate call").disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: /I agree to send test messages/ }));
    await connect();
    expect(calls.find(req => req.url.endsWith("/phone/start"))?.data)
      .toMatchObject({ useLlm: true, externalConsent: true, consentRoute });
  });

  it("explains a missing company key without starting a call", async () => {
    const { calls } = mount(() => ok(answered), {
      ...options, llmReady: false, external: false, reason: "openrouter_key_missing", model: null, provider: null
    });
    await appear("Simulate call");
    fireEvent.change(screen.getByLabelText("Mode"), { target: { value: "conversation" } });
    expect(screen.getByText(/OpenRouter API key/)).toBeTruthy();
    expect(button("Simulate call").disabled).toBe(true);
    expect(calls.some(req => req.url.endsWith("/phone/start"))).toBe(false);
  });

  it.each([
    ["approved streaming voice", gemini, true],
    ["muted voice", gemini, false],
    ["text only", gemini, false],
    ["WAV playback", gemini, false],
    ["different speech engine", { ...gemini, voiceEngine: "higgs" }, false],
    ["different provider", { ...gemini, provider: "companyQa" }, false],
    ["different model", { ...gemini, model: "different" }, false],
    ["other route", { ...gemini, consentRoute: "other" }, false]
  ] as const)("gates early synthesis for %s", async (mode, chat, enabled) => {
    vi.stubGlobal("AudioContext", mode === "WAV playback" ? undefined : class extends EventTarget {
      state = "running";
      close = vi.fn().mockResolvedValue(undefined);
    });
    const { calls, events } = mount(({ kind }) => kind === "answer" ? ok(answered)
      : ok({ ...answered, sequence: 2, turns: 1, reply: { ...greeting, turn: 1, messages: ["Test reply"] } }), chat);
    await enableConversation(mode !== "text only");
    if (mode.startsWith("different") || mode === "other route" || mode === "text only") expect(early()).toBeNull();
    await connect();
    if (mode === "muted voice") fireEvent.click(screen.getByRole("checkbox", { name: "Read replies aloud" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "How are you?" } });
    click("Send");
    await screen.findByText("Test reply");
    expect(calls.find(c => c.url.endsWith("/phone/start"))?.data).not.toHaveProperty("streamSpeech");
    expect(events()[0]).not.toHaveProperty("streamSpeech");
    expect(events().every(e => !e?.preSpeak)).toBe(true);
    expect(screen.queryByText("Speech timing")).toBeNull();
    expect(events()[1]).toEqual({ sessionId: "s1", sequence: 1, kind: "speech", value: "How are you?",
      ...(enabled ? { streamSpeech: true } : {}) });
    if (enabled) await waitFor(() => expect(calls.filter(c => c.url.endsWith("/speak") && c.data?.turn === 1)).toHaveLength(1));
  });

  it.each([
    ["overlap", 35, "Speech synthesis started 35 ms before the model finished."],
    ["overlap", 0, "The server started speech synthesis before the browser requested audio."],
    ["live", 35, null]
  ] as const)("reports only confirmed %s synthesis with %d ms lead", async (source, speechLeadMs, note) => {
    vi.spyOn(speechCheck, "samplesOf").mockResolvedValue(new Float32Array(320));
    vi.spyOn(phoneReplay, "replayPhoneSpeech").mockImplementation(async () => {
      const endpoint = performance.now();
      return { text: "Test", speechEnd: endpoint - 480, endpoint, fallback: false, segmentMs: 960, draftMs: undefined };
    });
    let opening = true;
    const { events } = mount(({ kind }) => kind === "answer" ? ok(answered)
      : ok({ ...answered, sequence: 2, turns: 1, speechLeadMs,
        reply: { ...greeting, turn: 1, source: "llm", llmMs: 100, messages: ["Test reply"] } }), gemini, ring, () => {
      if (opening) {
        opening = false;
        return new Response(new Uint8Array(256), { headers: { "Content-Type": "audio/wav" } });
      }
      return new Response(new Int16Array(960).fill(2000), {
        headers: { "Content-Type": "application/octet-stream", "X-Studio-Speech": source }
      });
    });
    await enableConversation(true);
    click("Check without microphone");
    const result = within(await screen.findByRole("region", { name: "Speech end to first audio received" }));
    expect(events()[1]?.streamSpeech).toBe(true);
    expect(result.getByText(note ? "Reply to first sound" : "TTS to first sound")).toBeTruthy();
    if (note) expect(result.getByText(note)).toBeTruthy();
    else expect(result.queryByText(/synthesis/)).toBeNull();
  });

  it("shows the early model decision separately from early speech synthesis without using a microphone", async () => {
    vi.spyOn(speechCheck, "samplesOf").mockResolvedValue(new Float32Array(320));
    vi.spyOn(phoneReplay, "replayPhoneSpeech").mockResolvedValue({
      text: "Final only", speechEnd: performance.now() - 600, endpoint: performance.now(), fallback: false, segmentMs: 820, draftMs: -40,
      relay,
    });
    let opening = true;
    const { calls, events } = mount(({ kind }) => kind === "answer" ? ok(answered)
      : ok({ ...answered, sequence: 2, turns: 1, earlyModelStatus: "discarded", modelLeadMs: 300, speechLeadMs: 23,
        earlyModelReason: "finalChanged", earlyModelChange: "removedWords", earlyModelTrigger: "endpoint", earlyModelPauseMs: 0,
        reply: { ...greeting, turn: 1, source: "llm", llmMs: 100, messages: ["Test reply"] } }), gemini, ring, () => {
      if (opening) {
        opening = false;
        return new Response(new Uint8Array(256), { headers: { "Content-Type": "audio/wav" } });
      }
      return new Response(new Int16Array(960).fill(2000), {
        headers: { "Content-Type": "application/octet-stream", "X-Studio-Speech": "overlap" }
      });
    });
    await enableConversation(true);
    fireEvent.click(early()!);
    click("Check without microphone");
    const result = within(await screen.findByRole("region", { name: "Speech end to first audio received" }));
    expect(calls.find(c => c.url.endsWith("/phone/start"))?.data).not.toHaveProperty("quickProbe");
    expect(calls.find(c => c.url.endsWith("/phone/start"))?.data).toMatchObject({
      earlyModel: true, voiceConsent: true, externalConsent: true, consentRoute: gemini.consentRoute,
    });
    expect(events()[1]).toEqual({ sessionId: "s1", sequence: 1, kind: "speech", value: "Final only", streamSpeech: true });
    expect(result.getByText(/discarded the early reply.*audio input ended.*0 ms of silence.*300 ms/)).toBeTruthy();
    expect(result.getByText(/final transcript differed.*Words were removed/)).toBeTruthy();
    expect(result.getByText(/Speech synthesis started 23 ms/)).toBeTruthy();
    expect(result.getByText(/Last speech segment 820 ms.*-40 ms/)).toBeTruthy();
    expect(result.getByText("API to ASR ready 380 ms · Model lookahead 160 ms")).toBeTruthy();
    expect(result.getByText("Audio sent 1040 ms · Packets 18 · Longest packet 80 ms")).toBeTruthy();
    expect(result.getByText("Partial transcripts before stop 1 · after stop 2")).toBeTruthy();
    expect(result.getByText("First partial relative to stop -95 ms · Audio end in first partial 640 ms")).toBeTruthy();
    expect(result.getByText("ASR server · Stop to final 210 ms · Final to done 7 ms")).toBeTruthy();
    expect(result.queryByText(/recognized words differ/)).toBeNull();
    expect(result.queryByText(/reply time includes the model/)).toBeNull();
    fireEvent.click(early()!);
    expect(screen.queryByRole("region", { name: "Speech end to first audio received" })).toBeNull();
  });

  it("keeps free conversation opt-in and scopes model and voice consent to the call", async () => {
    const { calls } = mount(({kind, sequence}) => kind === "answer" ? ok(answered)
      : ok({ ...ring, sequence: sequence + 1, state: "ended", reason: "hangup", remainingMs: 0 }),
      { ...options, workflowValid: false });
    await appear("Simulate call");
    expect(button("Simulate call").disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Mode"), { target: { value: "conversation" } });
    const model = screen.getByRole("checkbox", {name:"Use language model"}) as HTMLInputElement;
    const voice = screen.getByRole("checkbox", {name:/Enable voice/}) as HTMLInputElement;
    expect(model.checked || voice.checked).toBe(false);
    fireEvent.click(model);
    expect(button("Simulate call").disabled).toBe(true);
    const consent = screen.getByRole("checkbox", {name:/I agree to send test messages/}) as HTMLInputElement;
    fireEvent.click(consent);
    expect(button("Simulate call").disabled).toBe(false);
    fireEvent.click(voice);
    fireEvent.change(screen.getByLabelText("Call language"), { target: { value: "hy" } });
    expect(consent.checked || voice.checked).toBe(false);
    expect(button("Simulate call").disabled).toBe(true);
    fireEvent.click(consent);
    await connect();
    expect(calls.find(req => req.url.endsWith("/phone/start"))?.data).toEqual({
      direction: "inbound", language: "hy", agentRevision: 3, workflowRevision: 0,
      mode: "conversation", useLlm: true, externalConsent: true, voiceConsent: false,
    });
    expect(screen.queryByRole("group", {name:"Keypad"})).toBeNull();
    expect(calls.some(req => req.url.endsWith("/speak"))).toBe(false);
    click("Hang up");
    await appear("New call");
    click("New call");
    await appear("Simulate call");
    expect((screen.getByLabelText("Mode") as HTMLSelectElement).value).toBe("workflow");
    expect(screen.queryByRole("checkbox", {name:/I agree to send test messages/})).toBeNull();
  });

  it("allows a knowledge-only call without a workflow, a model or an external request", async () => {
    const {calls} = mount(() => ok(answered), { ...options, workflowValid:false, llmReady:false, knowledgeReady:true });
    await appear("Simulate call");
    fireEvent.change(screen.getByLabelText("Mode"), { target: { value: "conversation" } });
    await connect();
    expect(calls.find(req => req.url.endsWith("/phone/start"))?.data).toMatchObject({
      mode:"conversation", workflowRevision:0, useLlm:false, voiceConsent:false, externalConsent:false,
    });
    expect(calls.every(req => /\/chat(?:\/phone\/(?:start|event))?$/.test(req.url))).toBe(true);
  });

  it("shows reported model time and preserves transfer controls for local model calls", async () => {
    const { calls } = mount(({ kind, sequence }) => {
      if (kind === "answer") return ok(answered);
      if (kind === "transfer") return ok({ ...ring, sequence: sequence + 1, state:"transferring" });
      return ok({ ...answered, sequence: sequence + 1, turns:1, reply: {
        ...greeting, turn:1, source:"llm", elapsedMs:146, llmMs:117, messages:["Test answer"],
      }});
    }, { ...options, external:false });
    await appear("Simulate call");
    fireEvent.change(screen.getByLabelText("Mode"), { target: { value: "conversation" } });
    fireEvent.click(screen.getByRole("checkbox", { name:"Use language model" }));
    await connect();
    expect(calls.find(req => req.url.endsWith("/phone/start"))?.data).toMatchObject({ useLlm:true, externalConsent:false });
    fireEvent.change(screen.getByRole("textbox"), { target: { value:"Test input" } });
    click("Send");
    await screen.findByText("Test answer");
    expect(screen.getByText("117 ms")).toBeTruthy();
    expect(screen.getByText("146 ms")).toBeTruthy();
    click("Transfer to operator");
    await appear("Transfer accepted");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("keeps each reply's language and reports the detected language after hangup", async () => {
    mount(({ kind, sequence }) => kind === "answer" ? ok(answered)
      : kind === "hangup" ? ok({ ...ring, sequence: sequence + 1, state: "ended", reason: "hangup", turns: 1 })
      : ok({ ...answered, sequence: sequence + 1, turns: 1,
          reply: { ...greeting, turn: 1, language: "hy", messages: ["Հաստատո՞ւմ եք։"] } }));
    await connect();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "երկու" } });
    click("Send");
    expect((await screen.findByText("Հաստատո՞ւմ եք։")).lang).toBe("hy");
    expect(screen.getByText("Choose a time").lang).toBe("en");
    click("Hang up");
    await appear("New call");
    expect(screen.getByText("Armenian", { selector: "dd" })).toBeTruthy();
  });

  it("never connects during ringing and records an unanswered outbound simulation", async () => {
    const { calls, onDirtyChange } = mount(() => ok({ ...ring, sequence: 1, direction: "outbound",
      state: "ended", reason: "noAnswer", ringMs: 5400, remainingMs: 0 }), options, { ...ring, direction: "outbound" });
    await appear("Simulate call");
    click("Outgoing");
    fireEvent.change(screen.getByLabelText("Call language"), { target: { value: "hy" } });
    click("Simulate call");
    await appear("Answer");
    expect(calls.at(-1)).toMatchObject({
      url: "/api/companies/7/agent-studio/agents/test-agent/chat/phone/start",
      data: { agentRevision: 3, workflowRevision: 2, language: "hy", direction: "outbound", voiceConsent: false },
    });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    click("No answer");
    await appear("New call");
    expect(screen.getByText("00:05", { selector: "dd" })).toBeTruthy();
    expect(calls.some(c => c.url.endsWith("/speak"))).toBe(false);
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(false));
  });

  it("sends one buffered DTMF event, discards cleared digits and confirms only with 1 or 2", async () => {
    const { events } = mount(({ sequence }) => sequence === 0 ? ok(answered)
      : sequence === 1 ? ok({ ...answered, sequence: 2, reply: { ...greeting, turn: 1,
        actions: ["accepted", "declined"], messages: ["Book this slot?"], visitorEcho: "1239" } })
      : ok({ ...ring, sequence: 3, state: "ended", reason: "declined", turns: 2, remainingMs: 0 }));
    await connect();
    click("7");
    click("* · Clear digits");
    expect(button("# · Send digits").disabled).toBe(true);
    for (const digit of "1239") click(digit);
    expect(events()).toHaveLength(1);
    expect(document.body.textContent).not.toContain("1239");
    click("# · Send digits");
    await appear("2 · Decline");
    expect(events()[1]).toEqual({ sessionId: "s1", sequence: 1, kind: "dtmf", value: "1239" });
    expect(screen.getByRole("log").textContent).not.toContain("1239");
    click("2 · Decline");
    await appear("New call");
    expect(events()[2]).toEqual({ sessionId: "s1", sequence: 2, kind: "dtmf", value: "2" });
    expect(screen.getByRole("status").textContent).toBe("Customer declined");
  });

  it("retains only server echoes, handles transfer refusal and never calls live API tools", async () => {
    const { calls, events } = mount(({ kind, sequence }) => {
      if (kind === "answer") return ok(answered);
      if (kind === "speech") return ok({ ...answered, sequence: 2, reply: {
        ...greeting, messages: ["Check availability"], actions: ["mockTool", "success", "error"], visitorEcho: "•••",
      } });
      if (kind === "transfer") return ok({ ...ring, sequence: sequence + 1, state: "transferring" });
      return ok({ ...answered, sequence: sequence + 1, reply: { ...greeting, messages: ["Welcome back"] } });
    });
    await connect();
    const text = screen.getByRole("textbox");
    fireEvent.change(text, { target: { value: "synthetic private value" } });
    fireEvent.keyDown(text, { key: "Enter" });
    await appear("Use saved mock response");
    const transcript = within(screen.getByRole("log"));
    expect(transcript.getByText("•••")).toBeTruthy();
    expect(document.body.textContent).not.toContain("synthetic private value");
    click("Use saved mock response");
    await appear("1");
    click("Transfer to operator");
    await appear("Operator unavailable");
    expect(screen.queryByRole("textbox")).toBeNull();
    click("Operator unavailable");
    await appear("1");
    expect(events().map(e => e?.kind)).toEqual(["answer", "speech", "action", "transfer", "unavailable"]);
    expect(calls.every(c => /\/chat(?:\/phone\/(?:start|event))?$/.test(c.url))).toBe(true);
  });

  it("requires separate voice opt-in and does not open voice during ringing or transfer", async () => {
    const { calls } = mount(({ kind }) => kind === "answer" ? ok(answered)
      : ok({ ...ring, sequence: 2, state: "transferring" }));
    const consent = await screen.findByRole("checkbox", { name: /Enable voice/ });
    fireEvent.click(consent);
    click("Simulate call");
    await appear("Answer");
    expect(calls.at(-1)?.data?.voiceConsent).toBe(true);
    expect(calls.some(c => c.url.endsWith("/speak"))).toBe(false);
    click("Answer");
    await appear("Dictate");
    await waitFor(() => expect(calls.some(c => c.url.endsWith("/speak"))).toBe(true));
    click("Transfer to operator");
    await appear("Transfer accepted");
    expect(screen.queryByText("Dictate")).toBeNull();
    expect(calls.some(c => /listen|transcribe/.test(c.url))).toBe(false);
  });

  it("plays a final reply without an active mic and releases it on restart", async () => {
    const { calls } = mount(({ kind }) => kind === "answer" ? ok(answered)
      : ok({ ...answered, sequence: 2, state: "ended", reason: "completed", remainingMs: 0, turns: 1,
        reply: { ...greeting, turn: 1, status: "completed", messages: ["Thank you"] } }));
    fireEvent.click(await screen.findByRole("checkbox", { name: /Enable voice/ }));
    await connect();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "noon" } });
    click("Send");
    await appear("New call");
    await waitFor(() => expect(calls.some(c => c.url.endsWith("/speak") && c.data?.turn === 1)).toBe(true));
    expect(screen.queryByText("Dictate")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(calls.some(c => c.url.endsWith("/close"))).toBe(false);
    click("New call");
    await appear("Simulate call");
    expect(calls.some(c => c.url.endsWith("/close"))).toBe(true);
  });

  it("releases active calls on scope changes and rejects responses for a different session", async () => {
    const { calls, switchAgent } = mount(() => ok({ ...answered, sessionId: "wrong-call" }));
    fireEvent.click(await appear("Simulate call"));
    await appear("Answer");
    switchAgent();
    await appear("Simulate call");
    expect(calls.some(c => c.url.endsWith("/close") && c.data?.sessionId === "s1")).toBe(true);
    expect(screen.queryByRole("timer")).toBeNull();
    click("Simulate call");
    fireEvent.click(await appear("Answer"));
    await appear("New call");
    expect(screen.getByRole("alert").textContent).toContain("progressed");
    expect(screen.queryByText("Choose a time")).toBeNull();
  });

  it("does not start an invalid workflow and honors Armenian interface labels", async () => {
    ui.locale = "hy";
    const { calls } = mount(() => ok(answered), { ...options, workflowValid: false });
    expect((await appear("Նմանակել զանգը") as HTMLButtonElement).disabled).toBe(true);
    expect(calls.every(c => c.url.endsWith("/chat"))).toBe(true);
  });

  it("interrupts a pending response and releases the session on hangup", async () => {
    const { calls } = mount(({ kind }) => kind === "answer" ? ok(answered) : new Promise<Response>(() => {}));
    await connect();
    click("Transfer to operator");
    const event = calls.at(-1);
    click("Hang up");
    await appear("New call");
    expect(event?.signal.aborted).toBe(true);
    expect(calls.at(-1)?.url).toMatch(/\/chat\/close$/);
  });

  it("closes the active session when the page is hidden for navigation", async () => {
    const { calls } = mount(() => ok(answered));
    await connect();
    fireEvent(window, new Event("pagehide"));
    await appear("New call");
    expect(calls.at(-1)).toMatchObject({ url: "/api/companies/7/agent-studio/agents/test-agent/chat/close",
      data: { sessionId: "s1" } });
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("expires unanswered calls on the server deadline", async () => {
    const { events } = mount(() => ok({ ...ring, sequence: 1, state: "ended", remainingMs: 0, reason: "timeout" }),
      options, { ...ring, remainingMs: 10 });
    fireEvent.click(await appear("Simulate call"));
    await appear("New call");
    expect(events()).toEqual([{ sessionId: "s1", sequence: 0, kind: "hangup" }]);
  });
});

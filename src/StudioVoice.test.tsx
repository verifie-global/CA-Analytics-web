// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StudioChat } from "./StudioChat";
import { newAgentDraft } from "./agentStudioApi";
import { captureSpeech } from "./studioMicrophone";

vi.mock("./studioMicrophone", () => ({ captureSpeech: vi.fn(), QuietInput: class extends Error {} }));
vi.mock("./i18n", () => ({ useI18n: () => ({locale: "en", formatNumber: String}) }));
const capture = vi.mocked(captureSpeech);
const agent = {
  id: "a", companyId: 1, archived: false, revision: 2, createdAt: "", updatedAt: "",
  draft: {...newAgentDraft("en"), name: "Voice test", processingMode: "approvedExternal" as const},
};
const settings = {baseUrl: "https://studio.invalid", companyId: "1", userId: 1, userRole: "Admin", accessToken: "session", apiToken: ""};
const click = (name: string) => fireEvent.click(screen.getByRole("button", {name}));
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {status});
const audio = () => new Blob([new Uint8Array(3444)], {type: "audio/wav"});
function setup(mode = "normal") {
  const requests: {path: string; body: unknown}[] = [];
  let turn = 0;
  const reply = () => json({
    sessionId: "s", turn, language: "en", status: "waiting", intent: "start",
    messages: [turn ? "Reply " + turn : "Hi"], actions: turn && mode === "review" ? ["accepted", "declined"] : [],
    steps: [], variables: {}, source: "local", elapsedMs: 1, llmMs: 0, visitorEcho: "masked",
  });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const path = url.split("/chat").at(-1)!;
    const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
    requests.push({path, body});
    if (!path) return json({agentRevision:2, workflowRevision:1, workflowValid:true,
      llmReady:false, voiceReady:true, voiceEngine:"pocket"});
    if (path === "/start") return reply();
    if (path === "/speak" && mode === "play") return new Response(new Uint8Array(76), {headers:{"Content-Type":"audio/wav"}});
    if (path === "/speak") return mode === "failure" ? json({code:"voice_unavailable"},502)
      : new Response(null, {status:204});
    if (path.startsWith("/transcribe")) return json({text: "A test message"});
    if (path === "/turn") { turn++; return reply(); }
    return new Response(null, {status:204});
  }));
  const view = render(<StrictMode><StudioChat agent={agent} settings={settings} onExit={vi.fn()} onUnauthorized={vi.fn()}/></StrictMode>);
  return {view, requests, calls: (p: string) => requests.filter(r => r.path.startsWith(p))};
}
async function start() {
  const box = await screen.findByRole("checkbox", { name: /Enable voice/ });
  expect((box as HTMLInputElement).checked).toBe(false);
  fireEvent.click(box);
  click("Start chat");
  await screen.findByText("Hi");
  await screen.findByRole("button", {name:"Play reply"});
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); capture.mockReset(); });

it("obtains consent, voices only server replies and lets the tester edit a transcript", async () => {
  const {calls} = setup();
  capture.mockResolvedValue(audio());
  await start();
  expect(calls("/start")[0].body).toMatchObject({voiceConsent:true, externalConsent:false, useLlm:false});
  expect(calls("/speak")).toEqual([{path:"/speak",body:{sessionId:"s",turn:0}}]);
  expect(capture).not.toHaveBeenCalled();
  click("Dictate");
  const input = await screen.findByDisplayValue("A test message");
  expect(calls("/transcribe")[0].path).toBe("/transcribe?sessionId=s&turn=0");
  expect(calls("/transcribe")[0].body).toBeInstanceOf(Blob);
  expect(calls("/turn")).toHaveLength(0);
  fireEvent.change(input, {target:{value:"Reviewed"}});
  fireEvent.submit(input.closest("form")!);
  await screen.findByText("Reply 1");
  expect(calls("/turn")[0].body).toEqual({sessionId:"s",turn:0,text:"Reviewed"});
  expect(document.body.textContent).not.toContain("Reviewed");
});

it("sends hands-free input once, pauses at confirmation and never approves an action", async () => {
  capture.mockResolvedValue(audio());
  const {calls} = setup("review");
  await start();
  click("Hands-free");
  await screen.findByText("Choose an action to continue.");
  expect(capture).toHaveBeenCalledOnce();
  expect(calls("/turn")).toHaveLength(1);
  expect(calls("/turn")[0].body).toEqual({sessionId:"s",turn:0,text:"A test message"});
  expect(calls("/speak")).toHaveLength(2);
  expect(screen.queryByText("Hands-free")).toBeNull();
});

it("continues after a spoken reply and cancels a pending recording on page exit", async () => {
  let signal!: AbortSignal;
  let release!: (b: Blob) => void;
  capture.mockResolvedValueOnce(audio()).mockImplementationOnce((s, ready) => {
    signal = s; ready(); return new Promise(r => {release = r;});
  });
  const {calls} = setup();
  await start();
  click("Hands-free");
  await screen.findByText("Listening");
  expect(capture).toHaveBeenCalledTimes(2);
  fireEvent(window, new Event("pagehide"));
  expect(signal.aborted).toBe(true);
  await act(async () => release(audio()));
  expect(calls("/transcribe")).toHaveLength(1);
  expect(calls("/turn")).toHaveLength(1);
});

it("keeps typing available after speech failure and aborts capture on unmount", async () => {
  const {view, calls} = setup("failure");
  await start();
  await screen.findByText("Voice is unavailable. Continue by typing.");
  expect((screen.getByRole("textbox") as HTMLTextAreaElement).readOnly).toBe(false);
  capture.mockImplementationOnce(() => new Promise(() => {}));
  click("Dictate");
  await waitFor(() => expect(capture).toHaveBeenCalledOnce());
  const signal = capture.mock.calls[0][0];
  view.unmount();
  expect(signal.aborted).toBe(true);
  expect(calls("/transcribe")).toHaveLength(0);
});

it("replays a cached reply, releases object URLs, and stops playback on tab change", async () => {
  const play = vi.fn().mockResolvedValue(undefined);
  const pause = vi.fn();
  const revoke = vi.fn();
  vi.stubGlobal("Audio", class {
    play = play;
    pause = pause;
    removeAttribute = vi.fn();
  });
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = () => "blob:test-only";
    static revokeObjectURL = revoke;
  });
  const {calls} = setup("play");
  fireEvent.click(await screen.findByRole("checkbox", {name:/Enable voice/}));
  click("Start chat");
  await screen.findByText("Playing reply");
  expect(play).toHaveBeenCalledOnce();
  click("Stop");
  expect(pause).toHaveBeenCalledOnce();
  expect(revoke).toHaveBeenCalledWith("blob:test-only");
  click("Play reply");
  await screen.findByText("Playing reply");
  expect(play).toHaveBeenCalledTimes(2);
  expect(calls("/speak")).toHaveLength(1);
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  try {
    fireEvent(document, new Event("visibilitychange"));
    expect(pause).toHaveBeenCalledTimes(2);
    expect(revoke).toHaveBeenCalledTimes(2);
  } finally { hidden.mockRestore(); }
});

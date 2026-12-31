// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StudioChat } from "./StudioChat";
import StudioPhone from "./StudioPhone";
import { newAgentDraft } from "./agentStudioApi";
import { openAsr } from "./studioAsr";
import { openVoiceMic } from "./studioMicrophone";
import { playPcm } from "./studioPlayback";

vi.mock("./i18n", () => ({useI18n:()=>({locale:"en", formatNumber:String})}));
vi.mock("./studioPlayback", () => ({playPcm:vi.fn()}));
vi.mock("./studioAsr", () => ({openAsr:vi.fn()}));
vi.mock("./studioMicrophone", async importOriginal => ({
  ...await importOriginal<typeof import("./studioMicrophone")>(), openVoiceMic: vi.fn(),
}));
const agent = {id:"a", companyId:1, archived:false, revision:2, createdAt:"", updatedAt:"",
  draft:{...newAgentDraft("en"),name:"Voice test",processingMode:"approvedExternal" as const}};
const settings = {baseUrl:"https://studio.invalid",companyId:"1",userId:1,userRole:"Admin",accessToken:"session",apiToken:""};
const click = (name:string) => fireEvent.click(screen.getByRole("button",{name}));
const signal = new Float32Array(320).map((_,i) => Math.floor(i / 20) % 2 ? .12 : -.12);
const quiet = new Float32Array(320);
const play = vi.mocked(playPcm);
const mic = vi.mocked(openVoiceMic);
const recognize = vi.mocked(openAsr);

async function start() {
  const turns: unknown[] = [];
  vi.stubGlobal("AudioContext",class {});
  vi.stubGlobal("fetch",vi.fn(async (url:string,init:RequestInit) => {
    if (url.endsWith("/chat")) return Response.json({agentRevision:2, workflowRevision:1,workflowValid:true,
      llmReady:false,voiceReady:true, voiceEngine:"pocket"});
    if (url.endsWith("/speak")) return new Response(new Uint8Array(80),{headers:{"Content-Type":"application/octet-stream","X-Studio-Speech":turns.length ? "live" : "prepared"}});
    if (url.endsWith("/turn")) turns.push(JSON.parse(String(init.body)));
    return Response.json({sessionId:"s",turn:turns.length, language:"en",status:"waiting",intent:"start",
      messages:["Welcome"], actions:[], steps:[],variables:{},source:"local",elapsedMs:1,llmMs:0});
  }));
  play.mockImplementation((_body,s,ready) => new Promise((_,reject) => {
    ready();
    s.addEventListener("abort",()=>reject(new DOMException("stop","AbortError")));
  }));
  mic.mockImplementation((_s,_frame,ready) => {ready(); return new Promise(()=>{});});
  const push = vi.fn();
  recognize.mockImplementation((_api,_reply,_s,partial) => {
    partial("preview");
    return {push,finish: async () => "final"};
  });
  const view = render(<StudioChat settings={settings} agent={agent} onExit={vi.fn()} onUnauthorized={vi.fn()}/>);
  fireEvent.click(await screen.findByRole("checkbox",{name:/Enable voice/}));
  click("Start chat");
  await screen.findByText("Playing reply");
  click("Hands-free");
  await screen.findByText(/Speak to interrupt/);
  return {view, turns, push, frame:mic.mock.calls[0][1]};
}

afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.resetAllMocks();});

async function answerPhone() {
  const events: { kind: string; value?: string }[] = [];
  const call = { sessionId:"p", direction:"inbound", sequence:0, turns:0, remainingMs:30000,
    state:"ringing", ringMs:0, talkMs:0, reason:null, reply:null };
  vi.stubGlobal("AudioContext", class {});
  vi.stubGlobal("fetch", vi.fn(async (url:string, init:RequestInit) => {
    if (url.endsWith("/chat?phone=true")) return Response.json({ agentRevision:2, workflowRevision:0,
      workflowValid:false, llmReady:true, external:false, voiceReady:true });
    if (url.endsWith("/speak")) return new Response(new Uint8Array(80),
      {headers:{"Content-Type":"application/octet-stream","X-Studio-Speech":"live"}});
    if (url.endsWith("/phone/start")) return Response.json(call);
    if (url.endsWith("/close")) return new Response(null, {status:204});
    if (!url.endsWith("/phone/event")) throw new Error("Unexpected call");
    const event = JSON.parse(String(init.body));
    events.push(event);
    const sequence = events.length;
    if (event.kind === "hangup") return Response.json({...call, sequence, state:"ended", reason:"hangup"});
    return Response.json({...call, sequence, state:"connected", turns:sequence-1, reply:{
      sessionId:"p", turn:sequence-1, language:"en", status:"waiting", intent:"chat",
      messages:["Reply"], actions:[], steps:[], variables:{}, source:sequence > 1 ? "llm" : "local",
      elapsedMs:112, llmMs:sequence > 1 ? 91 : 0,
    }});
  }));
  render(<StudioPhone settings={settings} agent={agent} onExit={vi.fn()} onDirtyChange={vi.fn()} onUnauthorized={vi.fn()}/>);
  fireEvent.change(await screen.findByLabelText("Mode"), { target:{ value:"conversation" } });
  fireEvent.click(screen.getByRole("checkbox", {name:/Use language model/}));
  fireEvent.click(screen.getByRole("checkbox", {name:/Enable voice/}));
  click("Simulate call");
  fireEvent.click(await screen.findByRole("button", { name:"Answer" }));
  await screen.findByText("Answer to first sound");
  return events;
}

it.each(["microphone first", "playback first", "no speech", "dictation"])(
  "warms one phone recognizer only after hands-free input and playback are ready (%s)", async scenario => {
    let finishPlayback!: () => void;
    play.mockImplementation((_body, _signal, ready, _ctx, audible) => new Promise<Blob>(resolve => {
      finishPlayback = () => resolve(new Blob());
      ready();
      audible?.(performance.now());
    }));
    mic.mockImplementation(() => new Promise<void>(() => {}));
    const push = vi.fn(), finish = vi.fn(async () => "final");
    recognize.mockReturnValue({ push, finish });
    const events = await answerPhone();
    expect(recognize).not.toHaveBeenCalled();
    click(scenario === "dictation" ? "Dictate" : "Hands-free");
    const [input, frame, ready] = mic.mock.calls[0];
    const [first, second] = scenario === "playback first" ? [finishPlayback, ready] : [ready, finishPlayback];
    await act(async () => { first(); });
    expect(recognize).not.toHaveBeenCalled();
    await act(async () => { second(); });
    expect(recognize).toHaveBeenCalledTimes(scenario === "dictation" ? 0 : 1);
    act(() => { for (let i = 0; i < 20; i++) frame(quiet); });
    expect(push).not.toHaveBeenCalled();
    if (scenario !== "no speech") {
      act(() => { for (let i = 0; i < 8; i++) frame(signal); });
      expect(push).toHaveBeenCalled();
    }
    expect(recognize).toHaveBeenCalledOnce();
    expect(recognize.mock.calls[0][1]).toMatchObject({ sessionId:"p", turn:0 });
    const stream = recognize.mock.calls[0][2];
    expect(stream.aborted).toBe(false);
    click("Hang up");
    await screen.findByRole("button", {name:"New call"});
    expect(input.aborted).toBe(true);
    expect(stream.aborted).toBe(true);
    expect(finish).not.toHaveBeenCalled();
    expect(events.map(event => event.kind)).toEqual(["answer", "hangup"]);
  });

it.each(["microphone first", "tail first", "interruption", "idle", "dictation", "hangup"])(
  "starts one phone connection during locally buffered playback (%s)", async scenario => {
    let tail!: () => void;
    let finishPlayback!: () => void;
    play.mockImplementation((_body, _s, started, _ctx, audible, onTail) => new Promise<Blob>(resolve => {
      tail = onTail!;
      finishPlayback = () => resolve(new Blob());
      started();
      audible?.(performance.now());
    }));
    mic.mockImplementation(() => new Promise<void>(() => {}));
    const push = vi.fn(), finish = vi.fn();
    recognize.mockReturnValue({ push, finish });
    const events = await answerPhone();
    click(scenario === "dictation" ? "Dictate" : "Hands-free");
    const [signalCtl, frame, ready] = mic.mock.calls[0];
    const tailFirst = scenario === "tail first";
    act(tailFirst ? tail : ready);
    expect(recognize).not.toHaveBeenCalled();
    if (scenario === "hangup") {
      click("Hang up");
      await screen.findByRole("button", {name:"New call"});
      act(tail);
      expect(recognize).not.toHaveBeenCalled();
      return;
    }
    act(tailFirst ? ready : tail);
    expect(recognize).toHaveBeenCalledTimes(scenario === "dictation" ? 0 : 1);
    act(() => { for (let i = 0; i < 10; i++) frame(quiet); });
    expect(push).not.toHaveBeenCalled();
    if (scenario === "interruption") {
      act(() => { for (let i = 0; i < 8; i++) frame(signal); });
      expect(play.mock.calls[0][1].aborted).toBe(true);
      expect(push).toHaveBeenCalled();
      expect(recognize).toHaveBeenCalledOnce();
    }
    if (scenario === "idle") act(() => recognize.mock.calls[0][6]!());
    await act(async () => { finishPlayback(); });
    expect(recognize).toHaveBeenCalledTimes(scenario === "dictation" ? 0 : 1);
    if (scenario === "idle") {
      act(() => { for (let i = 0; i < 5; i++) frame(signal); });
      expect(recognize).toHaveBeenCalledTimes(2);
      expect(push).toHaveBeenCalled();
    }
    click("Hang up");
    await screen.findByRole("button", {name:"New call"});
    expect(signalCtl.aborted).toBe(true);
    expect(finish).not.toHaveBeenCalled();
    expect(events.map(event => event.kind)).toEqual(["answer", "hangup"]);
  });

it("counts only spoken interruptions, sends final speech once and stops both streams on hangup", async () => {
  play.mockImplementation((_body, s, ready, _ctx, audible) => new Promise((_, reject) => {
    ready();
    audible?.(performance.now());
    s.addEventListener("abort", () => reject(new DOMException("stop","AbortError")));
  }));
  mic.mockImplementation((_s, _frame, ready) => { ready(); return new Promise(()=>{}); });
  recognize.mockImplementation((_api, _reply, _s, partial) => {
    partial("preview");
    return { push:vi.fn(), finish:async () => "final" };
  });
  const events = await answerPhone();
  click("Hands-free");
  await screen.findByText(/Speak to interrupt/);
  const frame = mic.mock.calls[0][1];
  act(() => { frame(signal); for(let i=0; i<25; i++) frame(quiet); });
  expect(play.mock.calls[0][1].aborted).toBe(false);
  act(() => { for(let i=0; i<8; i++) frame(signal); });
  expect(play.mock.calls[0][1].aborted).toBe(true);
  expect(screen.getByText("Interruptions").nextElementSibling?.textContent).toBe("1");
  expect(events).toHaveLength(1);
  await act(async () => { for(let i=0; i<55; i++) frame(quiet); });
  const endToAudio = await screen.findByText("Speech end to audio");
  const ms = (label: HTMLElement) => Number.parseInt(label.nextElementSibling?.textContent ?? "", 10);
  // An interrupted greeting keeps the adaptive 600 ms safety pause even when the synthetic frames
  // arrive synchronously. Only the subsequent wait for final counts toward ASR.
  expect(ms(endToAudio)).toBeGreaterThanOrEqual(ms(screen.getByText("ASR finalization")) + 600);
  expect(screen.getByText("Model time").nextElementSibling?.textContent).toBe("91 ms");
  expect(events.filter(e => e.kind === "speech")).toEqual([expect.objectContaining({value:"final"})]);
  click("Hang up");
  await screen.findByRole("button", { name:"New call" });
  expect(mic.mock.calls[0][0].aborted).toBe(true);
  expect(play.mock.calls[1][1].aborted).toBe(true);
  expect(screen.queryByText("preview")).toBeNull();
});

it("ignores clicks, interrupts on sustained speech, streams before end and submits only final",async()=>{
  const {view,turns,push,frame} = await start();
  expect(screen.getByText("Prepared phrase")).toBeTruthy();
  const output = play.mock.calls[0][1];
  act(()=>{frame(signal);for(let i=0;i<28;i++) frame(quiet);});
  expect(output.aborted).toBe(false);
  act(()=>{for(let i=0;i<6;i++) frame(signal);});
  expect(output.aborted).toBe(true);
  expect(screen.getByText("preview")).toBeTruthy();
  expect(push).toHaveBeenCalled();
  expect(turns).toHaveLength(0);
  await act(async()=>{for(let i=0;i<50;i++) frame(quiet);});
  await waitFor(()=>expect(play).toHaveBeenCalledTimes(2));
  expect(await screen.findByText("Live speech")).toBeTruthy();
  expect(turns).toEqual([{sessionId:"s",turn:0,text:"final"}]);
  expect(mic).toHaveBeenCalledOnce();
  expect(mic.mock.calls[0][0].aborted).toBe(false);
  expect(screen.queryByText("preview")).toBeNull();
  view.unmount();
  expect(mic.mock.calls[0][0].aborted).toBe(true);
  expect(play.mock.calls[1][1].aborted).toBe(true);
});

it("uses a stable partial to end fluent speech earlier but submits only the final text", async () => {
  const {turns, frame} = await start();
  act(() => {
    for (let i = 0; i < 55; i++) frame(signal);
    recognize.mock.calls[0][3]("Hello there");
    for (let i = 0; i < 16; i++) frame(quiet);
  });
  expect(turns).toHaveLength(0);
  expect(screen.getByText("Hello there")).toBeTruthy();
  await act(async () => { frame(quiet); });
  await waitFor(() => expect(play).toHaveBeenCalledTimes(2));
  expect(turns).toEqual([{sessionId:"s", turn:0, text:"final"}]);
});

it("discards partial speech and audio on explicit stop",async()=>{
  const {turns,frame} = await start();
  act(()=>{for(let i=0;i<10;i++) frame(signal);});
  click("Stop");
  expect(recognize.mock.calls[0][2].aborted).toBe(true);
  expect(screen.queryByText("preview")).toBeNull();
  act(()=>{for(let i=0;i<70;i++) frame(quiet);});
  expect(turns).toHaveLength(0);
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { newAgentDraft } from "./agentStudioApi";
import { StudioChat } from "./StudioChat";
import { SessionPhrases } from "./studioPreload";
import { playPcm } from "./studioPlayback";
import type { ChatReply } from "./studioChatApi";

vi.mock("./i18n", () => ({useI18n:()=>({locale:"en",formatNumber:String})}));
vi.mock("./studioPlayback", () => ({playPcm:vi.fn()}));

const agent = {id:"a", companyId:1, archived:false, revision:2, createdAt:"", updatedAt:"",
  draft:{...newAgentDraft("en"), name:"Test", processingMode:"approvedExternal" as const,
    commonPhrases:[{language:"en" as const,text:"Welcome!"}]}};
const settings = {baseUrl:"https://studio.invalid",companyId:"1",userId:1,userRole:"Admin",accessToken:"session",apiToken:""};
const clipId = "675dbe61-42a7-4445-806a-e5caa92c5972";
const reply: ChatReply = {clipId, sessionId:"s",turn:0, language:"en",status:"waiting",intent:"start",actions:[],
  messages:["Welcome!"],steps:[],variables:{},source:"local",elapsedMs:1,llmMs:0,inputTokens:null,outputTokens:null,costUsd:null};
const click = (name:string) => fireEvent.click(screen.getByRole("button",{name}));

function entry(silent = false) {
  const bytes = new Uint8Array(4844);
  bytes.set(new TextEncoder().encode("RIFF    WAVEfmt "));
  bytes.set(new TextEncoder().encode("data"),36);
  const h = new DataView(bytes.buffer);
  for (const [offset, n] of [[4,4836],[16,16],[24,24000],[28,48000],[40,4800]]) h.setUint32(offset,n,true);
  for (const [offset, n] of [[20,1],[22,1],[32,2],[34,16]]) h.setUint16(offset,n,true);
  if (!silent) bytes[44] = 1;
  return JSON.stringify({slot:0,clipId,wav:btoa(String.fromCharCode(...bytes))})+"\n";
}

function mount(result = reply, payload = entry()) {
  const calls: string[] = [];
  const close = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("AudioContext",class {state="running"; close=close;});
  vi.stubGlobal("fetch",vi.fn(async (url:string,init:RequestInit) => {
    const path = url.split("/chat")[1];
    calls.push(path);
    if (!path) return Response.json({agentRevision:2,workflowRevision:1,workflowValid:true,voiceReady:true,voiceEngine:"pocket"});
    if (path === "/preload") {
      expect(JSON.parse(String(init.body))).toEqual({voiceConsent:true,agentRevision:2,workflowRevision:1,language:"en",mode:"workflow"});
      return new Response(payload,{headers:{"Content-Type":"application/x-ndjson"}});
    }
    if (path === "/speak") return new Response(new Uint8Array(32), {headers:{"Content-Type":"application/octet-stream","X-Studio-Speech":"live"}});
    return Response.json(result);
  }));
  vi.mocked(playPcm).mockImplementation(async (_stream, _signal, ready) => { ready(); return new Blob(["audio"]); });
  const view = render(<StudioChat settings={settings} agent={agent} onExit={vi.fn()} onUnauthorized={vi.fn()}/>);
  return {calls,view,close};
}

afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.resetAllMocks();});

it("uses only a consented session clip on a server-authorized turn and clears it on restart",async()=>{
  const {calls,close} = mount();
  const consent = await screen.findByRole("checkbox",{name:/Enable voice/});
  expect(calls).toEqual([""]);
  fireEvent.click(consent);
  await screen.findByText(/Phrases ready in this session · 1/);
  expect(calls).toEqual(["","/preload"]);
  click("Start chat");
  await screen.findByText("Preloaded phrase");
  expect(calls).toEqual(["","/preload","/start"]);
  const pcm = await vi.mocked(playPcm).mock.calls[0][0].getReader().read();
  expect(pcm.value?.length).toBe(4800);
  expect(pcm.value?.[0]).toBe(1);
  click("New session");
  await waitFor(()=>expect(close).toHaveBeenCalledOnce());
  expect(screen.queryByText("Preloaded phrase")).toBeNull();
});

it.each([undefined,"changed","citation","unknown","missing","silent","partial"])("falls back safely on %s",async reason=>{
  const {calls} = mount({...reply,
    clipId:reason === "missing" ? undefined : reason === "unknown" ? "other" : clipId,
    messages:reason === "changed" ? ["Welcome."] : reply.messages,
    source:reason === "citation" ? "knowledge" : "local"},
    reason === "partial" ? entry().slice(0,-1) : reason === undefined ? "invalid\n" : entry(reason === "silent"));
  fireEvent.click(await screen.findByRole("checkbox",{name:/Enable voice/}));
  await screen.findByText(/Phrases ready in this session|No phrases loaded/);
  click("Start chat");
  await screen.findByText("Live speech");
  expect(calls.filter(p => p === "/speak")).toHaveLength(1);
});

it("handles split records and binds them to one language, exact text, session, and lifetime",async()=>{
  const store = new SessionPhrases();
  const bytes = new TextEncoder().encode(entry());
  const stream = new ReadableStream<Uint8Array>({start(c){c.enqueue(bytes.slice(0,73));c.enqueue(bytes.slice(73));c.close();}});
  await store.consume(stream,agent,vi.fn());
  expect(store.find(reply)).toBeUndefined();
  store.bind(reply,300,performance.now());
  expect(store.find(reply)).toBeTruthy();
  expect(store.find({...reply,language:"hy"})).toBeUndefined();
  expect(store.find({...reply,sessionId:"wrong"})).toBeUndefined();
  expect(store.find({...reply,citation:{} as NonNullable<ChatReply["citation"]>})).toBeUndefined();
  store.dispose();
  expect(store.find(reply)).toBeUndefined();
});

it("never waits for a stalled preload to start the session and cancels on exit", async()=>{
  let signal: AbortSignal | undefined;
  const {view, calls} = mount();
  const original = fetch;
  vi.stubGlobal("fetch",(url:string,init:RequestInit)=>{
    if (url.endsWith("/preload")) {
      signal = init.signal!;
      return new Promise((_,reject) => signal!.addEventListener("abort",()=>reject(new Error("cancelled"))));
    }
    return original(url,init);
  });
  fireEvent.click(await screen.findByRole("checkbox",{name:/Enable voice/}));
  await screen.findByText(/Loading verified phrases/);
  click("Start chat");
  await screen.findByText("Live speech");
  expect(calls).toContain("/speak");
  view.unmount();
  expect(signal?.aborted).toBe(true);
});

it("runs a separate server phone test after consent and displays measured delays",async()=>{
  const {calls} = mount();
  expect(screen.queryByText("Simulate incoming call")).toBeNull();
  const original = fetch;
  const inputs: unknown[] = [];
  vi.stubGlobal("fetch",(url:string,init:RequestInit)=>{
    if (!url.endsWith("/incoming-test")) return original(url,init);
    const body = JSON.parse(String(init.body));
    inputs.push(body);
    const canceled = body.scenario === "abandon";
    return Promise.resolve(Response.json({
      source:canceled ? "abandoned" : "preloaded",ringMs:750,setupMs:22.13,
      firstPacketMs:canceled ? null : 13.06,firstSignalMs:canceled ? null : 33.7,
      codec:"PCMU",sampleRate:8000,frameMs:20,packets:canceled ? 0 : 117,
    }));
  });
  const consent = await screen.findByRole("checkbox",{name:/Enable voice/});
  fireEvent.click(consent);
  await screen.findByText(/Phrases ready in this session/);
  click("Simulate incoming call");
  await screen.findByText("Preloaded during ringing");
  expect(screen.getByText("13.1 ms")).toBeTruthy();
  expect(screen.getByText("33.7 ms")).toBeTruthy();
  expect(inputs).toEqual([{scenario:"ring",agentRevision:2,workflowRevision:1,
    language:"en",mode:"workflow",voiceConsent:true}]);
  fireEvent.change(screen.getByRole("combobox",{name:/Call scenario/}),{target:{value:"abandon"}});
  expect(screen.queryByText("33.7 ms")).toBeNull();
  click("Simulate incoming call");
  await screen.findByText("Ended before answer");
  expect(screen.queryByText("Answer to first packet")).toBeNull();
  expect(inputs[1]).toMatchObject({scenario:"abandon"});
  expect(calls).toEqual(["","/preload"]);
  fireEvent.click(consent);
  expect(screen.queryByText("Incoming call test")).toBeNull();
});

it("stops an in-flight phone test on cancellation and clears it on exit",async()=>{
  const {view} = mount();
  const original = fetch;
  const signals: AbortSignal[] = [];
  vi.stubGlobal("fetch",(url:string,init:RequestInit)=>{
    if (!url.endsWith("/incoming-test")) return original(url,init);
    signals.push(init.signal!);
    return new Promise((_,reject) => init.signal!.addEventListener("abort",()=>reject(new Error("cancelled"))));
  });
  fireEvent.click(await screen.findByRole("checkbox",{name:/Enable voice/}));
  await screen.findByText(/Phrases ready in this session/);
  click("Simulate incoming call");
  click("Stop test");
  expect(signals[0].aborted).toBe(true);
  await screen.findByText("Simulate incoming call");
  click("Simulate incoming call");
  view.unmount();
  expect(signals[1].aborted).toBe(true);
});

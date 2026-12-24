// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StudioChat } from "./StudioChat";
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

it("discards partial speech and audio on explicit stop",async()=>{
  const {turns,frame} = await start();
  act(()=>{for(let i=0;i<10;i++) frame(signal);});
  click("Stop");
  expect(recognize.mock.calls[0][2].aborted).toBe(true);
  expect(screen.queryByText("preview")).toBeNull();
  act(()=>{for(let i=0;i<70;i++) frame(quiet);});
  expect(turns).toHaveLength(0);
});

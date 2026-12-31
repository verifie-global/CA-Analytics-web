// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StudioVoiceLibrary } from "./StudioVoiceLibrary";
import { newAgentDraft } from "./agentStudioApi";
import { cleanReference, encodePcm, prepareReference } from "./studioReference";

vi.mock("./i18n",()=>({useI18n:()=>({locale:"en"})}));
vi.mock("./studioReference",async importOriginal=>({
  ...await importOriginal<typeof import("./studioReference")>(),prepareReference:vi.fn(),
}));
const voice={name:"Aria",id:"b73d407b-a295-4cc0-8b8d-8f795fda04b8",durationMs:7400};
const draft={...newAgentDraft("en"),processingMode:"approvedExternal" as const};
const session={baseUrl:"https://studio.invalid",companyId:"12",userId:3,userRole:"Admin",accessToken:"test",apiToken:""};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status});
const button=(name:string)=>screen.getByRole("button",{name}) as HTMLButtonElement;
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.clearAllMocks();});

it("selects a private speaker by ID, never by the recording or company name",async()=>{
  const change=vi.fn();
  const request=vi.fn().mockResolvedValueOnce(reply([voice]));
  vi.stubGlobal("fetch",request);
  render(<StudioVoiceLibrary session={session} draft={draft} change={change} writable/>);
  await screen.findByRole("option",{name:/Aria/});
  expect(request.mock.calls[0][0]).toContain("/companies/12/agent-studio/voices");
  fireEvent.change(screen.getByLabelText("Agent voice"),{target:{value:voice.id}});
  expect(change).toHaveBeenCalledWith({voiceId:voice.id});
});

it("keeps management controls away from read-only users",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValueOnce(reply([voice])));
  render(<StudioVoiceLibrary session={session} draft={{...draft,voiceId:voice.id}} change={vi.fn()} writable={false}/>);
  await screen.findByRole("option",{name:/Aria/});
  expect(screen.queryByText("Add voice")).toBeNull();
  expect(screen.queryByText("Delete voice")).toBeNull();
  expect((screen.getByLabelText("Agent voice") as HTMLSelectElement).disabled).toBe(true);
});

it("requires confirmation before recording leaves the browser and saves only a voice ID to the agent",async()=>{
  const change=vi.fn();
  vi.stubGlobal("URL",class extends URL {static revokeObjectURL=vi.fn()});
  vi.mocked(prepareReference).mockResolvedValueOnce({pcm:"sample",wav:"speech",url:"blob:sample"});
  const request=vi.fn().mockResolvedValueOnce(reply([])).mockResolvedValueOnce(reply({text:"Hello"})).mockResolvedValueOnce(reply(voice));
  vi.stubGlobal("fetch",request);
  render(<StudioVoiceLibrary session={session} draft={draft} change={change} writable/>);
  fireEvent.click(await screen.findByText("Add voice"));
  fireEvent.change(screen.getByLabelText("Voice name"),{target:{value:"Aria"}});
  fireEvent.change(screen.getByLabelText("Choose recording"),{target:{files:[new File(["a"],"sample.wav")]}});
  const consent=await screen.findByRole("checkbox");
  expect(button("Transcribe clip").disabled).toBe(true);
  expect(button("Save voice").disabled).toBe(true);
  expect(request).toHaveBeenCalledTimes(1);
  fireEvent.click(consent);
  fireEvent.click(button("Transcribe clip"));
  await screen.findByDisplayValue("Hello");
  fireEvent.click(button("Save voice"));
  await waitFor(()=>expect(change).toHaveBeenCalledWith({voiceId:voice.id}));
  expect(JSON.parse(request.mock.calls[2][1].body)).toEqual({name:"Aria",pcm:"sample",consent:true,transcript:"Hello"});
});

it("honors the selected engine and refuses to clear a voice in use",async()=>{
  const change=vi.fn();
  const request=vi.fn().mockResolvedValueOnce(reply([voice])).mockResolvedValueOnce(reply({},503)).mockResolvedValueOnce(reply({code:"voice_in_use"},409));
  vi.stubGlobal("fetch",request);
  render(<StudioVoiceLibrary session={session} draft={{...draft,voiceId:voice.id,voiceEngine:"higgs"}} change={change} writable/>);
  await screen.findByRole("option",{name:/Aria/});
  fireEvent.click(button("Generate preview"));
  await screen.findByRole("alert");
  expect(request.mock.calls[1][0]).toContain("/"+voice.id+"/preview");
  expect(JSON.parse(request.mock.calls[1][1].body).engine).toBe("higgs");
  fireEvent.click(button("Delete voice"));fireEvent.click(button("Delete voice"));
  await screen.findByText(/This voice is in use/);
  expect(change).not.toHaveBeenCalled();
});

it("rejects short, clipped and silent audio and encodes one consistent span",()=>{
  expect(()=>cleanReference(new Float32Array(500))).toThrow();
  expect(()=>cleanReference(new Float32Array(144000))).toThrow();
  expect(()=>cleanReference(new Float32Array(144000).fill(1))).toThrow();
  const clean=cleanReference(Float32Array.from({length:288000},(_,i)=>i<24000?0:.35*Math.sin(i/30)));
  expect(clean.length).toBe(240000);
  expect(encodePcm(clean,24000,false).byteLength).toBe(480000);
  const wav=encodePcm(clean.subarray(0,160000),16000,true);
  expect(new DataView(wav.buffer).getUint32(24,true)).toBe(16000);
  expect(wav.length).toBe(320044);
});

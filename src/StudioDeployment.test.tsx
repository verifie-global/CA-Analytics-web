// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider, LOCALE_STORAGE_KEY } from "./i18n";
import { newAgentDraft, type StudioAgent } from "./agentStudioApi";
import StudioDeployment from "./StudioDeployment";
import { AgentStudioPage } from "./AgentStudioPage";
import { studioDeploymentApi, type Deployment, type Release } from "./studioDeploymentApi";

const settings = {
  baseUrl: "https://studio.test", companyId: "7", userId: 42, userRole: "Admin",
  accessToken: "admin-session", apiToken: "",
};
const stamp = "2026-01-02T12:00:00Z";
const agent: StudioAgent = {
  id: "af917366-4601-4131-a560-97a70baffda2", companyId: 7,
  createdAt: stamp, updatedAt: stamp, revision: 5, archived: false,
  draft: {...newAgentDraft("en"), name: "Desk"},
};
const first: Release = {
  version: 1, name: "Desk", agentRevision: 5, workflowRevision: 4, mode: "workflow",
  useLlm: false, usesTools: false, createdAt: stamp, createdBy: 42,
};
const empty: Deployment = {
  revision: 0, agentRevision: 5, workflowRevision: 4, publicId: null, version: null, active: false,
  apiEnabled: false, widgetEnabled: false, origins: [], hasKey: false, versions: [],
};
const saved = {...empty, publicId: "da38cf63-472b-46e9-aaf4-9b455153434c", revision: 1, version: 1, versions: [first]};
const base = "/api/companies/7/agent-studio/agents";
const root = base + "/" + agent.id + "/deployment";
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status, headers: {"Content-Type": "application/json"},
});
const button = (name: string) => screen.getByRole("button", {name});
const click = (name: string) => fireEvent.click(button(name));
const confirm = (name: string) => fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", {name}));
const stub = (handler: (url: string, init: RequestInit) => Response | Promise<Response>) => {
  const api = vi.fn((input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    return handler(url.pathname + url.search, init);
  });
  vi.stubGlobal("fetch", api);
  return api;
};
function mount(session = settings) {
  const onExit = vi.fn();
  const onUnauthorized = vi.fn();
  const onDirtyChange = vi.fn();
  const ui = (options: typeof settings) => <I18nProvider>
    <StudioDeployment agent={agent} settings={options} onExit={onExit}
      onUnauthorized={onUnauthorized} onDirtyChange={onDirtyChange} />
  </I18nProvider>;
  const {rerender} = render(ui(session));
  return {onExit, onUnauthorized, onDirtyChange, switchTo: (options: typeof settings) => rerender(ui(options))};
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

describe("Agent Studio deployment", () => {
  it("shows the selected TensorRT engine in the publication summary", async () => {
    stub(() => json(empty));
    render(<I18nProvider><StudioDeployment agent={{...agent, draft: {...agent.draft, asrEngine: "tensorrt"}}}
      settings={settings} onExit={vi.fn()} onUnauthorized={vi.fn()} onDirtyChange={vi.fn()} /></I18nProvider>);
    expect(await screen.findByText("ASR · Triton + TensorRT FP16")).toBeTruthy();
  });

  it("shows the explicit TensorRT decoder in the publication summary", async () => {
    stub(() => json(empty));
    const draft = { ...newAgentDraft("hy"), name: "Desk", asrEngine: "tensorrt", asrDecoder: "beam4_nlm" } as const;
    render(<I18nProvider><StudioDeployment agent={{...agent, draft}}
      settings={settings} onExit={vi.fn()} onUnauthorized={vi.fn()} onDirtyChange={vi.fn()} /></I18nProvider>);
    expect(await screen.findByText("ASR · Triton + TensorRT FP16 · C · Beam 4 + NLM86M")).toBeTruthy();
  });

  it("never sends a public publish or changes channel versions for the isolated SIP pilot", async () => {
    const pilot = {...saved, active: true, version: 2, agentRevision: 7, workflowRevision: 3,
      reserve900: true, versions: [{...first, version: 2}]};
    const writes: string[] = [];
    const tools = ["book","cancel","suggest","lookup","change"].map(n => "reserve.desk." + n);
    stub((path, init) => {
      if (path === root) return json(pilot);
      writes.push(path);
      const body = JSON.parse(String(init.body));
      expect(body).toMatchObject({agentRevision:7, workflowRevision:3, mode:"workflow", useLlm:false, allowTools:true});
      if (path === root + "/reserve-900/validate")
        return json({valid:true, scope:"private-sip-900", tools, validationId:"private-proof", issues:[]});
      if (path === root + "/reserve-900/publish" && body.validationId === "private-proof")
        return json({...pilot, versions: [{...first, version:3, agentRevision:7, workflowRevision:3,
          usesTools:true, name:"Ani · NURI Test · Private SIP 900"}, ...pilot.versions]});
      throw new Error("Unexpected release mutation");
    });
    mount();
    await screen.findByText("Private test calls · Viva 900");
    expect(screen.queryByRole("button", {name:"Publish version"})).toBeNull();
    click("Validate Viva 900 only");
    await screen.findByText("Ready to publish");
    click("Publish only to Viva 900");
    expect(screen.getByRole("dialog").textContent).toContain("Public channels stay on v2");
    confirm("Publish only to Viva 900");
    await screen.findByText("Ani v3 published for Viva 900 only");
    expect(screen.queryByRole("button", {name:"Switch to this version"})).toBeNull();
    expect(writes).toEqual([root+"/reserve-900/validate", root+"/reserve-900/publish"]);
  });

  it("rejects a generic validation receipt on the SIP-only panel", async () => {
    stub(path => path === root ? json({...saved, active:true, version:2, reserve900:true}) :
      json({valid:true, tools:[], issues:[], validationId:"public-proof"}));
    mount();
    await screen.findByText("Private test calls · Viva 900");
    click("Validate Viva 900 only");
    await screen.findByText("Review these items before publishing.");
    expect(button("Publish only to Viva 900").hasAttribute("disabled")).toBe(true);
  });

  it("validates Workflow + LLM without enabling tools or publishing", async () => {
    const writes: unknown[] = [];
    stub((path, init) => {
      if (path === root) return json(empty);
      if (path === root + "/validate") {
        writes.push(JSON.parse(String(init.body)));
        return json({ valid:true, issues:[], tools:[], validationId:"ready", externalProvider:"openrouter" });
      }
      throw new Error("Unexpected release mutation");
    });
    mount();
    fireEvent.change(await screen.findByLabelText("Conversation mode"), {target:{value:"hybrid"}});
    click("Validate");
    await waitFor(() => expect(writes).toEqual([expect.objectContaining({
      mode:"workflow", useLlm:true, allowTools:false,
    })]));
  });

  it("enters from a saved agent without publishing, then returns to its draft", async () => {
    const api = stub(path => {
      if (path === "/api/companies/7/agent-studio/companies") return json([{id:7,name:"Home"}]);
      if (path === base) return json([agent]);
      if (path === root) return json(empty);
      return json({}, 404);
    });
    render(<I18nProvider><AgentStudioPage settings={settings} onUnauthorized={vi.fn()} /></I18nProvider>);
    fireEvent.click(await screen.findByRole("button", {name:"Deployment"}));
    await screen.findByText("Unpublished");
    expect(api.mock.calls.every(([,init]) => !init?.method || init.method === "GET")).toBe(true);
    click("Back to agent");
    expect(button("Deployment")).toBeTruthy();
  });

  it("ties publication to reviewed revisions and validation, then starts paused", async () => {
    const writes: unknown[] = [];
    stub((path, init) => {
      if (path === root) return json(empty);
      writes.push(JSON.parse(String(init.body)));
      if (path === root + "/validate") return json({
        valid: true, issues: [], validationId: "approval", externalProvider: null, tools: ["availability"], knowledgeCount: 1,
      });
      if (path === root + "/publish") return json(saved);
      return json({}, 404);
    });
    mount();
    await screen.findByText("Unpublished");
    expect(button("Publish version").hasAttribute("disabled")).toBe(true);
    click("Validate");
    await screen.findByText("Ready to publish");
    fireEvent.click(screen.getByLabelText("Live API actions"));
    expect(button("Publish version").hasAttribute("disabled")).toBe(true);
    click("Validate");
    await screen.findByText("availability");
    click("Publish version");
    expect(writes).toHaveLength(2);
    confirm("Publish version");
    await screen.findByText("Paused · v1");
    const candidate = {agentRevision:5, workflowRevision:4, revision:0, mode:"workflow", useLlm:false, allowTools:true};
    expect(writes).toEqual([{...candidate,allowTools:false}, candidate, {...candidate,validationId:"approval"}]);
    expect(button("Activate").hasAttribute("disabled")).toBe(true);
  });

  it("shows blocked checks, clears stale approvals and reloads without an automatic retry", async () => {
    let count = 0;
    stub(path => path === root ? json(empty) : ++count === 1
      ? json({valid:false,issues:["endpoint_denied"],externalProvider:null,tools:[],knowledgeCount:0})
      : json({code:"stale_revision"},412));
    mount();
    await screen.findByText("Unpublished");
    click("Validate");
    await screen.findByText("The server has not approved this destination.");
    expect(button("Publish version").hasAttribute("disabled")).toBe(true);
    click("Validate");
    await screen.findByText("The configuration has changed. Reload and validate again.");
    expect(button("Validate").hasAttribute("disabled")).toBe(true);
    click("Reload");
    await screen.findByText("Unpublished");
    expect(count).toBe(2);
  });

  it("checks exact origins and provides a public embed without the server key", async () => {
    vi.stubGlobal("location", new URL("https://console.test/agent-studio"));
    const writes: unknown[] = [];
    const configured = {...saved, hasKey:true};
    stub((path, init) => {
      if (path === root) return json(configured);
      if (path !== root + "/channels") return json({}, 404);
      const payload = JSON.parse(String(init.body));
      writes.push(payload);
      return json({...configured,...payload, revision:2});
    });
    const {onDirtyChange} = mount();
    await screen.findByText("Paused · v1");
    click("Channels");
    fireEvent.click(screen.getByLabelText("Web widget"));
    const sites = screen.getByLabelText(/Allowed websites/);
    for (const value of ["http://client.test","https://*.test","https://client.test/path","https://user@client.test",
      "https://127.0.0.1", "https://client.test:0", "https://[::1]",
      "https://client.test?token=hidden",Array.from({length:21},(_, i) => "https://" + i + ".test").join("\n")]) {
      fireEvent.change(sites, {target:{value}});
      expect(button("Save channels").hasAttribute("disabled")).toBe(true);
    }
    fireEvent.change(sites, {target:{value:"https://Client.test/\nhttps://client.test"}});
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByDisplayValue(/<script defer/).textContent).toBe(
      '<script defer src="https://console.test/studio-widget.js" data-api="https://studio.test" data-agent="' + saved.publicId + '"></script>');
    click("Save channels");
    await screen.findByText("Changes saved.");
    expect(writes).toEqual([{revision:1,apiEnabled:false,widgetEnabled:true,origins:["https://client.test"]}]);
    expect(button("Activate").hasAttribute("disabled")).toBe(false);
  });

  it("issues a key once, prompts before rotation/revocation and clears visible credentials on tenant change", async () => {
    let rev = 1;
    const api = stub(path => {
      if (path === root) return json(saved);
      if (path === root + "/key") return json({deployment:{...saved, revision:++rev, hasKey:true},key:"single-use-" + rev});
      if (path === root + "/revoke-key") return json({...saved,revision:++rev});
      return json({},404);
    });
    const {switchTo} = mount();
    await screen.findByText("Paused · v1");
    click("Channels");
    click("Create API key");
    await screen.findByDisplayValue("single-use-2");
    expect(JSON.stringify(localStorage)).not.toContain("single-use-2");
    click("I saved the key");
    expect(screen.queryByDisplayValue("single-use-2")).toBeNull();
    click("Revoke API key");
    confirm("Cancel");
    expect(api).toHaveBeenCalledTimes(2);
    click("Rotate API key");
    confirm("Rotate API key");
    await screen.findByDisplayValue("single-use-3");
    switchTo({...settings,companyId:"8"});
    expect(screen.queryByDisplayValue("single-use-3")).toBeNull();
    expect(api).toHaveBeenCalledTimes(3);
  });

  it("uses the latest revision when activating, pausing and switching published versions", async () => {
    const two = {...saved, version:2, apiEnabled:true, hasKey:true, versions:[{...first,version:2},first]};
    const writes: unknown[] = [];
    stub((path, init) => {
      if (path === root) return json(two);
      writes.push([path.slice(root.length), JSON.parse(String(init.body))]);
      return json({...two, active:path.endsWith("activate"), version:path.endsWith("rollback") ? 1 : 2, revision:writes.length+1});
    });
    mount();
    await screen.findByText("Paused · v2");
    click("Activate"); confirm("Activate");
    await screen.findByText("Active · v2");
    click("Pause"); confirm("Pause");
    await screen.findByText("Paused · v2");
    click("Switch to this version"); confirm("Switch to this version");
    await screen.findByText("Paused · v1");
    expect(writes).toEqual([["/activate",{revision:1}],["/pause",{revision:2}],["/rollback",{revision:3,version:1}]]);
  });

  it("loads analytics and paged transcripts on demand, excluding tool internals", async () => {
    const row = {id:"test-id",version:1,channel:"widget",language:"hy",status:"completed",turns:1,startedAt:stamp,updatedAt:stamp};
    const api = stub(path => {
      if (path === root) return json(saved);
      if (path === root + "/conversations/test-id") return json({conversation:row,messages:[
        {role:"visitor", text:"Բարեւ ձեզ", at:stamp, latencyMs:0},
        {role:"tool", text:"server-only", at:stamp, latencyMs:0},
        {role:"agent", text:"Hello", at:stamp, latencyMs:200},
      ]});
      if (path.startsWith(root + "/conversations?offset=")) return json({
        total:26,completed:22,active:4,averageTurns:3.5,averageLatencyMs:320,items:[row],
      });
      return json({},404);
    });
    mount();
    await screen.findByText("Paused · v1");
    expect(api).toHaveBeenCalledTimes(1);
    click("Conversations");
    await screen.findByText("320 ms");
    fireEvent.click(screen.getByRole("button",{name:/Web widget/}));
    await screen.findByText("Բարեւ ձեզ");
    expect(screen.getByText("Hello")).toBeTruthy();
    expect(screen.queryByText("server-only")).toBeNull();
    click("Next");
    await screen.findByText("2 / 2");
    expect(screen.queryByText("Hello")).toBeNull();
    expect(String(api.mock.calls.at(-1)?.[0])).toContain("/conversations?offset=25&limit=25");
  });

  describe("conversation metrics", () => {
    const apiCall = {id:"a", version:1, channel:"api", language:"hy", status:"completed",
      turns:3, startedAt:stamp, updatedAt:stamp};
    const widget = {...apiCall, id:"b", version:2, channel:"widget", status:"closed", turns:2,
      startedAt:"2026-01-01T12:00:00Z"};
    const message = (role: string, text: string, latencyMs: number) => ({role, text, latencyMs, at:stamp});
    const opening = message("agent", "Welcome", 0);
    const visitor = message("visitor", "Question", 0);
    const reply = (ms: number) => message("agent", "Reply " + ms, ms);
    const measured = {waitMs:1450, silenceMs:600, recognitionMs:285, llmMs:337,
      synthesisMs:480, streamed:true, cached:false};
    const firstDetail = () => json({conversation:apiCall, messages:[
      opening, visitor, reply(0), visitor, message("tool", "private", 9000), reply(100), visitor, reply(202),
    ]});
    const totals = {"Total conversations":"12", "In progress":"2", Completed:"10", "Average turns":"3.5", "Average response":"320 ms"};
    function stats() {
      const cards = document.querySelectorAll("dl.sd-stats");
      expect(cards).toHaveLength(1);
      return Object.fromEntries([...cards[0].querySelectorAll("dt")].map(term =>
        [term.textContent, term.nextElementSibling?.textContent]));
    }
    async function open(firstResponse: () => Response | Promise<Response> = firstDetail) {
      stub(path => {
        if (path === root) return json(saved);
        if (path.startsWith(root + "/conversations?")) return json({
          total:12, active:2, completed:10, averageTurns:3.5, averageLatencyMs:320, items:[apiCall, widget],
        });
        if (path === root + "/conversations/a") return firstResponse();
        if (path === root + "/conversations/b") return json({
          conversation:widget, messages:[opening, visitor, reply(25), visitor, reply(56)],
        });
        return json({}, 404);
      });
      mount();
      await screen.findByText("Paused · v1");
      click("Conversations");
      await screen.findByText("320 ms");
    }
    const select = (name: RegExp) => fireEvent.click(screen.getByRole("button", {name}));

    it("uses measured voice waits, keeps processing separate and shows overlapping stages", async () => {
      await open(() => json({conversation:apiCall, messages:[
        {...opening, voiceTiming:measured}, {...visitor, voiceTiming:measured},
        {...reply(360), voiceTiming:measured}, visitor, reply(120), visitor,
        {...reply(0), voiceTiming:{...measured, waitMs:950, llmMs:null, synthesisMs:0, streamed:false, cached:true}},
      ]}));
      select(/API · v1/);
      await screen.findByText("Reply 360");
      expect(stats()).toEqual({Status:"Completed", Turns:"3", "Average wait":"1200 ms",
        "Shortest wait":"950 ms", "Longest wait":"1450 ms"});
      expect(screen.getByText("Replies with wait times 2 / 3")).toBeTruthy();
      expect(screen.getByText("Average processing 160 ms")).toBeTruthy();
      expect(screen.getByText(/excludes carrier and handset delays/)).toBeTruthy();
      expect(screen.getByText(/· Processing 120 ms/)).toBeTruthy();
      const first = screen.getByText("Wait 1450 ms · Processing 360 ms");
      fireEvent.click(first);
      const stages = within(first.closest("details")!);
      for (const [name, ms] of [["End-of-speech pause","600 ms"], ["ASR after capture · streaming","285 ms"],
        ["Language model (LLM)","337 ms"], ["Voice startup (TTS)","480 ms"]]) {
        expect(stages.getByText(name).nextElementSibling?.textContent).toBe(ms);
      }
      const cached = screen.getByText("Wait 950 ms · Processing 0 ms");
      fireEvent.click(cached);
      const details = within(cached.closest("details")!);
      expect(details.getByText("Voice startup (TTS) · cached").nextElementSibling?.textContent).toBe("0 ms");
      expect(details.getByText("Language model (LLM)").nextElementSibling?.textContent).toBe("Not used");
      expect(details.queryByText(/streaming/)).toBeNull();
      select(/Web widget · v2/);
      await screen.findByText("Reply 56");
      expect(stats()["Average response"]).toBe("40 ms");
      expect(screen.queryByText(/Replies with wait times/)).toBeNull();
      expect(screen.queryByText(/Average wait/)).toBeNull();
    });

    it("separates the chosen pause and the recovery interval from the successful wait", async () => {
      await open(() => json({conversation:apiCall, messages:[
        opening, visitor, {...reply(103), voiceTiming:{...measured, waitMs:1911, silenceMs:598, streamed:false,
          endpoint:{targetMs:600, reason:"buffered", retries:1, recoveryMs:7437}}},
        visitor, {...reply(104), voiceTiming:{...measured, silenceMs:109,
          endpoint:{targetMs:100, reason:"question", retries:0}}},
        visitor, {...reply(105), voiceTiming:{...measured, waitMs:1451}},
      ]}));
      select(/API · v1/);
      await screen.findByText("Reply 103");
      expect(stats()["Average wait"]).toBe("1604 ms");
      const summary = screen.getByText("Wait 1911 ms · Processing 103 ms · Retries 1");
      fireEvent.click(summary);
      const detail = within(summary.closest("details")!);
      expect(detail.getByText("End-of-speech pause").nextElementSibling?.textContent).toBe("598 ms");
      expect(detail.getByText("Pause target · Buffered audio").nextElementSibling?.textContent).toBe("600 ms");
      expect(detail.getByText("First failed capture to reply").nextElementSibling?.textContent).toBe("7437 ms");
      expect(detail.getByText(/includes any repeat prompts and caller speech/)).toBeTruthy();
      const next = within(screen.getByText("Wait 1450 ms · Processing 104 ms").closest("details")!);
      expect(next.getByText("Pause target · Complete question").nextElementSibling?.textContent).toBe("100 ms");
      expect(next.queryByText(/Retries|failed capture/)).toBeNull();
      const earlier = within(screen.getByText("Wait 1451 ms · Processing 105 ms").closest("details")!);
      expect(earlier.queryByText(/Pause target|Retries|failed capture/)).toBeNull();
    });

    it("preserves real measurements when optional detector details are missing or malformed", async () => {
      const invalid = [
        {reason:"constructor", targetMs:600, retries:0},
        {reason:"question", targetMs:-1, retries:1},
        {reason:"short", targetMs:600, retries:50},
      ];
      await open(() => json({conversation:apiCall, messages:[opening, ...invalid.flatMap((endpoint, i) =>
        [visitor, {...reply(i), voiceTiming:{...measured, endpoint}}])]}));
      select(/API · v1/);
      await screen.findByText("Reply 2");
      expect(stats()["Average wait"]).toBe("1450 ms");
      expect(screen.queryByText(/Pause target|Retries|failed capture/)).toBeNull();
    });

    it("ignores invalid voice measurements and accepts omitted model time", async () => {
      const invalid = [{waitMs:0}, {waitMs:"1500"}, {waitMs:10.4}, {waitMs:1800001}, {recognitionMs:undefined},
        {recognitionMs:1500}, {silenceMs:-1}, {synthesisMs:null}, {llmMs:-20}, {streamed:"true"}, {cached:1}, {cached:true}];
      const turns = invalid.length + 1;
      await open(() => json({conversation:{...apiCall, turns}, messages:[
        opening, ...invalid.flatMap((bad, i) => [visitor, {...reply(i), voiceTiming:{...measured, ...bad}}]),
        visitor, {...reply(99), voiceTiming:{...measured, llmMs:undefined}},
      ]}));
      select(/API · v1/);
      await screen.findByText("Reply 99");
      expect(stats()["Average wait"]).toBe("1450 ms");
      expect(screen.getByText("Replies with wait times 1 / " + turns)).toBeTruthy();
      expect(document.querySelectorAll(".sd-reply-timing")).toHaveLength(1);
      expect(screen.getByText("Not used")).toBeTruthy();
    });

    it.each([
      ["ru", "Диалоги", "Среднее ожидание", "мс", "Языковая модель (LLM)"],
      ["hy", "Զրույցներ", "Սպասման միջին ժամանակ", "մվ", "Լեզվային մոդել (LLM)"],
    ])("localizes measured replies in %s", async (locale, tab, average, unit, model) => {
      localStorage.setItem(LOCALE_STORAGE_KEY, locale);
      stub(path => {
        if (path === root) return json(saved);
        if (path.startsWith(root + "/conversations?")) return json({total:1, items:[apiCall]});
        return json({conversation:{...apiCall, turns:1}, messages:[opening, visitor, {...reply(399), voiceTiming:measured}]});
      });
      mount();
      fireEvent.click(await screen.findByRole("button", {name:tab}));
      fireEvent.click(await screen.findByRole("button", {name:/API · v1/}));
      await screen.findByText("Reply 399");
      expect(stats()[average]).toBe("1450 " + unit);
      expect(screen.getByText(model).nextElementSibling?.textContent).toBe("337 " + unit);
    });

    it("switches from totals to the selected call's timings and restores totals on reset", async () => {
      await open();
      expect(stats()).toEqual(totals);
      select(/API · v1/);
      await screen.findByText("Reply 202");
      const heading = () => screen.getByRole("heading", {name:/Selected conversation/}).textContent;
      const initial = heading();
      expect(initial).toContain("2026");
      // 302 / 3 rounds down to 100. A genuine zero is a sample, unlike the greeting.
      expect(stats()).toEqual({Status:"Completed", Turns:"3", "Average response":"100 ms",
        "Fastest response":"0 ms", "Slowest response":"202 ms"});
      select(/Web widget · v2/);
      await screen.findByText("Reply 56");
      expect(heading()).not.toEqual(initial);
      expect(stats()).toEqual({Status:"Closed", Turns:"2", "Average response":"40 ms",
        "Fastest response":"25 ms", "Slowest response":"56 ms"});
      click("All conversations");
      await screen.findByText("320 ms");
      expect(stats()).toEqual(totals);
      expect(screen.queryByText("Reply 56")).toBeNull();
      expect(screen.queryByRole("heading", {name:/Selected conversation/})).toBeNull();
    });

    it.each([0, 3])("does not invent timings for greeting-only or incomplete transcripts (%i turns)", async turns => {
      await open(() => json({conversation:{...apiCall, turns}, messages:turns ? [opening, visitor, reply(17)] : [opening]}));
      select(/API · v1/);
      await screen.findByText("Welcome");
      expect(stats()).toEqual({Status:"Completed", Turns:String(turns), "Average response":"—",
        "Fastest response":"—", "Slowest response":"—"});
    });

    it("reloads the selected conversation and updates the row as a live call ends", async () => {
      let ended = false;
      await open(() => ended ? firstDetail() : json({
        conversation:{...apiCall, status:"waiting", turns:1}, messages:[opening, visitor, reply(42)],
      }));
      select(/API · v1/);
      await screen.findByText("Reply 42");
      expect(stats()["Average response"]).toBe("42 ms");
      expect(screen.getByRole("button", {name:/API · v1.*Turns 1\s*Waiting/})).toBeTruthy();
      ended = true;
      click("Reload");
      await screen.findByText("Reply 202");
      expect(screen.getByRole("button", {name:/API · v1.*Turns 3\s*Completed/})).toBeTruthy();
      expect(stats()["Average response"]).toBe("100 ms");
      expect(stats().Status).toBe("Completed");
    });

    it("ignores an older transcript that arrives after a different call was selected", async () => {
      let delayed!: (response: Response) => void;
      await open(() => new Promise<Response>(resolve => { delayed = resolve; }));
      select(/API · v1/);
      await waitFor(() => expect(delayed).toBeDefined());
      select(/Web widget · v2/);
      await screen.findByText("Reply 56");
      await act(async () => delayed(firstDetail()));
      expect(stats()["Average response"]).toBe("40 ms");
      expect(screen.queryByText("Reply 202")).toBeNull();
      expect(screen.getByText("Reply 56")).toBeTruthy();
    });
  });

  it("rejects non-admin and cross-company calls before sending, and delegates an expired login", async () => {
    const api = stub(() => json({},401));
    const restricted = {...settings, userRole:"User"};
    const {switchTo,onUnauthorized} = mount(restricted);
    for (const session of [restricted,{...settings, companyId:"8"}]) {
      expect(() => studioDeploymentApi(session,agent).get(new AbortController().signal)).toThrow("invalid_company");
    }
    expect(api).not.toHaveBeenCalled();
    switchTo(settings);
    await waitFor(() => expect(onUnauthorized).toHaveBeenCalledOnce());
    expect(api).toHaveBeenCalledOnce();
  });

  it.each([["ru","Каналы"],["hy","Ալիքներ"]])("localizes deployment controls in %s", async (locale, title) => {
    localStorage.setItem(LOCALE_STORAGE_KEY,locale);
    stub(() => json(saved));
    mount();
    expect(await screen.findByRole("button",{name:title})).toBeTruthy();
  });
});

describe("Agent Studio incoming calls", () => {
  const src = root + "/call-sources";
  const blank = (provider: string) => ({
    provider, state: "free", version: 0, enabled: false, line: "", language: "",
    hasKey: false, hasPassword: false, published: false,
  });
  const route = { ...blank("sip"), state: "assigned", version: 2, published: true,
    hasKey: true, hasPassword: true, language: "en", line: "+123", accountId: "trusted-account" };
  const active = { ...saved, active: true, apiEnabled: true, hasKey: true };
  const waitButton = (name: string) => screen.findByRole("button", {name}, {timeout: 15000});
  const option = (name: RegExp) => screen.getByRole("button", {name});

  it("assigns shared accounts without accepting provider credentials", async () => {
    const writes: object[] = [];
    const shared = {...blank("telegram-voice"), configured:true, line:"12345",version:2};
    stub((path, init) => {
      if (path === root) return json(active);
      if (path === src) return json([blank("sip"), blank("messenger-live"), shared]);
      if (path === src+"/telegram-voice") {
        writes.push(JSON.parse(String(init.body)));
        return json({...shared,version:3,state:"assigned",published:true,hasKey:true,hasPassword:true});
      }
      return json({},404);
    });
    mount();
    fireEvent.click(await waitButton("Call sources"));
    await waitButton("Assign to agent");
    fireEvent.click(option(/Facebook Messenger/));
    expect(screen.getByRole("link", {name:"Configure in Voice Connectors"}).getAttribute("href"))
      .toBe("/admin/voice-connectors?source=messenger-live");
    fireEvent.click(option(/Telegram/));
    expect(screen.queryByLabelText("PBX media password")).toBeNull();
    fireEvent.change(screen.getByLabelText("This agent’s API key"), {target:{value:"test-only"}});
    click("Assign to agent");
    await waitButton("Check connection");
    expect(writes).toEqual([{action:"save",version:2,revision:1,language:"en",studioKey:"test-only"}]);
  }, 45000);

  it("selects the PBX on a saved agent and assigns a draft without enabling or uploading", async () => {
    const writes: string[] = [];
    stub((path, init) => {
      if (path === "/api/companies/7/agent-studio/companies") return json([{id:7,name:"Home"}]);
      if (path === base) return json([agent]);
      if (path === root) return json(empty);
      if (path === src) return json([blank("sip"), blank("asterisk-live")]);
      if (init.method === "POST") {
        writes.push(path);
        expect(JSON.parse(String(init.body))).toEqual({action:"save",revision:0,version:0,line:"101",language:"en"});
        return json({...blank("asterisk-live"), state:"assigned", version:1, line:"101", language:"en"});
      }
      return json({},404);
    });
    render(<I18nProvider><AgentStudioPage settings={settings} onUnauthorized={vi.fn()} /></I18nProvider>);
    fireEvent.click(await waitButton("Call sources"));
    await waitButton("Assign to agent");
    fireEvent.click(option(/Asterisk \/ FreePBX/));
    fireEvent.change(screen.getByLabelText("Extension or queue (optional)"), {target:{value:"101"}});
    expect(writes).toEqual([]);
    click("Assign to agent");
    expect((await waitButton("Enable forwarding")).hasAttribute("disabled")).toBe(true);
    expect(button("Check connection").hasAttribute("disabled")).toBe(true);
    expect(writes).toEqual([src+"/asterisk-live"]);
    expect(screen.queryByText("Upload recording")).toBeNull();
  }, 45000);

  it("registers a Viva account separately and forwards only after a live confirmation", async () => {
    const writes: Record<string, unknown>[] = [];
    const free = {...blank("sip-account"), gatewayConfigured: true, registration:"off"};
    const sip = {preset:"viva", username:"ani", server:"pilot.pbx.viva.am", extension:"900",
      operator:"101", transport:"udp", port:5060, maxCalls:1};
    const assigned = {...free, state:"assigned", sip, published:true, language:"en", hasKey:true, hasPassword:true};
    stub((path, init) => {
      if (path === root) return json(active);
      if (path === src) return json([blank("sip"), blank("asterisk-live"), free]);
      if (path === src+"/sip-account") {
        const body = JSON.parse(String(init.body));
        writes.push(body);
        return json({...assigned,version:writes.length,enabled:body.action==="enable",
          registration:body.action==="save"?"off":"registered",status:body.action==="save"?null:"ready"});
      }
      return json({}, 404);
    });
    mount();
    fireEvent.click(await waitButton("Call sources"));
    await waitButton("Assign to agent");
    const fill = (title:string,value:string) => fireEvent.change(screen.getByLabelText(title),{target:{value}});
    fill("SIP login","ani@pilot.pbx.viva.am");
    expect((screen.getByLabelText("SIP server") as HTMLInputElement).value).toBe("pilot.pbx.viva.am");
    fill("SIP password","SyntheticPass1!");
    fill("This agent’s API key","studio-test-only");
    fill("Agent extension","900");
    fill("Operator extension (optional)","101");
    click("Assign to agent");
    await waitButton("Test registration");
    expect((screen.getByLabelText("SIP password") as HTMLInputElement).value).toBe("");
    expect(screen.queryByRole("button",{name:"Enable forwarding"})).toBeNull();
    click("Test registration");
    expect(writes).toHaveLength(1);
    confirm("Test registration");
    await waitButton("Enable forwarding");
    expect(writes[1]).toEqual({action:"test",version:1,revision:1});
    click("Enable forwarding");
    expect(writes).toHaveLength(2);
    confirm("Enable forwarding");
    await waitFor(()=>expect(writes[2]).toEqual({action:"enable",version:2,revision:1}));
    expect(JSON.stringify(writes.slice(1))).not.toContain("SyntheticPass1!");
  }, 45000);

  it("requires a check then confirmation and sends the selected SIP version without passwords", async () => {
    const writes: unknown[] = [];
    stub((path, init) => {
      if (path === root) return json(active);
      if (path === src) return json([route, blank("asterisk-live")]);
      if (path === src + "/sip") {
        const body = JSON.parse(String(init.body));
        writes.push(body);
        return json({...route, status:"ready", testedAt:new Date().toISOString(),
          enabled:body.action==="enable", version:body.action==="enable"?3:2});
      }
      return json({},404);
    });
    mount();
    fireEvent.click(await waitButton("Call sources"));
    expect((await waitButton("Enable forwarding")).hasAttribute("disabled")).toBe(true);
    expect((screen.getByLabelText("This agent’s API key") as HTMLInputElement).value).toBe("");
    click("Check connection");
    await waitFor(() => expect(button("Enable forwarding").hasAttribute("disabled")).toBe(false), {timeout:10000});
    click("Enable forwarding");
    expect(writes).toEqual([{action:"test",version:2,revision:1}]);
    confirm("Enable forwarding");
    await waitButton("Disable forwarding");
    expect(writes).toEqual([{action:"test",version:2,revision:1},{action:"enable",version:2,revision:1}]);
  }, 45000);

  it("does not redirect an active source assigned to another agent", async () => {
    const mock = stub(path => path===root ? json(active) :
      json([{...blank("sip"),state:"occupied",enabled:true},blank("asterisk-live")]));
    mount();
    fireEvent.click(await waitButton("Call sources"));
    await screen.findByText(/already forwards calls/, {}, {timeout:15000});
    expect(screen.queryByRole("button",{name:"Reassign source"})).toBeNull();
    expect(mock.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
  }, 45000);
});

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import source from "../public/studio-widget.js?raw";

// Run the exact classic script that is copied into dist, with no React and no server.
const agent = "4c10f795-a2be-4fa5-9353-2240095e7f77";
const api = "https://api.example.test";
const base = api + "/api/studio-live/" + agent;
const info = { name: "Branch assistant", languages: ["en", "ru", "hy"], defaultLanguage: "en",
  version: 7, externalProvider: "Example AI", usesTools: true };
const session = { sessionId: "chat-1", sessionToken: "memory-only-token", language: "en",
  turn: 0, messages: ["Hello"], actions: [], status: "waiting" };
const request = vi.fn<typeof fetch>();
const reply = (data: unknown, status = 200) =>
  request.mockResolvedValueOnce(new Response(status === 204 ? null : JSON.stringify(data), {status}));
let root: ShadowRoot;
const find = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
function button(text: string) {
  const match = [...root.querySelectorAll("button")].find(b => b.textContent === text || b.getAttribute("aria-label") === text);
  if (!match) throw new Error("Missing button " + text);
  return match;
}
const flush = async () => { await new Promise(resolve => setTimeout(resolve, 0)); };
const body = (index: number) => JSON.parse(String(request.mock.calls[index][1]?.body));
function embed(data = {}) {
  const script = document.createElement("script");
  Object.assign(script.dataset, { api, agent, lang:"en" }, data);
  script.nonce = "style-nonce";
  const current = vi.spyOn(document, "currentScript", "get").mockReturnValue(script);
  try { new Function(source)(); } finally { current.mockRestore(); }
  root = document.querySelector("[data-satisfai-chat]")?.shadowRoot as ShadowRoot;
}
function draft(value: string) {
  const input = find<HTMLTextAreaElement>("textarea");
  input.value = value;
  input.dispatchEvent(new Event("input"));
  return input;
}
async function start(overrides = {}) {
  embed();
  reply(info);
  button("Chat with us").click();
  await flush();
  reply({...session,...overrides});
  find("input").click();
  button("Start chat").click();
  await flush();
}

beforeEach(() => {
  request.mockReset().mockRejectedValue(new Error("No fixture"));
  vi.stubGlobal("fetch", request);
});
afterEach(() => {
  window.dispatchEvent(new Event("pagehide"));
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("embeddable Agent Studio chat", () => {
  it("loads public info only on open and requires informed consent for this language and release", async () => {
    embed({lang:"hy"});
    embed();
    expect(document.querySelectorAll("[data-satisfai-chat]")).toHaveLength(1);
    expect(document.querySelector("button")).toBeNull();
    expect(find<HTMLStyleElement>("style").nonce).toBe("style-nonce");
    expect(request).not.toHaveBeenCalled();
    reply(info);
    button("Գրել մեզ").click();
    await flush();
    expect(request).toHaveBeenCalledWith(base+"/info", expect.objectContaining({
      method:"GET", credentials:"omit", referrerPolicy:"no-referrer", redirect:"error", headers:{} }));
    expect(root.textContent).toContain("Example AI");
    expect(button("Սկսել զրույցը").disabled).toBe(true);
    find("input").click();
    const language = find<HTMLSelectElement>("select");
    language.value = "ru";
    language.dispatchEvent(new Event("change"));
    expect(button("Начать чат").disabled).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
    reply({ ...session, language:"ru" });
    find("input").click();
    button("Начать чат").click();
    await flush();
    expect(request.mock.calls[1][0]).toBe(base+"/start");
    expect(body(1)).toEqual({ requestId:expect.stringMatching(/^[a-f0-9-]{36}$/), language:"ru", version:7, consent:true });
    expect(request.mock.calls[1][1]?.headers).toEqual({"Content-Type":"application/json"});
  });

  it("renders untrusted content literally, supports keyboard use and drops credentials on end", async () => {
    await start({ messages:["<img src=x onerror=evil()>"] });
    expect(find("[role=log]").textContent).toContain("<img src=x onerror=evil()>");
    expect(root.querySelector("img")).toBeNull();
    expect(root.innerHTML).not.toContain(session.sessionToken);
    const field = draft("  Hello there  ");
    for (const options of [{ shiftKey:true }, { isComposing:true }])
      field.dispatchEvent(new KeyboardEvent("keydown", {key:"Enter", ...options}));
    expect(request).toHaveBeenCalledTimes(2);
    reply({ ...session, turn:1, messages:["One answer"] });
    const send = button("Send message");
    field.dispatchEvent(new KeyboardEvent("keydown", { key:"Enter" }));
    send.click();
    await flush();
    expect(request).toHaveBeenCalledTimes(3);
    expect(request.mock.calls[2][0]).toBe(base+"/turn");
    expect(body(2)).toEqual({ requestId:expect.any(String),sessionId:"chat-1",turn:0,text:"Hello there" });
    expect(request.mock.calls[2][1]?.headers).toEqual({"Content-Type":"application/json", "X-Studio-Session":session.sessionToken});
    expect(find("[role=log]").textContent).toContain("One answer");
    find("textarea").dispatchEvent(new KeyboardEvent("keydown", {key:"Escape", bubbles:true}));
    expect(find("[role=dialog]").hidden).toBe(true);
    button("Chat with us").click();
    expect(request).toHaveBeenCalledTimes(3);
    reply(null,204);
    button("End chat").click();
    await flush();
    expect(request.mock.calls[3][0]).toBe(base+"/close");
    expect(body(3)).toMatchObject({ sessionId:"chat-1",turn:1 });
    expect(request.mock.calls[3][1]?.headers).toEqual({"Content-Type":"application/json", "X-Studio-Session":session.sessionToken});
    expect(root.querySelector("textarea")).toBeNull();
    reply(info);
    button("New chat").click();
    await flush();
    expect(request.mock.calls[4][1]?.headers).toEqual({});
    expect(find("[role=log]").textContent).toBe("");
    expect(button("Start chat").disabled).toBe(true);
  });

  it("follows the server language for confirmations, action warnings and the composer", async () => {
    await start();
    draft("Հեռախոսս չի միանում");
    reply({ ...session, turn:1, language:"hy", messages:["Հաստատո՞ւմ եք։"], actions:["accepted","declined"] });
    button("Send message").click();
    await flush();
    expect(find("textarea").getAttribute("placeholder")).toBe("Գրեք հաղորդագրություն");
    expect(button("Մերժել")).toBeTruthy();
    reply({ ...session, turn:2, language:"hy", messages:["Հա՞յտ"], actions:["execute","cancel"] });
    button("Հաստատել").click();
    await flush();
    expect(body(3).action).toBe("accepted");
    expect(button("Ուղարկել հարցումը")).toBeTruthy();
    expect(find(".warning").textContent).toContain("Հաստատելուց առաջ");
  });

  it("makes tool calls explicit, retries only with the same id and never retries uncertain actions", async () => {
    await start({actions:["accepted","declined","mockTool"]});
    expect(root.textContent).not.toContain("mockTool");
    reply({...session, turn:1, actions:["execute","cancel"]});
    button("Confirm").click();
    await flush();
    expect(body(2).action).toBe("accepted");
    expect(find(".warning").textContent).toContain("Outside a simulation");
    expect(find(".warning").textContent).toContain("real change");
    expect(root.querySelector("textarea")).toBeNull();
    button("Minimize chat").click();
    button("Chat with us").click();
    expect(root.activeElement).toBe(find("[role=log]"));
    request.mockRejectedValueOnce(new TypeError("Network failure"));
    button("Send request").click();
    await flush();
    expect(request).toHaveBeenCalledTimes(4);
    expect(body(3).action).toBe("execute");
    expect(body(3).requestId).not.toBe(body(2).requestId);
    expect(find("[role=status]").textContent).toContain("Check with the organization");
    reply({code:"action_uncertain"},409);
    button("Try again").click();
    await flush();
    expect(body(4)).toEqual(body(3));
    expect(root.textContent).not.toContain("Try again");
    expect(root.textContent).not.toContain("Send request");
    expect(find("[role=status]").textContent).toContain("Check with the organization");
    expect(request).toHaveBeenCalledTimes(5);
  });

  it("cancels an external operation without executing and respects a terminal reply", async () => {
    await start({ actions:["execute", "cancel"] });
    reply({ ...session, turn:1, status:"completed", language:"hy", messages:["Շնորհակալություն"] });
    button("Cancel").click();
    await flush();
    expect(body(2).action).toBe("cancel");
    expect(find("[role=log] p:last-child").lang).toBe("hy");
    expect(find("[role=status]").textContent).toBe("Զրույցն ավարտված է");
    expect(root.querySelector("textarea")).toBeNull();
    expect(request).toHaveBeenCalledTimes(3);
  });

  it("retains editable text after validation rejects it and enforces the 1000 character limit", async () => {
    await start();
    const field = draft("a".repeat(1001));
    expect(field.maxLength).toBe(1000);
    expect(button("Send message").disabled).toBe(true);
    field.dispatchEvent(new KeyboardEvent("keydown", {key:"Enter"}));
    expect(request).toHaveBeenCalledTimes(2);
    reply({code:"invalid_input"},400);
    draft("Needs correction");
    button("Send message").click();
    await flush();
    expect(find<HTMLTextAreaElement>("textarea").value).toBe("Needs correction");
    expect(find("[role=status]").textContent).toBe("Please check your message.");
  });

  it("ignores abandoned responses and clears chat when leaving the page", async () => {
    await start();
    let resolve!: (value:Response) => void;
    request.mockReturnValueOnce(new Promise(done => {resolve = done;}));
    draft("Only in this chat");
    button("Send message").click();
    window.dispatchEvent(new Event("pagehide"));
    expect(request.mock.calls[2][1]?.signal?.aborted).toBe(true);
    resolve(new Response(JSON.stringify({...session,turn:1,messages:["stale reply"]})));
    await flush();
    expect(find("[role=log]").textContent).toBe("");
    expect(find("[role=dialog]").hidden).toBe(true);
    expect(root.textContent).not.toContain("stale reply");
  });

  it.each([
    [401,"expired","Session expired"], [409,"conflict","Session expired"],
    [429,"busy","Chat limit"], [403,"inactive","unavailable"],
  ] as const)("handles %s without leaking server details", async (status, code, expected) => {
    await start();
    reply({code, detail:"private server text"},status);
    draft("message");
    button("Send message").click();
    await flush();
    expect(find("[role=status]").textContent).toContain(expected);
    expect(root.textContent).not.toContain("private server text");
    expect(root.querySelector("textarea")).toBeNull();
  });

  it.each([{api:"http://apps.example.org"},{api:api+"/mixed"},{api:"https://user@example.org"},{agent:"../wrong"}])(
    "rejects unsafe configuration %j", data => {
      embed(data);
      expect(root).toBeFalsy();
      expect(request).not.toHaveBeenCalled();
    });
});

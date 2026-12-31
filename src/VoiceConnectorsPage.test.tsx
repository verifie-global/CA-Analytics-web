// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AsteriskSetup, VoiceConnectorsPage } from "./VoiceConnectorsPage";
import type { AppSettings, VoiceConnectorAccount } from "./types";

const settings: AppSettings = {
  baseUrl: "https://api.example.test", companyId: "42", apiToken: "", accessToken: "test-session",
  userRole: "User",
  permissions: { voiceConnectors: "write", "calls.upload": "write", "voiceConnectors.test": "write" },
};
const catalog = ["sip", "whatsapp", "asterisk-live", "telegram", "teams", "asterisk", "genesys", "oktell",
  "whatsapp-live", "messenger-live", "telegram-voice"]
  .map(provider => ({
    provider, display_name: provider, readiness: "available", runtime_activation_supported: true,
    required_test_status: "ready", fields: provider === "genesys" ? [
      { name: "region", type: "select", allowed_values: ["mypurecloud.de", "mypurecloud.com"] },
      { name: "organization_id" }, { name: "oauth_client_id" }, { name: "oauth_client_secret", secret: true },
    ] : provider === "oktell" ? [{ name: "mode", type: "select", allowed_values: ["direct", "worker"] },
      { name: "recording_token", secret: true }, { name: "password", secret: true }] :
      [{ name: "recording_token", secret: true }],
  }));
const id = "61313af3-c99d-4ae9-b645-bf7ddd3643f5";
const org = "ebd115c6-23cb-4438-9bf7-57b38198c8b7";
const client = "e50da1b6-268c-4889-87bb-2ea814c3aaf7";
const token = "example_token_for_tests_only".repeat(2);
const config = { region: "mypurecloud.de", organization_id: org, oauth_client_id: client };
function account(provider: string, enabled = false): VoiceConnectorAccount {
  return {
    provider, id, display_name: "Support", enabled, runtime_active: enabled, configuration_version: 3,
    configuration: provider === "genesys" ? config : {},
    secret_fields: { [provider === "genesys" ? "oauth_client_secret" : "recording_token"]: true },
    last_test_status: "ready", last_tested_at: new Date().toISOString(),
  };
}
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const click = (name: string | RegExp) => fireEvent.click(button(name));
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const file = (value: File) => fireEvent.change(screen.getByLabelText("Recording file"), { target: { files: [value] } });
const root = "/api/v1/admin/connectors/";
const options = { timeout: 10000 };

type Mock = (url: string, init: RequestInit) => Response | Promise<Response>;
const off = {
  enabled: false, started_at: null, last_checked_at: null, last_imported_at: null,
  imported_count: 0, pending_count: 0, status: "off", revision: 8,
};
function mount(accounts: VoiceConnectorAccount[] = [], handle?: Mock, session: AppSettings = settings,
  backgroundHandler: Mock = () => json(off)) {
  const calls: { path: string; method: string; body?: BodyInit | null }[] = [];
  const background: typeof calls = [];
  const request = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    if (url.pathname === root + "catalog") return json(catalog);
    if (url.pathname === root) return json(accounts);
    const path = url.pathname + url.search;
    if (path.endsWith("/gateway")) return json({ paired: true, online: true,
      webhook_path: `/api/voice/social/42/${path.split("/").at(-2)}/webhook` });
    const call = { path, method: init.method || "GET", body: init.body };
    if (path.endsWith("/recordings/background")) {
      background.push(call);
      return backgroundHandler(path, init);
    }
    calls.push(call);
    if (handle) return handle(path, init);
    return json({}, 404);
  });
  vi.stubGlobal("fetch", request);
  const onUnauthorized = vi.fn();
  const view = render(<VoiceConnectorsPage settings={session} onUnauthorized={onUnauthorized} />);
  return { ...view, calls, background, request, onUnauthorized };
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Recording sources", () => {
  it("saves a company bot without an agent key and keeps credentials write-only", async () => {
    const { calls } = mount([], (_url, init) => {
      const data = JSON.parse(String(init.body));
      return json({ ...account("telegram-voice"), configuration: data.configuration,
        secret_fields: { webhook_verify_token: true, access_token: true }, last_test_status: null });
    });
    fireEvent.click(await screen.findByRole("button", { name: "Messaging platforms" }, options));
    click(/Telegram/);
    expect(screen.queryByLabelText("Recording file")).toBeNull();
    expect(screen.queryByLabelText("Meta app secret")).toBeNull();
    change("Telegram bot ID", "12345");
    change("Bot token", "12345:synthetic-credential");
    change("Webhook verification token", "webhook-synthetic-credential");
    click("Save settings");
    await screen.findByText(/Settings saved/);
    expect((screen.getByLabelText("Bot token") as HTMLInputElement).value).toBe("");
    expect(calls[0].path).toBe(root + "telegram-voice");
    expect(JSON.parse(String(calls[0].body))).toEqual({
      configuration: {line:"12345"}, display_name:"Telegram", enabled:false, expected_version:0,
      secrets:{access_token:"12345:synthetic-credential",webhook_verify_token:"webhook-synthetic-credential"}, clear_secrets:[]
    });
    click(/Facebook Messenger/);
    await screen.findByText("Gateway online");
    expect((screen.getByLabelText("Webhook callback URL") as HTMLInputElement).value)
      .toBe("https://api.example.test/api/voice/social/42/messenger-live/webhook");
    expect(screen.getByLabelText("Facebook Page ID")).toBeTruthy();
    click(/WhatsApp Business/);
    expect(screen.getByLabelText("Business phone number ID")).toBeTruthy();
  });
  it("offers exactly the three recording integrations, independent of other catalog entries", async () => {
    const { calls } = mount();
    const group = await screen.findByRole("group", { name: "Recording sources" }, options);
    const buttons = group.querySelectorAll("button");
    expect(buttons).toHaveLength(3);
    expect(Array.from(buttons).map(item => item.querySelector("strong")?.textContent))
      .toEqual(["Genesys Cloud", "Oktell", "Asterisk / FreePBX"]);
    expect(buttons[0].getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByLabelText("Conversation ID")).toBeNull();
    expect(screen.queryByText("Connect Asterisk")).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it.each([["genesys", /Genesys Cloud/], ["oktell", /Oktell/], ["asterisk", /Asterisk/]] as const)(
    "sends exactly one %s file, only on request, before account setup", async (provider, name) => {
      const { calls } = mount([], () => json({ conversationId: "queued-1" }, 202));
      await screen.findByLabelText("Recording file", {}, options);
      click(name);
      file(new File(["audio"], "recording.mp3"));
      expect(calls).toHaveLength(0);
      click("Upload for analysis");
      await screen.findByText(/queued-1/, {}, options);
      expect(calls).toHaveLength(1);
      expect(calls[0].path).toBe(root + provider + "/recordings/upload");
      expect(calls[0].method).toBe("POST");
      expect((calls[0].body as FormData).get("audio")).toHaveProperty("name", "recording.mp3");
      expect(button("Upload for analysis").disabled).toBe(true);
    });

  it("rejects unsupported and oversized files locally and reports an existing recording", async () => {
    const { calls } = mount([], () => json({}, 409));
    await screen.findByLabelText("Recording file", {}, options);
    file(new File(["bad"], "call.txt"));
    expect(button("Upload for analysis").disabled).toBe(true);
    const large = new File(["audio"], "large.wav");
    Object.defineProperty(large, "size", { value: 60 * 1024 * 1024 + 1 });
    file(large);
    expect(button("Upload for analysis").disabled).toBe(true);
    expect(calls).toHaveLength(0);
    file(new File(["voice"], "small.ogg"));
    click("Upload for analysis");
    await screen.findByText(/already been imported/, {}, options);
    expect(calls).toHaveLength(1);
  });

  it.each(["asterisk", "oktell"])("saves %s disabled, checks only the saved token, then requires explicit activation", async provider => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const { calls, container } = mount([], (path, init) => {
      if (path.endsWith("/test")) return json({ status: "ready", tested_at: new Date().toISOString() });
      const update = JSON.parse(String(init.body));
      return json({ ...account(provider, update.enabled), last_test_status: null, display_name: update.display_name });
    });
    await screen.findByText("Genesys Cloud", {}, options);
    click(provider === "asterisk" ? /Asterisk/ : /Oktell/);
    if (provider === "oktell") change("Connection method", "worker");
    change("Recording upload token", token);
    expect(button("Validate token").disabled).toBe(true);
    click("Save settings");
    await screen.findByText("https://api.example.test/api/voice/" + provider + "/" + id + "/recordings", {}, options);
    expect(screen.getByText("Authorization: Bearer <recording_token>")).toBeTruthy();
    expect(container.textContent).not.toContain(token);
    expect(screen.getByLabelText("Recording upload token")).toHaveProperty("value", "");
    expect(JSON.parse(String(calls[0].body))).toMatchObject({
      enabled: false, expected_version: 0, secrets: { recording_token: token },
      configuration: provider === "oktell" ? { mode: "worker" } : {},
    });
    expect(button("Enable delivery").disabled).toBe(true);
    click("Validate token");
    await screen.findByText(/Check passed/, {}, options);
    expect(calls[1].path).toBe(root + provider + "/test");
    expect(calls).toHaveLength(2);
    change("Source name", "Edited");
    expect(button("Validate token").disabled).toBe(true);
    expect(button("Enable delivery").disabled).toBe(true);
    change("Source name", provider === "asterisk" ? "Asterisk / FreePBX" : "Oktell");
    confirm.mockReturnValueOnce(false);
    click("Enable delivery");
    expect(calls).toHaveLength(2);
    click("Enable delivery");
    await screen.findByRole("button", { name: "Disable" }, options);
    expect(JSON.parse(String(calls[2].body))).toMatchObject({ enabled: true, expected_version: 3, secrets: {} });
    expect(screen.queryByLabelText("Conversation ID")).toBeNull();
  });

  it("discards a pending draft only after confirmation and never saves during navigation", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    const { calls, rerender, request } = mount();
    await screen.findByLabelText("Organization ID", {}, options);
    change("Organization ID", org);
    rerender(<VoiceConnectorsPage settings={{ ...settings }} onUnauthorized={vi.fn()} />);
    click(/Oktell/);
    expect(screen.getByLabelText("Organization ID")).toHaveProperty("value", org);
    click(/Oktell/);
    click(/Genesys/);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText("Organization ID")).toHaveProperty("value", "");
    expect(calls).toHaveLength(0);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("saves the chosen domain and two valid UUIDs, never leaking a credential from a failed save", async () => {
    const { calls, container } = mount([], () => json({ detail: "Invalid: " + token }, 400));
    await screen.findByLabelText("Region", {}, options);
    change("Region", config.region);
    change("Organization ID", "invalid");
    change("OAuth client ID", client);
    change("OAuth client secret", token);
    click("Save settings");
    expect(calls).toHaveLength(0);
    change("Organization ID", org);
    click("Save settings");
    await screen.findByText(/request failed/, {}, options);
    expect(container.textContent).not.toContain(token);
    expect(screen.getByLabelText("Organization ID")).toHaveProperty("value", org);
    expect(JSON.parse(String(calls[0].body))).toMatchObject({
      enabled: false, configuration: config, secrets: { oauth_client_secret: token }, expected_version: 0,
    });
  });

  it("only imports a selected Genesys recording using its opaque ID, conversation and listed version", async () => {
    const { calls } = mount([account("genesys", true)], path => path.endsWith("/import")
      ? json({ conversationId: "call-123" }, 202)
      : json([
        { id: "existing", created_at: "2026-10-10T10:10:00Z", imported: true },
        { id: "opaque/123+=", created_at: "2026-10-10T11:10:00Z", imported: false },
      ]));
    await screen.findByLabelText("Conversation ID", {}, options);
    change("Conversation ID", "bad-id");
    click("Find recordings");
    expect(calls).toHaveLength(0);
    change("Conversation ID", id);
    expect(calls).toHaveLength(0);
    click("Find recordings");
    const radios = await screen.findAllByRole("radio", {}, options);
    expect(calls[0]).toMatchObject({ path: root + "genesys/recordings?conversation_id=" + id, method: "GET" });
    expect(button("Import selected recording").disabled).toBe(true);
    expect(radios[0]).toHaveProperty("disabled", true);
    fireEvent.click(radios[1]);
    expect(calls).toHaveLength(1);
    click("Import selected recording");
    await screen.findByText(/call-123/, {}, options);
    expect(calls[1]).toMatchObject({ path: root + "genesys/recordings/import", method: "POST" });
    expect(JSON.parse(String(calls[1].body))).toEqual({ id: "opaque/123+=", conversation_id: id, expected_version: 3 });
    expect(button("Import selected recording").disabled).toBe(true);
    change("Conversation ID", client);
    expect(screen.queryByRole("radio")).toBeNull();
    expect(calls).toHaveLength(2);
  });

  it("hides lookup immediately after a failed recheck and restores it after a passing check", async () => {
    const checks = ["credentials_rejected", "ready"];
    mount([account("genesys", true)], () => json({ status: checks.shift(), tested_at: new Date().toISOString() }));
    await screen.findByLabelText("Conversation ID", {}, options);
    click("Check connection");
    await screen.findByText(/credentials were rejected/, {}, options);
    expect(screen.queryByLabelText("Conversation ID")).toBeNull();
    click("Check connection");
    await screen.findByLabelText("Conversation ID", {}, options);
  });

  it("allows authorized uploaders to search active sources with redacted test history", async () => {
    mount([{ ...account("genesys", true), last_tested_at: null, last_test_status: null }], undefined,
      { ...settings, permissions: { voiceConnectors: "write", "calls.upload": "write" } });
    await screen.findByLabelText("Conversation ID", {}, options);
    expect(screen.queryByRole("button", { name: "Check connection" })).toBeNull();
  });

  it("distinguishes audio still processing from an already imported recording", async () => {
    mount([account("genesys", true)], () => json({ detail: "Recording is still processing" }, 409));
    await screen.findByLabelText("Conversation ID", {}, options);
    change("Conversation ID", id);
    click("Find recordings");
    await screen.findByText(/still being processed/, {}, options);
    expect(screen.queryByText(/already been imported/)).toBeNull();
  });

  it("can check a saved connection with only the test grant, without granting import, editing or audit access", async () => {
    const { calls } = mount([account("genesys")], () => json({ status: "organization_mismatch" }), {
      ...settings, permissions: { voiceConnectors: "read", "voiceConnectors.test": "write", "calls.upload": "write" },
    });
    await screen.findByLabelText("Organization ID", {}, options);
    expect(screen.getByLabelText("Organization ID")).toHaveProperty("disabled", true);
    expect(screen.queryByLabelText("Recording file")).toBeNull();
    expect(screen.queryByRole("button", { name: "Enable lookup" })).toBeNull();
    expect(screen.queryByText("Activity history")).toBeNull();
    click("Check connection");
    await screen.findByText(/does not match/, {}, options);
    expect(calls.map(call => call.path)).toEqual([root + "genesys/test"]);
  });

  it("does not grant activation or file import to an editor without calls.upload write", async () => {
    mount([account("genesys")], undefined, { ...settings, permissions: { voiceConnectors: "write", "calls.upload": "read" } });
    await screen.findByLabelText("Organization ID", {}, options);
    expect(screen.queryByLabelText("Recording file")).toBeNull();
    expect(screen.queryByRole("button", { name: "Enable lookup" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Check connection" })).toBeNull();
    expect(screen.queryByText(/Check passed/)).toBeNull();
    expect(screen.queryByText("Start background imports")).toBeNull();
  });

  it("blocks stale checks and conflicts without resubmitting or clearing saved secrets", async () => {
    const { calls } = mount([{ ...account("genesys"), last_tested_at: new Date(Date.now() - 16 * 60000).toISOString() }],
      () => json({}, 409));
    await screen.findByText(/Run the check again/, {}, options);
    expect(button("Enable lookup").disabled).toBe(true);
    change("Source name", "New support");
    click("Save settings");
    await screen.findByText(/Settings changed/, {}, options);
    expect(button("Save settings").disabled).toBe(true);
    expect(JSON.parse(String(calls[0].body))).toMatchObject({ expected_version: 3, secrets: {}, clear_secrets: [] });
    expect(calls).toHaveLength(1);
  });

  it("removes stored credentials only with confirmation, while disabled", async () => {
    vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    const { calls } = mount([account("genesys")], () => json({ ...account("genesys"), secret_fields: {} }));
    await screen.findByText("Remove stored credential", {}, options);
    click("Remove stored credential");
    expect(calls).toHaveLength(0);
    click("Remove stored credential");
    await screen.findByText(/Settings saved/, {}, options);
    expect(JSON.parse(String(calls[0].body))).toMatchObject({ enabled: false, clear_secrets: ["oauth_client_secret"] });
    expect(button("Enable lookup").disabled).toBe(true);
  });

  it("reports an expired session on upload", async () => {
    const { onUnauthorized } = mount([], () => json({}, 401));
    await screen.findByLabelText("Recording file", {}, options);
    file(new File(["audio"], "call.wav"));
    click("Upload for analysis");
    await waitFor(() => expect(onUnauthorized).toHaveBeenCalledOnce(), options);
  });
});

describe("Direct Oktell", () => {
  const journal = root + "oktell/recordings";
  const direct = {
    mode: "direct", wss_url: "wss://office.example.test/stream", recording_origin: "https://office.example.test:4055",
    username: "reports", time_zone: "Asia/Yerevan", sync_interval_seconds: "60",
    min_duration_seconds: "0", direction: "all",
  };
  const synced = (enabled = false) => ({
    ...account("oktell", enabled), configuration: direct, secret_fields: { password: true },
  });
  const item = { id: "opaque-1", created_at: "2025-01-01T12:00:00Z", ended_at: "2025-01-01T12:21:00Z", imported: false };
  async function selectOktell() {
    await screen.findByText("Oktell", {}, options);
    click(/Oktell/);
  }

  it("defaults to direct, sends separate passwords only as secrets and leaves both switches off", async () => {
    const { calls, background, container } = mount([], (_, init) => {
      const body = JSON.parse(String(init.body));
      return json({ ...synced(), configuration: body.configuration, secret_fields: { password: true, download_password: true },
        last_test_status: null });
    });
    await selectOktell();
    expect(screen.getByLabelText("Connection method")).toHaveProperty("value", "direct");
    expect(screen.queryByLabelText("Recording upload token")).toBeNull();
    expect(screen.queryByText("recording_worker.py")).toBeNull();
    expect(screen.getByLabelText("Oktell time zone")).toHaveProperty("value", direct.time_zone);
    change("WebSocket URL", direct.wss_url);
    change("Recording server URL", direct.recording_origin);
    change("Oktell username", direct.username);
    change("Oktell password", " synthetic only ");
    fireEvent.click(screen.getByLabelText("Use separate credentials for recording downloads"));
    change("Download username", "archive");
    change("Download password", "test password");
    change("Check every", "300");
    change("Minimum duration (seconds)", "15");
    change("Call direction", "incoming");
    click("Save settings");
    await screen.findByText(/Settings saved/, {}, options);
    expect(calls).toHaveLength(1);
    expect(JSON.parse(String(calls[0].body))).toEqual({
      enabled: false, display_name: "Oktell", expected_version: 0, clear_secrets: [],
      configuration: { ...direct, download_username: "archive", sync_interval_seconds: "300", min_duration_seconds: "15",
        direction: "incoming" },
      secrets: { password: " synthetic only ", download_password: "test password" },
    });
    expect(container.innerHTML).not.toContain("synthetic only");
    expect(screen.getByLabelText("Download password")).toHaveProperty("value", "");
    expect(button("Check connection").disabled).toBe(false);
    expect(button("Enable manual imports").disabled).toBe(true);
    expect(button("Start background imports").disabled).toBe(true);
    expect(background.every(r => r.method === "GET")).toBe(true);
  });

  it("keeps legacy accounts in worker mode and discards unsaved secrets on mode change", async () => {
    const { calls } = mount([account("oktell")], () => json(synced()));
    await selectOktell();
    expect(screen.getByLabelText("Connection method")).toHaveProperty("value", "worker");
    expect(screen.getByText("recording_worker.py")).toBeTruthy();
    change("Recording upload token", token);
    change("Connection method", "direct");
    expect(screen.queryByText("recording_worker.py")).toBeNull();
    expect(screen.getByLabelText("Oktell password")).toHaveProperty("value", "");
    expect(screen.queryByText("Upload address")).toBeNull();
    change("WebSocket URL", direct.wss_url);
    change("Recording server URL", direct.recording_origin);
    change("Oktell username", direct.username);
    click("Save settings");
    expect(calls).toHaveLength(0);
    change("Oktell password", "fixture");
    click("Save settings");
    await screen.findByText(/Settings saved/, {}, options);
    expect(JSON.parse(String(calls[0].body)).secrets).toEqual({ password: "fixture" });
  });

  it("requires a new credential on an address change and rejects URLs with insecure schemes or credentials", async () => {
    const { calls } = mount([synced()]);
    await selectOktell();
    for (const url of ["ws://office.example.test", "wss://name:password@office.example.test", "wss://office.example.test/?token=bad"]) {
      change("WebSocket URL", url);
      click("Save settings");
      expect(screen.getByRole("alert").textContent).toMatch(/secure/);
    }
    change("WebSocket URL", "wss://new.example.test/stream");
    click("Save settings");
    expect(screen.getByRole("alert").textContent).toMatch(/required passwords/);
    expect(button("Check connection").disabled).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it("checks the saved direct settings, previews before activation and requires a separate opt-in for sync", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { calls, background } = mount([{ ...synced(), last_test_status: null }], path => {
      if (path.endsWith("/test")) return json({ status: "ready", tested_at: new Date().toISOString() });
      if (path === root + "oktell") return json({ ...synced(true), configuration_version: 4 });
      return json([item]);
    });
    await selectOktell();
    expect(screen.queryByLabelText("From")).toBeNull();
    click("Check connection");
    await screen.findByLabelText("From", {}, options);
    click("Find recordings");
    await screen.findByText(/Enable manual imports to analyze/, {}, options);
    expect(button("Import selected recording").disabled).toBe(true);
    click("Enable manual imports");
    await screen.findByRole("button", { name: "Disable" }, options);
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getByLabelText("Connection method")).toHaveProperty("disabled", true);
    expect(calls[0].path).toBe(root + "oktell/test");
    expect(JSON.parse(String(calls[2].body))).toMatchObject({ enabled: true, configuration: direct, secrets: {} });
    expect(background.every(r => r.method === "GET")).toBe(true);
  });

  it("submits only the selected journal ID, original UTC window and saved version", async () => {
    const { calls } = mount([synced(true)], path => path === journal + "/import"
      ? json({ conversationId: "imported-oktell-1" }, 202)
      : json([item, { ...item, id: "opaque-2", imported: true }]));
    await selectOktell();
    change("From", "2025-01-01T10:00");
    change("To", "2025-01-03T10:01");
    click("Find recordings");
    expect(screen.getByRole("alert").textContent).toMatch(/24 hours/);
    expect(calls).toHaveLength(0);
    change("To", "2025-01-02T10:00");
    click("Find recordings");
    await screen.findByText("Imported", {}, options);
    const range = { from: new Date("2025-01-01T10:00").toISOString(), to: new Date("2025-01-02T10:00").toISOString() };
    expect(calls[0].path).toBe(journal + "?" + new URLSearchParams(range));
    const radios = screen.getAllByRole("radio");
    expect(radios[1]).toHaveProperty("disabled", true);
    fireEvent.click(radios[0]);
    click("Import selected recording");
    await screen.findByText(/imported-oktell-1/, {}, options);
    expect(calls[1].path).toBe(journal + "/import");
    expect(JSON.parse(String(calls[1].body))).toEqual({ ...range, id: item.id, expected_version: 3 });
    expect(button("Import selected recording").disabled).toBe(true);
  });

  it("shows background history without exposing worker instructions or requesting audio", async () => {
    const { calls } = mount([synced(true)], undefined, settings, () => json({
      ...off, enabled: true, status: "retrying", pending_count: 1, started_at: item.created_at,
      recent_sync: [{ state: "failed", attempts: 3, ended_at: item.ended_at }],
    }));
    await selectOktell();
    await screen.findByText(/Failed · Attempts 3/, {}, options);
    expect(screen.getByText("Recent synchronization")).toBeTruthy();
    expect(screen.queryByText("recording_worker.py")).toBeNull();
    expect(calls).toHaveLength(0);
  });
});

describe("Background recording imports", () => {
  const start = "Start background imports";
  const stop = "Stop background imports";
  const running = {
    ...off, enabled: true, status: "running", revision: 9,
    started_at: "2026-03-04T10:30:00Z", last_checked_at: "2026-03-04T11:30:00Z",
    last_imported_at: "2026-03-04T11:26:00Z", imported_count: 27, pending_count: 5,
  };

  it("leaves manual imports available without a connection and never queries background state for a missing account", async () => {
    const { background } = mount();
    await screen.findByText("Background imports", {}, options);
    expect(screen.getByLabelText("Recording file")).toBeTruthy();
    expect(button(start).disabled).toBe(true);
    expect(background).toHaveLength(0);
  });

  it.each(["genesys", "asterisk", "oktell"])("requires confirmation and both revisions to start and stop %s", async provider => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    const { background, calls } = mount([account(provider, true)], undefined, settings, (_path, init) => {
      if (init.method !== "PUT") return json(off);
      return json(JSON.parse(String(init.body)).enabled ? running : { ...off, revision: 10 });
    });
    await screen.findByText("Background imports", {}, options);
    if (provider !== "genesys") {
      click(provider === "asterisk" ? /Asterisk/ : /Oktell/);
      expect(screen.getByText("recording_worker.py")).toBeTruthy();
      expect(screen.getByText("SATISFAI_RECORDING_TOKEN")).toBeTruthy();
      expect(screen.getByText(/No call forwarding/)).toBeTruthy();
    } else {
      expect(screen.getByText("analytics:conversationDetail:view")).toBeTruthy();
      expect(screen.getByText(/start after activation/)).toBeTruthy();
    }
    await waitFor(() => expect(button(start).disabled).toBe(false), options);
    click(start);
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("analysis minutes"));
    expect(background).toHaveLength(1);
    click(start);
    await screen.findByText("Import in progress", {}, options);
    expect(screen.getByText("27")).toBeTruthy();
    expect(screen.getByText("5")).toBeTruthy();
    expect(JSON.parse(String(background[1].body))).toEqual({ enabled: true, expected_version: 3, revision: 8 });
    click(stop);
    await waitFor(() => expect(button(start).disabled).toBe(false), options);
    expect(background.map(item => item.method)).toEqual(["GET", "PUT", "PUT"]);
    expect(background.every(item => item.path === root + provider + "/recordings/background")).toBe(true);
    expect(JSON.parse(String(background[2].body))).toEqual({ enabled: false, expected_version: 3, revision: 9 });
    expect(calls).toHaveLength(0);
  });

  it("requires an enabled, active connection and never starts background work during setup", async () => {
    const { background } = mount([{ ...account("genesys", true), runtime_active: false }]);
    await screen.findByText("Check the connection and enable lookup first.", {}, options);
    await waitFor(() => expect(button("Refresh status").disabled).toBe(false), options);
    expect(button(start).disabled).toBe(true);
    expect(background.map(call => call.method)).toEqual(["GET"]);
  });

  it("shows current server metrics and manual refresh to readers without mutation controls", async () => {
    const { background } = mount([account("genesys", true)], undefined,
      { ...settings, permissions: { voiceConnectors: "read", "calls.upload": "write" } },
      () => json({ ...running, status: "waiting" }));
    await screen.findByText("Waiting for the next check", {}, options);
    expect(screen.queryByText(start)).toBeNull();
    expect(screen.queryByText(stop)).toBeNull();
    click("Refresh status");
    await screen.findByText("Waiting for the next check", {}, options);
    expect(background.map(call => call.method)).toEqual(["GET", "GET"]);
  });

  it("requires a settings reload after a version conflict without replaying the request", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { background } = mount([account("genesys", true)], undefined, settings,
      (_path, init) => init.method === "PUT" ? json({}, 409) : json(off));
    await waitFor(() => expect(button(start).disabled).toBe(false), options);
    click(start);
    await screen.findByRole("button", { name: "Reload settings" }, options);
    expect(button(start).disabled).toBe(true);
    expect(background.map(call => call.method)).toEqual(["GET", "PUT"]);
  });

  it("never assumes background imports are off after a failed request", async () => {
    let first = true;
    const { background } = mount([account("genesys", true)], undefined, settings, () => {
      if (first) { first = false; return json({ detail: token }, 503); }
      return json({ ...running, status: "attention" });
    });
    await screen.findByText("Status unknown", {}, options);
    expect(button(start).disabled).toBe(true);
    expect(screen.queryByText(token)).toBeNull();
    click("Refresh status");
    await screen.findByText(/Needs attention/, {}, options);
    expect(button(stop).disabled).toBe(false);
    expect(background.map(call => call.method)).toEqual(["GET", "GET"]);
  });
});

describe("Agent Studio PBX setup", () => {
  it.each([["sip", "satisfai-sip"], ["asterisk-live", "satisfai-pbx"]])("preserves %s routing", (provider, name) => {
    const { container } = render(<AsteriskSetup provider={provider} baseUrl={settings.baseUrl} accountId={id} />);
    expect(container.textContent).toContain("wss://api.example.test/api/voice/asterisk");
    expect(container.textContent).toContain("[" + name + "]");
    expect(container.textContent).toContain("Dial(WebSocket/" + name + "/c(ulaw)f(json))");
  });
  it("does not provide live instructions for the recording-only account", () => {
    const { container } = render(<AsteriskSetup provider="asterisk" baseUrl={settings.baseUrl} accountId={id} />);
    expect(container.textContent).toBe("");
  });
});

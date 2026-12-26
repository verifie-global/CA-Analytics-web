// @vitest-environment jsdom
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AsteriskSetup, VoiceConnectorsPage } from "./VoiceConnectorsPage";
import type {
  AppSettings,
  VoiceConnectorAccount,
  VoiceConnectorCatalogItem,
  VoiceConnectorTestStatus,
} from "./types";

const settings: AppSettings = {
  baseUrl: "https://api.example.test",
  companyId: "42",
  apiToken: "",
  accessToken: "access-token",
  userRole: "User",
  permissions: { voiceConnectors: "write", "voiceConnectors.test": "write", "voiceConnectors.audit": "read" },
};

const whatsapp: VoiceConnectorCatalogItem = {
  provider: "whatsapp",
  display_name: "WhatsApp Business Calling",
  readiness: "available",
  runtime_activation_supported: true,
  description: "Handle customer calls through Meta.",
  fields: [
    {
      name: "api_version", label: "Meta API version", type: "text", required: true,
      secret: false, description: "Version used for Graph API calls.", placeholder: "v24.0",
    },
    {
      name: "media_gateway_base_uri", label: "Media gateway URL", type: "url", required: true,
      secret: false, placeholder: "https://media.example.test/",
    },
    {
      name: "retry_count", label: "Retry count", type: "number", required: false,
      secret: false, default_value: 3,
    },
    {
      name: "auto_pre_accept", label: "Auto pre-accept", type: "boolean", required: false,
      secret: false, default_value: true,
    },
    {
      name: "region", label: "Region", type: "select", required: true, secret: false,
      allowed_values: ["us", "eu"], default_value: "us",
    },
    {
      name: "access_token", label: "Access token", type: "password", required: true,
      secret: true, description: "Meta system-user access token.",
    },
  ],
};

const account: VoiceConnectorAccount = {
  provider: "whatsapp",
  display_name: "Production WhatsApp",
  enabled: true,
  configuration: {
    api_version: "v24.0",
    media_gateway_base_uri: "https://media.example.test/",
    retry_count: 3,
    auto_pre_accept: true,
    region: "us",
  },
  secret_fields: { access_token: true },
  configuration_version: 2,
  last_test: { status: "connected", message: "Connection verified.", tested_at: "2026-08-18T10:00:00Z" },
};

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });

type ApiOptions = {
  catalog?: VoiceConnectorCatalogItem[];
  accounts?: VoiceConnectorAccount[];
  account?: VoiceConnectorAccount;
  putResponse?: Response | VoiceConnectorAccount;
  testStatus?: VoiceConnectorTestStatus;
  remote?: (url:string, init?:RequestInit) => Response | Promise<Response>;
};

const mockApi = (options: ApiOptions = {}) => {
  const catalog = options.catalog ?? [whatsapp];
  const accounts = options.accounts ?? [account];
  const selectedAccount = options.account ?? account;
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, init });
    if (url.endsWith("/api/v1/admin/connectors/catalog")) return json(catalog);
    if (url.endsWith("/api/v1/admin/connectors/")) return json(accounts);
    if (url.includes("/audit?")) return json({ items: [{
      id: 1, action: "configuration_updated", actor: "admin@example.test",
      occurred_at: "2026-08-18T09:00:00Z", changed_fields: ["api_version"], trace_id: "trace-123",
    }] });
    if (url.includes("/recordings") && options.remote) return options.remote(url, init);
    if (url.endsWith("/test") && init?.method === "POST") {
      const status = options.testStatus ?? "connected";
      return json({ status, message: `Safe ${status} message.`, tested_at: new Date().toISOString() });
    }
    if (url.endsWith(`/api/v1/admin/connectors/${selectedAccount.provider}`) && init?.method === "PUT") {
      return options.putResponse instanceof Response
        ? options.putResponse
        : json(options.putResponse ?? { ...selectedAccount, configuration_version: 3 });
    }
    if (url.endsWith(`/api/v1/admin/connectors/${selectedAccount.provider}`)) return json(selectedAccount);
    return json({ message: "Not found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, requests };
};

const renderPage = (onUnauthorized = vi.fn()) => {
  render(<VoiceConnectorsPage settings={settings} onUnauthorized={onUnauthorized} />);
  return onUnauthorized;
};

const waitForPage = async () => {
  await screen.findByRole("heading", { name: "Connector settings" }, { timeout: 10_000 });
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("VoiceConnectorsPage dynamic catalog", () => {
  it("allows a connector test with read-only configuration and no audit request", async () => {
    const { requests } = mockApi();
    const user = userEvent.setup();
    render(<VoiceConnectorsPage settings={{ ...settings, permissions: {
      voiceConnectors: "read", "voiceConnectors.test": "write",
    } }} onUnauthorized={vi.fn()} />);
    await waitForPage();
    expect(screen.queryByRole("button", { name: "Save connector" })).toBeNull();
    expect(screen.queryByText("Audit history")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Test connection" }));
    await screen.findByText("Safe connected message.");
    expect(requests.some(({ url }) => url.includes("/audit"))).toBe(false);
  });

  it("renders every supported dynamic field type from the provider catalog", async () => {
    mockApi();
    renderPage();
    await waitForPage();

    expect(screen.getByLabelText("Meta API version *")).toHaveProperty("type", "text");
    expect(screen.getByLabelText("Media gateway URL *")).toHaveProperty("type", "url");
    expect(screen.getByLabelText("Retry count")).toHaveProperty("type", "number");
    expect(screen.getByLabelText("Auto pre-accept")).toHaveProperty("role", "switch");
    expect(screen.getByLabelText("Region *")).toHaveProperty("tagName", "SELECT");
    expect(screen.getByRole("option", { name: "eu" })).toBeTruthy();
    expect(screen.getByLabelText("Access token *")).toHaveProperty("type", "password");
  });

  it("provides programmatic labels, descriptions, required state, and keyboard focus", async () => {
    mockApi();
    const user = userEvent.setup();
    renderPage();
    await waitForPage();

    const apiVersion = screen.getByLabelText("Meta API version *");
    expect(apiVersion.getAttribute("required")).not.toBeNull();
    expect(apiVersion.getAttribute("aria-describedby")).toContain("description");
    await user.tab();
    expect(document.activeElement).not.toBe(document.body);
    expect(screen.getByRole("switch", { name: "Enabled" })).toBeTruthy();
    expect(screen.getByRole("table")).toBeTruthy();
  });
});

describe("VoiceConnectorsPage credential safety", () => {
  it("masks stored secrets and omits unchanged credentials from updates", async () => {
    const { requests } = mockApi();
    const user = userEvent.setup();
    renderPage();
    await waitForPage();

    const secret = screen.getByLabelText("Access token *") as HTMLInputElement;
    expect(secret.value).toBe("");
    expect(secret.placeholder).toBe("Configured — leave blank to keep");
    expect(screen.getAllByText("Configured").length).toBeGreaterThan(1);
    expect(document.body.textContent).not.toContain("stored-secret-value");

    await user.clear(screen.getByLabelText("Display name *"));
    await user.type(screen.getByLabelText("Display name *"), "Updated WhatsApp");
    await user.click(screen.getByRole("button", { name: "Save connector" }));
    await screen.findByText("Connector configuration saved.");

    const put = requests.find((request) => request.init?.method === "PUT");
    const body = JSON.parse(String(put?.init?.body));
    expect(body.secrets).toEqual({});
    expect(body.clear_secrets).toEqual([]);
    expect(body.expected_version).toBe(2);
    expect((screen.getByLabelText("Access token *") as HTMLInputElement).value).toBe("");
  });

  it("only includes a configured secret in clear_secrets after explicit confirmation", async () => {
    const { requests } = mockApi();
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderPage();
    await waitForPage();

    await user.click(screen.getByLabelText("Clear stored credential"));
    expect(screen.getByLabelText("Access token *")).toHaveProperty("disabled", true);
    await user.click(screen.getByRole("switch", { name: "Enabled" }));
    await user.click(screen.getByRole("button", { name: "Save connector" }));
    await screen.findByText("Connector configuration saved.");

    const put = requests.find((request) => request.init?.method === "PUT");
    expect(JSON.parse(String(put?.init?.body)).clear_secrets).toEqual(["access_token"]);
  });

  it("preserves non-secret edits after a failed save and redacts entered credentials from errors", async () => {
    const secretValue = "top-secret-value";
    mockApi({ putResponse: json({
      message: "Validation failed.",
      errors: {
        configuration: { api_version: "This API version is unsupported." },
        secrets: { access_token: `Credential ${secretValue} was rejected.` },
      },
    }, 400) });
    const user = userEvent.setup();
    renderPage();
    await waitForPage();

    await user.clear(screen.getByLabelText("Meta API version *"));
    await user.type(screen.getByLabelText("Meta API version *"), "v25.0");
    await user.type(screen.getByLabelText("Access token *"), secretValue);
    await user.click(screen.getByRole("button", { name: "Save connector" }));
    await waitFor(() => expect(document.body.textContent).toContain("[credential redacted]"));
    expect(document.body.textContent).not.toContain(secretValue);
    expect(screen.getByText("This API version is unsupported.")).toBeTruthy();
    expect(screen.getByLabelText("Meta API version *").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByLabelText("Meta API version *")).toHaveProperty("value", "v25.0");
  });
});

describe("VoiceConnectorsPage validation and activation", () => {
  it("requires configuration and credentials before enabling a connector", async () => {
    const unsavedAccountList: VoiceConnectorAccount[] = [];
    const emptyCatalog: VoiceConnectorCatalogItem[] = [{
      ...whatsapp,
      fields: whatsapp.fields.map((field) => ({ ...field, default_value: null })),
    }];
    const { requests } = mockApi({ catalog: emptyCatalog, accounts: unsavedAccountList });
    const user = userEvent.setup();
    renderPage();
    await waitForPage();

    await user.click(screen.getByRole("switch", { name: "Enabled" }));
    await user.click(screen.getByRole("button", { name: "Save connector" }));

    expect(await screen.findByText("Meta API version is required before activation.")).toBeTruthy();
    expect(screen.getByText("Access token is required before activation.")).toBeTruthy();
    expect(requests.some((request) => request.init?.method === "PUT")).toBe(false);
  });

  it("locks activation and always saves unavailable adapters as disabled", async () => {
    const adapter = { ...whatsapp, readiness: "adapter_required", runtime_activation_supported: false, limitation: "Install the SIP adapter." };
    const { requests } = mockApi({ catalog: [adapter], account: { ...account, enabled: true }, accounts: [{ ...account, enabled: true }] });
    const user = userEvent.setup();
    renderPage();
    await waitForPage();

    expect(screen.getByRole("switch", { name: "Enabled" })).toHaveProperty("disabled", true);
    expect(screen.getByText("Saving will disable this connector because the adapter is unavailable.")).toBeTruthy();
    expect(screen.getByText("Install the SIP adapter.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save connector" }));
    await screen.findByText("Connector configuration saved.");
    const put = requests.find((request) => request.init?.method === "PUT");
    expect(JSON.parse(String(put?.init?.body)).enabled).toBe(false);
  });
});

describe("VoiceConnectorsPage request failures", () => {
  it("shows a 409 conflict without overwriting and offers an explicit reload", async () => {
    const { requests } = mockApi({ putResponse: json({ message: "Version mismatch." }, 409) });
    const user = userEvent.setup();
    renderPage();
    await waitForPage();
    await user.click(screen.getByRole("button", { name: "Save connector" }));

    expect(await screen.findByText(/Another administrator changed this connector/)).toBeTruthy();
    const reload = screen.getByRole("button", { name: "Reload latest configuration" });
    expect(reload).toBeTruthy();
    const getCount = requests.filter((request) => request.url.endsWith("/whatsapp") && !request.init?.method).length;
    await user.click(reload);
    await waitFor(() => expect(requests.filter((request) => request.url.endsWith("/whatsapp") && !request.init?.method).length).toBeGreaterThan(getCount));
  });

  it("treats 401 as an expired session", async () => {
    const onUnauthorized = vi.fn();
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith("/catalog") ? json({ message: "Expired" }, 401) : json([])));
    renderPage(onUnauthorized);
    await waitFor(() => expect(onUnauthorized).toHaveBeenCalled());
  });

  it("renders the access-denied screen for HTTP 403", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith("/catalog") ? json({ message: "Forbidden" }, 403) : json([])));
    renderPage();
    expect(await screen.findByRole("heading", { name: "Permission denied" })).toBeTruthy();
    expect(screen.getByText("Administrator access is required to manage voice connectors.")).toBeTruthy();
  });
});

describe("VoiceConnectorsPage connection testing", () => {
  it.each([
    "connected",
    "credentials_rejected",
    "unavailable",
    "timeout",
    "adapter_required",
  ] as VoiceConnectorTestStatus[])("displays the %s test state safely", async (status) => {
    mockApi({ testStatus: status });
    const user = userEvent.setup();
    renderPage();
    await waitForPage();
    const button = screen.getByRole("button", { name: "Test connection" });
    expect(button).toHaveProperty("disabled", false);
    await user.click(button);
    expect(await screen.findByText(`Safe ${status} message.`)).toBeTruthy();
    expect(screen.getAllByText(status.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase())).length).toBeGreaterThan(0);
  });

  it("keeps connection testing disabled until the connector is saved", async () => {
    mockApi({ accounts: [] });
    renderPage();
    await waitForPage();
    expect(screen.getByRole("button", { name: "Test connection" })).toHaveProperty("disabled", true);
  });
});

const sip: VoiceConnectorCatalogItem = {
  provider: "sip", display_name: "SIP / PSTN", readiness: "available",
  runtime_activation_supported: true, required_test_status: "ready", test_scope: "runtime",
  fields: [
    { name: "line", label: "Phone number or extension", type: "text", required: false, secret: false },
    { name: "agent_id", label: "Assigned agent ID", type: "text", required: false, secret: false },
    { name: "deployment_id", label: "Deployment ID", type: "text", required: true, secret: false },
    { name: "language", label: "Language", type: "select", required: true, secret: false, allowed_values: ["hy", "ru", "en"] },
    { name: "studio_key", label: "Studio key", type: "password", secret: true, required: true },
    { name: "gateway_token", label: "Gateway token", type: "password", secret: true, required: true },
  ],
};
const livePbx = { ...sip, provider: "asterisk-live", display_name: "Asterisk / FreePBX Live" };
const savedSip: VoiceConnectorAccount = {
  id: "connector-123", provider: "sip", display_name: "Inbound", configuration_version: 1, enabled: false,
  configuration: { deployment_id: "published-id", language: "hy", bind_uri: "old" },
  secret_fields: { studio_key: true, gateway_token: true },
};
const importSettings: AppSettings = { ...settings, permissions: { ...settings.permissions, "calls.upload": "write" } };
const recorded = (provider: string): VoiceConnectorCatalogItem => ({
  ...sip, provider, display_name: provider === "teams" ? "Microsoft Teams" : provider === "asterisk" ? "Asterisk / FreePBX" : "WhatsApp Business",
  test_scope: provider === "asterisk" ? "configuration" : "runtime",
  fields: provider === "asterisk" ? [{ name: "recording_token", label: "Recording token", type: "password", required: true, secret: true }] : [],
});

describe("Voice connector readiness", () => {
  it.each([
    { definition: sip, connection: "satisfai-sip" },
    { definition: livePbx, connection: "satisfai-pbx" },
  ])("uses an independent $connection connection and requires a current saved test", async ({ definition, connection }) => {
    const current = { ...savedSip, provider: definition.provider, id: connection + "-account" };
    const { requests } = mockApi({ catalog: [definition], accounts: [current], account: current, testStatus: "ready" });
    const user = userEvent.setup();
    const confirmation = vi.spyOn(window, "confirm").mockReturnValue(true);
    renderPage();
    await waitForPage();
    const enable = screen.getByRole("switch", { name: "Enabled" });
    expect(enable).toHaveProperty("disabled", true);
    await user.click(screen.getByText("Connect Asterisk"));
    expect(document.body.textContent).toContain("wss://api.example.test/api/voice/asterisk");
    expect(document.body.textContent).toContain("username = " + current.id);
    expect(document.body.textContent).toContain("[" + connection + "]");
    expect(document.body.textContent).toContain("Dial(WebSocket/" + connection + "/c(ulaw)f(json))");
    expect(screen.getByText(/open Agent Studio, select an agent and choose Call sources/)).toBeTruthy();
    expect(screen.getByLabelText("Phone number or extension")).toHaveProperty("maxLength", 64);
    expect(screen.queryByText("Assigned agent ID")).toBeNull();
    expect(screen.queryByText("Import recordings")).toBeNull();
    expect(screen.queryByText("Connect your PBX")).toBeNull();
    const test = screen.getByRole("button", { name: "Test connection" });
    await user.click(test);
    await screen.findByText("Safe ready message.");
    expect(enable).toHaveProperty("disabled", false);
    expect(enable).toHaveProperty("checked", false);
    await user.type(screen.getByLabelText("Gateway token *"), "draft-secret");
    expect(enable).toHaveProperty("disabled", true);
    expect(test).toHaveProperty("disabled", true);
    expect(document.body.textContent).not.toContain("draft-secret");
    await user.clear(screen.getByLabelText("Gateway token *"));
    await user.click(enable);
    await user.click(screen.getByRole("button", { name: "Save connector" }));
    expect(confirmation).toHaveBeenCalledWith("Enable live calls for this connector?");
    const body = JSON.parse(String(requests.find(r => r.init?.method === "PUT")?.init?.body));
    expect(body.enabled).toBe(true);
    expect(body.configuration).toEqual({ line: "", deployment_id: "published-id", language: "hy" });
    expect(body.secrets).toEqual({});
  });
  it.each([sip, livePbx])("preserves unpublished assignments only until a deployment is entered for $provider", async (definition) => {
    const assigned = "9b45f034-371c-4a26-8864-a93447aa8257";
    const deployment = "4a7feab3-ef28-454b-8181-b4010804025b";
    const current = { ...savedSip, provider: definition.provider,
      configuration: { language: "hy", line: "101", agent_id: assigned } };
    const { requests } = mockApi({ catalog: [definition], accounts: [current], account: current });
    const user = userEvent.setup();
    renderPage();
    await waitForPage();
    expect(screen.queryByLabelText("Assigned agent ID")).toBeNull();
    expect(document.body.textContent).not.toContain(assigned);
    const save = screen.getByRole("button", { name: "Save connector" });
    await user.type(screen.getByLabelText("Phone number or extension"), "2");
    await user.click(save);
    await screen.findByText("Connector configuration saved.");
    await user.type(screen.getByLabelText("Deployment ID *"), deployment);
    await user.click(save);
    const writes = requests.filter(r => r.init?.method === "PUT").map(r => JSON.parse(String(r.init?.body)));
    expect(writes).toHaveLength(2);
    expect(writes[0].enabled).toBe(false);
    expect(writes[0].configuration).toEqual({ language: "hy", line: "1012", agent_id: assigned });
    expect(writes[1].configuration).toEqual({ language: "hy", line: "101", deployment_id: deployment });
    expect(writes[1].secrets).toEqual({});
  });
  it("renders no live trunk instructions for a recording-only account", () => {
    const { container } = render(<AsteriskSetup provider="asterisk" baseUrl={settings.baseUrl} accountId="pbx-files" />);
    expect(container.textContent).toBe("");
  });
  it.each(["credentials_verified", "configuration_valid", "permission_denied", "organization_mismatch", "ready"])(
    "keeps activation locked with non-ready or expired results (%s)", async (status) => {
      const current = { ...savedSip, last_test_status: status, last_test_message: "Previous check",
        last_tested_at: new Date(Date.now() - (status === "ready" ? 901000 : 100)).toISOString() };
      mockApi({ catalog: [sip], accounts: [current], account: current });
      renderPage();
      await waitForPage();
      expect(screen.getByText("Previous check")).toBeTruthy();
      expect(screen.getByRole("switch", { name: "Enabled" })).toHaveProperty("disabled", true);
    });
  it("does not mix late configuration responses or discard a draft without confirmation", async () => {
    let resolve!: (value: Response) => void;
    const delayed = new Promise<Response>((done) => { resolve = done; });
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/catalog")) return json([whatsapp, sip]);
      if (url.endsWith("/sip")) return delayed;
      if (url.includes("/audit?")) return json([]);
      return json([savedSip]);
    }));
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: /WhatsApp Business Calling/ }));
    await waitForPage();
    await act(async () => { resolve(json(savedSip)); await delayed; });
    expect(screen.getByLabelText("Display name *")).toHaveProperty("value", whatsapp.display_name);
    await user.type(screen.getByLabelText("Access token *"), "keep");
    vi.spyOn(window, "confirm").mockReturnValue(false);
    await user.click(screen.getByRole("button", { name: /SIP \/ PSTN/ }));
    expect(screen.getByLabelText("Access token *")).toHaveProperty("value", "keep");
  });
});

describe("Recorded calls", () => {
  it.each(["whatsapp", "teams", "asterisk"])("allows an explicit %s file upload before account setup", async (provider) => {
    const { requests } = mockApi({ catalog: [recorded(provider)], accounts: [], remote: () => json({ conversationId: "call-41" }, 202) });
    const user = userEvent.setup();
    render(<VoiceConnectorsPage settings={importSettings} onUnauthorized={vi.fn()} />);
    await waitForPage();
    expect(screen.queryByText("Live calls")).toBeNull();
    const file = new File(["sample"], "recording.mp3", { type: "audio/mpeg" });
    await user.upload(screen.getByLabelText("Recording file"), file);
    expect(requests.some(r => r.url.includes("/recordings"))).toBe(false);
    await user.click(screen.getByRole("button", { name: "Upload recording" }));
    await screen.findByText(/call-41/);
    const post = requests.find(r => r.url.endsWith("/" + provider + "/recordings/upload"));
    expect(post?.init?.method).toBe("POST");
    expect((post?.init?.body as FormData).get("audio")).toHaveProperty("name", "recording.mp3");
  });
  it("keeps PBX recording push separate from the live agent and never displays the actual token", async () => {
    const current: VoiceConnectorAccount = { ...savedSip, id: "pbx-1", provider: "asterisk", enabled: true, runtime_active: true,
      display_name: "Asterisk / FreePBX", configuration: {}, secret_fields: { recording_token: true } };
    const { requests } = mockApi({ catalog: [sip, recorded("asterisk")], accounts: [current], account: current });
    const user = userEvent.setup();
    render(<VoiceConnectorsPage settings={importSettings} onUnauthorized={vi.fn()} />);
    await waitForPage();
    await user.click(screen.getByText("Connect your PBX"));
    expect(document.body.textContent).toContain("https://api.example.test/api/voice/asterisk/pbx-1/recordings");
    expect(document.body.textContent).toContain("Authorization: Bearer <recording_token>");
    expect(document.body.textContent).toContain("audio, recording_id");
    expect(document.body.textContent).toContain("Checks the saved token only.");
    expect(screen.queryByText("Find recordings")).toBeNull();
    expect(screen.queryByText("Live calls")).toBeNull();
    await user.type(screen.getByLabelText("Recording token *"), "synthetic-secret");
    expect(document.body.textContent).not.toContain("synthetic-secret");
    expect(requests.some(r => r.url.includes("/recordings"))).toBe(false);
  });
  it("rejects oversized files locally and reports duplicate uploads without queueing twice", async () => {
    const { requests } = mockApi({ catalog: [recorded("teams")], accounts: [], remote: () => json({}, 409) });
    const user = userEvent.setup();
    render(<VoiceConnectorsPage settings={importSettings} onUnauthorized={vi.fn()} />);
    await waitForPage();
    const picker = screen.getByLabelText("Recording file");
    const large = new File(["test"], "long.wav", { type: "audio/wav" });
    Object.defineProperty(large, "size", { value: 60 * 1024 * 1024 + 1 });
    await user.upload(picker, large);
    expect(screen.getByRole("alert").textContent).toContain("60 MB");
    expect(requests.some(r => r.url.includes("/recordings"))).toBe(false);
    const file = new File(["test"], "recording.wav", { type: "audio/wav" });
    await user.upload(picker, file);
    await user.click(screen.getByRole("button", { name: "Upload recording" }));
    expect(await screen.findByText("This recording has already been imported.")).toBeTruthy();
    expect(requests.filter(r => r.url.includes("/recordings"))).toHaveLength(1);
  });
  it("hides recording imports without calls.upload write access", async () => {
    mockApi({ catalog: [recorded("teams")], accounts: [] });
    renderPage();
    await waitForPage();
    expect(screen.queryByText("Import recordings")).toBeNull();
  });
  it.each(["teams", "whatsapp"])("queries and imports a selected %s recording using the exact listed range", async (provider) => {
    const current = { ...account, provider, id: "account-123" };
    const { requests } = mockApi({ catalog: [recorded(provider)], accounts: [current], account: current,
      remote: (url) => url.endsWith("/import") ? json({ conversationId: "conv-19" }, 202) : json([
        { id: "new", created_at: "2026-12-23T11:00:00Z", imported: false },
        { id: "old", created_at: "2026-12-23T10:00:00Z", imported: true },
      ]) });
    const user = userEvent.setup();
    render(<VoiceConnectorsPage settings={importSettings} onUnauthorized={vi.fn()} />);
    await waitForPage();
    if (provider === "whatsapp") expect(document.body.textContent).toContain("https://api.example.test/api/voice/whatsapp/account-123");
    if (provider === "teams") {
      expect(document.body.textContent).toContain("Only calls where this user started the recording");
      expect(document.body.textContent).toContain("For meetings, assign an application access policy to the organizer.");
    }
    expect(requests.some(r => r.url.includes("/recordings"))).toBe(false);
    await user.click(screen.getByRole("button", { name: "Find recordings" }));
    const radios = await screen.findAllByRole("radio");
    expect(radios[1]).toHaveProperty("disabled", true);
    const button = screen.getByRole("button", { name: "Import selected recording" });
    expect(button).toHaveProperty("disabled", true);
    await user.click(radios[0]);
    await user.click(button);
    await screen.findByText(/conv-19/);
    const range = new URL(requests.find(r => r.url.includes("/recordings?"))!.url).searchParams;
    const post = requests.find(r => r.url.endsWith("/recordings/import"));
    expect(JSON.parse(String(post?.init?.body))).toEqual({ id: "new", from: range.get("from"), to: range.get("to"), expected_version: 2 });
    expect(radios[0]).toHaveProperty("disabled", true);
  });
});

describe("VoiceConnectorsPage responsive end-to-end flow", () => {
  it("contains explicit tablet and mobile layout adaptations", async () => {
    const stylesCss = readFileSync("src/styles.css", "utf8");
    expect(stylesCss).toContain("@media (max-width: 780px)");
    expect(stylesCss).toMatch(/\.voice-connectors-layout\s*\{\s*grid-template-columns:\s*1fr/);
    expect(stylesCss).toContain("@media (max-width: 520px)");
    mockApi();
    const { container } = render(<VoiceConnectorsPage settings={settings} onUnauthorized={vi.fn()} />);
    await waitForPage();
    expect(container.querySelector(".voice-connectors-layout")).toBeTruthy();
  });

  it("configures and tests WhatsApp using mocked API responses", async () => {
    const { requests } = mockApi({ accounts: [] });
    const user = userEvent.setup();
    renderPage();
    await waitForPage();

    await user.clear(screen.getByLabelText("Meta API version *"));
    await user.type(screen.getByLabelText("Meta API version *"), "v24.0");
    await user.clear(screen.getByLabelText("Media gateway URL *"));
    await user.type(screen.getByLabelText("Media gateway URL *"), "https://media.example.test/");
    await user.selectOptions(screen.getByLabelText("Region *"), "eu");
    await user.type(screen.getByLabelText("Access token *"), "new-secret");
    await user.click(screen.getByRole("switch", { name: "Enabled" }));
    await user.click(screen.getByRole("button", { name: "Save connector" }));
    await screen.findByText("Connector configuration saved.");

    const put = requests.find((request) => request.init?.method === "PUT");
    const body = JSON.parse(String(put?.init?.body));
    expect(body).toMatchObject({
      enabled: true,
      configuration: { api_version: "v24.0", media_gateway_base_uri: "https://media.example.test/", region: "eu" },
      secrets: { access_token: "new-secret" },
      clear_secrets: [],
      expected_version: 0,
    });
    expect((screen.getByLabelText("Access token *") as HTMLInputElement).value).toBe("");

    await user.click(screen.getByRole("button", { name: "Test connection" }));
    expect(await screen.findByText("Safe connected message.")).toBeTruthy();
    const audit = screen.getByRole("table");
    expect(within(audit).getByText("Configuration Updated")).toBeTruthy();
    expect(within(audit).getByText("trace-123")).toBeTruthy();
  }, 15_000);
});

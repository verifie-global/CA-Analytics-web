// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SmsProvidersPanel } from "./SmsProvidersPanel";
import type { SmsLogs, SmsProvider, SmsSettings } from "./smsProvidersApi";
import type { AppSettings } from "./types";

const settings: AppSettings = {
  companyId: "5", accessToken: "test-token", baseUrl: "https://example.test", apiToken: "",
  userId: 3, userRole: "User", permissions: { smsSettings: "write" },
};
const path = settings.baseUrl + "/api/companies/5/sms-providers";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json" },
});
const button = (name: string) => screen.getByRole("button", { name });
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const change = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const dexatel: SmsProvider = {
  name: "Dexatel", source: "company", configured: true, enabled: true,
  fields: [
    { key: "Sender", secret: false, required: true, choices: [] },
    { key: "ApiKey", secret: true, required: true, choices: [] },
  ],
  values: { Sender: "Demo" }, storedSecrets: ["ApiKey"],
};
const pending: SmsProvider = {
  name: "Paradox", source: "pending", configured: false, enabled: false, fields: [], values: {}, storedSecrets: [],
};
const paradox: SmsProvider = {
  ...pending, source: "none", deliveryAvailable: false, fields: dexatel.fields,
};
const saved: SmsSettings = {
  version: 4, deliveryEnabled: false, canStoreSecrets: true, defaultProvider: "Dexatel",
  providers: [dexatel, pending],
};

function api(data: SmsSettings = saved) {
  const mock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === path && !init?.method) return json(data);
    if ((url === path + "/Dexatel" || url === path + "/Paradox") && init?.method === "PUT") {
      const { enabled, values: { Sender } } = JSON.parse(String(init.body));
      const providers = data.providers.map(provider => url === path + "/" + provider.name
        ? { ...provider, source: "company", configured: true, enabled, values: { Sender }, storedSecrets: ["ApiKey"] }
        : provider);
      return json({ ...data, version: 5, providers });
    }
    if ((url === path + "/Dexatel/test" || url === path + "/Paradox/test") && init?.method === "POST") {
      return json({ status: JSON.parse(String(init.body)).send ? "accepted" : "valid" });
    }
    if (url.startsWith(path + "/logs?")) {
      const page = Number(new URL(url).searchParams.get("page"));
      return json({
        page, total: 26,
        items: [{
          provider: "Dexatel", createdAt: "2026-01-15T14:15:16Z", kind: "invitation",
          status: page === 1 ? "blocked" : "failed",
        }],
      } satisfies SmsLogs);
    }
    return json({}, 404);
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}

describe("SMS providers", () => {
  it("does not load or render profiles with a partner token or no permission", () => {
    const mock = api();
    const view = render(<SmsProvidersPanel settings={{ ...settings, apiToken: "partner", userRole: "Admin" }} />);
    expect(view.container.textContent).toBe("");
    view.rerender(<SmsProvidersPanel settings={{ ...settings, permissions: {} }} />);
    expect(view.container.textContent).toBe("");
    expect(mock).not.toHaveBeenCalled();
  });

  it("keeps delivery locked while allowing validation of the saved profile", async () => {
    const mock = api();
    render(<SmsProvidersPanel settings={settings} />);
    await screen.findByText("SMS delivery is disabled");
    expect(screen.queryByLabelText("Recipient")).toBeNull();
    expect(button("Test SMS").matches(":disabled")).toBe(true);
    fireEvent.click(button("Test SMS"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
    const [url, init] = mock.mock.calls[0];
    expect(url).toBe(path);
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer test-token");
    expect(init?.cache).toBe("no-store");
    expect(field("API key").value).toBe("");
    expect(field("API key").type).toBe("password");
    fireEvent.click(button("Validate settings"));
    await screen.findByText("Settings are valid. No SMS was sent.");
    const posts = mock.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(posts).toHaveLength(1);
    expect(posts[0][0]).toBe(path + "/Dexatel/test");
    expect(JSON.parse(String(posts[0][1]?.body))).toEqual({ version: 4, send: false });
  });

  it("saves a sender change without copying stored credentials into the request", async () => {
    const mock = api();
    render(<SmsProvidersPanel settings={settings} />);
    await screen.findByDisplayValue("Demo");
    change("Sender", "Brand");
    expect(button("Validate settings").matches(":disabled")).toBe(true);
    fireEvent.click(button("Save provider"));
    await screen.findByText("Provider settings saved.");
    const writes = mock.mock.calls.filter(([, init]) => init?.method === "PUT");
    expect(writes).toHaveLength(1);
    expect(writes[0][0]).toBe(path + "/Dexatel");
    expect(JSON.parse(String(writes[0][1]?.body))).toEqual({
      version: 4, enabled: true, makeDefault: true, values: { Sender: "Brand" },
    });
  });

  it("requires confirmation before sending a test to the entered number", async () => {
    const mock = api({ ...saved, deliveryEnabled: true });
    render(<SmsProvidersPanel settings={settings} />);
    await screen.findByDisplayValue("Demo");
    change("Recipient", "123");
    expect(button("Test SMS").matches(":disabled")).toBe(true);
    change("Recipient", "+12025550123");
    fireEvent.click(button("Test SMS"));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("+12025550123");
    expect(dialog.textContent).toContain("Dexatel");
    expect(mock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
    fireEvent.click(within(dialog).getByRole("button", { name: "Send test SMS" }));
    await screen.findByText("The provider accepted the test SMS.");
    expect(field("Recipient").value).toBe("");
    await waitFor(() => expect(mock.mock.calls.filter(([url]) => url === path + "/logs?page=1")).toHaveLength(2));
    const posts = mock.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(posts).toHaveLength(1);
    expect(posts[0][0]).toBe(path + "/Dexatel/test");
    expect(JSON.parse(String(posts[0][1]?.body))).toEqual({
      version: 4, send: true, recipient: "+12025550123", confirmed: true,
    });
  });

  it("lets readers page through logs without allowing changes or tests", async () => {
    const mock = api({ ...saved, deliveryEnabled: true });
    const read: AppSettings = { ...settings, permissions: { smsSettings: "read" } };
    render(<SmsProvidersPanel settings={read} />);
    await screen.findByText("View only");
    expect(field("Sender").matches(":disabled")).toBe(true);
    expect(screen.queryByRole("button", { name: /Save provider|Remove provider|Validate settings|Test SMS/ })).toBeNull();
    fireEvent.submit(screen.getByRole("form", { name: "Dexatel" }));
    const logs = await screen.findByRole("table", { name: "Delivery logs" });
    expect(within(logs).getByText("Invitation")).toBeTruthy();
    expect(within(logs).getByText("Blocked")).toBeTruthy();
    fireEvent.click(button("Next"));
    await screen.findByText("Failed");
    expect(button("Next").matches(":disabled")).toBe(true);
    expect(mock.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"])).toEqual([
      [path, "GET"], [path + "/logs?page=1", "GET"], [path + "/logs?page=2", "GET"],
    ]);
  });

  it("preserves the pending Paradox view on older servers", async () => {
    const mock = api();
    render(<SmsProvidersPanel settings={settings} />);
    await screen.findByDisplayValue("Demo");
    fireEvent.click(button("Paradox"));
    expect(screen.getByText(/after the Paradox SMS API is verified/)).toBeTruthy();
    expect(screen.queryByLabelText("API key")).toBeNull();
    expect(screen.queryByRole("button", { name: /Save provider|Validate settings|Test SMS/ })).toBeNull();
    expect(mock.mock.calls.some(([, init]) => init?.method)).toBe(false);
  });

  it.each([false, true])("saves and validates Paradox offline with server delivery enabled = %s", async deliveryEnabled => {
    const mock = api({ ...saved, deliveryEnabled, providers: [dexatel, paradox] });
    render(<SmsProvidersPanel settings={settings} />);
    fireEvent.click(await screen.findByRole("button", { name: "Paradox" }));
    expect(screen.getByText(/API endpoint and the response confirming message acceptance/)).toBeTruthy();
    expect(field("Enable provider").matches(":disabled")).toBe(true);
    expect(field("Use as default").matches(":disabled")).toBe(true);
    expect(field("Sender").value).toBe("");
    expect(field("API key").type).toBe("password");
    change("Sender", "DemoBrand");
    expect(button("Save provider").matches(":disabled")).toBe(true);
    change("API key", "demo-only");
    fireEvent.click(button("Save provider"));
    await screen.findByText("Provider settings saved.");
    expect(field("API key").value).toBe("");
    expect(screen.queryByLabelText("Recipient")).toBeNull();
    expect(button("Test SMS").matches(":disabled")).toBe(true);
    fireEvent.click(button("Test SMS"));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(button("Validate settings"));
    await screen.findByText("Settings are valid. No SMS was sent.");
    const requests = mock.mock.calls.filter(([, init]) => init?.method)
      .map(([url, init]) => [url, init?.method, JSON.parse(String(init?.body))]);
    expect(requests).toEqual([
      [path + "/Paradox", "PUT", {
        version: 4, enabled: false, makeDefault: false, values: { Sender: "DemoBrand", ApiKey: "demo-only" },
      }],
      [path + "/Paradox/test", "POST", { version: 5, send: false }],
    ]);
    fireEvent.click(button("Dexatel"));
    expect(!!screen.queryByLabelText("Recipient")).toBe(deliveryEnabled);
  });

  it("blocks delivery for a provider marked unavailable even when its saved profile is enabled", async () => {
    api({ ...saved, deliveryEnabled: true, providers: [{ ...dexatel, deliveryAvailable: false }] });
    render(<SmsProvidersPanel settings={settings} />);
    await screen.findByDisplayValue("Demo");
    expect(screen.queryByLabelText("Recipient")).toBeNull();
    expect(button("Test SMS").matches(":disabled")).toBe(true);
    expect(button("Validate settings").matches(":disabled")).toBe(false);
  });

  it("requires new credentials on account changes and a complete Twilio authentication method", async () => {
    const account = "AC" + "a".repeat(32);
    const twilio: SmsProvider = {
      ...dexatel, name: "Twilio", values: { From: "Demo", AccountSid: account }, storedSecrets: ["AuthToken"],
      fields: [
        { key: "AccountSid", secret: false, required: true, choices: [] },
        { key: "From", secret: false, required: true, choices: [] },
        ...["AuthToken", "ApiKeySid", "ApiKeySecret"].map(key => ({ key, secret: true, required: false, choices: [] })),
      ],
    };
    api({ ...saved, defaultProvider: "Twilio", providers: [twilio] });
    render(<SmsProvidersPanel settings={settings} />);
    await screen.findByDisplayValue(account);
    change("Account SID", "AC" + "b".repeat(32));
    expect(screen.getByRole("alert").textContent).toContain("Re-enter credentials");
    expect(button("Save provider").matches(":disabled")).toBe(true);
    change("API key SID", "SK" + "c".repeat(32));
    expect(button("Save provider").matches(":disabled")).toBe(true);
    change("API key secret", "demo-secret");
    expect(button("Save provider").matches(":disabled")).toBe(false);
    change("Auth token", "demo-token");
    expect(button("Save provider").matches(":disabled")).toBe(true);
  });

  it("clears a rotated key after saving and drops conflicting edits without echoing server errors", async () => {
    const mock = api();
    render(<SmsProvidersPanel settings={settings} />);
    await screen.findByText("Blocked");
    change("API key", "first-demo-key");
    fireEvent.click(button("Save provider"));
    await screen.findByText("Provider settings saved.");
    expect(field("API key").value).toBe("");
    expect(JSON.parse(String(mock.mock.calls[2][1]?.body)).values).toEqual({ Sender: "Demo", ApiKey: "first-demo-key" });
    mock.mockResolvedValueOnce(json({ message: "server echoed second-demo-key" }, 409));
    change("API key", "second-demo-key");
    fireEvent.click(button("Save provider"));
    await screen.findByText(/Settings changed elsewhere/);
    expect(document.body.textContent).not.toContain("second-demo-key");
    expect(field("API key").value).toBe("");
    expect(button("Save provider").matches(":disabled")).toBe(true);
  });
});

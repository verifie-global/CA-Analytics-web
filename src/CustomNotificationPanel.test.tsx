// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CustomNotificationPanel } from "./CustomNotificationPanel";
import { defaultSpec, type NotificationProfile, type NotificationSettings } from "./customNotificationApi";
import type { AppSettings } from "./types";

const settings: AppSettings = {
  companyId: "5", userId: 10, userRole: "User", baseUrl: "https://example.test",
  accessToken: "test", apiToken: "", permissions: { smsSettings: "write" },
};
const path = settings.baseUrl + "/api/companies/5/notification-apis";
const profile: NotificationProfile = {
  id: crypto.randomUUID(), revision: 3, hasSecret: true, headerNames: ["X-Branch"], enabled: false,
  makeDefault: false, approved: false,
  spec: { ...defaultSpec("push"), name: "Bank app", url: "https://bank.example.com/send" },
};
const saved: NotificationSettings = { version: 3, profiles: [profile], canStoreSecrets: true,
  smsEnabled: false, pushEnabled: false, pushDeliveryEnabled: false, infobipConfigured: true };
const json = (body: unknown, status = 200) => Response.json(body, { status });
const button = (name: string) => screen.getByRole("button", { name });
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const change = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const mock = () => {
  const send = vi.fn();
  vi.stubGlobal("fetch", send);
  return send;
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("validates locally via CallAnalytics and stores only disabled profiles when locked", async () => {
  const send = mock().mockResolvedValueOnce(json({ ...saved, profiles: [], version: 0 }))
    .mockResolvedValueOnce(json({ approved: false, accepted: null })).mockResolvedValueOnce(json(saved));
  render(<CustomNotificationPanel settings={settings}/>);
  await screen.findByLabelText("Integration name", {}, { timeout: 5000 });
  change("Channel", "push");
  change("Integration name", "Bank app");
  change("Endpoint URL", profile.spec.url);
  change("Bearer token", "secret-placeholder");
  fireEvent.click(button("Add header"));
  change("Header name 1", "X-Branch");
  change("Header value 1", "header-placeholder");
  expect(field("Enable delivery").disabled).toBe(true);
  expect(field("Default for this channel").disabled).toBe(true);
  fireEvent.click(button("Validate offline"));
  await screen.findByText(/Configuration is valid/);
  expect(send.mock.calls[1][0]).toMatch(/notification-apis\/[a-f0-9-]{36}\/validate$/);
  expect(send.mock.calls[1][1].method).toBe("POST");
  fireEvent.click(button("Save API"));
  await screen.findByText("Integration saved.");
  expect(send).toHaveBeenCalledTimes(3);
  expect(send.mock.calls.every(([url]) => String(url).startsWith(path))).toBe(true);
  const init = send.mock.calls[2][1];
  expect(init.method).toBe("PUT");
  expect(JSON.parse(init.body)).toMatchObject({ secret: "secret-placeholder", headers: { "X-Branch": "header-placeholder" },
    spec: { channel: "push" }, version: 0, enabled: false, makeDefault: false });
  expect(field("Bearer token").value).toBe("");
  expect(field("Header value 1").value).toBe("");
  expect(document.body.innerHTML).not.toContain("secret-placeholder");
});

it("retains blank secrets, handles conflicts without exposing errors, and confirms deletion", async () => {
  const send = mock().mockResolvedValueOnce(json(saved)).mockResolvedValueOnce(json({ message: "remote-provider-secret" }, 409))
    .mockResolvedValueOnce(json(saved)).mockResolvedValueOnce(json({ ...saved, profiles: [], version: 4 }));
  render(<CustomNotificationPanel settings={settings}/>);
  await screen.findByDisplayValue("Bank app");
  change("Integration name", "Renamed");
  fireEvent.click(button("Save API"));
  await screen.findByText(/settings changed/);
  expect(document.body.textContent).not.toContain("remote-provider-secret");
  expect(JSON.parse(send.mock.calls[1][1].body)).toMatchObject({ version: 3, secret: null, headers: { "X-Branch": null } });
  fireEvent.click(button("Reload"));
  fireEvent.click(button("Discard changes"));
  await screen.findByDisplayValue("Bank app");
  fireEvent.click(button("Remove API"));
  const dialog = screen.getByRole("dialog", { name: "Remove API" });
  expect(send).toHaveBeenCalledTimes(3);
  fireEvent.click(within(dialog).getByRole("button", { name: "Remove API" }));
  await screen.findByText("Integration removed.");
  expect(send.mock.calls[3][0]).toBe(path + "/" + profile.id + "?version=3");
  expect(send.mock.calls[3][1].method).toBe("DELETE");
});

it("prevents company-token access, enforces read-only grants and resets fields on a company change", async () => {
  const send = mock().mockResolvedValueOnce(json(saved)).mockResolvedValueOnce(json({ ...saved, profiles: [] }));
  const view = render(<CustomNotificationPanel settings={{ ...settings, userRole: "Admin", apiToken: "partner" }}/>);
  expect(send).toHaveBeenCalledTimes(0);
  view.rerender(<CustomNotificationPanel settings={{ ...settings, permissions: { smsSettings: "read" } }}/>);
  await screen.findByDisplayValue("Bank app");
  expect(field("Integration name").matches(":disabled")).toBe(true);
  expect(screen.queryByRole("button", { name: "Save API" })).toBeNull();
  view.rerender(<CustomNotificationPanel settings={{ ...settings, companyId: "6" }}/>);
  await waitFor(() => expect(field("Integration name").value).toBe(""));
  expect(send.mock.calls[1][0]).toContain("/companies/6/");
  expect(screen.queryByDisplayValue("Bank app")).toBeNull();
});

it("opens a push profile from the directory and separates server-managed Infobip", async () => {
  mock().mockResolvedValueOnce(json(saved));
  const open = vi.fn();
  render(<CustomNotificationPanel settings={settings} pushOnly openPush={open}/>);
  await screen.findByText("Infobip");
  expect(screen.getByText("Push delivery is disabled.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Bank app/ }));
  expect(open).toHaveBeenCalledWith(profile.id);
  fireEvent.click(button("+ Add push API"));
  expect(open).toHaveBeenLastCalledWith("new-push");
});

it("shows unlocked channels, keeps a draft during monitoring, and invalidates stale approvals", async () => {
  const oauth = { ...profile, approved: true, enabled: true, makeDefault: true,
    spec: { ...profile.spec, auth: "oauth2", clientId: "demo", tokenUrl: "https://login.example.com/token",
      environment: "production", certificateAlias: "client-1" } };
  const send = mock().mockResolvedValueOnce(json({ ...saved, smsEnabled: true, pushEnabled: true,
    profiles: [oauth], certificates: { sms: [], push: ["client-1"] } }))
    .mockResolvedValueOnce(json({ days: 7, page: 1, total: 0, counts: {}, items: [] }));
  render(<CustomNotificationPanel settings={settings}/>);
  await screen.findByText("SMS · Unlocked");
  expect(screen.getByText("Push · Unlocked")).toBeTruthy();
  expect(field("Enable delivery").checked).toBe(true);
  expect(field("mTLS certificate alias").list?.options[0].value).toBe("client-1");
  change("Token URL", "https://login.example.com/changed");
  expect(field("Enable delivery").checked).toBe(false);
  expect(field("Enable delivery").disabled).toBe(true);
  expect(field("Default for this channel").checked).toBe(false);
  fireEvent.click(button("Delivery activity"));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[1][0]).toContain(path + "/attempts");
  fireEvent.click(button("API settings"));
  expect(field("Token URL").value).toBe("https://login.example.com/changed");
});

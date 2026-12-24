// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProcessingSettingsPage } from "./ProcessingSettingsPage";
import { SmtpSettingsPanel } from "./SmtpSettingsPanel";
import { smtpMessages } from "./smtpMessages";
import type { SmtpSettings } from "./smtpApi";
import type { AppSettings } from "./types";

const settings: AppSettings = {
  companyId: "5", accessToken: "test-token", baseUrl: "https://example.test", apiToken: "",
  userId: 3, userRole: "User", permissions: { smtpSettings: "write" },
};
const profile: SmtpSettings = {
  version: 4, source: "company", configured: true, enabled: true, host: "smtp.example.org",
  security: "starttls", port: 587, senderEmail: "notify@example.org", senderName: "Demo", username: "login",
  hasPassword: true, canStorePassword: true, testRecipient: "owner@example.org", serverDefaultAvailable: false,
};
const path = "https://example.test/api/companies/5/smtp-settings";
const stt = {
  value: null, loading: false, saving: false, forbidden: false, errorMessage: "", successMessage: "",
  modelChanged: false, save: vi.fn(),
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json" },
});
function api(data = profile) {
  const mock = vi.fn(async (_url: string, _init?: RequestInit) => json(data));
  vi.stubGlobal("fetch", mock);
  return mock;
}
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const change = (name: string, value: string) => fireEvent.change(field(name), {target: {value}});
const save = () => fireEvent.click(button("Save settings"));
afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/");
  vi.unstubAllGlobals();
});

describe("Shared SMTP settings", () => {
  it("isolates SMTP-only settings access and suppresses tests and writes for readers", async () => {
    const mock = api();
    const read: AppSettings = {...settings, permissions:{smtpSettings:"read"}};
    render(<ProcessingSettingsPage settings={read} sttSettings={stt}/>);
    expect(await screen.findByDisplayValue(profile.host)).toBeTruthy();
    expect(field("Password").value).toBe("");
    expect(field("Username").matches(":disabled")).toBe(true);
    expect(screen.queryByRole("button")).toBeNull();
    fireEvent.submit(screen.getByRole("form"));
    expect(mock).toHaveBeenCalledTimes(1);
    expect(mock.mock.calls[0][0]).toBe(path);
    expect(new Headers(mock.mock.calls[0][1]?.headers).get("Authorization")).toBe("Bearer test-token");
  });

  it("supports the Settings deep link and drops the panel when access is revoked", async () => {
    const mock = api();
    window.history.replaceState({}, "", "/admin/processing-settings#smtp");
    const mixed: AppSettings = {...settings, permissions:{smtpSettings:"write","processingSettings.stt":"read"}};
    const view = render(<ProcessingSettingsPage settings={mixed} sttSettings={stt}/>);
    expect(await screen.findByDisplayValue(profile.host)).toBeTruthy();
    fireEvent.click(button("Call processing"));
    expect(window.location.hash).toBe("");
    expect(screen.queryByDisplayValue(profile.host)).toBeNull();
    fireEvent.click(button("Email (SMTP)"));
    expect(window.location.hash).toBe("#smtp");
    expect(await screen.findByDisplayValue(profile.host)).toBeTruthy();
    view.rerender(<ProcessingSettingsPage settings={{...settings,permissions:{}}} sttSettings={stt}/>);
    expect(screen.queryByDisplayValue(profile.host)).toBeNull();
    expect(mock.mock.calls.filter(([url]) => url===path)).toHaveLength(2);
  });

  it("never loads or exposes settings to a partner token", () => {
    const mock = api();
    render(<SmtpSettingsPanel settings={{...settings,userRole:"Admin",apiToken:"partner"}}/>);
    expect(mock).not.toHaveBeenCalled();
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("retains the password without sending it when changing only the sender", async () => {
    const mock = api();
    render(<SmtpSettingsPanel settings={settings}/>);
    await screen.findByDisplayValue(profile.host);
    change("Sender name (optional)", "Notifications");
    expect(button("Test connection").disabled).toBe(true);
    save();
    await screen.findByText("Email settings saved.");
    const [url, init] = mock.mock.calls[1];
    expect(url).toBe(path);
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(String(init?.body))).toEqual({
      version:4, enabled:true, host:profile.host, port:587, security:"starttls",
      senderEmail:profile.senderEmail, senderName:"Notifications", username:"login",
    });
  });

  it("requires replacement credentials when the target changes, then clears the draft password", async () => {
    const mock = api();
    render(<SmtpSettingsPanel settings={settings}/>);
    await screen.findByDisplayValue(profile.host);
    change("Connection security","tls");
    expect(field("Port").value).toBe("465");
    expect(button("Save settings").disabled).toBe(true);
    change("Password","temporary-login");
    save();
    await screen.findByText("Email settings saved.");
    expect(JSON.parse(String(mock.mock.calls[1][1]?.body))).toMatchObject({
      version:4,security:"tls",port:465,password:"temporary-login",
    });
    expect(field("Password").value).toBe("");
    change("Username","");
    save();
    await waitFor(() => expect(mock).toHaveBeenCalledTimes(3));
    expect(JSON.parse(String(mock.mock.calls[2][1]?.body))).toMatchObject({clearPassword:true,username:""});
  });

  it("only tests saved settings on demand and never submits an arbitrary recipient", async () => {
    const mock = api({...profile,enabled:false,configured:false});
    render(<SmtpSettingsPanel settings={settings}/>);
    await screen.findByText("owner@example.org");
    expect(mock).toHaveBeenCalledTimes(1);
    mock.mockResolvedValueOnce(json({ok:true}));
    fireEvent.click(button("Test connection"));
    await screen.findByText("Connection verified. No email was sent.");
    mock.mockResolvedValueOnce(json({ok:true}));
    fireEvent.click(button("Send test email"));
    await screen.findByText(/accepted the test email/);
    for (const [index,sendEmail] of [[1,false],[2,true]] as const) {
      const [url,init] = mock.mock.calls[index];
      expect(url).toBe(path + "/test");
      expect(init?.method).toBe("POST");
      expect(JSON.parse(String(init?.body))).toEqual({version:4,sendEmail});
    }
  });

  it("only offers a connection check without an eligible address and handles safe test failures", async () => {
    const mock = api({...profile, testRecipient:null});
    render(<SmtpSettingsPanel settings={settings}/>);
    await screen.findByText(/connection test sends no email/);
    expect(screen.queryByRole("button", {name:"Send test email"})).toBeNull();
    mock.mockResolvedValueOnce(json({code:"tls", message:"raw server response"},400));
    fireEvent.click(button("Test connection"));
    await screen.findByText("Check the encryption mode, certificate and port.");
    expect(screen.queryByText("raw server response")).toBeNull();
    mock.mockResolvedValueOnce(json({code:"throttled"},429));
    fireEvent.click(button("Test connection"));
    await screen.findByText("Please wait before testing again.");
  });

  it("blocks credential entry when password storage is unavailable", async () => {
    api({...profile,canStorePassword:false});
    render(<SmtpSettingsPanel settings={settings}/>);
    await screen.findByText(/Password storage is unavailable/);
    expect(field("Password").disabled).toBe(true);
    change("Server hostname", "changed.example.org");
    expect(button("Save settings").disabled).toBe(true);
  });

  it("supports disabling inherited delivery without exposing server credentials", async () => {
    const mock = api({...profile,source:"server",serverDefaultAvailable:true,version:0});
    render(<SmtpSettingsPanel settings={settings}/>);
    await screen.findByText("Server default");
    expect(field("Server hostname").value).toBe("");
    expect(field("Username").value).toBe("");
    fireEvent.click(screen.getByRole("checkbox"));
    save();
    await screen.findByText("Email settings saved.");
    expect(JSON.parse(String(mock.mock.calls[1][1]?.body))).toMatchObject({
      version:0,enabled:false,host:"",senderEmail:"",username:"",
    });
  });

  it("requires confirmation to remove a company profile and uses optimistic concurrency", async () => {
    const mock = api({...profile,serverDefaultAvailable:true});
    render(<SmtpSettingsPanel settings={settings}/>);
    await screen.findByDisplayValue(profile.host);
    fireEvent.click(button("Use server default"));
    const dialog = await screen.findByRole("dialog");
    expect(mock).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole("button",{name:"Use server default"}));
    await screen.findByText("Email settings saved.");
    const [url,init] = mock.mock.calls[1];
    expect(url).toBe(path+"?version=4");
    expect(init?.method).toBe("DELETE");
  });

  it("does not echo server errors, blocks conflicting writes and clears stale credentials on reload", async () => {
    const mock = api();
    render(<SmtpSettingsPanel settings={settings}/>);
    await screen.findByDisplayValue(profile.host);
    mock.mockResolvedValueOnce(json({message:"password was temporary-secret"},409));
    change("Password","temporary-secret");
    save();
    await screen.findByText(/Settings changed elsewhere/);
    expect(screen.queryByText(/temporary-secret/)).toBeNull();
    expect(field("Password").value).toBe("");
    expect(button("Save settings").disabled).toBe(true);
    fireEvent.click(button("Reload settings"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(mock).toHaveBeenCalledTimes(3);
  });

  it("drops credentials across tenants and handles expired sessions", async () => {
    const mock = api();
    const expired = vi.fn();
    const view = render(<SmtpSettingsPanel settings={settings} onUnauthorized={expired}/>);
    await screen.findByDisplayValue(profile.host);
    change("Password","new-secret");
    mock.mockResolvedValueOnce(json({},401));
    view.rerender(<SmtpSettingsPanel settings={{...settings,companyId:"6"}} onUnauthorized={expired}/>);
    await waitFor(() => expect(expired).toHaveBeenCalledOnce());
    expect(screen.queryByDisplayValue("new-secret")).toBeNull();
    expect(screen.queryByDisplayValue(profile.host)).toBeNull();
    expect(smtpMessages("hy")("tab")).toContain("Էլ.");
    expect(smtpMessages("ru")("tab")).toContain("Почта");
  });
});

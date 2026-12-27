// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CustomNotificationEditor } from "./CustomNotificationEditor";
import { defaultSpec, draftFor, type NotificationProfile } from "./customNotificationApi";

const profile: NotificationProfile = {
  id: "demo", revision: 1, enabled: false, makeDefault: false, approved: false,
  spec: { ...defaultSpec("sms"), name: "Example", url: "https://api.example.org/messages" },
  hasSecret: true, headerNames: ["X-Client-ID"],
};

const check = vi.fn(async (_status: number, _response: string) => true);
function TestEditor({ saved, readOnly = false }: { saved?: NotificationProfile; readOnly?: boolean }) {
  const [draft, change] = useState(() => draftFor(saved));
  return <CustomNotificationEditor certificates={["bank-a"]} {...{ draft, change, profile: saved, readOnly, check, busy: false }} />;
}

const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const change = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const preview = () => screen.getByLabelText("Request preview").textContent ?? "";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  check.mockClear();
});

describe("Custom notification editor", () => {
  it("renders synthetic SMS and push requests without sending data or mixing secrets into the preview", () => {
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    render(<TestEditor />);
    change("Bearer token", "synthetic-credential");
    click("Add header");
    change("Header name 1", "X-Client");
    change("Header value 1", "synthetic-header");
    expect(field("Header value 1").type).toBe("password");
    expect(preview()).not.toContain("synthetic");
    expect(JSON.parse(preview()).mobileNumber).toBe("+12025550123");
    change("Channel", "push");
    expect(JSON.parse(preview()).customerId).toBe("000123");
    expect(JSON.parse(preview()).data.url).toContain("example.invalid");
    change("Message type", "reminder");
    expect(JSON.parse(preview()).data.url).toBe("");
    expect(network).not.toHaveBeenCalled();
    expect(check).not.toHaveBeenCalled();
  });

  it("inserts tokens at the selection and escapes substitution text", () => {
    render(<TestEditor />);
    change("JSON template", '{"to":"{{phone}}","body":"{{message}}","from":"replace"}');
    change("Sender ID", 'Demo "Brand"');
    const area = field("JSON template");
    const start = area.value.indexOf("replace");
    area.setSelectionRange(start, start + 7);
    click("{{senderId}}");
    expect(JSON.parse(area.value).from).toBe("{{senderId}}");
    expect(JSON.parse(preview()).from).toBe('Demo "Brand"');
    click("Format JSON");
    expect(area.value).toContain("\n");
    change("JSON template", '{"to":"{{customerId}}","body":"{{message}}"}');
    expect(area.getAttribute("aria-invalid")).toBe("true");
    change("JSON template", "[1]");
    expect(preview()).toBe("Enter a valid JSON object.");
  });

  it("shows saved secret hints only for the original identity and clears typed secrets on auth changes", () => {
    render(<TestEditor saved={profile}/>);
    expect(field("Channel").disabled).toBe(true);
    expect(field("Bearer token").placeholder).toContain("Leave blank");
    expect(field("Header value 1").placeholder).toContain("Leave blank");
    change("Endpoint URL", "https://other.example.org/send");
    expect(field("Bearer token").placeholder).toBe("");
    expect(field("Header value 1").placeholder).toBe("");
    change("Bearer token", "synthetic");
    change("Authentication", "basic");
    expect(field("Password").value).toBe("");
    click("Remove header 1");
    expect(screen.queryByLabelText("Header value 1")).toBeNull();
  });

  it("rejects duplicate statuses and resets the sample result when mapping changes", async () => {
    render(<TestEditor />);
    change("Accepted HTTP statuses", "202, 202");
    expect(field("Accepted HTTP statuses").getAttribute("aria-invalid")).toBe("true");
    change("Accepted HTTP statuses", "200, 202");
    expect(field("Accepted HTTP statuses").getAttribute("aria-invalid")).toBe("false");
    fireEvent.click(screen.getByText("Check a sample response"));
    change("HTTP status", "202");
    change("Sample JSON response", '{"success":true}');
    click("Check response");
    await screen.findByText("Accepted by these rules");
    expect(check).toHaveBeenCalledWith(202, '{"success":true}');
    change("Expected value", "OK");
    expect(screen.queryByText("Accepted by these rules")).toBeNull();
  });

  it("keeps OAuth credentials and certificate aliases out of previews and makes no token request", () => {
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    render(<TestEditor/>);
    change("Authentication", "oauth2");
    change("Token URL", "https://auth.example.org/token");
    change("Client ID", "synthetic-client");
    change("Client secret", "synthetic-secret");
    change("Scope", "messages.send");
    const cert = field("mTLS certificate alias");
    expect(cert.list?.options[0].value).toBe("bank-a");
    change("mTLS certificate alias", "bank-a");
    expect(field("Client secret").type).toBe("password");
    expect(preview()).not.toContain("synthetic");
    expect(preview()).not.toContain("bank-a");
    expect(screen.queryByText(/This alias is unavailable/)).toBeNull();
    change("mTLS certificate alias", "bad/path");
    expect(cert.getAttribute("aria-invalid")).toBe("true");
    change("mTLS certificate alias", "bank-b");
    expect(cert.getAttribute("aria-invalid")).toBe("false");
    expect(screen.getByText(/This alias is unavailable/)).toBeTruthy();
    change("Authentication", "bearer");
    expect(field("Bearer token").value).toBe("");
    expect(screen.queryByLabelText("Token URL")).toBeNull();
    change("Authentication", "oauth2");
    expect(field("Token URL").value).toBe("");
    expect(field("Client ID").value).toBe("");
    expect(field("Scope").value).toBe("");
    expect(network).not.toHaveBeenCalled();
  });

  it("requires fresh credentials for changed OAuth settings and client certificates", () => {
    render(<TestEditor saved={{ ...profile, spec: { ...profile.spec, auth: "oauth2",
      tokenUrl: "https://auth.example.org/token", clientId: "demo", scope: "messages.send", certificateAlias: "bank-a" } }}/>);
    for (const [name, value] of [
      ["Token URL", "https://auth.example.org/v2/token"], ["Client ID", "other"],
      ["Scope", "messages.send messages.read"], ["mTLS certificate alias", "bank-b"],
    ]) {
      const original = field(name).value;
      expect(field("Client secret").placeholder).toContain("Leave blank");
      change(name, value);
      expect(field("Client secret").placeholder).toBe("");
      expect(field("Header value 1").placeholder).toBe("");
      change(name, original);
    }
  });

  it("keeps retries opt-in and warns when status selection or the idempotency header is missing", () => {
    render(<TestEditor/>);
    expect(field("Maximum retries").value).toBe("0");
    expect(screen.queryByLabelText("429")).toBeNull();
    change("Maximum retries", "2");
    expect(field("Idempotency header").value).toBe("Idempotency-Key");
    expect(["429", "502", "503", "504"].map(code => field(code).checked)).toEqual([true, false, true, false]);
    fireEvent.click(field("429"));
    fireEvent.click(field("503"));
    expect(screen.getByText(/Select at least one HTTP status/)).toBeTruthy();
    fireEvent.click(field("504"));
    change("Maximum retries", "1");
    expect(field("504").checked).toBe(true);
    expect(screen.queryByText(/Select at least one HTTP status/)).toBeNull();
    change("Idempotency header", "");
    expect(field("Idempotency header").getAttribute("aria-invalid")).toBe("true");
    change("Maximum retries", "0");
    expect(screen.queryByLabelText("504")).toBeNull();
    expect(field("Idempotency header").required).toBe(false);
  });

  it("blocks edits and sample validation for readers", () => {
    render(<TestEditor saved={profile} readOnly/>);
    expect(field("Endpoint URL").matches(":disabled")).toBe(true);
    expect(field("mTLS certificate alias").matches(":disabled")).toBe(true);
    expect(field("Maximum retries").matches(":disabled")).toBe(true);
    expect(field("JSON template").matches(":disabled")).toBe(true);
    expect(screen.queryByText("Add header")).toBeNull();
    expect(screen.queryByText("Check a sample response")).toBeNull();
  });
});

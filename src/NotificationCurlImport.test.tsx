// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { draftFor } from "./customNotificationApi";
import { applyNotificationCurl, parseNotificationCurl } from "./notificationCurl";
import { NotificationCurlImport } from "./NotificationCurlImport";

const url = "https://notify.example.com/v1/messages";
const payload = '{"to":"{{phone}}","text":"{{message}}"}';
const preview = (source: string, channel: "sms" | "push" = "sms") => {
  const result = parseNotificationCurl(source, channel);
  if ("error" in result) throw new Error(result.error);
  return result.plan;
};
const open = () => fireEvent.click(screen.getByText("Import cURL"));
const command = () => screen.getByLabelText<HTMLTextAreaElement>("cURL command");
const button = (name: string) => screen.getByRole("button", { name });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Notification cURL import", () => {
  it("imports a multiline request and drops secret header values and customer data", () => {
    const plan = preview([
      "curl --request PUT --url " + url,
      " -H 'Content-Type: application/json; charset=UTF-8'",
      " --header 'X-Paradox-Key: example-secret' -H 'X-Branch: head-office'",
      " --data-raw '{\"data\":{\"to\":[\"+12025550123\"],\"from\":\"Example\",\"text\":\"Private sample\"}}'",
    ].join(" \\\r\n"));
    expect(plan).toMatchObject({ channel: "sms", method: "PUT", url, auth: "apiKey",
      headerName: "X-Paradox-Key", headerNames: ["X-Branch"] });
    expect(JSON.parse(plan.body)).toEqual({ data: { to: ["{{phone}}"], from: "{{senderId}}", text: "{{message}}" } });
    expect(JSON.stringify(plan)).not.toMatch(/example-secret|head-office|12025550123|Private sample/);
  });

  it("recognizes attached options and escaped quotes, preserving explicit variables on push", () => {
    const plan = preview('curl.exe -XPOST --url=' + url +
      ' -H"Authorization: Bearer ignore" -d"{\\"recipient\\":\\"{{customerId}}\\",\\"body\\":\\"{{message}}\\",\\"ref\\":\\"{{deliveryId}}\\"}"', "push");
    expect(plan.auth).toBe("bearer");
    expect(JSON.parse(plan.body)).toEqual({ recipient: "{{customerId}}", body: "{{message}}", ref: "{{deliveryId}}" });
    expect(JSON.stringify(plan)).not.toContain("ignore");
  });

  it("resets authentication values, retries, and activation without discarding the response mapping", () => {
    const draft = draftFor();
    draft.spec.name = "One";
    draft.spec.environment = "production";
    draft.spec.successPath = "$.result";
    draft.spec.certificateAlias = "bank-cert";
    draft.spec.maxRetries = 2;
    draft.secret = "old-secret";
    draft.enabled = draft.makeDefault = true;
    const plan = preview("curl -u 'username:password' " + url + " --json '" + payload + "'");
    const next = applyNotificationCurl(plan, draft);
    expect(next.spec).toMatchObject({ name: "One", method: "POST", environment: "sandbox", username: "",
      auth: "basic", successPath: "$.result" });
    expect(next.spec.maxRetries ?? 0).toBe(0);
    expect(next).toMatchObject({ enabled: false, makeDefault: false, secret: "" });
    expect(JSON.stringify(next.spec)).not.toMatch(/old-secret|password|bank-cert/);
  });

  it("marks unknown sample literals for manual mapping and never copies them", () => {
    const plan = preview("curl " + url + " -d '{\"items\":[{\"code\":\"secret-value\",\"n\":42}]}'");
    expect(plan.review).toBe(true);
    expect(plan.body).toContain("{{replace}}");
    expect(plan.body).not.toMatch(/secret-value|42/);
  });

  it.each([
    "curl " + url + " -H 'Idempotency-Key: sample' --json '" + payload + "'",
    "curl " + url + " -H 'Authorization: Bearer sample' -H 'X-Idempotency-Key: sample' --json '" + payload + "'",
    "curl " + url + " --json '{\"to\":[\"one\",\"two\"],\"text\":\"sample\"}'",
    "curl " + url + " --json '{\"data\":[{\"to\":\"{{phone}}\"},{\"to\":\"two\"}]}'",
    "curl " + url + " --json @file",
    "curl " + url + " -H @file -d '" + payload + "'",
    "curl " + url + " --data-raw '{\"auth\":{\"client_secret\":\"sensitive\"}}'",
    "curl https://user:pass@example.com --json '" + payload + "'",
    "curl https://api.example.com/send?key=sensitive --json '" + payload + "'",
    "curl https://api.example.com/token/sensitive --json '" + payload + "'",
    "curl http://api.example.com --json '" + payload + "'",
    "curl https://127.0.0.1/send --json '" + payload + "'",
    "curl " + url + " -d '" + payload + "' --location",
    "curl " + url + " -d '" + payload + "' | cat",
    "curl " + url + " -d '" + payload + "'\necho x",
    "curl " + url + " -d '" + payload + "' -H 'X-A: $(echo x)'",
    "curl " + url + " -d '" + payload + "' -H 'X-A:a' -H 'x-a:b'",
    "curl " + url + " -d '" + payload + "' -H 'Host: another.example.com'",
    "curl " + url + " -d '" + payload + "' -X DELETE",
    "curl " + url + " -d '" + payload + "' " + url,
    "curl " + url + " -d '[]'",
    "curl " + url + " -d 'unfinished",
  ])("rejects unsupported commands and returns only a local error code, case %#", value => {
    expect(parseNotificationCurl(value, "sms")).toEqual({ error: expect.stringMatching(/^(unsupported|endpoint|headers|body|credentials)$/) });
  });

  it("previews on paste locally and applies only on explicit action", () => {
    const send = vi.fn();
    vi.stubGlobal("fetch", send);
    const apply = vi.fn();
    render(<NotificationCurlImport draft={draftFor()} busy={false} onApply={apply}/>);
    open();
    fireEvent.paste(command(), { clipboardData: { getData: () =>
      "curl " + url + " -H 'Authorization: Bearer secret-redact' --json '" + payload + "'" } });
    expect(screen.getByText("POST " + url)).toBeTruthy();
    expect(document.body.innerHTML).not.toContain("secret-redact");
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(button("Apply to draft"));
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0][0]).toMatchObject({ secret: "", enabled: false, spec: { auth: "bearer" } });
    expect(send).not.toHaveBeenCalled();
  });

  it("clears raw input on parser errors and cancel", () => {
    const apply = vi.fn();
    render(<NotificationCurlImport draft={draftFor()} busy={false} onApply={apply}/>);
    open();
    fireEvent.change(command(), { target: { value: "curl --config sensitive-path" } });
    fireEvent.click(button("Preview import"));
    expect(command().value).toBe("");
    expect(screen.getByRole("alert").textContent).not.toContain("sensitive-path");
    fireEvent.change(command(), { target: { value: "curl --user sample:password" } });
    fireEvent.click(button("Cancel"));
    open();
    expect(command().value).toBe("");
    expect(apply).not.toHaveBeenCalled();
  });
});

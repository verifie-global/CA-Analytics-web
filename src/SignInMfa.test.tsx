// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SignInMfa } from "./SignInMfa";
import { loginUser, MfaRequired } from "./api";
import { enrollmentUri } from "./AuthenticatorSetup";
vi.mock("./i18n", () => ({ useI18n: () => ({ locale: "en" }) }));
const settings = { baseUrl: "https://example.test", companyId: "2", userId: 11, accessToken: "session", apiToken: "" };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it.each([false,true])("changes sign-in MFA with initial status %s", async enabled => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ enabled }));
  if (!enabled) fetch.mockResolvedValueOnce(Response.json({ key: "ABCDEFGHIJKLMNOP", enrollment: "ticket" }));
  fetch.mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetch);
  const onChanged = vi.fn();
  render(<SignInMfa settings={settings} onChanged={onChanged} onUnauthorized={vi.fn()} />);
  const action = enabled ? "Disable MFA" : "Enable MFA";
  fireEvent.click(await screen.findByText(action));
  fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "password" } });
  if (!enabled) {
    fireEvent.click(screen.getByText("Show QR code"));
    expect(await screen.findByRole("img")).toBeTruthy();
    expect(enrollmentUri("ABC","2-11",true)).toContain("Sign-in%202-11");
  }
  fireEvent.change(screen.getByLabelText("6-digit authenticator code"), { target: { value: "012345" } });
  fireEvent.click(screen.getByText(action));
  await waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
  const [url, request] = fetch.mock.calls[fetch.mock.calls.length-1];
  expect(url).toBe(settings.baseUrl + "/api/auth/mfa/" + (enabled ? "disable" : "enable"));
  expect(JSON.parse(request.body)).toEqual({ password: "password", code: "012345", enrollment: enabled ? undefined : "ticket" });
});

it("requests a code only after the login challenge", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ code: "mfa_required" }, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ accessToken: "verified", userId: 11 }));
  vi.stubGlobal("fetch", fetch);
  await expect(loginUser(settings, "u@example.org", "pass")).rejects.toBeInstanceOf(MfaRequired);
  expect((await loginUser(settings, "u@example.org", "pass","012345")).accessToken).toBe("verified");
  expect(JSON.parse(fetch.mock.calls[1][1].body).code).toBe("012345");
});

// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import App from "./App";
import { I18nProvider } from "./i18n";

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("shows the animated logo until the saved session check finishes", async () => {
  localStorage.setItem("ca-analytics-settings", JSON.stringify({
    baseUrl: "https://api.example.test", companyId: "1", accessToken: "expired-session",
  }));
  const pending = Promise.withResolvers<Response>();
  vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) =>
    String(input).endsWith("/api/auth/me") ? pending.promise : Promise.resolve(Response.json({})),
  ));
  render(<I18nProvider><App /></I18nProvider>);

  const loader = screen.getByRole("status", { name: "Loading..." });
  expect(loader.querySelector("img")?.src).toMatch(/#loading$/);
  expect(screen.queryByLabelText("Password")).toBeNull();

  await act(async () => pending.resolve(new Response(null, { status: 401 })));
  expect(await screen.findByRole("button", { name: "Sign in" })).toBeTruthy();
  expect(loader.isConnected).toBe(false);
  expect(screen.getByAltText("satisfai").getAttribute("src")).not.toContain("#loading");
});

it("opens sign-in immediately without saved credentials", () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
  render(<I18nProvider><App /></I18nProvider>);
  expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
  expect(screen.queryByRole("status", { name: "Loading..." })).toBeNull();
});

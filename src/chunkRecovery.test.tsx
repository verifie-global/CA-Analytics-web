// @vitest-environment jsdom
import { lazy, Suspense } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ChunkBoundary } from "./ChunkBoundary";
import { handleStaffLoadError, recoverChunk } from "./chunkRecovery";

const missing = new TypeError("Failed to fetch dynamically imported module: /assets/AgentStudioPage-old.js");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
  document.body.replaceChildren();
});

it("reloads only once across a missing route and a second missing stylesheet", () => {
  const reload = vi.fn();
  recoverChunk(missing, reload);
  recoverChunk(new Error("Unable to preload CSS for /assets/App-old.css"), reload);
  expect(reload).toHaveBeenCalledTimes(1);
});

it("leaves a retry button after a lazy route still fails following reload", async () => {
  recoverChunk(missing, vi.fn());
  vi.spyOn(console, "error").mockImplementation(() => {});
  const Page = lazy(async () => { throw missing; });
  render(<ChunkBoundary><Suspense fallback="Loading"><Page /></Suspense></ChunkBoundary>);
  expect(await screen.findByRole("button", { name: "Reload page" })).toBeTruthy();
});

it("offers manual recovery when storage is disabled", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Blocked"); });
  const reload = vi.fn();
  recoverChunk(missing, reload);
  expect(reload).not.toHaveBeenCalled();
  document.body.innerHTML = '<div id="root">Loading</div>';
  handleStaffLoadError(missing);
  expect(screen.getByRole("button", { name: "Reload page" })).toBeTruthy();
});

it("avoids reloading offline and propagates unrelated errors", () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const reload = vi.fn();
  recoverChunk(missing, reload);
  expect(reload).not.toHaveBeenCalled();
  expect(() => handleStaffLoadError(new TypeError("Failed to fetch"))).toThrow("Failed to fetch");
});

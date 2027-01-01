import { expect, it } from "vitest";
import { canOpenSettings, permits } from "./permissions";
import type { AppSettings } from "./types";

const member: AppSettings = {
  companyId: "1", userId: 42, userRole: "User", baseUrl: "https://example.org",
  accessToken: "test", apiToken: "", permissions: { "processingSettings.stt": "read" },
};

it("opens only delegated Settings sections in Company 1", () => {
  expect(canOpenSettings(member)).toBe(true);
  expect(permits(member, "processingSettings.stt", "write")).toBe(false);
  expect(permits(member, "processingSettings.analysis")).toBe(false);
  expect(permits(member, "smtpSettings")).toBe(false);
  expect(permits(member, "users.groups")).toBe(false);
  for (const key of ["smtpSettings", "smsSettings", "processingSettings.diarization", "processingSettings.presentations"]) {
    const writer: AppSettings = { ...member, permissions: { [key]: "write" } };
    expect(canOpenSettings(writer)).toBe(true);
    expect(permits(writer, key, "write")).toBe(true);
  }
});

it("keeps presentation model access separate from analysis and restricted to platform users", () => {
  const reader: AppSettings = { ...member, permissions: { "processingSettings.presentations": "read" } };
  expect(canOpenSettings(reader)).toBe(true);
  expect(permits(reader, "processingSettings.presentations", "write")).toBe(false);
  expect(permits(reader, "processingSettings.analysis")).toBe(false);
  expect(canOpenSettings({ ...reader, companyId: "2" })).toBe(false);
  expect(canOpenSettings({ ...reader, apiToken: "partner" })).toBe(false);
  expect(permits({ ...reader, permissions: { "processingSettings.analysis": "write" } }, "processingSettings.presentations")).toBe(false);
});

it("does not open Settings by admin role, parent navigation, partner token, or grants from another company", () => {
  expect(canOpenSettings({ ...member, userRole: "Admin", permissions: {} })).toBe(false);
  expect(canOpenSettings({ ...member, permissions: { processingSettings: "read" } })).toBe(false);
  expect(canOpenSettings({ ...member, apiToken: "service" })).toBe(false);
  expect(canOpenSettings({ ...member, userId: null })).toBe(false);
  for (const role of ["User", "Admin"]) {
    expect(canOpenSettings({ ...member, companyId: "5", userRole: role })).toBe(false);
  }
});

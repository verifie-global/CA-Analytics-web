// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { I18nProvider } from "./i18n";
import { UserManagementPage } from "./UserManagementPage";

const users = [
  { id: 1, email: "admin@example.test", role: "Admin", isActive: true },
  { id: 2, name: "Alex Smith", email: "alex@example.test", role: "User", isActive: true },
  { id: 3, name: "Pat Jones", email: "pat@example.test", role: "User", isActive: false },
];

async function mount(grant?: "read" | "write") {
  const settings = {
    companyId: "8", baseUrl: "https://example.test", accessToken: "synthetic", apiToken: "",
    userId: grant ? 2 : 1, userRole: grant ? "User" : "Admin", permissions: grant ? { users: grant } : undefined,
  };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) =>
    Response.json(String(input).endsWith("/users") ? users : [{ id: 42, name: "Anna", externalId: "ext-42" }])));
  render(<I18nProvider><UserManagementPage settings={settings} onUnauthorized={vi.fn()} /></I18nProvider>);
  await screen.findByText("Alex Smith");
}

const row = (name: RegExp) => within(screen.getByRole("row", { name }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("uses the email once for an unnamed admin and protects the current account", async () => {
  await mount();
  const self = row(/admin@example/);
  expect(self.getAllByText("admin@example.test")).toHaveLength(1);
  expect(self.getByRole("cell", { name: /^admin@example\.test\s*You$/ })).toBeTruthy();
  expect((self.getByRole("button", { name: "Deactivate" }) as HTMLButtonElement).disabled).toBe(true);
});

it("opens edit and password dialogs for the selected user", async () => {
  await mount();
  const alex = row(/Alex Smith/);
  fireEvent.click(alex.getByRole("button", { name: "Edit" }));
  const editor = within(screen.getByRole("dialog", { name: "Edit user" }));
  expect(editor.getByDisplayValue("alex@example.test")).toBeTruthy();
  fireEvent.click(editor.getByRole("button", { name: "Cancel" }));
  fireEvent.click(alex.getByRole("button", { name: "Reset password" }));
  const reset = within(screen.getByRole("dialog", { name: "Reset password" }));
  expect(reset.getByLabelText(/New password for Alex Smith/)).toBeTruthy();
});

it("limits delegated actions to other non-admin accounts", async () => {
  await mount("write");
  expect(row(/admin@example/).queryByRole("button")).toBeNull();
  expect(row(/Alex Smith/).queryByRole("button")).toBeNull();
  const pat = row(/Pat Jones/);
  expect(pat.getByRole("button", { name: "Edit" })).toBeTruthy();
  expect(pat.getByRole("button", { name: "Activate" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Reset password" })).toBeNull();
});

it("keeps the user list visible without mutation controls for read-only access", async () => {
  await mount("read");
  expect(screen.getByRole("cell", { name: /Alex Smith.*alex@example\.test/ })).toBeTruthy();
  expect(screen.queryByRole("columnheader", { name: "Actions" })).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
});

it("requests only directory fields and makes them available for assignment", async () => {
  await mount();
  const paths = vi.mocked(fetch).mock.calls.map(([url]) => String(url));
  expect(paths.filter(path => path.includes("/agents"))).toEqual([
    "https://example.test/api/companies/8/agents?directoryOnly=true",
  ]);
  fireEvent.click(row(/Alex Smith/).getByRole("button", { name: "Edit" }));
  expect(screen.getByRole("checkbox", { name: /Anna.*ext-42/ })).toBeTruthy();
});

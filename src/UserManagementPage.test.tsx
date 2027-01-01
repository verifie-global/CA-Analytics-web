// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { I18nProvider } from "./i18n";
import { UserManagementPage } from "./UserManagementPage";

const users = [
  { id: 1, email: "admin@example.test", role: "Admin", isActive: true },
  { id: 2, fullName: "Alex Smith", email: "alex@example.test", role: "User", isActive: true, agentIds: [42] },
  { id: 3, name: "Pat Jones", email: "pat@example.test", role: "User", isActive: false },
];

const groups = [
  { id: "g1", name: "Reviewers", userIds: [2] },
  { id: "g2", name: "Support", userIds: [] },
];

async function mount(grant?: "read" | "write", options: {
  readGroups?: boolean; failGroups?: boolean; conflict?: boolean; emailTaken?: boolean;
  onOwnEmailChanged?: (email: string) => void;
} = {}) {
  const settings = {
    companyId: "8", baseUrl: "https://example.test", accessToken: "synthetic", apiToken: "",
    userId: grant ? 2 : 1, userRole: grant ? "User" : "Admin",
    permissions: grant ? { users: grant, ...(options.readGroups && { "users.groups": "read" as const }) } : undefined,
  };
  const writes: { path: string; method: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    if (init?.method && init.method !== "GET") {
      writes.push({ path, method: init.method, body: JSON.parse(String(init.body)) });
      if (options.emailTaken) return Response.json({ code: "email_in_use" }, { status: 409 });
      if (options.conflict) return Response.json({}, { status: 409 });
      return init.method === "POST" ? Response.json({ id: 4 }) : new Response(null, {status: 204});
    }
    if (path.endsWith("/access-groups")) return options.failGroups ? Response.json({}, {status: 500}) :
      Response.json({ components: ["calls"], users, groups });
    return Response.json(path.endsWith("/users") ? users : [{ id: 42, name: "Anna", externalId: "ext-42" }]);
  }));
  render(<I18nProvider><UserManagementPage settings={settings} onUnauthorized={vi.fn()}
    onOwnEmailChanged={options.onOwnEmailChanged ?? vi.fn()} /></I18nProvider>);
  await screen.findByText("Alex Smith");
  return writes;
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

it("updates a sign-in email without resubmitting access or assignments", async () => {
  const writes = await mount();
  fireEvent.click(row(/Alex Smith/).getByRole("button", { name: "Edit" }));
  const input = screen.getByLabelText("Email") as HTMLInputElement;
  expect(input.disabled).toBe(false);
  fireEvent.change(input, { target: { value: "invalid" } });
  fireEvent.click(screen.getByRole("button", { name: "Save user" }));
  expect(writes).toHaveLength(0);
  fireEvent.change(input, { target: { value: "alex.new@example.test" } });
  expect(screen.getByText(/sign this user out/)).toBeTruthy();
  await save();
  expect(writes).toEqual([{ path: "/api/companies/8/users/2", method: "PUT", body: {
    fullName: "Alex Smith", preferredLocale: "en", email: "alex.new@example.test",
  } }]);
});

it("keeps the draft for a duplicate email even when groups changed", async () => {
  await mount(undefined, { emailTaken: true });
  fireEvent.click(row(/Alex Smith/).getByRole("button", { name: "Edit" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Support" }));
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "pat@example.test" } });
  fireEvent.click(screen.getByRole("button", { name: "Save user" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(await dialog.findByText(/already uses this email/)).toBeTruthy();
  expect(dialog.getByDisplayValue("pat@example.test")).toBeTruthy();
  expect(dialog.getByRole("checkbox", { name: "Support", checked: true })).toBeTruthy();
});

it("prompts an unnamed admin to sign back in with their new address", async () => {
  const onOwnEmailChanged = vi.fn();
  await mount(undefined, { onOwnEmailChanged });
  fireEvent.click(row(/admin@example/).getByRole("button", { name: "Edit" }));
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "owner@example.test" } });
  expect(screen.getByText(/sign you out/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Save user" }));
  await waitFor(() => expect(onOwnEmailChanged).toHaveBeenCalledWith("owner@example.test"));
});

it("limits delegated actions to other non-admin accounts", async () => {
  await mount("write");
  expect(row(/admin@example/).queryByRole("button")).toBeNull();
  expect(row(/Alex Smith/).queryByRole("button")).toBeNull();
  const pat = row(/Pat Jones/);
  expect(pat.getByRole("button", { name: "Edit" })).toBeTruthy();
  expect(pat.getByRole("button", { name: "Activate" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Reset password" })).toBeNull();
  fireEvent.click(pat.getByRole("button", { name: "Edit" }));
  expect((screen.getByLabelText("Email") as HTMLInputElement).disabled).toBe(true);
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

function createUser() {
  fireEvent.click(screen.getByRole("button", { name: "Create user" }));
  const editor = within(screen.getByRole("dialog"));
  fireEvent.change(editor.getByLabelText("Name"), { target: { value: "New User" } });
  fireEvent.change(editor.getByLabelText("Email"), { target: { value: "new@example.test" } });
  fireEvent.change(editor.getByLabelText(/Password/), { target: { value: "test-password" } });
  return editor;
}

async function save() {
  fireEvent.click(screen.getByRole("button", { name: "Save user" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

it("creates a user with multiple group memberships and assigns agents separately", async () => {
  const writes = await mount();
  expect(screen.queryByRole("columnheader", { name: "Role" })).toBeNull();
  expect(screen.getByRole("columnheader", { name: "Access groups" })).toBeTruthy();
  expect(row(/Pat Jones/).getByText("Account only")).toBeTruthy();
  const editor = createUser();
  expect(editor.getByRole("radio", { name: "Standard user", checked: true })).toBeTruthy();
  expect(editor.getByText(/only manage their account/)).toBeTruthy();
  fireEvent.click(editor.getByRole("checkbox", { name: "Reviewers" }));
  fireEvent.click(editor.getByRole("checkbox", { name: "Support" }));
  fireEvent.click(editor.getByRole("checkbox", { name: /Anna/ }));
  expect(editor.queryByText(/only manage their account/)).toBeNull();
  await save();
  expect(writes).toEqual([
    { path: "/api/companies/8/users", method: "POST", body: {
      fullName: "New User", email: "new@example.test", password: "test-password",
      preferredLocale: "en", groupIds: ["g1", "g2"],
    } },
    { path: "/api/companies/8/users/4/agents", method: "PUT", body: { agentIds: [42] } },
  ]);
});

it("creates a company admin without earlier group or agent choices and resets the next draft", async () => {
  const writes = await mount();
  const editor = createUser();
  fireEvent.click(editor.getByRole("checkbox", { name: "Support" }));
  fireEvent.click(editor.getByRole("checkbox", { name: /Anna/ }));
  fireEvent.click(editor.getByRole("radio", { name: "Company admin" }));
  expect(editor.queryByRole("checkbox")).toBeNull();
  expect(editor.queryByRole("searchbox")).toBeNull();
  expect(editor.getByText(/all agents and calls in this company/)).toBeTruthy();
  fireEvent.click(editor.getByRole("button", { name: "Create admin" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(writes).toEqual([{ path: "/api/companies/8/users", method: "POST", body: {
    fullName: "New User", email: "new@example.test", password: "test-password",
    preferredLocale: "en", role: "Admin",
  } }]);
  await screen.findByText("Alex Smith");
  const next = createUser();
  expect(next.getByRole("radio", { name: "Standard user", checked: true })).toBeTruthy();
  expect(next.queryByRole("checkbox", { checked: true })).toBeNull();
});

it("keeps standard access selections when switching back from admin", async () => {
  const writes = await mount();
  const editor = createUser();
  fireEvent.click(editor.getByRole("checkbox", { name: "Support" }));
  fireEvent.click(editor.getByRole("radio", { name: "Company admin" }));
  fireEvent.click(editor.getByRole("radio", { name: "Standard user" }));
  expect(editor.getByRole("checkbox", { name: "Support", checked: true })).toBeTruthy();
  await save();
  expect(writes[0].body).toEqual({
    fullName: "New User", email: "new@example.test", password: "test-password",
    preferredLocale: "en", groupIds: ["g2"],
  });
});

it.each([
  { toggle: "Support", next: ["g1", "g2"] },
  { toggle: "Reviewers", next: [] },
])("edits memberships by toggling $toggle without replacing agent assignments", async ({toggle, next}) => {
  const writes = await mount();
  const alex = row(/Alex Smith/);
  expect(alex.getByText("Reviewers")).toBeTruthy();
  expect(alex.getByText("Anna")).toBeTruthy();
  fireEvent.click(alex.getByRole("button", { name: "Edit" }));
  expect(screen.queryByRole("radio")).toBeNull();
  expect(screen.getByRole("checkbox", { name: "Reviewers", checked: true })).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: /Anna/, checked: true })).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: toggle }));
  if (!next.length) expect(screen.getByText(/only manage their account/)).toBeTruthy();
  await save();
  expect(writes).toEqual([{ path: "/api/companies/8/users/2", method: "PUT", body: {
    fullName: "Alex Smith", preferredLocale: "en", groupIds: next, previousGroupIds: ["g1"],
  } }]);
});

it("preserves unchanged memberships and administrator privileges on profile edits", async () => {
  const writes = await mount();
  fireEvent.click(row(/admin@example/).getByRole("button", { name: "Edit" }));
  expect(screen.queryByRole("radio")).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Owner" } });
  await save();
  await screen.findByText("Alex Smith");
  fireEvent.click(row(/Alex Smith/).getByRole("button", { name: "Edit" }));
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Alex Jones" } });
  await save();
  expect(writes.map(write => write.body)).toEqual([
    { fullName: "Owner", preferredLocale: "en" }, { fullName: "Alex Jones", preferredLocale: "en" },
  ]);
});

it.each([false, true])("never writes grants or agent assignments as a delegate with group visibility %s", async readGroups => {
  const writes = await mount("write", { readGroups });
  expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes("/access-groups"))).toBe(readGroups);
  expect(Boolean(screen.queryByText("Reviewers"))).toBe(readGroups);
  fireEvent.click(row(/Pat Jones/).getByRole("button", { name: "Edit" }));
  expect(screen.queryByRole("checkbox")).toBeNull();
  await save();
  await screen.findByText("Pat Jones");
  const editor = createUser();
  expect(editor.queryByRole("radio")).toBeNull();
  expect(editor.queryByRole("checkbox")).toBeNull();
  await save();
  expect(writes.map(write => write.body)).toEqual([
    { fullName: "Pat Jones", preferredLocale: "en" },
    { fullName: "New User", email: "new@example.test", password: "test-password", preferredLocale: "en" },
  ]);
});

it("blocks membership edits when the directory fails instead of assuming empty membership", async () => {
  const writes = await mount(undefined, { failGroups: true });
  expect(screen.getByRole("button", { name: "Reload groups" })).toBeTruthy();
  expect(screen.queryByText("Account only")).toBeNull();
  fireEvent.click(row(/Alex Smith/).getByRole("button", { name: "Edit" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(writes).toEqual([]);
});

it("reloads a conflicting membership without retrying the stale selection", async () => {
  const writes = await mount(undefined, { conflict: true });
  fireEvent.click(row(/Alex Smith/).getByRole("button", { name: "Edit" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Reviewers" }));
  await save();
  await screen.findByText(/Group membership changed/);
  expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes("/access-groups"))).toHaveLength(2);
  expect(writes).toHaveLength(1);
});

// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import App from "./App";
import { I18nProvider } from "./i18n";
import { parsePermissions, permits } from "./permissions";

configure({ asyncUtilTimeout: 6000 });
const root = "/api/companies/8/access-groups";
const user = { id: 11, fullName: "A. Example", email: "a@example.test", isActive: true };
const group = { name: "Support", id: "group-id", userIds: [11], permissions: { calls: "read" }, version: 3 };

function mount(route: string, role: "User" | "Admin", permissions = {}, conflict = false) {
  window.history.replaceState({}, "", route);
  localStorage.setItem("ca-analytics-settings", JSON.stringify({
    companyId: "1", userId: 3, userRole: "Admin", permissions: { calls: "write" },
    apiToken: "", accessToken: "synthetic", baseUrl: "https://example.test",
  }));
  const requests: { path: string; method: string; body?: unknown }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, options?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname;
    const method = options?.method ?? "GET";
    const body = options?.body ? JSON.parse(String(options.body)) : undefined;
    requests.push({ path: path + url.search, method, body });
    if (path === "/api/auth/me") return Response.json({ companyId: 8, userId: 3, userRole: role, permissions });
    if (path.startsWith(root)) {
      if (method === "DELETE") return new Response(null, { status: 204 });
      if (method === "POST" || method === "PUT") return Response.json(group, { status: conflict ? 409 : 200 });
      return Response.json({ users: [user], components: ["calls", "qaProfile", "reports"], groups: [group] });
    }
    if (path.endsWith("/users")) return Response.json([{ ...user, role: "User" }]);
    return Response.json({ items: [], total: 0 });
  }));
  render(<I18nProvider><App /></I18nProvider>);
  return requests;
}

afterEach(() => {
  cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals();
  window.history.replaceState({}, "", "/"); localStorage.clear(); sessionStorage.clear();
});

it("creates a group in the authenticated company, keeps omitted grants empty, and selects a member", async () => {
  const requests = mount("/admin/access-groups", "Admin");
  fireEvent.click(await screen.findByRole("button", { name: "Create group" }));
  fireEvent.change(screen.getByLabelText("Group name"), { target: { value: " Auditors " } });
  fireEvent.click(screen.getByRole("checkbox", { name: /A. Example/ }));
  fireEvent.click(screen.getByRole("radio", { name: "Calls · Read" }));
  fireEvent.click(screen.getByRole("radio", { name: "QA profile · Read & write" }));
  fireEvent.click(screen.getByRole("button", { name: "Save group" }));
  expect(await screen.findByText("Group saved.")).toBeTruthy();
  expect(requests.find(row => row.method === "POST")).toEqual({ path: root, method: "POST",
    body: { name: "Auditors", userIds: [11], permissions: { calls: "read", qaProfile: "write" } } });
  expect(requests.some(row => row.path.startsWith("/api/companies/1/"))).toBe(false);
});

it("removes members and access without sending a stale version twice", async () => {
  const requests = mount("/admin/access-groups", "Admin", {}, true);
  fireEvent.click(await screen.findByRole("button", { name: "Edit group" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /A. Example/ }));
  fireEvent.click(screen.getByRole("radio", { name: "Calls · None" }));
  fireEvent.click(screen.getByRole("button", { name: "Save group" }));
  expect(await screen.findByText(/group has changed/)).toBeTruthy();
  expect(requests.filter(row => row.method === "PUT")).toEqual([{ path: root + "/group-id", method: "PUT",
    body: { name: "Support", version: 3, permissions: {}, userIds: [] } }]);
  expect(screen.getByDisplayValue("Support")).toBeTruthy();
});

it("confirms deleting the selected group and includes its version", async () => {
  vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  const requests = mount("/admin/access-groups", "Admin");
  fireEvent.click(await screen.findByRole("button", { name: "Edit group" }));
  const button = screen.getByRole("button", { name: "Delete group" });
  fireEvent.click(button);
  expect(requests.some(row => row.method === "DELETE")).toBe(false);
  fireEvent.click(button);
  await waitFor(() => expect(requests.some(row => row.method === "DELETE" && row.path === root + "/group-id?version=3")).toBe(true));
});

it("does not infer administrator rights from a users grant or previous session", async () => {
  const requests = mount("/admin/access-groups", "User", { users: "read" });
  await screen.findByRole("heading", { name: "Permission denied" });
  const nav = within(screen.getByRole("navigation"));
  expect(nav.queryByRole("button", { name: "Access groups" })).toBeNull();
  expect(nav.queryByRole("button", { name: "Dashboard" })).toBeNull();
  expect(requests.some(row => row.path.includes("access-groups") || row.path.includes("/calls") || row.path.endsWith("/users"))).toBe(false);
  fireEvent.click(nav.getByRole("button", { name: "User Management" }));
  expect(await screen.findByText(user.email)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Create user" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
});

it("restricts call actions even on the default dashboard", async () => {
  mount("/", "User", { calls: "read" });
  await screen.findByText("Call explorer");
  for (const name of ["Upload call", "Record call", "Reports", "Export calls CSV", "QA settings"])
    expect(screen.queryByRole("button", { name })).toBeNull();
  expect(screen.queryByLabelText("Ask Anything")).toBeNull();
});

it("only accepts explicit grants and treats write as including read", () => {
  const session = { companyId: "8", baseUrl: "https://example.test", accessToken: "x", apiToken: "",
    permissions: parsePermissions({ calls: "read", reports: "write", users: true }) };
  expect(permits(session, "users")).toBe(false);
  expect(permits(session, "calls", "write")).toBe(false);
  expect(permits(session, "reports")).toBe(true);
  expect(permits(session, "other")).toBe(false);
});

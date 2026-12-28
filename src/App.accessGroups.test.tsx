// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import App from "./App";
import { InvitationActivation } from "./InvitationActivation";
import { I18nProvider } from "./i18n";
import { parsePermissions, permits } from "./permissions";

configure({ asyncUtilTimeout: 6000 });
it("keeps one management tab row and exposes manual creation without a popup",async()=>{
  mount("/admin/users","Admin");
  const tab=await screen.findByRole("tab",{name:"Invitations"});
  expect(screen.getAllByRole("tab",{name:"Users"})).toHaveLength(1);
  expect(screen.getByRole("button",{name:"Create user"})).toBeTruthy();
  expect(screen.getByRole("button",{name:"Invite user"})).toBeTruthy();
  fireEvent.click(tab);
  expect(window.location.pathname).toBe("/admin/invitations");
  expect(await screen.findByText("No invitations yet")).toBeTruthy();
  fireEvent.keyDown(tab,{key:"ArrowRight"});
  expect(window.location.pathname).toBe("/admin/users");
});

const root = "/api/companies/8/access-groups";
const user = { id: 11, fullName: "A. Example", email: "a@example.test", isActive: true };
const group = { name: "Support", id: "group-id", userIds: [11], permissions: { calls: "read" }, version: 3 };

function mount(route: string, role: "User" | "Admin", permissions: Record<string, string> = {}, conflict = false) {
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
    if (path === "/api/auth/mfa") return Response.json({ enabled: false });
    if (path === "/api/companies/8/products") return Response.json({ analytics: true, voice: true, status: "legacy" });
    if (path === "/api/companies/8/invitations") return Response.json({company:"Example",groups:[],rows:[]});
    if (path.startsWith(root)) {
      if (method === "DELETE") return new Response(null, { status: 204 });
      if (method === "POST" || method === "PUT") return Response.json(group, { status: conflict ? 409 : 200 });
      const members = role === "Admin" || "users" in permissions;
      return Response.json({
        users: members ? [user] : [],
        components: ["calls", "qaProfile", "reports", "calls.details", "calls.upload", "audio", "users",
          "users.groups", "agentStudio", "agentStudio.history", "surveys"],
        parents: { "calls.details": "calls", "calls.upload": "calls", "agentStudio.history": "agentStudio" },
        readOnlyComponents: ["users.groups", "agentStudio.history"],
        groups: [{ ...group, memberCount: 1, userIds: members ? [11] : [] }],
      });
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

it("protects the survey route and does not fetch drafts without survey access", async () => {
  const requests = mount("/surveys/", "User", { reports: "read" });
  await screen.findByRole("heading", { name: "Permission denied" });
  expect(within(screen.getByRole("navigation")).queryByRole("button", { name: "Surveys" })).toBeNull();
  expect(requests.some(row => row.path.includes("/surveys"))).toBe(false);
});

it("lands a survey-only user on drafts at the site root", async () => {
  mount("/", "User", { surveys: "write" });
  await screen.findByRole("button", { name: "New survey" });
  expect(window.location.pathname).toBe("/surveys");
});

it("restores the first available page without requesting restricted Calls data", async () => {
  const requests = mount("/", "User", { reports: "read" });
  await screen.findByRole("heading", { name: "Call summary" });
  expect(window.location.pathname).toBe("/reports");
  expect(requests.some(row => row.path.includes("/calls"))).toBe(false);
});

it("shows how to get access on Account when no workspace page is available", async () => {
  const requests = mount("/", "User");
  await screen.findByRole("heading", { name: "Account" });
  expect(window.location.pathname).toBe("/account");
  expect(screen.getByText(/ask your administrator to add you to an access group/i)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Check access again" }).getAttribute("href")).toBe("/");
  expect(screen.queryByText("Permission denied")).toBeNull();
  expect(requests.filter(row => row.path.startsWith("/api/companies/")).map(row => row.path))
    .toEqual(["/api/companies/8/products"]);
});

it("keeps explicit call links protected instead of redirecting them to another workspace page", async () => {
  const requests = mount("/?conversationId=private", "User", { reports: "read" });
  await screen.findByRole("heading", { name: "Permission denied" });
  expect(window.location.search).toBe("?conversationId=private");
  fireEvent.click(screen.getByRole("button", { name: "Open workspace" }));
  await screen.findByRole("heading", { name: "Call summary" });
  expect(window.location.pathname).toBe("/reports");
  expect(requests.some(row => row.path.includes("/calls"))).toBe(false);
});

it("signs in as the invitee even when an administrator's session is saved in the browser", async () => {
  const key = "ca-analytics-settings";
  const saved = JSON.stringify({ companyId: "8", userId: 3, userRole: "Admin",
    apiToken: "", accessToken: "previous", baseUrl: "https://example.test" });
  localStorage.setItem(key, saved);
  const email = "new@example.test";
  const identities: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    if (path === "/api/join/open") return Response.json({ company: "Example", email, locale: "en" });
    if (path === "/api/join/accept") return Response.json({ companyId: 1, email });
    if (path === "/api/auth/login") return Response.json({ accessToken: "new", companyId: 1 });
    if (path === "/api/auth/me") {
      identities.push(new Headers(init?.headers).get("Authorization") ?? "");
      return Response.json({ companyId: 1, id: 42, role: "User", permissions: {} });
    }
    if (path === "/api/auth/mfa") return Response.json({ enabled: false });
    return Response.json({});
  }));
  const activation = render(<InvitationActivation token={"x".repeat(43)} />);
  const password = "test-pass-1234";
  fireEvent.change(await screen.findByLabelText(/Create password/), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: /Activate account/ }));
  const link = await screen.findByRole("link", { name: /Sign in/ });
  window.history.replaceState({}, "", link.getAttribute("href")!);
  activation.unmount();
  render(<I18nProvider><App /></I18nProvider>);
  const signIn = await screen.findByRole("button", { name: "Sign in" });
  expect(identities).toEqual([]);
  expect(localStorage.getItem(key)).toBe(saved);
  expect((screen.getByLabelText("Company ID") as HTMLInputElement).value).toBe("1");
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
  fireEvent.click(signIn);
  await screen.findByRole("heading", { name: "Account" });
  expect(identities).toEqual(["Bearer new"]);
  expect(JSON.parse(localStorage.getItem(key)!)).toMatchObject({ companyId: "1", accessToken: "new" });
  expect(window.location.search).toBe("");
  expect(screen.queryByText("Permission denied")).toBeNull();
});

it("opens surveys without call access and scopes reads to the authenticated company", async () => {
  const requests = mount("/calls", "User", { surveys: "read" });
  const nav = within(await screen.findByRole("navigation"));
  fireEvent.click(await nav.findByRole("button", { name: "Surveys" }));
  expect(window.location.pathname).toBe("/surveys");
  await screen.findByRole("heading", { name: "No active surveys yet" });
  expect(screen.queryByRole("button", { name: "New survey" })).toBeNull();
  const reads = requests.filter(row => row.path.includes("/surveys"));
  expect(reads.length).toBeGreaterThan(0);
  expect(reads.every(row => row.method === "GET" && row.path.startsWith("/api/companies/8/surveys?"))).toBe(true);
});

it("allows administrators to grant surveys independently of calls", async () => {
  const requests = mount("/admin/access-groups", "Admin");
  fireEvent.click(await screen.findByRole("button", { name: "Create group" }));
  fireEvent.change(screen.getByLabelText("Group name"), { target: { value: "Survey editors" } });
  fireEvent.click(screen.getByRole("radio", { name: "Survey Management · Read & write" }));
  fireEvent.click(screen.getByRole("button", { name: "Save group" }));
  await screen.findByText("Group saved.");
  expect(requests.find(row => row.method === "POST")?.body).toMatchObject({
    permissions: { surveys: "write" },
  });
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
  for (const name of ["Upload call", "Add Call", "Reports", "Export calls CSV", "QA settings"])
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

it("keeps both management routes under one menu item and supports keyboard navigation", async () => {
  mount("/admin/users", "Admin");
  await screen.findByText(user.email);
  const nav = within(screen.getByRole("navigation"));
  expect(nav.getAllByRole("button", { name: "User Management" })).toHaveLength(1);
  expect(nav.queryByRole("button", { name: "Access groups" })).toBeNull();
  fireEvent.keyDown(screen.getByRole("tab", { name: "Users", selected: true }), { key: "ArrowRight" });
  expect(await screen.findByRole("button", { name: "Create group" })).toBeTruthy();
  expect(window.location.pathname).toBe("/admin/access-groups");
  expect(screen.getByRole("tab", { name: "Access groups", selected: true })).toBeTruthy();
  fireEvent.click(screen.getByRole("tab", { name: "Users" }));
  expect(window.location.pathname).toBe("/admin/users");
});

it("lets a groups-only delegate inspect a group without retrieving users or changing grants", async () => {
  const requests = mount("/", "User", { "users.groups": "read" });
  expect((await screen.findByRole("button", { name: "User Management" })).getAttribute("aria-current")).toBe("page");
  fireEvent.click(await screen.findByRole("button", { name: "View group" }));
  expect(window.location.pathname).toBe("/admin/access-groups");
  expect(screen.queryByRole("tab", { name: "Users" })).toBeNull();
  expect(screen.getByText("Members (1)")).toBeTruthy();
  expect(screen.queryByText(user.email)).toBeNull();
  expect(screen.queryByRole("radio")).toBeNull();
  for (const name of ["Edit group", "Create group", "Save group", "Delete group"]) {
    expect(screen.queryByRole("button", { name })).toBeNull();
  }
  expect(requests.every(request => request.method === "GET" && !request.path.endsWith("/users"))).toBe(true);
});

it("inherits parent grants, saves explicit exceptions and keeps standalone permissions independent", async () => {
  const requests = mount("/admin/access-groups", "Admin");
  fireEvent.click(await screen.findByRole("button", { name: "Edit group" }));
  fireEvent.click(screen.getByRole("button", { name: "Expand all" }));
  const choose = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));
  const level = (name: string) => screen.getByLabelText(name + " · Effective access").textContent;
  choose("Calls · Read & write");
  expect(level("Call details")).toBe("Read & write");
  expect(level("Call audio")).toBe("None");
  expect(screen.queryByRole("radio", { name: "Call audio · Inherit" })).toBeNull();
  choose("Call details · None");
  choose("Upload and record calls · Read");
  expect(level("Call details")).toBe("None");
  expect(level("Upload and record calls")).toBe("Read");
  choose("Users · Read & write");
  expect(level("Access groups")).toBe("None");
  expect(screen.queryByRole("radio", { name: "Access groups · Read & write" })).toBeNull();
  choose("Access groups · Read");
  choose("Agent Studio · Read & write");
  expect(level("Agent history")).toBe("Read");
  expect(screen.queryByRole("radio", { name: "Agent history · Read & write" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Save group" }));
  await screen.findByText("Group saved.");
  expect(requests.find(row => row.method === "PUT")?.body).toEqual({
    name: "Support", version: 3, userIds: [11],
    permissions: { calls: "write", "calls.details": "none", "calls.upload": "read",
      users: "write", "users.groups": "read", agentStudio: "write" },
  });
});

it("shows required parent access without granting it to siblings and removes overrides on Inherit", async () => {
  const requests = mount("/admin/access-groups", "Admin");
  fireEvent.click(await screen.findByRole("button", { name: "Edit group" }));
  fireEvent.click(screen.getByRole("button", { name: "Calls" }));
  const choose = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));
  choose("Calls · None");
  choose("Call details · Read");
  expect(screen.getByLabelText("Calls · Effective access").textContent).toBe("Read");
  expect(screen.getByLabelText("Upload and record calls · Effective access").textContent).toBe("None");
  choose("Call details · Inherit");
  expect(screen.getByLabelText("Calls · Effective access").textContent).toBe("None");
  fireEvent.click(screen.getByRole("button", { name: "Save group" }));
  await screen.findByText("Group saved.");
  expect(requests.find(row => row.method === "PUT")?.body).toEqual({
    name: "Support", version: 3, userIds: [11], permissions: {},
  });
});

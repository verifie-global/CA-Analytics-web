// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkflowAutomationsPage } from "./WorkflowAutomationsPage";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const path = "https://api.example.test/api/companies/23/workflow-destinations";
function mount(configured = true, existing: object[] = [], canConfigure = false) {
  const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === path + "/email-options") {
      return Response.json({ configured, users: [{ id: 15, name: "Alex" }, { id: 19, name: "Alex" }] });
    }
    if (!options?.body) return Response.json(existing);
    return Response.json({ id: 8, ...JSON.parse(String(options.body)) });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<WorkflowAutomationsPage settings={{
    companyId: "23", baseUrl: "https://api.example.test", apiToken: "", accessToken: "test",
    permissions: { calls: "read", workflows: "write", "workflows.test": "write", "workflows.history": "read",
      "alerts.notifications": "write", ...(canConfigure ? { smtpSettings: "write" } : {}) },
  }} onUnauthorized={vi.fn()} />);
  return fetchMock;
}

const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = () => within(screen.getByLabelText("Name").closest("form")!).getByRole("button", { name: "Create workflow" });
async function create() {
  await screen.findByText("No workflow automations");
  fireEvent.click(screen.getAllByRole("button", { name: "Create workflow" })[0]);
  set("Name", "Quality follow-up");
}

it("uses the shared sender and one company user without sending previous webhook fields", async () => {
  const request = mount();
  await create();
  expect(request.mock.calls.some(([url]) => url.endsWith("/email-options"))).toBe(false);
  set("Webhook URL", "https://example.test/hooks");
  fireEvent.click(screen.getByRole("checkbox", {name: "negative"}));
  fireEvent.click(screen.getByRole("checkbox", {name: "Include full transcript"}));
  set("Platform", "email");
  await screen.findByRole("option", { name: "Alex · #19" });
  expect(screen.getByLabelText("Event type")).toHaveProperty("disabled", true);
  expect(screen.queryByText("Payload options")).toBeNull();
  expect(screen.queryByLabelText("Webhook URL")).toBeNull();
  expect(screen.queryByText("Headers")).toBeNull();
  expect(submit()).toHaveProperty("disabled", true);
  set("Recipient", "19");
  fireEvent.click(submit());
  await screen.findByText("Workflow automation created.");
  const [, posted] = request.mock.calls.find(([, options]) => options?.method === "POST")!;
  const body = JSON.parse(String(posted?.body));
  expect(body).toMatchObject({ name: "Quality follow-up", platform: "email", eventType: "analysis.completed",
    filters: {sentiments: ["negative"]}, webhookUrl: "", headers: {}, metadata: {} });
  expect(body.payloadOptions).toEqual({ emailRecipientId: 19 });
  expect(screen.queryByRole("button", {name: "Test Integration"})).toBeNull();
  expect(screen.getByRole("button", {name: "History"})).toBeTruthy();
  fireEvent.click(screen.getByRole("button", {name: "Edit"}));
  await screen.findByRole("option", { name: "Alex · #19" });
  expect(screen.getByLabelText("Platform")).toHaveProperty("disabled", true);
  expect(screen.getByLabelText("Recipient")).toHaveProperty("value", "19");
  set("Recipient", "15");
  fireEvent.click(screen.getByRole("button", {name: "Save workflow"}));
  await screen.findByText("Workflow automation updated.");
  const [, patched] = request.mock.calls.find(([, options]) => options?.method === "PATCH")!;
  expect(JSON.parse(String(patched?.body)).payloadOptions).toEqual({ emailRecipientId: 15 });
}, 20000);

it.each([true, false])("blocks unconfigured email and respects SMTP settings permission %s", async canConfigure => {
  const request = mount(false, [], canConfigure);
  await create();
  set("Platform", "email");
  await screen.findByText(/Configure outgoing email/);
  expect(submit()).toHaveProperty("disabled", true);
  expect(screen.queryByRole("link", {name: "Open SMTP settings"})?.getAttribute("href"))
    .toBe(canConfigure ? "/admin/processing-settings#smtp" : undefined);
  expect(request.mock.calls.every(([, options]) => options?.body == null)).toBe(true);
});

it("keeps alert notifications separate and existing webhook platforms unchanged", async () => {
  mount(true, [{ id: 2, name: "Existing", platform: "Make", webhookUrl: "https://example.test/hook" }]);
  fireEvent.click(await screen.findByRole("button", {name: "Edit"}));
  expect(screen.queryByRole("option", {name: "Email (SMTP)"})).toBeNull();
  fireEvent.click(screen.getByRole("button", {name: "Cancel"}));
  fireEvent.click(screen.getByRole("button", {name: "Create workflow"}));
  set("Event type", "alert.created");
  expect(screen.queryByRole("option", {name: "Email (SMTP)"})).toBeNull();
});

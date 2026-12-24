// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkflowAutomationsPage } from "./WorkflowAutomationsPage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderPage(canConfigure: boolean, existing: object[] = []) {
  const fetchMock = vi.fn(async (_url: string, options?: RequestInit) => {
    if (!options?.body) return Response.json(existing);
    return Response.json({ id: 12, ...JSON.parse(String(options.body)), headers: {} });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<WorkflowAutomationsPage settings={{
    baseUrl: "https://api.example.org", companyId: "1", apiToken: "", accessToken: "token",
    permissions: { workflows: "write", calls: "read", "workflows.test": "write", "workflows.history": "read",
      "alerts.notifications": canConfigure ? "write" : "read" },
  }} onUnauthorized={vi.fn()} />);
  return fetchMock;
}

const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("posts an HTTPS alert destination without any hidden call settings", async () => {
  const request = renderPage(true);
  await screen.findByText("No workflow automations");
  fireEvent.click(screen.getAllByRole("button", { name: "Create workflow" })[0]);
  fireEvent.click(screen.getByRole("checkbox", { name: "negative" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Include full transcript" }));
  change("Event type", "alert.created");
  expect(screen.queryByText("Filters")).toBeNull();
  expect(screen.queryByText("Payload options")).toBeNull();
  expect(screen.getByText(/Teams, Slack/)).toBeTruthy();
  change("Name", "High risk");
  change("Webhook URL", "http://hooks.example.org/events");
  const submit = within(screen.getByLabelText("Name").closest("form")!).getByRole("button", { name: "Create workflow" });
  expect(submit).toHaveProperty("disabled", true);
  change("Webhook URL", "https://hooks.example.org/events");
  fireEvent.click(submit);
  await screen.findByText("Workflow automation created.");
  const [, init] = request.mock.calls.find(([, options]) => options?.method === "POST")!;
  expect(JSON.parse(String(init?.body))).toMatchObject({
    eventType: "alert.created", filters: { sentiments: [] },
    payloadOptions: { includeAnalysisJson: false, includeDiarization: false, includeTranscript: false,
      includeRedactedTranscript: false, includeQaEvaluationJson: false, customFields: {} },
  });
  expect(screen.queryByRole("button", { name: "Test Integration" })).toBeNull();
  expect(screen.queryByRole("button", { name: "History" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(screen.getByLabelText("Event type")).toHaveProperty("value", "alert.created");
  expect(screen.getByLabelText("Event type")).toHaveProperty("disabled", true);
});

it("requires notification write permission to create, edit, disable or delete alert workflows", async () => {
  renderPage(false, [{ id: 1, eventType: "alert.created", name: "Escalations", platform: "n8n" }]);
  await screen.findByText("Escalations");
  expect(screen.getByRole("checkbox")).toHaveProperty("disabled", true);
  expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Test Integration" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Create workflow" }));
  expect(screen.queryByRole("option", { name: "alert.created" })).toBeNull();
});

it("keeps routing controls only on native alert destinations", async () => {
  renderPage(true);
  await screen.findByText("No workflow automations");
  fireEvent.click(screen.getAllByRole("button", { name: "Create workflow" })[0]);
  change("Event type", "alert.created");
  change("Platform", "jira");
  expect(screen.getByLabelText("Project key")).toBeTruthy();
  expect(screen.queryByText("Include transcript in description")).toBeNull();
  change("Platform", "bitrix24");
  expect(screen.getByLabelText("Assigned user ID")).toBeTruthy();
  expect(screen.queryByText("Include analysis summary in comments")).toBeNull();
  change("Platform", "amocrm");
  expect(screen.getByLabelText("Pipeline ID")).toBeTruthy();
  expect(screen.queryByLabelText("Full transcript field ID")).toBeNull();
  expect(screen.queryByText(/Create a contact/)).toBeNull();
});

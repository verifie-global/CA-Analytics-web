// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StudioFlowBuilder } from "./StudioFlowBuilder";
import { newAgentDraft, type StudioAgent } from "./agentStudioApi";
import type { Permissions } from "./permissions";

const api = vi.hoisted(() => ({
  get: vi.fn(), validate: vi.fn(), publish: vi.fn(), rollback: vi.fn(), simulate: vi.fn(), save: vi.fn(),
}));
vi.mock("./studioFlowApi", () => ({ workflowApi: () => api }));
vi.mock("./i18n", () => ({ useI18n: () => ({ locale: "en", formatDate: () => "" }) }));
vi.mock("./StudioFlowCanvas", () => ({ StudioFlowCanvas: () => null }));
vi.mock("./StudioFlowFields", () => ({ FlowInspector: () => null, FlowVariables: () => null }));
vi.mock("./StudioPhrases", () => ({ PhraseStatus: () => <span>Phrase availability</span> }));

const agent: StudioAgent = {
  id: "a1", companyId: 7, archived: false, revision: 1, createdAt: "", updatedAt: "",
  draft: { ...newAgentDraft("en"), name: "Test concierge", commonPhrases: [{ language: "en", text: "Hello" }] },
};
const getButton = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;

async function mount(permissions: Permissions) {
  const record = { revision: 2, document: null, versions: [
    { revision: 2, action: "saved", actorUserId: 2 }, { revision: 1, action: "published", actorUserId: 2 },
  ] };
  api.get.mockResolvedValue(record);
  api.publish.mockResolvedValue(record);
  api.rollback.mockResolvedValue(record);
  api.simulate.mockResolvedValue({ status: "completed", consumed: 0, steps: [{ nodeId: "end" }] });
  api.validate.mockResolvedValue({ issues: [] });
  const settings = { baseUrl: "https://studio.invalid", companyId: "7", userId: 8, userRole: "User",
    accessToken: "test-only", apiToken: "", permissions };
  render(<StudioFlowBuilder agent={agent} settings={settings}
    onDirtyChange={vi.fn()} onExit={vi.fn()} onUnauthorized={vi.fn()} />);
  await screen.findByRole("button", { name: "Versions" }, { timeout: 10000 });
}

afterEach(() => { cleanup(); vi.clearAllMocks(); vi.restoreAllMocks(); });

it("can simulate a workflow without editing or publishing it", async () => {
  await mount({ studioWorkflows: "read", "studioWorkflows.simulate": "write" });
  fireEvent.click(getButton("Test run"));
  await waitFor(() => expect(api.simulate).toHaveBeenCalledOnce());
  fireEvent.click(getButton("Versions"));
  expect(getButton("Publish to sandbox").disabled).toBe(true);
  expect(getButton("Restore as draft").disabled).toBe(true);
  expect(api.validate).not.toHaveBeenCalled();
  expect(api.save).not.toHaveBeenCalled();
});

it("can preview a customer language independently of the editor language and saved draft", async () => {
  await mount({ studioWorkflows: "read", "studioWorkflows.simulate": "write" });
  fireEvent.click(getButton("Test run"));
  const language = await screen.findByLabelText("Test language");
  expect(api.simulate).toHaveBeenLastCalledWith(expect.any(AbortSignal), expect.any(Object), [], "en");
  fireEvent.change(language, { target: { value: "hy" } });
  fireEvent.click(screen.getAllByRole("button", { name: "Test run" })[0]);
  await waitFor(() => expect(api.simulate).toHaveBeenLastCalledWith(expect.any(AbortSignal), expect.any(Object), [], "hy"));
  expect(api.save).not.toHaveBeenCalled();
});

it("can publish a saved revision without workflow editor access", async () => {
  await mount({ studioWorkflows: "read", "studioWorkflows.publish": "write" });
  expect(getButton("Test run").disabled).toBe(true);
  fireEvent.click(getButton("Versions"));
  expect(getButton("Restore as draft").disabled).toBe(false);
  fireEvent.click(getButton("Publish to sandbox"));
  await waitFor(() => expect(api.publish).toHaveBeenCalledOnce());
  expect(api.validate).not.toHaveBeenCalled();
  expect(api.save).not.toHaveBeenCalled();
});

it("blocks editor shortcuts during confirmation and restores only the requested version", async () => {
  await mount({ studioWorkflows: "write", "studioWorkflows.publish": "write" });
  fireEvent.click(getButton("Versions"));
  fireEvent.click(getButton("Restore as draft"));
  const dialog = screen.getByRole("dialog", { name: "Restore as draft" });
  const cancel = within(dialog).getByRole("button", { name: "Cancel" });
  fireEvent.keyDown(cancel, { key: "s", ctrlKey: true });
  fireEvent.click(cancel);
  expect(api.save).not.toHaveBeenCalled();
  expect(api.rollback).not.toHaveBeenCalled();
  fireEvent.click(getButton("Restore as draft"));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Restore as draft" }));
  await waitFor(() => expect(api.rollback).toHaveBeenCalledWith(expect.any(AbortSignal), 2, 1));
  expect(api.rollback).toHaveBeenCalledOnce();
});

it("respects exceptions to editor rights and requires all sections for phrase status", async () => {
  await mount({ studioWorkflows: "write", studioVoice: "read", "agentStudio.phrases": "read" });
  expect(getButton("Test run").disabled).toBe(true);
  fireEvent.click(getButton("Versions"));
  expect(getButton("Publish to sandbox").disabled).toBe(true);
  expect(getButton("Restore as draft").disabled).toBe(true);
  expect(screen.queryByText("Phrase availability")).toBeNull();
});

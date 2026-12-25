// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FlowInspector, FlowVariables } from "./StudioFlowFields";
import { emptyWorkflow, type FlowNode, type WorkflowDocument } from "./studioFlowModel";
import type { StudioLanguage } from "./agentStudioApi";

afterEach(cleanup);

const change = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
function workflow(...nodes: FlowNode[]): WorkflowDocument {
  const doc = emptyWorkflow();
  return {
    ...doc, nodes: [...doc.nodes, ...nodes],
    variables: [
      { name: "count", type: "integer", sensitive: false },
      { name: "customer", type: "phone", sensitive: true },
    ],
  };
}

function mount(initial: WorkflowDocument, selection?: string, locale: StudioLanguage = "en", disabled = false) {
  let latest = initial;
  const actions = { onDelete: vi.fn(), onDuplicate: vi.fn(), onVariables: vi.fn() };
  function Panel() {
    const [doc, setDoc] = useState(initial);
    const props = {
      doc, locale, disabled,
      onChange: (next: WorkflowDocument) => {
        latest = next;
        setDoc(next);
      },
    };
    const node = doc.nodes.find(item => item.id === selection);
    return node ? <FlowInspector {...props} node={node} {...actions} /> : <FlowVariables {...props} />;
  }
  render(<Panel />);
  return { ...actions, current: () => latest };
}

describe("Flow variable editor", () => {
  it("blocks reserved names and duplicate variables and always masks phone and email", () => {
    const { current } = mount(emptyWorkflow());
    change("Variable name", "ToString");
    click("Add variable");
    expect(screen.getByRole("alert").textContent).toMatch(/reserved/);
    change("Variable name", "email");
    change("Type", "email");
    const mask = screen.getByLabelText("Mask in simulation") as HTMLInputElement;
    expect(mask.disabled && mask.checked).toBe(true);
    click("Add variable");
    expect(current().variables).toEqual([{ name: "email", type: "email", sensitive: true }]);
    click("+ New variable");
    change("Variable name", "email");
    click("Add variable");
    expect(screen.getByRole("alert").textContent).toMatch(/already in use/);
    expect(current().variables).toHaveLength(1);
  });

  it("renames exact field and template references without rewriting unrelated text, literals or labels", () => {
    const { current } = mount(workflow(
      { id: "a", kind: "send_message", label: "count", config: { text: "count {{count}} {{ count }} {{count2}}" } },
      { id: "b", kind: "condition", label: "If", config: { field: "count", op: "eq", value: "count" } },
    ));
    click("Edit count");
    expect(screen.queryByRole("button", { name: "Remove count" })).toBeNull();
    change("Variable name", "partySize");
    click("Apply");
    expect(current().nodes[2]).toMatchObject({ label: "count", config: { text: "count {{partySize}} {{ partySize }} {{count2}}" } });
    expect(current().nodes[3].config).toEqual({ field: "partySize", op: "eq", value: "count" });
    click("Edit customer");
    click("Remove customer");
    expect(current().variables.map(item => item.name)).toEqual(["partySize"]);
  });

  it("keeps protected data out of literal assignments and comparisons", () => {
    const { current } = mount(workflow(
      { id: "test", kind: "condition", label: "Capacity", config: { field: "count", op: "gt", value: "5" } },
    ));
    click("Edit count");
    change("Type", "phone");
    click("Apply");
    expect(screen.getByRole("alert").textContent).toMatch(/Masked variables/);
    expect(current().variables[0].type).toBe("integer");
  });

  it("protects references found only in translations and updates them on rename", () => {
    const { current } = mount(workflow({
      id: "n", kind: "send_message", label: "", config: {
        text: "Hello", texts: { ru: "Гостей {{ count }}", hy: "Հյուրեր՝ {{count}}" },
      },
    }));
    click("Edit count");
    expect(screen.queryByRole("button", { name: "Remove count" })).toBeNull();
    change("Variable name", "guests");
    click("Apply");
    expect(current().nodes[2].config).toEqual({
      text: "Hello", texts: { ru: "Гостей {{ guests }}", hy: "Հյուրեր՝ {{guests}}" },
    });
  });

  it("checks the length of translated messages when renaming a variable", () => {
    const { current } = mount(workflow({
      id: "n", kind: "send_message", label: "", config: {
        text: "Hello", texts: { ru: "Я".repeat(1991) + "{{count}}" },
      },
    }));
    click("Edit count");
    change("Variable name", "numberOfGuests");
    click("Apply");
    expect(screen.getByRole("alert").textContent).toContain("2,000");
    expect(current().variables[0].name).toBe("count");
  });
});

describe("Flow node inspector", () => {
  it.each(["send_message", "wait_for_input", "collect_data", "confirmation", "end"] as const)(
    "edits and clears localized %s messages without changing the fallback", kind => {
      const { current } = mount(workflow({ id: "n", kind, label: "", config: { text: "Original" } }), "n");
      fireEvent.click(screen.getByText("Message translations · 0/3"));
      change("Armenian", "Հյուրեր");
      change("Russian", "Гостей");
      change("Insert variable · Russian", "count");
      expect(current().nodes[2].config).toEqual({ text: "Original", texts: { ru: "Гостей{{count}}", hy: "Հյուրեր" } });
      change("Armenian", "  ");
      expect(current().nodes[2].config.texts).toEqual({ ru: "Гостей{{count}}" });
      change("Russian", "");
      expect(current().nodes[2].config).toStrictEqual({ text: "Original" });
    });

  it.each(["api_request", "human_transfer"] as const)("keeps the %s alias and step label independent", kind => {
    const { current } = mount(workflow({ id: "n", kind, label: "Service", config: { ref: "demo.ticket" } }), "n", "ru");
    fireEvent.click(screen.getByText("Названия действия · 0/3"));
    change("Армянский", "Հայտ");
    expect(current().nodes[2]).toMatchObject({ label: "Service", config: { ref: "demo.ticket", labels: { hy: "Հայտ" } } });
  });

  it("keeps translated display values separate from raw values", () => {
    const { current } = mount(workflow({ id: "n", kind: "set_variable", label: "", config: { field: "count", value: "2" } }), "n", "hy");
    fireEvent.click(screen.getByText("Ցուցադրվող արժեքներ · 0/3"));
    change("Ռուսերեն", "Два");
    expect(current().nodes[2].config).toEqual({ field: "count", value: "2", displayValues: { ru: "Два" } });
  });

  it("configures numeric branches and allows disconnecting one port without editing its sibling", () => {
    const { current, onDuplicate, onDelete, onVariables } = mount(workflow(
      { id: "n", kind: "condition", label: "", config: {} },
      { id: "help", kind: "human_transfer", label: "Desk", config: {} },
    ), "n");
    change("Step name", "Capacity");
    change("Variable", "count");
    expect((screen.getByRole("option", { name: /customer/ }) as HTMLOptionElement).disabled).toBe(true);
    change("Comparison", "lte");
    change("Value", "6");
    change("Yes", "end");
    change("No", "help");
    change("Yes", "");
    expect(current().nodes[2]).toMatchObject({ label: "Capacity", config: { field: "count", op: "lte", value: "6" } });
    expect(current().edges.filter(e => e.from === "n")).toEqual([{ from: "n", port: "no", to: "help" }]);
    click("Manage variables");
    click("Duplicate");
    click("Remove");
    for (const action of [onDuplicate, onDelete, onVariables]) expect(action).toHaveBeenCalledOnce();
  });

  it("shifts switch port numbers and keeps surviving case targets", () => {
    const initial = workflow({ id: "n", kind: "switch", label: "", config: { field: "count", cases: ["1", "2", "3"] } });
    initial.edges.push(...["case0", "case1", "case2", "default"].map(port => ({ from: "n", port, to: "end" })));
    const { current } = mount(initial, "n");
    click("Remove · Case 2");
    expect(current().nodes[2].config.cases).toEqual(["1", "3"]);
    expect(current().edges.map(e => e.port)).toEqual(["next", "case0", "case1", "default"]);
    click("+ Add case");
    change("Case 3", "4");
    expect(current().nodes[2].config.cases).toEqual(["1", "3", "4"]);
  });

  it("warns about invalid tool aliases and uses symbolic names", () => {
    const { current } = mount(workflow({ id: "n", kind: "api_request", label: "", config: {} }), "n");
    change("Tool alias", "https://example.invalid");
    expect(screen.getByRole("alert").textContent).toMatch(/names separated by dots/);
    change("Tool alias", "catalog.lookup");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(current().nodes[2].config.ref).toBe("catalog.lookup");
  });

  it("inserts a placeholder into a selection in Armenian and protects the entry node in Russian", () => {
    const { current } = mount(workflow(
      { id: "n", label: "Demo", kind: "send_message", config: { text: "Բարև, 123!" } },
    ), "n", "hy");
    const input = screen.getByLabelText("Հաղորդագրություն") as HTMLTextAreaElement;
    const index = input.value.indexOf("123");
    input.setSelectionRange(index, index + 3);
    change("Տեղադրել փոփոխական", "count");
    expect(current().nodes[2].config.text).toBe("Բարև, {{count}}!");
    cleanup();
    mount(workflow(), "start", "ru", true);
    expect(screen.queryByRole("button", { name: "Удалить" })).toBeNull();
    expect(screen.getByLabelText("Далее").matches(":disabled")).toBe(true);
  });
});

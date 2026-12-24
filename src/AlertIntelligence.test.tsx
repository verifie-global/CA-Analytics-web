// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { request } from "./api";
import { AlertRuleEditor, blankRule } from "./AlertRuleEditor";
import { intelligenceMessages } from "./AlertIntelligence";
import type { AlertRule, AlertSimulation } from "./alertsApi";
import type { AppSettings } from "./types";

vi.mock("./api", () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const settings: AppSettings = {companyId: "23", companyName: "Example", accessToken: "test", userId: 5,
  apiToken: "", baseUrl: "https://example.test", userRole: "Admin"};
const sample: AlertSimulation = {scanned: 10, matched: 1, skipped: 1, unavailable: 2, hits: [{
  conversationId: "call-004", createdAt: "2026-12-24T00:00:00Z", speaker: "customer", term: "Switch bank",
  startSeconds: 61, confidence: 93, excerpt: "I am moving my savings elsewhere.",
}]};
const intent = "The customer intends to switch banks";
const props = {settings, users: [], directory: {rules: [], destinations: [], emailConfigured: false},
  initial: {...blankRule(), name: "Churn"}, mode: "rule" as const, busy: false,
  onSave: vi.fn(), onClose: vi.fn(), onSimulationDenied: vi.fn()};
const ai = intelligenceMessages("en");
const semantic: AlertRule = {...props.initial, detection: "semantic", intent};

const change = (name: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(name), {target: {value}});
const click = (name: string) => fireEvent.click(screen.getByRole("button", {name}));
const expand = () => fireEvent.click(screen.getByText(ai("preview")));

afterEach(() => {cleanup(); vi.resetAllMocks();});

describe("Rule intelligence", () => {
  it("preserves legacy rules and requires phrases for keyword verification", () => {
    const old = {...props.initial, detection: undefined, terms: ["OTP"], logic: "absent" as const};
    render(<AlertRuleEditor {...props} initial={old}/>);
    expect(screen.getByDisplayValue(ai("keywords"))).toBeTruthy();
    change(ai("detection"), "verify");
    expect(screen.queryByRole("option", {name: /missing/i})).toBeNull();
    expect((screen.getByLabelText("Keywords or phrases") as HTMLTextAreaElement).required).toBe(true);
    change(ai("intent"), "Agent requests a one-time code");
    change(/Minimum AI confidence/, "85");
    click("Create rule");
    expect(props.onSave).toHaveBeenCalledWith(expect.objectContaining({
      detection: "verify", terms: ["OTP"], logic: "any", minConfidence: 85,
    }));
    expect(api).not.toHaveBeenCalled();
  });

  it("allows semantic detection without keywords and keeps exclusions", () => {
    render(<AlertRuleEditor {...props} initial={{...props.initial, logic: "all", match: "fuzzy", minCount: 4}}/>);
    change(ai("detection"), "semantic");
    expect(screen.queryByLabelText("Keywords or phrases")).toBeNull();
    expect(screen.queryByLabelText("Matching")).toBeNull();
    expect(screen.queryByLabelText("Minimum occurrences")).toBeNull();
    change("Exclude phrases", "test call");
    change(ai("intent"), "       ");
    click("Create rule");
    expect(props.onSave).not.toHaveBeenCalled();
    change(ai("intent"), "  " + intent + "  ");
    click("Create rule");
    expect(props.onSave).toHaveBeenCalledWith(expect.objectContaining({
      detection: "semantic", intent, minConfidence: 80, logic: "any", minCount: 1, match: "contains",
      terms: [], exclude: ["test call"], enabled: false,
    }));
  });

  it("previews only on request, limits AI volume and clears evidence when the draft changes", async () => {
    api.mockResolvedValue(sample);
    render(<AlertRuleEditor {...props} initial={semantic}/>);
    expand();
    const calls = screen.getByLabelText(ai("recent")) as HTMLSelectElement;
    expect(calls.options.length).toBe(10);
    expect(api).not.toHaveBeenCalled();
    click(ai("run"));
    expect(await screen.findByText("call-004")).toBeTruthy();
    expect(screen.getByText(/AI confidence 93%/)).toBeTruthy();
    expect(screen.getByText(sample.hits[0].excerpt!)).toBeTruthy();
    expect(api).toHaveBeenCalledTimes(1);
    const [, path, init] = api.mock.calls[0];
    expect(path).toBe("/api/companies/23/alerts/simulate");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({rule: semantic, limit: 10});
    expect(props.onSave).not.toHaveBeenCalled();
    change(ai("intent"), "The customer wants a new account.");
    expect(screen.queryByText("call-004")).toBeNull();
    change(ai("detection"), "keywords");
    expect((screen.getByLabelText(ai("recent")) as HTMLSelectElement).options.length).toBe(50);
    expect(api).toHaveBeenCalledTimes(1);
  });

  it("aborts a pending preview on edits and rejects access without showing provider errors", async () => {
    api.mockReturnValueOnce(new Promise(() => {}));
    render(<AlertRuleEditor {...props} initial={semantic}/>);
    expand();
    click(ai("run"));
    const signal = api.mock.calls[0][2]?.signal;
    expect(signal?.aborted).toBe(false);
    change("Speaker", "customer");
    expect(signal?.aborted).toBe(true);
    const denied = {status: 403, message: "private provider failure"};
    api.mockRejectedValueOnce(denied);
    click(ai("run"));
    await waitFor(() => expect(props.onSimulationDenied).toHaveBeenCalledWith(denied));
    expect(screen.queryByText(denied.message)).toBeNull();
    expect(props.onSave).not.toHaveBeenCalled();
  });

  it("keeps previews out of routing and users lacking call detail access", () => {
    const {rerender} = render(<AlertRuleEditor {...props} mode="routes"/>);
    expect(screen.queryByText(ai("preview"))).toBeNull();
    rerender(<AlertRuleEditor {...props} settings={{...settings, userRole: "User",
      permissions: {"alerts.rules": "write", calls: "read", alerts: "read"}}}/>);
    expect(screen.queryByText(ai("preview"))).toBeNull();
    expect(api).not.toHaveBeenCalled();
    for (const locale of ["hy", "ru"] as const) {
      expect(intelligenceMessages(locale)("preview")).not.toBe(ai("preview"));
      expect(intelligenceMessages(locale)("semantic")).not.toBe(ai("semantic"));
    }
  });
});

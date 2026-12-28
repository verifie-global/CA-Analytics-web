// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QaProfilePage } from "./QaProfilePage";
import { realEstateTemplate } from "./qaConcernCopy";
import type { AppSettings } from "./types";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const session: AppSettings = { baseUrl: "https://test.invalid", accessToken: "session", apiToken: "",
  companyId: "9", userId: 2, userRole: "admin", companyName: "Sample" };
const initial = { enabled: false, countFollowUpAsHandled: false, industry: "", examples: "", instructions: "", version: 4 };
const report = { days: 30, resolved: 3, partiallyResolved: 1, followUpAgreed: 2, unresolved: 2, notApplicable: 1,
  unknown: 0, legacy: 10, pending: 2, overdue: 0, completed: 0, eligible: 8, handled: 3,
  handledRate: 37.5, countFollowUpAsHandled: false };
function mockApi(options: { conflict?: boolean; reportError?: boolean } = {}) {
  let rules = initial;
  const send = vi.fn(async (url: string, init: RequestInit) => {
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
    if (url.endsWith("/summary")) {
      if (options.reportError) return json({}, 500);
      return json(rules.countFollowUpAsHandled
        ? { ...report, countFollowUpAsHandled: true, handledRate: 62.5, handled: 5 }
        : report);
    }
    if (!url.endsWith("/customer-concerns/settings")) return json({}, 404);
    if (init.method === "PUT") {
      if (options.conflict) return json({}, 409);
      rules = { ...JSON.parse(String(init.body)), version: 5 };
    }
    return json(rules);
  });
  vi.stubGlobal("fetch", send);
  return send;
}
const page = (settings = session) => (
  <QaProfilePage concernSettings={settings} profile={null} qaScoringSettings={null}
    loading={false} saving={false} qaScoringSettingsLoading={false} qaScoringSettingsSaving={false}
    errorMessage="" successMessage="" qaScoringSettingsErrorMessage="" qaScoringSettingsSuccessMessage=""
    onSave={vi.fn()} onSaveQaScoringSettings={vi.fn()} />
);
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const open = async () => {
  click("Customer Concerns");
  await screen.findByLabelText("Industry");
};

describe("Customer concern rules", () => {
  it("loads the local template without activation or a write, then saves edited rules and refreshes the report", async () => {
    const send = mockApi();
    render(page());
    expect(send).not.toHaveBeenCalled();
    await open();
    expect(await screen.findByText("37.5%")).toBeTruthy();
    click("Use real estate template");
    const enabled = screen.getByLabelText("Use custom rules") as HTMLInputElement;
    expect(enabled.checked).toBe(false);
    expect(send.mock.calls.every(([, init]) => init.method !== "PUT")).toBe(true);
    fireEvent.click(enabled);
    fireEvent.click(screen.getByLabelText("Count agreed follow-ups as handled"));
    fireEvent.change(screen.getByLabelText("Industry"), { target: { value: "Property sales" } });
    click("Save rules");
    expect(await screen.findByText("Rules saved.")).toBeTruthy();
    expect(await screen.findByText("62.5%")).toBeTruthy();
    const writes = send.mock.calls.filter(([, init]) => init.method === "PUT");
    expect(writes).toHaveLength(1);
    const [url, init] = writes[0];
    expect(url).toBe("https://test.invalid/api/companies/9/customer-concerns/settings");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer session");
    expect(JSON.parse(String(init.body))).toEqual({ ...realEstateTemplate("en"), industry: "Property sales",
      enabled: true, countFollowUpAsHandled: true, version: 4 });
  });
  it("does not assume a wizard or knowledge grant and requires QA editor and call permissions separately", async () => {
    const send = mockApi();
    const { rerender } = render(page({ ...session, apiToken: "partner" }));
    expect(screen.queryByText("Customer Concerns")).toBeNull();
    rerender(page({ ...session, userRole: "User", permissions: { "qaProfile.scoring": "write" } }));
    expect(screen.queryByText("Customer Concerns")).toBeNull();
    rerender(page({ ...session, userRole: "User", permissions: { "qaProfile.editor": "read" } }));
    await open();
    expect(screen.getByLabelText("Industry").matches(":disabled")).toBe(true);
    expect(screen.queryByText("Save rules")).toBeNull();
    expect(screen.queryByText("Knowledge checks")).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatch(/settings$/);
  });
  it("retains drafts on stale writes, blocks resubmission and protects tab changes", async () => {
    const send = mockApi({ conflict: true });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(page());
    await open();
    click("Use real estate template");
    click("Save rules");
    expect((await screen.findByRole("alert")).textContent).toMatch(/changed/);
    expect(screen.getByText("Save rules").matches(":disabled")).toBe(true);
    click("QA scoring");
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByDisplayValue("Real estate")).toBeTruthy();
    expect(send.mock.calls.filter(([, init]) => init.method === "PUT")).toHaveLength(1);
  });
  it("keeps settings usable without the report and discards old drafts on company changes", async () => {
    const send = mockApi({ reportError: true });
    const { rerender } = render(page());
    await open();
    expect(await screen.findByText("Could not load the report.")).toBeTruthy();
    click("Use real estate template");
    rerender(page({ ...session, companyId: "11" }));
    await waitFor(() => expect(send.mock.calls.some(([url]) => url.endsWith("/11/customer-concerns/settings"))).toBe(true));
    expect((await screen.findByLabelText("Industry") as HTMLInputElement).value).toBe("");
  });
  it("provides multilingual examples and covers all outcomes within server limits", () => {
    for (const locale of ["en", "hy", "ru"] as const) {
      const preset = realEstateTemplate(locale);
      expect(preset.industry.length).toBeLessThanOrEqual(120);
      expect(preset.instructions.length).toBeLessThanOrEqual(4000);
      expect(preset.examples.length).toBeLessThanOrEqual(6000);
      for (const text of ["հայտ", "планировки", "plans", "follow_up_agreed", "resolved", "partially_resolved", "unresolved", "unknown", "not_applicable"])
        expect(preset.examples).toContain(text);
    }
  });
});

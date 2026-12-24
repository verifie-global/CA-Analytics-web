// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QaProfilePage } from "./QaProfilePage";
import type { QaProfile, QaScoringSettings } from "./types";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const profile: QaProfile = {
  companyId: 1,
  isConfigured: true,
  isEnabled: true,
  profileName: "Calls for AI",
  qaScoreMaximum: 120,
  qaScoringMode: "subtract_failed_weights",
  definition: {
    businessContext: "",
    mainGoalOfCallEvaluation: "",
    businessPriorities: [],
    targetBusinessOutcome: "",
    sentimentRules: "",
    satisfactionRules: "",
    friendlinessRules: "",
    resolutionRules: "",
    urgencyRules: "",
    departmentRules: "",
    complianceRules: "",
    additionalInstructions: "",
    questions: [
      {
        id: "greeting",
        title: "Greeting",
        description: "",
        weight: 15,
        isEnabled: true,
      },
    ],
  },
};

const scoringSettings: QaScoringSettings = {
  companyId: 1,
  isConfigured: true,
  isEnabled: true,
  qaScoreMaximum: 120,
  qaScoringMode: "subtract_failed_weights",
  minScorableCallDurationSeconds: null,
  repeatContactAutoPassEnabled: false,
};

const renderPage = (
  onSaveQaScoringSettings = vi.fn(async () => undefined),
  props: Partial<ComponentProps<typeof QaProfilePage>> = {},
) => {
  render(
    <QaProfilePage
      profile={profile}
      qaScoringSettings={scoringSettings}
      loading={false}
      saving={false}
      qaScoringSettingsLoading={false}
      qaScoringSettingsSaving={false}
      errorMessage=""
      successMessage=""
      qaScoringSettingsErrorMessage=""
      qaScoringSettingsSuccessMessage=""
      onSave={vi.fn(async () => undefined)}
      onSaveQaScoringSettings={onSaveQaScoringSettings}
      {...props}
    />,
  );

  return onSaveQaScoringSettings;
};

describe("QaProfilePage scoring settings", () => {
  it("shows scoring alone without loading a hidden profile", () => {
    renderPage(undefined, { profile: null, showEditor: false, canEdit: false, canEditScoring: true });
    expect(screen.queryByText("QA profile not available")).toBeNull();
    expect(screen.queryByText("Save QA profile")).toBeNull();
    expect(screen.getByText("Save QA scoring settings").matches(":disabled")).toBe(false);
  });

  it("allows profile access without showing scoring controls", () => {
    renderPage(undefined, { showScoring: false, canEdit: false });
    expect(screen.queryByText("Save QA scoring settings")).toBeNull();
    expect(screen.getByText("Save QA profile").matches(":disabled")).toBe(true);
  });

  const wizardSettings = {
    baseUrl: "https://api.example.test", companyId: "1", companyName: "Home", userId: 5, userRole: "admin",
    apiToken: "", accessToken: "current-session",
  };

  function mockKnowledge(options: {
    readOnly?: boolean; conflict?: boolean; wrongCompany?: boolean;
    entries?: { title: string; text: string }[];
    extract?: (file: File, signal?: AbortSignal | null) => Response | Promise<Response>;
  } = {}) {
    const send = vi.fn(async (url: string, init: RequestInit) => {
      const id = Number(url.match(/companies\/(\d+)/)?.[1]);
      const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
      if (url.endsWith("/wizard/companies")) return json([{ id: 1, name: "Home" }, { id: 9, name: "Target" }]);
      if (url.endsWith("/wizard/extract")) {
        const file = (init.body as FormData).get("file") as File;
        return options.extract?.(file, init.signal) ?? json({ text: "Imported terms" });
      }
      if (url.includes("/knowledge-checks?")) return json({ total: 0, items: [] });
      if (!url.endsWith("/knowledge-base")) return json({}, 404);
      if (options.conflict && init.method === "PUT") return json({ message: "Changed" }, 409);
      const saved = init.method === "PUT" ? JSON.parse(String(init.body)) : null;
      return json({
        companyId: options.wrongCompany ? id + 1 : id,
        canEdit: !options.readOnly, version: saved ? 8 : 7, automaticEnabled: saved?.automaticEnabled ?? false,
        entries: options.readOnly ? null : saved?.entries ?? options.entries ?? [{ title: "Terms", text: "Policy for " + id }],
        entryCount: saved?.entries.length ?? options.entries?.length ?? 1,
        available: true, provider: "Test", model: "QA", providerChanged: false, redactionEnabled: true,
      });
    });
    vi.stubGlobal("fetch", send);
    return send;
  }

  it("keeps policy edits in the authenticated company even for company 1", async () => {
    const send = mockKnowledge();
    const saveScores = renderPage(undefined, { profile: null, knowledgeSettings: wizardSettings });
    fireEvent.click(screen.getByRole("button", { name: "Knowledge checks" }));
    await screen.findByDisplayValue("Policy for 1");
    expect(screen.queryByRole("combobox", { name: "Company" })).toBeNull();
    expect(send.mock.calls.some(([path]) => path.endsWith("/wizard/companies"))).toBe(false);
    fireEvent.change(screen.getByLabelText("Approved text 1"), { target: { value: "Returns in 30 days" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Check new calls automatically" }));
    fireEvent.click(screen.getByRole("button", { name: "Save knowledge base" }));
    expect(await screen.findByText(/Knowledge base saved for/)).toBeTruthy();
    const writes = send.mock.calls.filter(([, init]) => init.method === "PUT");
    expect(writes).toHaveLength(1);
    const [url, init] = writes[0];
    expect(url).toBe("https://api.example.test/api/companies/1/knowledge-base");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer current-session");
    expect(JSON.parse(String(init.body))).toEqual({
      version: 7, automaticEnabled: true, entries: [{ title: "Terms", text: "Returns in 30 days" }],
      expectedProvider: "Test", expectedModel: "QA", redactionEnabled: true,
    });
    expect(send.mock.calls.some(([path]) => path.includes("/knowledge-checks?"))).toBe(false);
    expect(wizardSettings.companyId).toBe("1");
    expect(saveScores).not.toHaveBeenCalled();
  });

  it("opens the inline knowledge panel from the QA profile hash and returns without signing in again", async () => {
    mockKnowledge();
    window.history.replaceState({}, "", "/settings/qa-profile#knowledge-checks");
    try {
      renderPage(undefined, { knowledgeSettings: wizardSettings });
      expect(await screen.findByDisplayValue("Policy for 1")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Review calls" }));
      expect(await screen.findByLabelText("Conversation ID")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Knowledge checks", pressed: true })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "QA scoring", pressed: false }));
      expect(window.location.hash).toBe("");
      expect(screen.getByRole("button", { name: "Knowledge checks", pressed: false })).toBeTruthy();
    } finally {
      window.history.replaceState({}, "", "/");
    }
  });

  it("keeps imported knowledge changes after a version conflict and prevents stale writes", async () => {
    const send = mockKnowledge({ conflict: true });
    renderPage(undefined, { knowledgeSettings: { ...wizardSettings, companyId: "9" } });
    fireEvent.click(screen.getByRole("button", { name: "Knowledge checks" }));
    await screen.findByDisplayValue("Policy for 9");
    expect(screen.queryByRole("combobox", { name: "Company" })).toBeNull();
    const file = new File(["Imported terms"], "policy.txt", { type: "text/plain" });
    fireEvent.change(document.querySelector('.qa-knowledge input[type="file"]')!, { target: { files: [file] } });
    expect(await screen.findByDisplayValue("Imported terms")).toBeTruthy();
    expect(send.mock.calls.some(([url]) => url.endsWith("/companies/9/qa-profile/wizard/extract"))).toBe(true);
    const save = screen.getByRole("button", { name: "Save knowledge base" }) as HTMLButtonElement;
    fireEvent.click(save);
    expect(await screen.findByText(/Copy your edits before reloading/)).toBeTruthy();
    expect(screen.getByDisplayValue("Imported terms")).toBeTruthy();
    expect(save.disabled).toBe(true);
  });

  const documentFile = (name: string, relativePath?: string) => {
    const file = new File([name], name);
    if (relativePath) Object.defineProperty(file, "webkitRelativePath", { value: relativePath });
    return file;
  };
  const extracted = (text: string, status = 200) => new Response(JSON.stringify({ text }), { status });

  async function openImporter() {
    renderPage(undefined, { knowledgeSettings: wizardSettings });
    fireEvent.click(screen.getByRole("button", { name: "Knowledge checks" }));
    await screen.findByRole("button", { name: "Save knowledge base" }, { timeout: 10_000 });
    const files = document.querySelector<HTMLInputElement>('.qa-knowledge input[type="file"]:not([webkitdirectory])')!;
    const folder = document.querySelector<HTMLInputElement>('.qa-knowledge input[webkitdirectory]')!;
    return { files, folder };
  }

  it("appends files and successive nested folder picks to the same unsaved draft", async () => {
    const send = mockKnowledge({ extract: file => extracted(file.webkitRelativePath || file.name) });
    const { files, folder } = await openImporter();
    expect(files.multiple && folder.multiple).toBe(true);
    const extensions = [".txt", ".doc", ".docx", ".xls", ".xlsx", ".pdf"];
    expect(files.accept.split(",").sort()).toEqual(extensions.sort());
    fireEvent.change(files, { target: { files: extensions.map(ext => documentFile("terms" + ext)) } });
    expect(await screen.findByText("Added to draft (6)")).toBeTruthy();
    expect(screen.getByDisplayValue("terms (2)")).toBeTruthy();
    const first = documentFile("price.xls", "Sales/2026/price.xls");
    const second = documentFile("price.xls", "Travel/price.xls");
    fireEvent.change(folder, { target: { files: [first] } });
    expect(await screen.findByDisplayValue("Sales / 2026 / price")).toBeTruthy();
    fireEvent.change(folder, { target: { files: [second, first] } });
    expect(await screen.findByText("Already included (1)")).toBeTruthy();
    expect(screen.getByDisplayValue("Travel / price")).toBeTruthy();
    expect(screen.getAllByDisplayValue("Sales / 2026 / price")).toHaveLength(1);
    expect(screen.getByDisplayValue("Policy for 1")).toBeTruthy();
    expect(send.mock.calls.some(([, init]) => init.method === "PUT")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Save knowledge base" }));
    expect(await screen.findByText("Knowledge base saved for Home (#1).")).toBeTruthy();
    const write = send.mock.calls.find(([, init]) => init.method === "PUT")!;
    expect(JSON.parse(String(write[1].body)).entries).toHaveLength(9);
  });

  it("drops two directories together using the selected company and no other tenant", async () => {
    const send = mockKnowledge({ extract: file => extracted(file.name) });
    await openImporter();
    expect(screen.queryByRole("combobox", { name: "Company" })).toBeNull();
    const items = ["North", "South"].map(name => {
      const file = documentFile(name + ".doc");
      const batch = [{ name: file.name, isDirectory: false, file: (receive: (value: File) => void) => receive(file) }];
      return {
        kind: "file",
        webkitGetAsEntry: () => ({
          name, isDirectory: true,
          createReader: () => ({ readEntries: (receive: (items: unknown[]) => void) => receive(batch.splice(0)) }),
        }),
      };
    });
    fireEvent.drop(document.querySelector(".qa-knowledge-drop")!, { dataTransfer: { items } });
    expect(await screen.findByDisplayValue("South / South")).toBeTruthy();
    expect(screen.getByDisplayValue("North / North")).toBeTruthy();
    const posts = send.mock.calls.filter(([, init]) => init.method === "POST");
    expect(posts).toHaveLength(2);
    expect(posts.every(([url, init]) => url.endsWith("/companies/1/qa-profile/wizard/extract") &&
      new Headers(init.headers).get("Authorization") === "Bearer current-session")).toBe(true);
  });

  it("reimports a 32-document folder without duplicating the first 22 or losing unsaved edits", async () => {
    const documents = Array.from({ length: 32 }, (_, i) => {
      const name = "Правила " + (i + 1) + ".docx";
      return documentFile(name, "Регламент/" + name);
    });
    const policy = (name: string) => name + "\n" + "Ж".repeat(documents.slice(0, 22).some(f => f.name === name) ? 1300 : 4500);
    const send = mockKnowledge({ entries: [], extract: file => extracted(policy(file.name)) });
    const { folder } = await openImporter();
    expect(screen.getByText(/all saved policies.*30,000 characters.*same speaker turns.*separate charge/)).toBeTruthy();
    fireEvent.change(folder, { target: { files: documents.slice(0, 22) } });
    await screen.findByText("Added to draft (22)");
    fireEvent.change(screen.getByLabelText("Title 1"), { target: { value: "Изменённый заголовок" } });
    fireEvent.change(folder, { target: { files: documents } });
    await screen.findByText("Added to draft (10)");
    expect(screen.getByText("Already included (22)")).toBeTruthy();
    expect(screen.queryByText(/Skipped items/)).toBeNull();
    expect(screen.getByText(/32 \/ 200 entries .* 2,000,000 characters including titles/)).toBeTruthy();
    expect(send.mock.calls.some(([, init]) => init.method === "PUT")).toBe(false);
    fireEvent.click(screen.getByText("Save knowledge base"));
    await screen.findByText("Knowledge base saved for Home (#1).");
    const write = send.mock.calls.find(([, init]) => init.method === "PUT")!;
    const entries: { title: string; text: string }[] = JSON.parse(String(write[1].body)).entries;
    expect(entries[0].title).toBe("Изменённый заголовок");
    expect(entries.map(e => e.text)).toEqual(documents.map(file => policy(file.name)));
    expect(entries.reduce((sum, e) => sum + e.text.length, 0)).toBeGreaterThan(70_000);
  });

  it("counts titles when importing and saving at the two-million-character boundary", async () => {
    // Leave exactly ten characters available. The first file is one character over.
    const entries = [{ title: "A", text: "А".repeat(1_999_989) }];
    const send = mockKnowledge({ entries, extract: file => extracted("Б".repeat(file.name === "long.txt" ? 7 : 9)) });
    const { files } = await openImporter();
    fireEvent.change(files, { target: { files: [documentFile("long.txt"), documentFile("b.txt")] } });
    await screen.findByText("Would exceed 2,000,000 characters.");
    expect(screen.getByText("2 / 200 entries · 2,000,000 / 2,000,000 characters including titles")).toBeTruthy();
    const title = screen.getByLabelText("Title 2");
    fireEvent.change(title, { target: { value: "bb" } });
    fireEvent.click(screen.getByText("Save knowledge base"));
    expect(screen.getByText("Use up to 200 entries and 2,000,000 characters including titles.")).toBeTruthy();
    expect(send.mock.calls.some(([, init]) => init.method === "PUT")).toBe(false);
    fireEvent.change(title, { target: { value: "b" } });
    fireEvent.click(screen.getByText("Save knowledge base"));
    await screen.findByText("Knowledge base saved for Home (#1).");
    const write = send.mock.calls.find(([, init]) => init.method === "PUT")!;
    const saved = JSON.parse(String(write[1].body)).entries;
    expect(saved[0].text.length).toBe(1_999_989);
    expect(saved[1]).toEqual({ title: "b", text: "Б".repeat(9) });
  });

  it("keeps valid files and names skipped paths and extraction failures", async () => {
    const send = mockKnowledge({ extract: file => {
      if (file.name === "complex.xls") return extracted("", 413);
      if (file.name === "protected.doc") return extracted("", 422);
      return extracted("Good");
    } });
    const { files } = await openImporter();
    const big = documentFile("big.docx");
    Object.defineProperty(big, "size", { value: 5 * 1024 * 1024 + 1 });
    fireEvent.change(files, { target: { files: [big, ...["image.png", "complex.xls", "protected.doc", "short.txt"].map(name => documentFile(name))] } });
    expect(await screen.findByDisplayValue("Good")).toBeTruthy();
    expect(screen.getByText("Skipped items (4)")).toBeTruthy();
    const skipped = screen.getAllByRole("listitem").map(node => node.textContent);
    expect(skipped).toEqual(expect.arrayContaining([
      expect.stringMatching(/big.docx.*5 MB/), expect.stringMatching(/image.png.*Unsupported/),
      expect.stringMatching(/complex.xls.*complex/), expect.stringMatching(/protected.doc.*password/),
    ]));
    expect(send.mock.calls.filter(([, init]) => init.method === "POST")).toHaveLength(3);
  });

  it("saves 200 entries and stops before uploading more files", async () => {
    const entries = Array.from({ length: 199 }, (_, i) => ({ title: String(i), text: "Text " + i }));
    const send = mockKnowledge({ entries, extract: file => extracted(file.name) });
    const { files } = await openImporter();
    fireEvent.change(files, { target: { files: [documentFile("one.txt"), documentFile("two.txt")] } });
    expect(await screen.findByText("Limit of 200 entries reached.", {}, { timeout: 10_000 })).toBeTruthy();
    expect(screen.getByDisplayValue("one.txt")).toBeTruthy();
    expect(screen.queryByDisplayValue("two.txt")).toBeNull();
    expect(send.mock.calls.filter(([, init]) => init.method === "POST")).toHaveLength(1);
    expect((screen.getByText("Add entry") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText("Save knowledge base"));
    await screen.findByText("Knowledge base saved for Home (#1).", {}, { timeout: 10_000 });
    const write = send.mock.calls.find(([, init]) => init.method === "PUT")!;
    expect(JSON.parse(String(write[1].body)).entries).toHaveLength(200);
  });

  it("locks file selection during extraction and lets Stop retain only completed files", async () => {
    const send = mockKnowledge({ extract: (file, signal) => file.name === "two.doc"
      ? new Promise((_, reject) => signal?.addEventListener("abort", () => reject(new Error("aborted"))))
      : extracted(file.name) });
    const { files } = await openImporter();
    fireEvent.change(files, { target: { files: ["one.doc", "two.doc", "three.doc"].map(name => documentFile(name)) } });
    expect(await screen.findByText(/Importing 2 of 3.*two.doc/)).toBeTruthy();
    expect(files.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText(/Import stopped/)).toBeTruthy();
    expect(files.disabled).toBe(false);
    expect(screen.getByDisplayValue("one.doc")).toBeTruthy();
    expect(send.mock.calls.filter(([, init]) => init.method === "POST")).toHaveLength(2);
    expect(send.mock.calls.some(([, init]) => init.method === "PUT")).toBe(false);
  });

  it("only offers home call review when the server withholds editing permission", async () => {
    const send = mockKnowledge({ readOnly: true });
    renderPage(undefined, { knowledgeSettings: { ...wizardSettings, userRole: "User", permissions: { calls: "read", knowledgeChecks: "read", knowledgeBase: "read" } } });
    fireEvent.click(screen.getByRole("button", { name: "Knowledge checks" }));
    expect(await screen.findByLabelText("Conversation ID")).toBeTruthy();
    expect(screen.getByText(/all saved policies.*30,000 characters.*same speaker turns.*separate charge/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save knowledge base" })).toBeNull();
    expect(send.mock.calls.every(([url]) => url.includes("/companies/1/knowledge-"))).toBe(true);
  });

  it("rejects a knowledge response for the wrong company", async () => {
    mockKnowledge({ wrongCompany: true });
    renderPage(undefined, { knowledgeSettings: wizardSettings });
    fireEvent.click(screen.getByRole("button", { name: "Knowledge checks" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save knowledge base" })).toBeNull();
    expect(screen.queryByLabelText("Conversation ID")).toBeNull();
  });

  it("does not expose knowledge management with company API credentials", () => {
    renderPage(undefined, { knowledgeSettings: { ...wizardSettings, apiToken: "company" } });
    expect(screen.queryByRole("button", { name: "Knowledge checks" })).toBeNull();
  });

  function mockWizard(configured = false, conflict = false) {
    const send = vi.fn(async (url: string, init: RequestInit) => {
      const id = Number(url.match(/companies\/(\d+)/)?.[1]);
      const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
      if (url.endsWith("/companies")) return json([{ id: 1, name: "Home" }, { id: 9, name: "Target" }]);
      if (url.endsWith("/generator")) return json({ available: true, provider: "Test", model: "QA" });
      if (url.endsWith("/generate")) return json({ ...profile, profileName: "Generated" });
      if (init.method === "PUT" && conflict) return json({ message: "Newer version" }, 409);
      return json({ ...profile, companyId: id, profileName: "Company " + id, isConfigured: configured,
        repeatContactAutoPassEnabled: false, minScorableCallDurationSeconds: id * 10,
        updatedAt: configured ? "2026-10-10T09:10:11.123456Z" : null });
    });
    vi.stubGlobal("fetch", send);
    return send;
  }

  async function openTarget(id = 9) {
    await userEvent.click(screen.getByRole("button", { name: "Setup wizard" }));
    await userEvent.selectOptions(await screen.findByRole("combobox", { name: "Company" }), String(id));
    return screen.findByRole("combobox", { name: "Starting point" });
  }

  async function advanceToReview() {
    for (let i = 0; i < 3; i++) await userEvent.click(screen.getByRole("button", { name: "Next" }));
  }

  it("explains the same repeat-call rules in settings and in the wizard", async () => {
    mockWizard();
    renderPage(undefined, { wizardSettings });
    const help = screen.getByText(/same customer phone number at this company in the previous 30 days/).textContent!;
    expect(help).toContain("transcript");
    expect(help).toContain("General checks are still evaluated.");
    await userEvent.selectOptions(await openTarget(), "template");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText(help)).toBeTruthy();
  });

  it("creates a target profile inline with the current session and leaves the home profile untouched", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const send = mockWizard();
    const onReload = vi.fn();
    renderPage(undefined, { wizardSettings, onReload });
    await userEvent.selectOptions(await openTarget(), "template");
    await advanceToReview();
    expect(send.mock.calls.some(([, init]) => init.method === "PUT")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Save profile" }));
    await screen.findByText(/QA profile saved.*Target/);
    expect(onReload).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(send.mock.calls[0][0]).toMatch(/\/1\/qa-profile\/wizard\/companies$/);
    for (const [url, init] of send.mock.calls) {
      expect(url).not.toMatch(/login|current-session/);
      expect(new Headers(init.headers).get("Authorization")).toBe("Bearer current-session");
    }
    const writes = send.mock.calls.filter(([, init]) => init.method === "PUT");
    expect(writes).toHaveLength(1);
    expect(writes[0][0]).toMatch(/\/9\/qa-profile\/wizard$/);
    const body = JSON.parse(String(writes[0][1].body));
    expect(body).toMatchObject({ profileName: "Target QA", minScorableCallDurationSeconds: 90,
      isEnabled: false, expectedUpdatedAt: null });
    expect(body).not.toHaveProperty("companyId");
    expect(wizardSettings.companyId).toBe("1");
  });

  it("requires confirmation to replace a profile and prevents overwriting concurrent work", async () => {
    const send = mockWizard(true, true);
    renderPage(undefined, { wizardSettings });
    await userEvent.selectOptions(await openTarget(), "edit");
    await advanceToReview();
    const save = screen.getByRole("button", { name: "Save profile" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await userEvent.click(screen.getByRole("checkbox", { name: /Replace.*Target/ }));
    await userEvent.click(save);
    await screen.findByText("Newer version");
    expect(save.disabled).toBe(true);
    const write = send.mock.calls.find(([, init]) => init.method === "PUT");
    expect(JSON.parse(String(write?.[1].body)).expectedUpdatedAt).toBe("2026-10-10T09:10:11.123456Z");
  });

  it("clears scripts on switching companies only after confirmation", async () => {
    mockWizard();
    renderPage(undefined, { wizardSettings });
    await openTarget();
    const script = await screen.findByLabelText("Script 1");
    fireEvent.change(script, { target: { value: "Private example" } });
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    const company = screen.getByRole("combobox", { name: "Company" });
    await userEvent.selectOptions(company, "1");
    expect(screen.getByDisplayValue("Private example")).toBeTruthy();
    await userEvent.selectOptions(company, "1");
    await screen.findByLabelText("Script 1");
    expect(screen.queryByDisplayValue("Private example")).toBeNull();
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it("generates from scripts only on request and reloads after saving the home profile", async () => {
    const send = mockWizard();
    const onReload = vi.fn();
    renderPage(undefined, { wizardSettings, onReload });
    await openTarget(1);
    fireEvent.change(await screen.findByLabelText("Script 1"), { target: { value: "Hello" } });
    await userEvent.click(screen.getByRole("button", { name: "Generate draft" }));
    await screen.findByDisplayValue("Generated");
    const generate = send.mock.calls.find(([url]) => url.endsWith("/generate"));
    expect(JSON.parse(String(generate?.[1].body))).toMatchObject({ scripts: ["Hello"],
      language: "hy", expectedProvider: "Test", expectedModel: "QA" });
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    await advanceToReview();
    expect(send.mock.calls.filter(([url]) => url.endsWith("/generate"))).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Save profile" }));
    await waitFor(() => expect(onReload).toHaveBeenCalledTimes(1));
  });

  it("hides the wizard without an active user session", () => {
    for (const session of [undefined, { ...wizardSettings, accessToken: "" }, { ...wizardSettings, apiToken: "api" }]) {
      renderPage(undefined, { wizardSettings: session });
      expect(screen.queryByRole("button", { name: "Setup wizard" })).toBeNull();
      cleanup();
    }
  });

  it("keeps unsaved legacy edits in the editor", async () => {
    renderPage(undefined, { wizardSettings });
    expect(screen.queryByLabelText("QA section")).toBeNull();
    await userEvent.type(screen.getByLabelText("Profile name"), " draft");
    expect((screen.getByRole("button", { name: "Setup wizard" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("preserves section links and prevents an empty section on save", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(async (_profile: QaProfile) => undefined);
    const sections = [
      { id: "intro", title: "Opening", weight: 30 },
      { id: "action", title: "Follow-up", weight: 70 },
    ];
    const questions = sections.map(({ id }) => ({
      ...profile.definition.questions[0], id, sectionId: id,
    }));
    renderPage(undefined, {
      onSave,
      profile: { ...profile, qaScoringMode: "section_weighted_ratio", definition: { ...profile.definition, sections, questions } },
      qaScoringSettings: { ...scoringSettings, qaScoringMode: "section_weighted_ratio" },
    });
    await user.selectOptions(screen.getAllByLabelText("QA section")[0], "action");
    const save = screen.getByRole("button", { name: "Save QA profile" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "Add question" }));
    await user.type(screen.getAllByLabelText(/^Title/)[2], "Greeting");
    expect(save.disabled).toBe(false);
    await user.click(save);
    const saved = onSave.mock.calls[0][0].definition;
    expect(saved.sections).toEqual(sections);
    expect(saved.questions.map((q) => q.sectionId)).toEqual(["action", "action", "intro"]);
  });

  it("shows subtraction mode and preserves returned question weights", () => {
    renderPage();

    expect(
      (screen.getByLabelText("Scoring method") as HTMLSelectElement).value,
    ).toBe("subtract_failed_weights");
    expect(
      screen.getByText(
        "Question weights are failure penalties and are subtracted from the maximum score.",
      ),
    ).toBeTruthy();
    expect((screen.getByLabelText("Weight") as HTMLInputElement).value).toBe(
      "15",
    );
  });

  it("saves the selected method together with all other current settings", async () => {
    const user = userEvent.setup();
    const onSave = renderPage();

    await user.selectOptions(
      screen.getByLabelText("Scoring method"),
      "weighted_ratio",
    );
    await user.click(
      screen.getByRole("button", { name: "Save QA scoring settings" }),
    );

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        qaScoreMaximum: 120,
        qaScoringMode: "weighted_ratio",
        minScorableCallDurationSeconds: null,
        repeatContactAutoPassEnabled: false,
      }),
    );
  });

  it("rejects a maximum above 9999.99", async () => {
    const user = userEvent.setup();
    renderPage();

    const maximumInput = screen.getByLabelText("Maximum QA score");
    await user.clear(maximumInput);
    await user.type(maximumInput, "10000");

    expect(
      screen.getByText("Maximum QA score cannot exceed 9999.99."),
    ).toBeTruthy();
    expect(
      (
        screen.getByRole("button", {
          name: "Save QA scoring settings",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });
});

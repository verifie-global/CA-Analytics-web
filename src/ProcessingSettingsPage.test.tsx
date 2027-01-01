// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchCompanyProcessingSettings, updateCompanyProcessingSettings } from "./api";
import { ProcessingSettingsPage } from "./ProcessingSettingsPage";
import type { AppSettings, CompanyProcessingSettings, ProcessingStageSettings } from "./types";

vi.mock("./api", () => ({
  fetchCompanyProcessingSettings: vi.fn(),
  updateCompanyProcessingSettings: vi.fn(),
}));

const apiSettings: AppSettings = {
  baseUrl: "https://analytics.example.com",
  companyId: "1",
  accessToken: "staff-token",
  apiToken: "",
};

const settings: AppSettings = { ...apiSettings, userId: 1, userRole: "Admin", permissions: {
  "processingSettings.stt": "write", "processingSettings.diarization": "write",
  "processingSettings.redaction": "write", "processingSettings.asrCorrection": "write",
  "processingSettings.qaEvaluation": "write", "processingSettings.analysis": "write",
  "processingSettings.presentations": "write",
} };
const emptyStage: ProcessingStageSettings = {
  url: null,
  model: null,
  engine: null,
  hasApiKey: false,
  apiKeyConfigured: false,
  apiKeyDisabled: false,
  defaultUrl: null,
  defaultModel: null,
  defaultEngine: null,
};

const snapshot = {
  companyId: 1,
  version: 7,
  sttProvider: "custom",
  stt: { ...emptyStage, defaultUrl: "https://stt.example.com/transcribe" },
  diarization: emptyStage,
  redaction: { ...emptyStage, defaultEngine: "builtin" },
  asrCorrection: emptyStage,
  qaEvaluation: { ...emptyStage, defaultModel: "default-qa" },
  analysis: {
    ...emptyStage,
    url: "https://models.example.com/v1/chat/completions",
    hasApiKey: true,
    apiKeyConfigured: true,
  },
} satisfies CompanyProcessingSettings;

const getSettings = vi.mocked(fetchCompanyProcessingSettings);
const putSettings = vi.mocked(updateCompanyProcessingSettings);
const form = (name: string) => within(screen.getByRole("form", { name }));
const save = (name: string) => fireEvent.click(form(name).getByRole("button", { name: "Save settings" }));
const sttSettings = {
  value: { companyId: 1, provider: "custom" as const, model: null, defaultLanguage: "hy", enableAudioEnhancement: true },
  forbidden: false,
  loading: false,
  saving: false,
  errorMessage: "",
  successMessage: "",
  modelChanged: false,
  save: vi.fn(),
};

describe("ProcessingSettingsPage", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getSettings.mockResolvedValue(snapshot);
  });

  afterEach(cleanup);

  it("omits presentation settings on an older server or without a presentation grant", async () => {
    const { rerender } = render(<ProcessingSettingsPage settings={settings} sttSettings={sttSettings} />);
    await screen.findByRole("form", { name: "Satisfaction and call analysis" });
    expect(screen.queryByRole("form", { name: "Presentation AI" })).toBeNull();
    getSettings.mockResolvedValue({ ...snapshot, presentations: { ...emptyStage, model: "hidden" } });
    const analysisOnly: AppSettings = { ...settings, permissions: { "processingSettings.analysis": "write" } };
    rerender(<ProcessingSettingsPage settings={analysisOnly} sttSettings={sttSettings} />);
    await screen.findByRole("form", { name: "Satisfaction and call analysis" });
    expect(screen.queryByRole("form", { name: "Presentation AI" })).toBeNull();
    expect(screen.queryByDisplayValue("hidden")).toBeNull();
  });

  it("shows a delegated read-only presentation stage without exposing analysis settings", async () => {
    const reader: AppSettings = { ...settings, permissions: { "processingSettings.presentations": "read" } };
    getSettings.mockResolvedValue({ companyId: 1, version: 4,
      presentations: { ...emptyStage, inheritsAnalysis: true } });
    render(<ProcessingSettingsPage settings={reader} sttSettings={sttSettings} />);
    await screen.findByText("Using analysis settings");
    const fields = form("Presentation AI");
    expect(screen.getAllByRole("form")).toHaveLength(1);
    expect((fields.getByPlaceholderText("Use analysis endpoint") as HTMLInputElement).disabled).toBe(true);
    expect((fields.getByPlaceholderText("Use analysis model") as HTMLInputElement).disabled).toBe(true);
    expect((fields.getByLabelText("API key") as HTMLSelectElement).disabled).toBe(true);
    expect(fields.queryByRole("button")).toBeNull();
    expect(putSettings).not.toHaveBeenCalled();
  });

  it("changes the presentation model alone, retains the analysis draft and restores inheritance", async () => {
    const endpoint = "https://api.openai.com/v1/chat/completions";
    const defaults = { ...emptyStage, defaultUrl: endpoint, defaultModel: "gpt-5.6-luna", hasApiKey: true };
    const current = { companyId: 1, version: 4, analysis: defaults,
      presentations: { ...defaults, inheritsAnalysis: true } };
    getSettings.mockResolvedValue(current);
    putSettings.mockResolvedValueOnce({ ...current, version: 5,
      presentations: { ...defaults, model: "presentation-model", inheritsAnalysis: false } });
    putSettings.mockResolvedValueOnce({ ...current, version: 6 });
    render(<ProcessingSettingsPage settings={settings} sttSettings={sttSettings} />);
    await screen.findByText("Using analysis settings");
    const fields = form("Presentation AI");
    const analysis = form("Satisfaction and call analysis").getByLabelText("Model ID") as HTMLInputElement;
    expect(fields.getByPlaceholderText(endpoint)).toBeTruthy();
    const model = fields.getByPlaceholderText("gpt-5.6-luna") as HTMLInputElement;
    fireEvent.change(analysis, { target: { value: "draft-analysis" } });
    fireEvent.change(model, { target: { value: " presentation-model " } });
    save("Presentation AI");
    await fields.findByText("Presentation override");
    expect(putSettings).toHaveBeenNthCalledWith(1, expect.objectContaining(apiSettings),
      { version: 4, presentations: { model: "presentation-model" } }, expect.any(AbortSignal));
    expect(analysis.value).toBe("draft-analysis");
    fireEvent.click(fields.getByRole("button", { name: "Use analysis settings" }));
    expect(model.value).toBe("");
    expect(fields.getByText(/Save to remove/)).toBeTruthy();
    expect(putSettings).toHaveBeenCalledTimes(1);
    save("Presentation AI");
    await fields.findByText("Using analysis settings");
    expect(putSettings).toHaveBeenNthCalledWith(2, expect.objectContaining(apiSettings),
      { version: 5, presentations: { model: "", apiKeyMode: "inherit" } }, expect.any(AbortSignal));
    expect(analysis.value).toBe("draft-analysis");
  });

  it("stores a separate presentation endpoint and clears the write-only key on save and reset", async () => {
    const editor: AppSettings = { ...settings, permissions: { "processingSettings.presentations": "write" } };
    const url = "https://models.example.test/v1/chat/completions";
    const current = { companyId: 1, version: 4, presentations: { ...emptyStage, inheritsAnalysis: true } };
    getSettings.mockResolvedValue(current);
    putSettings.mockResolvedValueOnce({ companyId: 1, version: 5, presentations: {
      ...emptyStage, url, model: "deck", inheritsAnalysis: false, apiKeyConfigured: true, hasApiKey: true,
    } });
    putSettings.mockResolvedValueOnce({ ...current, version: 6 });
    render(<ProcessingSettingsPage settings={editor} sttSettings={sttSettings} />);
    await screen.findByText("Using analysis settings");
    const fields = form("Presentation AI");
    const change = (label: string, value: string) => fireEvent.change(fields.getByLabelText(label), { target: { value } });
    change("API key", "replace");
    change("New API key", "test-only");
    expect((fields.getByLabelText("New API key") as HTMLInputElement).type).toBe("password");
    for (const value of ["", "http://models.test/chat", "https://user:pass@models.test/v1/chat"]) {
      change("Endpoint URL", value);
      expect(fields.getByRole("alert")).toBeTruthy();
      save("Presentation AI");
    }
    expect(putSettings).not.toHaveBeenCalled();
    change("Endpoint URL", url);
    change("Model ID", "deck");
    save("Presentation AI");
    await fields.findByText("Company API key configured");
    expect(fields.queryByLabelText("New API key")).toBeNull();
    expect(putSettings).toHaveBeenNthCalledWith(1, expect.objectContaining(apiSettings),
      { version: 4, presentations: { url, model: "deck", apiKey: "test-only" } }, expect.any(AbortSignal));
    change("API key", "replace");
    change("New API key", "discard-me");
    fireEvent.click(fields.getByRole("button", { name: "Use analysis settings" }));
    expect(fields.queryByLabelText("New API key")).toBeNull();
    save("Presentation AI");
    await fields.findByText("Using analysis settings");
    expect(putSettings).toHaveBeenNthCalledWith(2, expect.objectContaining(apiSettings),
      { version: 5, presentations: { url: "", model: "", apiKeyMode: "inherit" } }, expect.any(AbortSignal));
  });

  it("requires an explicit destination when clearing a presentation URL and replacing its key", async () => {
    const defaultUrl = snapshot.analysis.url;
    const url = "https://api.openai.com/v1/chat/completions";
    const presentations = { ...emptyStage, defaultUrl, url: "https://decks.example.com/chat",
      inheritsAnalysis: false, apiKeyConfigured: true, hasApiKey: true };
    getSettings.mockResolvedValue({ ...snapshot, presentations });
    putSettings.mockResolvedValueOnce({ ...snapshot, version: 8, presentations: { ...presentations, url } });
    render(<ProcessingSettingsPage settings={settings} sttSettings={sttSettings} />);
    await screen.findByText("Presentation override");
    const fields = form("Presentation AI");
    const change = (label: string, value: string) => fireEvent.change(fields.getByLabelText(label), { target: { value } });
    change("Endpoint URL", "");
    expect(fields.getByPlaceholderText(defaultUrl)).toBeTruthy();
    change("API key", "replace");
    change("New API key", "test-only");
    expect(fields.getByRole("alert").textContent).toMatch(/Enter an endpoint URL/);
    expect((fields.getByRole("button", { name: "Save settings" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.submit(screen.getByRole("form", { name: "Presentation AI" }));
    expect(putSettings).not.toHaveBeenCalled();
    change("Endpoint URL", url);
    save("Presentation AI");
    await fields.findByText("Settings saved.");
    expect(putSettings).toHaveBeenCalledWith(expect.objectContaining(apiSettings),
      { version: 7, presentations: { url, apiKey: "test-only" } }, expect.any(AbortSignal));
  });

  it("allows a key-only change for the displayed inherited analysis endpoint", async () => {
    const presentations = { ...emptyStage, defaultUrl: snapshot.analysis.url, inheritsAnalysis: true };
    getSettings.mockResolvedValue({ ...snapshot, presentations });
    putSettings.mockResolvedValueOnce({ ...snapshot, version: 8, presentations: {
      ...presentations, url: snapshot.analysis.url, inheritsAnalysis: false, apiKeyConfigured: true, hasApiKey: true,
    } });
    render(<ProcessingSettingsPage settings={settings} sttSettings={sttSettings} />);
    await screen.findByText("Using analysis settings");
    const fields = form("Presentation AI");
    expect(fields.getByPlaceholderText(snapshot.analysis.url)).toBeTruthy();
    fireEvent.change(fields.getByLabelText("API key"), { target: { value: "replace" } });
    fireEvent.change(fields.getByLabelText("New API key"), { target: { value: "test-only" } });
    save("Presentation AI");
    await fields.findByText("Settings saved.");
    expect(putSettings).toHaveBeenCalledWith(expect.objectContaining(apiSettings),
      { version: 7, presentations: { apiKey: "test-only" } }, expect.any(AbortSignal));
  });

  it.each([
    { url: "", expectedKey: "" },
    { url: "https://decks.example.com/chat", expectedKey: "test-only" },
  ])("keeps a pending key only for an explicit URL ($url) when the analysis endpoint changes", async ({ url, expectedKey }) => {
    const presentations = { ...emptyStage, defaultUrl: snapshot.analysis.url, inheritsAnalysis: true };
    const newEndpoint = "https://new.example.com/chat";
    getSettings.mockResolvedValue({ ...snapshot, presentations });
    putSettings.mockResolvedValueOnce({ ...snapshot, version: 8,
      analysis: { ...emptyStage, url: newEndpoint }, presentations: { ...presentations, defaultUrl: newEndpoint } });
    render(<ProcessingSettingsPage settings={settings} sttSettings={sttSettings} />);
    await screen.findByText("Using analysis settings");
    const fields = form("Presentation AI");
    const change = (label: string, value: string) => fireEvent.change(fields.getByLabelText(label), { target: { value } });
    if (url) change("Endpoint URL", url);
    change("Model ID", "draft-model");
    change("API key", "replace");
    change("New API key", "test-only");
    const analysis = form("Satisfaction and call analysis");
    fireEvent.change(analysis.getByLabelText("Endpoint URL"), { target: { value: newEndpoint } });
    save("Satisfaction and call analysis");
    await analysis.findByText("Settings saved.");
    expect((fields.getByPlaceholderText(newEndpoint) as HTMLInputElement).value).toBe(url);
    expect((fields.getByLabelText("Model ID") as HTMLInputElement).value).toBe("draft-model");
    expect((fields.getByLabelText("New API key") as HTMLInputElement).value).toBe(expectedKey);
    expect((fields.getByRole("button", { name: "Save settings" }) as HTMLButtonElement).disabled).toBe(!expectedKey);
    expect(putSettings.mock.calls[0][1]).toEqual({ version: 7, analysis: { url: newEndpoint } });
  });

  it("edits only writable stages without STT or unrelated fields in the response", async () => {
    const session: AppSettings = { ...apiSettings, userId: 11, userRole: "User", permissions: {
      "processingSettings.qaEvaluation": "read", "processingSettings.analysis": "write",
    } };
    const limited = { companyId: 1, version: 7, qaEvaluation: emptyStage, analysis: emptyStage };
    getSettings.mockResolvedValue(limited);
    putSettings.mockResolvedValue({ ...limited, version: 8, analysis: { ...emptyStage, model: "custom-analysis" } });
    render(<ProcessingSettingsPage settings={session} sttSettings={sttSettings} />);
    await screen.findByRole("form", { name: "QA evaluation" });
    expect(screen.queryByLabelText("Transcription provider")).toBeNull();
    expect(screen.queryByRole("form", { name: "STT endpoint" })).toBeNull();
    expect(screen.getAllByRole("form")).toHaveLength(2);
    const qa = form("QA evaluation");
    expect((qa.getByLabelText("Model ID") as HTMLInputElement).disabled).toBe(true);
    expect(qa.queryByRole("button")).toBeNull();
    const analysis = form("Satisfaction and call analysis");
    fireEvent.change(analysis.getByLabelText("Model ID"), { target: { value: "custom-analysis" } });
    save("Satisfaction and call analysis");
    await analysis.findByText("Settings saved.");
    expect(putSettings.mock.calls[0][1]).toEqual({ version: 7, analysis: { model: "custom-analysis" } });
  });

  it("keeps both STT forms read only and ignores ungranted stages even in a full response", async () => {
    const session: AppSettings = { ...apiSettings, userId: 11, userRole: "User",
      permissions: { "processingSettings.stt": "read" } };
    render(<ProcessingSettingsPage settings={session} sttSettings={sttSettings} />);
    await screen.findByRole("form", { name: "STT endpoint" });
    expect((screen.getByLabelText("Transcription provider") as HTMLSelectElement).disabled).toBe(true);
    expect((form("STT endpoint").getByLabelText("Endpoint URL") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("form", { name: "Text redaction" })).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    fireEvent.submit(screen.getByRole("form", { name: "STT endpoint" }));
    expect(putSettings).not.toHaveBeenCalled();
    expect(sttSettings.save).not.toHaveBeenCalled();
  });

  it("shows the STT configuration alongside the processing stages", async () => {
    render(<ProcessingSettingsPage settings={settings} sttSettings={sttSettings} />);

    expect(await screen.findAllByRole("form")).toHaveLength(6);
    expect(form("STT endpoint").getByText("SatisfAI STT service")).toBeTruthy();
    expect(form("STT endpoint").getByPlaceholderText("https://stt.example.com/transcribe")).toBeTruthy();
    expect(form("QA evaluation").getByPlaceholderText("default-qa")).toBeTruthy();
    expect(form("Text redaction").queryByLabelText("Endpoint URL")).toBeNull();
    const stt = within(screen.getByRole("region", { name: "STT Settings" }));
    expect((stt.getByLabelText("Transcription provider") as HTMLSelectElement).value).toBe("custom");
    expect((stt.getByLabelText("Default transcription language") as HTMLSelectElement).value).toBe("hy");
  });

  it.each([
    ["STT endpoint", "stt", "transcribe", null],
    ["Speaker diarization", "diarization", "diarize-emotion", null],
    ["Text redaction", "redaction", "redact", "gliner"],
    ["Text redaction", "redaction", "batch", "external"],
  ] as const)("saves an HTTPS port and a write-only Basic login for %s (%s /%s)", async (title, stage, path, engine) => {
    const url = `https://speech.example.com:8443/${path}`;
    putSettings.mockResolvedValue({
      ...snapshot, version: 8,
      [stage]: { ...emptyStage, url, engine, authType: "basic", hasApiKey: true, apiKeyConfigured: true },
    });
    render(<ProcessingSettingsPage settings={settings} sttSettings={sttSettings} />);
    await screen.findByRole("form", { name: title });
    const fields = form(title);
    const change = (label: string, value: string) => fireEvent.change(fields.getByLabelText(label), { target: { value } });
    if (engine) change("Redaction engine", engine);
    change("Endpoint URL", `https://speech.example.com:9443/${path}`);
    expect((fields.getByLabelText("Port") as HTMLInputElement).value).toBe("9443");
    change("Port", "8443");
    expect((fields.getByLabelText("Endpoint URL") as HTMLInputElement).value).toBe(url);
    change("Authentication", "basic");
    expect((fields.getByLabelText("Password") as HTMLInputElement).type).toBe("password");
    change("Username", " speech ");
    change("Password", "  ");
    save(title);
    expect(putSettings).not.toHaveBeenCalled();
    change("Password", " test:password ");
    save(title);
    await fields.findByText("Company login configured");
    expect(putSettings).toHaveBeenCalledWith(expect.objectContaining(apiSettings), {
      version: 7,
      ...(stage === "stt" ? { sttProvider: "custom" } : {}),
      [stage]: { ...(engine ? { engine } : {}), url, apiKeyMode: "basic", username: "speech", password: " test:password " },
    }, expect.any(AbortSignal));
    expect(fields.queryByLabelText("Password")).toBeNull();
    change("Port", "");
    expect((fields.getByLabelText("Endpoint URL") as HTMLInputElement).value).toBe(`https://speech.example.com/${path}`);
    expect(fields.getByText(/Changing the URL or port/)).toBeTruthy();
    change("Authentication", "basic");
    expect((fields.getByLabelText("Username") as HTMLInputElement).value).toBe("");
    expect((fields.getByLabelText("Password") as HTMLInputElement).value).toBe("");
  });

  it("prevents sending speech logins to invalid destinations and clears discarded credentials", async () => {
    render(<ProcessingSettingsPage settings={settings} sttSettings={sttSettings} />);
    await screen.findByRole("form", { name: "STT endpoint" });
    const fields = form("STT endpoint");
    const change = (label: string, value: string) => fireEvent.change(fields.getByLabelText(label), { target: { value } });
    change("Authentication", "basic");
    change("Username", "user");
    change("Password", "test-secret");
    for (const url of ["http://speech.test/stt", "https://user:pass@speech.test/stt",
      "https://speech.test/stt?token=123", "https://speech.test:65536/stt", "https://speech.test:0/stt"]) {
      change("Endpoint URL", url);
      expect(fields.getByRole("alert")).toBeTruthy();
      save("STT endpoint");
    }
    expect(putSettings).not.toHaveBeenCalled();
    change("Endpoint URL", "https://speech.test/stt");
    change("Username", "bad:user");
    expect(fields.getByText(/username cannot contain a colon/)).toBeTruthy();
    change("Authentication", "none");
    change("Authentication", "basic");
    expect((fields.getByLabelText("Password") as HTMLInputElement).value).toBe("");
    expect(form("QA evaluation").queryByLabelText("Authentication")).toBeNull();
  });

  it("saves an isolated stage patch and preserves drafts in other stages", async () => {
    const next = {
      ...snapshot,
      version: 8,
      qaEvaluation: { ...snapshot.qaEvaluation, model: "qa-custom" },
    };
    putSettings.mockResolvedValue(next);

    render(<ProcessingSettingsPage settings={settings} sttSettings={sttSettings} />);
    await screen.findByRole("form", { name: "QA evaluation" });

    fireEvent.change(form("Speaker diarization").getByLabelText("Endpoint URL"), {
      target: { value: "https://diarization.example.com/speakers" },
    });
    fireEvent.change(form("QA evaluation").getByLabelText("Model ID"), { target: { value: "qa-custom" } });
    save("QA evaluation");

    await waitFor(() => expect(putSettings).toHaveBeenCalledWith(
      expect.objectContaining(apiSettings),
      { version: 7, qaEvaluation: { model: "qa-custom" } },
      expect.any(AbortSignal),
    ));
    expect(await screen.findByText("Settings saved.")).toBeTruthy();
    expect((form("Speaker diarization").getByLabelText("Endpoint URL") as HTMLInputElement).value)
      .toBe("https://diarization.example.com/speakers");
  });

  it("writes a new key with an endpoint change and clears the password field after saving", async () => {
    const replacementUrl = "https://new-models.example.com/v1/chat/completions";
    putSettings.mockResolvedValue({
      ...snapshot,
      version: 8,
      analysis: { ...snapshot.analysis, url: replacementUrl },
    });

    render(<ProcessingSettingsPage settings={settings} sttSettings={sttSettings} />);
    await screen.findByRole("form", { name: "Satisfaction and call analysis" });

    const analysis = form("Satisfaction and call analysis");
    expect(analysis.queryByLabelText("New API key")).toBeNull();
    fireEvent.change(analysis.getByLabelText("Endpoint URL"), { target: { value: replacementUrl } });
    expect(analysis.getByText(/Changing the endpoint clears the saved API key/)).toBeTruthy();
    fireEvent.change(analysis.getByLabelText("API key"), { target: { value: "replace" } });
    const key = analysis.getByLabelText("New API key") as HTMLInputElement;
    expect(key.type).toBe("password");
    expect(key.value).toBe("");
    fireEvent.change(key, { target: { value: "replacement-test-key" } });
    save("Satisfaction and call analysis");

    await waitFor(() => expect(putSettings).toHaveBeenCalledWith(
      expect.objectContaining(apiSettings),
      { version: 7, analysis: { url: replacementUrl, apiKey: "replacement-test-key" } },
      expect.any(AbortSignal),
    ));
    await waitFor(() => expect(analysis.queryByLabelText("New API key")).toBeNull());
  });

  it("allows external redaction to use no API key and locks Google STT endpoint overrides", async () => {
    getSettings.mockResolvedValue({ ...snapshot, sttProvider: "gcp" });
    const endpoint = "https://redaction.example.com/redact";
    putSettings.mockResolvedValue({
      ...snapshot,
      version: 8,
      sttProvider: "gcp",
      redaction: { ...snapshot.redaction, engine: "external", url: endpoint, apiKeyDisabled: true },
    });
    render(<ProcessingSettingsPage settings={settings} sttSettings={sttSettings} />);
    await screen.findByRole("form", { name: "STT endpoint" });
    expect(form("STT endpoint").queryByLabelText("Endpoint URL")).toBeNull();
    expect(form("STT endpoint").getByText("Google Cloud")).toBeTruthy();

    const redaction = form("Text redaction");
    fireEvent.change(redaction.getByLabelText("Redaction engine"), { target: { value: "external" } });
    expect((redaction.getByRole("button", { name: "Save settings" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(redaction.getByLabelText("Endpoint URL"), { target: { value: endpoint } });
    fireEvent.change(redaction.getByLabelText("Authentication"), { target: { value: "none" } });
    save("Text redaction");
    await waitFor(() => expect(putSettings).toHaveBeenCalledWith(
      expect.objectContaining(apiSettings),
      { version: 7, redaction: { engine: "external", url: endpoint, apiKeyMode: "none" } },
      expect.any(AbortSignal),
    ));
    expect(await redaction.findByText("No authentication", { selector: "small" })).toBeTruthy();
  });

  it("discloses inherited Hybrid processing and permits local-only redaction", async () => {
    const inherited: ProcessingStageSettings = {
      ...emptyStage, defaultEngine: "hybrid", defaultUrl: "https://pii.example.com:8083/redact",
      authType: "basic", hasApiKey: true,
    };
    getSettings.mockResolvedValue({ ...snapshot, redaction: inherited });
    putSettings.mockResolvedValueOnce({ ...snapshot, version: 8, redaction: { ...inherited, engine: "gliner" } });
    render(<ProcessingSettingsPage settings={settings} sttSettings={sttSettings} />);
    const fields = within(await screen.findByRole("form", { name: "Text redaction" }));
    const engine = fields.getByLabelText("Redaction engine") as HTMLSelectElement;
    expect(engine.selectedOptions[0].textContent).toMatch(/default.*Hybrid/);
    expect(fields.getByText(/paid OpenRouter/)).toBeTruthy();
    fireEvent.change(engine, { target: { value: "gliner" } });
    expect(fields.queryByText(/paid OpenRouter/)).toBeNull();
    save("Text redaction");
    await fields.findByText("Settings saved.");
    expect(putSettings.mock.calls[0][1]).toEqual({ version: 7, redaction: { engine: "gliner" } });
  });

  it("shows inherited GLiNER settings, supports disabling, and restores the deployment engine", async () => {
    const inherited: ProcessingStageSettings = {
      ...emptyStage, defaultEngine: "gliner", defaultUrl: "https://pii.example.com:8083/redact",
      authType: "basic", hasApiKey: true,
    };
    getSettings.mockResolvedValue({ ...snapshot, redaction: inherited });
    putSettings.mockResolvedValueOnce({ ...snapshot, version: 8, redaction: { ...inherited, engine: "none" } })
      .mockResolvedValueOnce({ ...snapshot, version: 9, redaction: inherited });

    render(<ProcessingSettingsPage settings={settings} sttSettings={sttSettings} />);
    const fields = within(await screen.findByRole("form", { name: "Text redaction" }));
    const engine = fields.getByLabelText("Redaction engine") as HTMLSelectElement;
    expect(engine.selectedOptions[0].textContent).toMatch(/deployment default.*GLiNER/);
    expect(fields.getByPlaceholderText(inherited.defaultUrl!)).toBeTruthy();
    expect((fields.getByLabelText("Port") as HTMLInputElement).value).toBe("8083");
    expect(fields.getByText(/\/redact.*0\.5.*Armenian.*person names.*0\.2/)).toBeTruthy();
    expect(fields.getByText("Deployment login in use")).toBeTruthy();
    expect(fields.queryByLabelText("Password")).toBeNull();
    fireEvent.change(engine, { target: { value: "none" } });
    expect(fields.queryByLabelText("Endpoint URL")).toBeNull();
    save("Text redaction");
    await fields.findByText("Settings saved.");
    expect(putSettings.mock.calls[0][1]).toEqual({ version: 7, redaction: { engine: "none" } });
    fireEvent.change(engine, { target: { value: "" } });
    save("Text redaction");
    await fields.findByText("Settings saved.");
    expect(putSettings.mock.calls[1][1]).toEqual({ version: 8, redaction: { engine: "" } });
    expect(fields.getByText("Deployment login in use")).toBeTruthy();
  });

  it("rejects insecure GLiNER URLs, clears unsaved logins, and keeps batch away from the GLiNER default", async () => {
    const defaultUrl = "https://pii.example.com:8083/redact";
    getSettings.mockResolvedValue({ ...snapshot, redaction: {
      ...emptyStage, engine: "builtin", defaultEngine: "gliner", defaultUrl,
    } });
    render(<ProcessingSettingsPage settings={settings} sttSettings={sttSettings} />);
    const fields = within(await screen.findByRole("form", { name: "Text redaction" }));
    const change = (label: string, value: string) => fireEvent.change(fields.getByLabelText(label), { target: { value } });
    expect((fields.getByLabelText("Redaction engine") as HTMLSelectElement).value).toBe("none");
    change("Redaction engine", "gliner");
    change("Endpoint URL", "http://pii.example.com/redact");
    expect(fields.getByRole("alert").textContent).toMatch(/HTTPS/);
    save("Text redaction");
    change("Endpoint URL", "");
    change("Authentication", "basic");
    change("Username", "test");
    change("Password", "test-secret");
    change("Redaction engine", "external");
    expect(fields.queryByLabelText("Password")).toBeNull();
    expect(fields.getByRole("alert").textContent).toMatch(/separate URL/);
    save("Text redaction");
    change("Endpoint URL", defaultUrl);
    save("Text redaction");
    expect(putSettings).not.toHaveBeenCalled();
    change("Endpoint URL", "https://batch.example.com/mask");
    expect(fields.queryByRole("alert")).toBeNull();
    change("Authentication", "basic");
    expect((fields.getByLabelText("Password") as HTMLInputElement).value).toBe("");
  });

  it("blocks saving after a conflict and reloads a newer version", async () => {
    getSettings.mockResolvedValueOnce(snapshot).mockResolvedValueOnce({ ...snapshot, version: 8 });
    putSettings.mockRejectedValueOnce(Object.assign(new Error("Conflict"), { status: 409 }));
    putSettings.mockResolvedValueOnce({ ...snapshot, version: 9 });

    render(<ProcessingSettingsPage settings={settings} sttSettings={sttSettings} />);
    await screen.findByRole("form", { name: "STT endpoint" });
    const endpoint = "https://custom-stt.example.com/transcribe";
    fireEvent.change(form("STT endpoint").getByLabelText("Endpoint URL"), { target: { value: endpoint } });
    save("STT endpoint");
    const reload = await screen.findByRole("button", { name: "Reload settings" });
    expect((form("STT endpoint").getByRole("button", { name: "Save settings" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(reload);
    await screen.findByRole("form", { name: "STT endpoint" });
    expect((form("STT endpoint").getByLabelText("Endpoint URL") as HTMLInputElement).value).toBe("");
    fireEvent.change(form("STT endpoint").getByLabelText("Endpoint URL"), { target: { value: endpoint } });
    save("STT endpoint");
    await waitFor(() => expect(putSettings).toHaveBeenLastCalledWith(
      expect.objectContaining(apiSettings),
      { version: 8, sttProvider: "custom", stt: { url: endpoint } },
      expect.any(AbortSignal),
    ));
  });

  it("clears the STT draft when a save detects a different active provider", async () => {
    putSettings.mockResolvedValue({
      ...snapshot,
      version: 8,
      sttProvider: "openai",
      stt: { ...emptyStage, url: "https://openai.example.com/v1/audio/transcriptions" },
    });
    render(<ProcessingSettingsPage settings={settings} sttSettings={sttSettings} />);
    await screen.findByRole("form", { name: "STT endpoint" });

    const stt = form("STT endpoint");
    fireEvent.change(stt.getByLabelText("Endpoint URL"), { target: { value: "https://unsaved-stt.example.com/transcribe" } });
    fireEvent.change(stt.getByLabelText("Authentication"), { target: { value: "replace" } });
    fireEvent.change(stt.getByLabelText("New API key"), { target: { value: "unused-test-key" } });
    fireEvent.change(form("QA evaluation").getByLabelText("Model ID"), { target: { value: "qa-custom" } });
    save("QA evaluation");

    expect(await stt.findByText("OpenAI")).toBeTruthy();
    expect(stt.queryByLabelText("New API key")).toBeNull();
    expect((stt.getByLabelText("Endpoint URL") as HTMLInputElement).value)
      .toBe("https://openai.example.com/v1/audio/transcriptions");
  });

  it("blocks Settings outside Company 1 even if previous grants are present", async () => {
    render(<ProcessingSettingsPage settings={{ ...settings, companyId: "84" }} sttSettings={sttSettings} />);
    expect(screen.queryByRole("form")).toBeNull();
    expect(getSettings).not.toHaveBeenCalled();
  });

  it("ignores a settings response from a previous session", async () => {
    let resolvePrevious: (value: CompanyProcessingSettings) => void = () => {};
    getSettings.mockImplementationOnce(() => new Promise((resolve) => {
      resolvePrevious = resolve;
    }));
    getSettings.mockResolvedValueOnce({ ...snapshot, sttProvider: "gcp" });

    const { rerender } = render(<ProcessingSettingsPage settings={settings} sttSettings={sttSettings} />);
    rerender(<ProcessingSettingsPage settings={{ ...settings, accessToken: "next-session" }} sttSettings={sttSettings} />);
    await screen.findByRole("form", { name: "STT endpoint" });

    await act(async () => resolvePrevious(snapshot));
    expect(form("STT endpoint").getByText("Google Cloud")).toBeTruthy();
    expect(form("STT endpoint").queryByText("SatisfAI STT service")).toBeNull();
  });
});


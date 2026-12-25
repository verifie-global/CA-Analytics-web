import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchCallDetail, fetchCalls, uploadCall } from "./api";
import type { AppSettings, CallFilters } from "./types";

const settings: AppSettings = {
  baseUrl: "https://api.example.test/",
  companyId: "123",
  apiToken: "",
  accessToken: "jwt-token",
};

const filters: CallFilters = {
  page: 1,
  pageSize: 25,
  search: "",
  conversationId: "",
  createdFromUtc: "",
  createdToUtc: "",
  status: "",
  sentiment: "",
  minQaScore: "",
  maxQaScore: "",
  agentName: "",
  agentNames: [],
  agentExternalId: "",
  agentExternalIds: [],
  agentPhone: "",
  agentPhones: [],
  customerName: "",
  customerNames: [],
  customerExternalId: "",
  customerExternalIds: [],
  customerPhone: "",
  customerPhones: [],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("voice turns in call details", () => {
  const load = (fields: Record<string, unknown>) => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ conversationId: "voice-1", ...fields })));
    return fetchCallDetail(settings, "voice-1");
  };

  it("keeps originals and roles for concurrent speakers", async () => {
    const time = { startMs: 0, endMs: 24000 };
    const detail = await load({
      source: "audio", transcript: "Ani. Aram.", redactedTranscript: "[NAME]. [NAME].",
      diarization: [
        { ...time, speaker: "S0", text: "Ani." },
        { ...time, speaker: "S1", text: "Aram." },
      ],
      analysis: { rawTranscript: "[NAME]. [NAME].", pseudoDiarization: [
        { ...time, speaker: "AGENT", text: "[NAME]." },
        { ...time, speaker: "CUSTOMER", text: "[NAME]." },
      ] },
    });
    expect(detail.segments).toMatchObject([
      { ...time, role: "AGENT", text: "Ani." },
      { ...time, role: "CUSTOMER", text: "Aram." },
    ]);
    expect(detail.transcript).toBe("Ani. Aram.");
    expect(detail.redactedTranscript).toBe("[NAME]. [NAME].");
  });

  it("does not use masked analysis or summary for missing originals", async () => {
    const detail = await load({ redactedTranscript: "[NAME]", analysis: {
      rawTranscript: "[NAME]", summary: "Summary", pseudoDiarization: [{ text: "[NAME]" }],
    } });
    expect(detail.transcript).toBe("");
    expect(detail.segments).toEqual([]);
  });

  it("removes only standalone repeated E artifacts while retaining role labels and playback positions", async () => {
    const transcript = "Hello. Yes. Սա ճիշտ է։ Order #42.";
    const pseudoDiarization = [
      { speaker: "AGENT", text: "Hello.", startMs: 150, endMs: 800 },
      { speaker: "CUSTOMER", text: "Eee", startMs: 900, endMs: 1100 },
      { speaker: "AGENT", text: "eeeeee", startMs: 1100, endMs: 1600 },
      { speaker: "CUSTOMER", text: " Eee… ", startMs: 1700, endMs: 1850 },
      { speaker: "CUSTOMER", text: "Eee, yes", startMs: 2000, endMs: 2700 },
      { speaker: "AGENT", text: "է", startMs: 2800, endMs: 3000 },
      { speaker: "CUSTOMER", text: "ee", startMs: 3100, endMs: 3200 },
      { speaker: "AGENT", text: "Order #42.", startMs: 3500, endMs: 4100 },
    ];
    const detail = await load({
      source: "audio", transcript, analysis: { pseudoDiarization },
      diarization: [{ speaker: "Speaker 1", text: "Raw fallback" }],
    });

    expect(detail.transcript).toBe(transcript);
    expect(detail.segments).toMatchObject([
      { role: "AGENT", text: "Hello.", startMs: 150, endMs: 800 },
      { role: "CUSTOMER", text: "Eee, yes", startMs: 2000, endMs: 2700 },
      { role: "AGENT", text: "է", startMs: 2800, endMs: 3000 },
      { role: "CUSTOMER", text: "ee", startMs: 3100, endMs: 3200 },
      { role: "AGENT", text: "Order #42.", startMs: 3500, endMs: 4100 },
    ]);
    expect(detail.analysis?.pseudoDiarization).toEqual(pseudoDiarization);
  });

  it("applies the same rule to fallback diarization and ignores repeated E inside a word", async () => {
    const detail = await load({
      modality: "voice",
      transcript: "I agreeee.",
      diarization: [
        { speakerLabel: "CUSTOMER", transcript: "eEeE", start: 0, end: 0.5 },
        { speakerLabel: "AGENT", transcript: "I agreeee.", start: 1.25, end: 2 },
      ],
    });
    expect(detail.segments).toMatchObject([
      { role: "AGENT", text: "I agreeee.", startMs: 1250, endMs: 2000 },
    ]);
  });

  it.each([
    { modality: "text", transcript: "Hello." },
    { source: "transcript", transcript: "Hello." },
    { source: "audio" },
    { modality: "voice", transcript: "Hello. Eee, yes." },
  ])("keeps standalone Eee without contrary audio transcript evidence for %o", async (fields) => {
    const detail = await load({
      ...fields,
      analysis: { pseudoDiarization: [{ speaker: "CUSTOMER", text: "Eee" }] },
    });
    expect(detail.segments).toMatchObject([{ role: "CUSTOMER", text: "Eee" }]);
  });
});

describe("call display metadata", () => {
  it("normalizes conversation and original audio names in call-list results", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            items: [
              {
                conversationId: "call-123",
                conversationName: "Customer renewal call",
                originalAudioFileName: "renewal.wav",
                status: "Completed",
                modality: "text",
                textConnectorAccountId: "connector-1",
                sourceProvider: "chat2desk",
                sourceChannel: "Telegram",
                externalSourceConversationId: "external-99",
                textLastMessageAt: "2026-09-01T10:00:00Z",
              },
            ],
            page: 1,
            pageSize: 25,
            total: 1,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const result = await fetchCalls(settings, filters);

    expect(result.items[0]).toMatchObject({
      conversationId: "call-123",
      conversationName: "Customer renewal call",
      originalAudioFileName: "renewal.wav",
      modality: "text",
      textConnectorAccountId: "connector-1",
      sourceProvider: "chat2desk",
      sourceChannel: "Telegram",
      externalSourceConversationId: "external-99",
    });
  });

  it("normalizes detail metadata while requesting the detail by conversation ID", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          conversationId: "call-456",
          conversationName: "Billing follow-up",
          originalAudioFileName: "billing-follow-up.mp3",
          status: "Completed",
          modality: "text",
          textFinalizedAt: "2026-09-01T10:05:00Z",
          textFinalizationReason: "manual",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const detail = await fetchCallDetail(settings, "call-456");

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example.test/api/companies/123/calls/call-456",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer jwt-token",
        }),
      }),
    );
    expect(detail).toMatchObject({
      conversationId: "call-456",
      conversationName: "Billing follow-up",
      originalAudioFileName: "billing-follow-up.mp3",
      modality: "text",
      textFinalizedAt: "2026-09-01T10:05:00Z",
      textFinalizationReason: "manual",
    });
  });

  it("returns upload display metadata while keeping the route keyed by conversation ID", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          conversationId: "call-42",
          conversationName: "call-42",
          originalAudioFileName: "customer-recording.mp3",
        }),
        { status: 202, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await uploadCall(settings, {
      conversationId: "call-42",
      url: "",
      file: new File(["audio"], "customer-recording.mp3", {
        type: "audio/mpeg",
      }),
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example.test/api/companies/123/calls/call-42",
      expect.objectContaining({ method: "POST" }),
    );
    const [, request] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(request.headers).toEqual({ Authorization: "Bearer jwt-token" });
    expect((request.body as FormData).get("audio")).toBeInstanceOf(File);
    expect((request.body as FormData).has("url")).toBe(false);
    expect((request.body as FormData).has("transcript")).toBe(false);
    expect(result).toMatchObject({
      conversationId: "call-42",
      conversationName: "call-42",
      originalAudioFileName: "customer-recording.mp3",
      status: "Queued",
      source: "audio",
    });
  });
});

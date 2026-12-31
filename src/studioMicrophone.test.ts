import { afterEach, describe, expect, it, vi } from "vitest";
import { captureSpeech, LiveVad, openVoiceMic, QuietInput, Utterance } from "./studioMicrophone";
const block = (x: number) => new Float32Array(320).fill(x);

afterEach(() => vi.unstubAllGlobals());
describe("microphone frames", () => {
  it("filters clicks and silence before any upload", () => {
    const u = new Utterance();
    for (let n = 0; n < 499; n++) u.push(block(n % 35 ? .0005 : .15));
    expect(u.push(block(0))).toBe("quiet");
    expect(() => u.wav()).toThrow(QuietInput);
  });

  it("allows slow speech, then emits bounded mono PCM16 WAV", async () => {
    const u = new Utterance();
    for (let i = 0; i < 10; i++) u.push(block(.03));
    for (let i = 0; i < 70; i++) expect(u.push(block(0))).toBe("speech");
    for (let i = 0; i < 5; i++) u.push(block(.04));
    for (let i = 0; i < 79; i++) expect(u.push(block(0))).toBe("speech");
    expect(u.push(block(0))).toBe("done");
    const blob = u.wav();
    expect(blob.type).toBe("audio/wav");
    const view = new DataView(await blob.arrayBuffer());
    expect(view.getInt32(4, true)).toBe(blob.size - 8);
    expect(view.getInt16(22, true)).toBe(1);
    expect(view.getInt32(24, true)).toBe(16000);
    expect(view.getInt16(34, true)).toBe(16);
    expect(view.getInt32(40, true)).toBe(blob.size - 44);
    expect(view.getInt16(44, true)).toBe(Math.round(.03 * 32767));
    expect(blob.size).toBe(44 + 101 * 320 * 2);
  });

  it("stops a continuous signal at thirty seconds", () => {
    const u = new Utterance();
    const frame = block(.1);
    for (let i = 0; i < 1499; i++) u.push(frame);
    expect(u.push(frame)).toBe("done");
    expect(u.wav().size).toBe(960044);
  });

  it("closes the audio context and a late permission grant after cancellation", async () => {
    const close = vi.fn().mockResolvedValue(undefined);
    const stop = vi.fn();
    let grant!: (stream: unknown) => void;
    const getUserMedia = vi.fn(() => new Promise(r => { grant = r; }));
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    vi.stubGlobal("AudioContext", class {
      sampleRate = 16000;
      resume = vi.fn().mockResolvedValue(undefined);
      audioWorklet = { addModule: vi.fn().mockResolvedValue(undefined) };
      close = close;
    });
    const ctrl = new AbortController();
    const capture = captureSpeech(ctrl.signal, vi.fn());
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledOnce());
    ctrl.abort();
    await expect(capture).rejects.toMatchObject({name: "AbortError"});
    grant({getTracks: () => [{stop}]});
    await vi.waitFor(() => expect(stop).toHaveBeenCalledOnce());
    expect(close).toHaveBeenCalledOnce();
  });
});

// Synthetic frame values only. No browser microphone, speakers or network.
const activity = (amplitude = .06, width = 16) =>
  Float32Array.from(block(0), (_, i) => i % (2 * width) < width ? amplitude : -amplitude);

describe("streaming input", () => {
  it("rejects short clicks, DC offsets and high-frequency noise even during prolonged playback", () => {
    const vad = new LiveVad();
    const click = block(0);
    click[57] = 1;
    const noise = [click, block(.08), activity(.08, 1), activity(.009), activity(.08), activity(.08)];
    for (let i = 0; i < 800; i++) expect(vad.push(noise[i % noise.length], true)).toEqual({event: "quiet"});
    for (let i = 0; i < 499; i++) expect(vad.push(block(0), false).event).toBe("quiet");
    expect(vad.push(block(0), false)).toEqual({event: "timeout"});
  });

  it("accepts sustained speech at 120 ms during playback and emits exact pre-roll and PCM16 LE", () => {
    const vad = new LiveVad();
    const voice = activity(.5);
    for (let i = 0; i < 23; i++) expect(vad.push(block(0), true).pcm).toBeUndefined();
    for (let i = 0; i < 5; i++) expect(vad.push(voice, true).event).toBe("quiet");
    const start = vad.push(voice, true);
    expect(start.event).toBe("start");
    expect(start.pcm?.length).toBe(15 * 640);
    const bytes = new DataView(start.pcm!.buffer);
    expect(bytes.getInt16(9 * 640 - 2, true)).toBe(0);
    expect(bytes.getInt16(9 * 640, true)).toBe(16384);
    expect(bytes.getInt16(9 * 640 + 32, true)).toBe(-16384);
    expect(vad.push(voice, false)).toEqual({event: "speech"});
    expect(vad.push(voice, false)).toEqual({event: "speech"});
    expect(vad.push(voice, false).pcm?.length).toBe(3 * 640);
  });

  it("starts at 80 ms when idle, ends at 480 ms after a regular turn and flushes the last frame", () => {
    const vad = new LiveVad();
    let size = 0;
    for (let i = 0; i < 49; i++) {
      const {event, pcm, trailingMs} = vad.push(i < 25 ? activity() : block(0), false);
      expect(trailingMs).toBe(i === 48 ? 480 : undefined);
      size += pcm?.length ?? 0;
      expect(event).toBe(i < 3 ? "quiet" : i === 3 ? "start" : i < 48 ? "speech" : "end");
    }
    expect(size).toBe(49 * 640);
  });

  it("finishes fluent speech at 340 ms when a recent hypothesis has stayed stable for 200 ms", () => {
    const vad = new LiveVad();
    for (let i = 0; i < 50; i++) vad.push(activity(), false);
    for (let i = 0; i < 7; i++) vad.push(block(0), false);
    vad.partial("Բարև ձեզ");
    for (let i = 0; i < 9; i++) {
      vad.partial(" Բարև ձեզ ");
      expect(vad.push(block(0), false).event).toBe("speech");
    }
    expect(vad.push(block(0), false)).toMatchObject({event: "end", trailingMs: 340});
  });

  it.each(["Where is the entrance?", "Я вас слышу!", "Խնդրում եմ փոխանցել զանգը։"])(
    "finishes after 260 ms for a confirmed complete partial without losing any PCM: %s", text => {
      const vad = new LiveVad();
      let size = 0;
      const push = (frame: Float32Array) => {
        const result = vad.push(frame, false);
        size += result.pcm?.byteLength ?? 0;
        return result;
      };
      for (let i = 0; i < 60; i++) push(activity());
      vad.partial(text);
      for (let i = 0; i < 12; i++) {
        if (i === 5) vad.partial("  " + text + "  ");
        expect(push(block(0)).event).toBe("speech");
      }
      expect(push(block(0))).toMatchObject({event: "end", trailingMs: 260});
      expect(size).toBe(73 * 640);
    });

  it.each(["I would like um.", "Я хотел бы эээ.", "Ինձ պետք է ըըը։", "Մի հարց ունեմ և։",
    "Can I ask...", "Սա ճիշտ է՞", "Thank you!", "I am still speaking"])(
    "preserves the existing pause budget on repetitions of %s", text => {
      const vad = new LiveVad();
      for (let i = 0; i < 65; i++) vad.push(activity(), false);
      vad.partial(text);
      // An ellipsis already requires the normal 480 ms pause.
      const frames = text.endsWith("...") ? 24 : 17;
      for (let i = 0; i < frames - 1; i++) {
        if (i === 7) vad.partial(text);
        expect(vad.push(block(0), false).event).toBe("speech");
      }
      expect(vad.push(block(0), false)).toMatchObject({event: "end", trailingMs: frames * 20});
    });

  it.each(["single", "burst", "before silence", "stale repeat", "revision", "shorter turn", "playback"])(
    "requires two fresh, spaced confirmations and sustained speech (%s)", reason => {
      const vad = new LiveVad();
      const text = "I can hear you.";
      for (let i = 0; i < (reason === "shorter turn" ? 59 : 65); i++) {
        vad.push(activity(), false);
        if ((reason === "stale repeat" && i === 40) || (reason === "before silence" && i === 59))
          vad.partial(text);
      }
      vad.partial(text);
      for (let i = 0; i < 16; i++) {
        if (i === 4 && reason === "burst") vad.partial(text);
        if (i === 6 && !["single", "burst", "before silence"].includes(reason))
          vad.partial(reason === "revision" ? "I cannot hear you." : text);
        expect(vad.push(block(0), reason === "playback").event).toBe("speech");
      }
      expect(vad.push(block(0), false)).toMatchObject({event: "end", trailingMs: 340});
    });

  it("keeps the slow-speaker budget if real speech resumes at the 260 ms boundary", () => {
    const vad = new LiveVad();
    for (let i = 0; i < 70; i++) vad.push(activity(), false);
    vad.partial("I need help.");
    for (let i = 0; i < 12; i++) {
      if (i === 6) vad.partial("I need help.");
      expect(vad.push(block(0), false).event).toBe("speech");
    }
    for (let i = 0; i < 25; i++) expect(vad.push(activity(), false).event).toBe("speech");
    vad.partial("I need help with my order.");
    for (let i = 0; i < 39; i++) {
      if (i === 6) vad.partial("I need help with my order.");
      expect(vad.push(block(0), false).event).toBe("speech");
    }
    expect(vad.push(block(0), false)).toMatchObject({event: "end", trailingMs: 800});
  });

  it("holds a confirmed sentence while the recording contains a continuation", () => {
    const vad = new LiveVad();
    for (let i = 0; i < 70; i++) vad.push(activity(), false, true);
    vad.partial("I have a question.");
    for (let i = 0; i < 36; i++) {
      if (i === 6) vad.partial("I have a question.");
      expect(vad.push(block(0), false, true).event).toBe("speech");
    }
    for (let i = 0; i < 15; i++) expect(vad.push(activity(), false, true).event).toBe("speech");
    for (let i = 0; i < 33; i++) expect(vad.push(block(0), false).event).toBe("speech");
    expect(vad.push(block(0), false)).toMatchObject({event: "end", trailingMs: 680});
  });

  it.each(["missing", "blank", "stale", "open clause", "revised", "internal pause", "short"])(
    "preserves the original pause budget for %s speech or partials", reason => {
      const vad = new LiveVad();
      const voice = activity(), silence = block(0);
      for (let i = 0; i < (reason === "short" ? 15 : 60); i++) {
        if (reason === "internal pause" && i === 25) for (let j = 0; j < 6; j++) vad.push(silence, false);
        vad.push(voice, false);
        if (reason === "stale" && i === 14) vad.partial("Hello");
      }
      if (reason !== "missing" && reason !== "stale") vad.partial("Hello");
      if (reason === "blank") vad.partial("  ");
      if (reason === "open clause") vad.partial("Hello,");
      const pause = reason === "short" ? 34 : 24;
      for (let i = 0; i < pause - 1; i++) {
        if (reason === "revised" && i === 15) vad.partial("Hello there");
        expect(vad.push(silence, false).event).toBe("speech");
      }
      expect(vad.push(silence, false)).toMatchObject({event: "end", trailingMs: pause * 20});
    });

  it("keeps listening when speech resumes on the accelerated end frame", () => {
    const vad = new LiveVad();
    for (let i = 0; i < 50; i++) vad.push(activity(), false);
    vad.partial("Hello");
    for (let i = 0; i < 16; i++) vad.push(block(0), false);
    for (let i = 0; i < 12; i++) expect(vad.push(activity(), false).event).toBe("speech");
    vad.partial("Hello again");
    for (let i = 0; i < 39; i++) expect(vad.push(block(0), false).event).toBe("speech");
    expect(vad.push(block(0), false)).toMatchObject({event: "end", trailingMs: 800});
  });

  it("adapts the end point when a slow speaker resumes on the last frame", () => {
    const vad = new LiveVad();
    for (let i = 0; i < 15; i++) vad.push(activity(), false);
    for (let i = 0; i < 33; i++) expect(vad.push(block(0), false).event).toBe("speech");
    for (let i = 0; i < 10; i++) expect(vad.push(activity(), false).event).toBe("speech");
    for (let i = 0; i < 48; i++) expect(vad.push(block(0), false).event).toBe("speech");
    expect(vad.push(block(0), false)).toMatchObject({event: "end", trailingMs: 980});
  });

  it.each(["Thank you.", "Спасибо!", "Շնորհակալ եմ։", "Can you hear me?"])(
    "returns to 480 ms after one hesitation and a long fluent continuation ending in %s", text => {
      const vad = new LiveVad();
      for (let i = 0; i < 30; i++) vad.push(activity(), false);
      for (let i = 0; i < 16; i++) vad.push(block(0), false);
      for (let i = 0; i < 60; i++) vad.push(activity(), false);
      vad.partial(text);
      for (let i = 0; i < 23; i++) expect(vad.push(block(0), false).event).toBe("speech");
      expect(vad.push(block(0), false)).toMatchObject({event: "end", trailingMs: 480});
    });

  it.each(["short continuation", "stale repeat", "unfinished", "ellipsis", "no text", "slow", "recent pause"])(
    "retains the live slow speaker budget for %s after a hesitation", reason => {
      const vad = new LiveVad();
      for (let i = 0; i < 30; i++) vad.push(activity(), false);
      if (reason === "stale repeat") vad.partial("All done.");
      for (let i = 0; i < 16; i++) vad.push(block(0), false);
      for (let i = 0; i < (reason === "short continuation" ? 59 : 80); i++) {
        if (reason === "slow" && i === 10) for (let n = 0; n < 16; n++) vad.push(block(0), false);
        if (reason === "recent pause" && i === 60) for (let n = 0; n < 6; n++) vad.push(block(0), false);
        vad.push(activity(), false);
      }
      if (reason !== "no text")
        vad.partial(reason === "unfinished" ? "And then" : reason === "ellipsis" ? "Wait..." : "All done.");
      for (let i = 0; i < 39; i++) expect(vad.push(block(0), false).event).toBe("speech");
      expect(vad.push(block(0), false)).toMatchObject({event: "end", trailingMs: 800});
    });

  it("waits 300 ms after a late revision before relaxing the live pause", () => {
    const vad = new LiveVad();
    for (let i = 0; i < 25; i++) vad.push(activity(), false);
    for (let i = 0; i < 16; i++) vad.push(block(0), false);
    for (let i = 0; i < 60; i++) vad.push(activity(), false);
    vad.partial("Thank you.");
    for (let i = 0; i < 26; i++) {
      if (i === 12) vad.partial("Thank you very much.");
      expect(vad.push(block(0), false).event).toBe("speech");
    }
    expect(vad.push(block(0), false)).toMatchObject({event: "end", trailingMs: 540});
  });

  it.each([[10, 680], [30, 480], [60, 340]])(
    "keeps a known recording gap and applies normal detection to the last %i voiced frames", (frames, ms) => {
      const vad = new LiveVad();
      let bytes = 0;
      const push = (frame: Float32Array, more: boolean) => {
        const result = vad.push(frame, false, more);
        bytes += result.pcm?.length ?? 0;
        return result;
      };
      for (let i = 0; i < 30; i++) push(activity(), true);
      for (let i = 0; i < 40; i++) expect(push(block(0), true).event).toBe("speech");
      for (let i = 0; i < frames; i++) push(activity(), i < frames - 1);
      vad.partial("Another sentence.");
      for (let i = 1; i < ms / 20; i++) expect(push(block(0), false).event).toBe("speech");
      expect(push(block(0), false)).toMatchObject({event: "end", trailingMs: ms});
      expect(bytes).toBe((70 + frames + ms / 20) * 640);
    });

  it("caps continuous speech, including pre-roll, at exactly 30 s", () => {
    const vad = new LiveVad();
    const voice = activity();
    let size = 0;
    for (let i = 0; i < 1500; i++) {
      const {event, pcm, trailingMs} = vad.push(i < 6 ? block(0) : voice, false);
      if (i === 1499) expect(trailingMs).toBe(0);
      size += pcm?.length ?? 0;
      expect(event === "end").toBe(i === 1499);
    }
    expect(size).toBe(960000);
  });
});

describe("short phone pauses", () => {
  const voice = activity(), silence = block(0);
  function expectPause(vad: LiveVad, frames: number, alreadyQuiet = 0) {
    for (let i = alreadyQuiet + 1; i < frames; i++) expect(vad.push(silence, false).event).toBe("speech");
    expect(vad.push(silence, false)).toMatchObject({event: "end", trailingMs: frames * 20});
  }

  it.each([
    ["Where can I park?", 200], ["Ե՞րբ եք բացվում։", 200], ["Где находится магазин", 200],
    ["Thank you.", 280], ["Կրկնեք խնդրում եմ։", 280], ["Как получить 5 билетов?", 280],
    ["Can I book two rooms?", 280], ["...", 360], ["I need", 500], ["Ի՞նչ է", 500],
    ["Я хотел бы", 500], ["My number is five", 700], ["Քսանհինգ", 700], ["С пятницы до", 700],
    ["The address is 148", 700], ["Three items,", 700],
    ["Could you tell me?", 500], ["Կարո՞ղ եք ասել", 500], ["Есть ли у вас", 500],
    ["My street number is twenty-three", 700], ["Twenty-three rooms?", 280], ["Երկու եվ", 700],
  ] as const)("uses the draft adaptive setting for %s (%i ms)", (text, ms) => {
    const vad = new LiveVad(true, "adaptive");
    for (let i = 0; i < 50; i++) vad.push(voice, false);
    vad.partial(text, 1000);
    expectPause(vad, ms / 20);
  });

  it("honors fixed pauses even on a covered question or unfinished number", () => {
    for (const text of ["Where can I park?", "My number is five"]) {
      const vad = new LiveVad(true, "standard");
      for (let i = 0; i < 50; i++) vad.push(voice, false);
      vad.partial(text, 1000);
      expectPause(vad, 30);
    }
  });

  it.each([
    ["missing", 0, 360], ["invalid", 1020, 600], ["lagging", 960, 280],
    ["short", 140, 600], ["playback", 1000, 600],
  ] as const)("protects %s audio in adaptive phone tests", (scenario, end, ms) => {
    const vad = new LiveVad(true, "adaptive");
    for (let i = 0; i < (scenario === "short" ? 7 : 50); i++) vad.push(voice, scenario === "playback");
    if (end) vad.partial("Where can I park?", end);
    expectPause(vad, ms / 20);
  });

  it("delays an adaptive cutoff after a revision and cancels it on a resumed word", () => {
    const vad = new LiveVad(true, "adaptive");
    for (let i = 0; i < 50; i++) vad.push(voice, false);
    vad.partial("When do you open?", 1000);
    for (let i = 0; i < 8; i++) vad.push(silence, false);
    vad.partial("When do you close?", 1160);
    for (let i = 0; i < 4; i++) expect(vad.push(silence, false).event).toBe("speech");
    for (let i = 0; i < 4; i++) expect(vad.push(voice, false).event).toBe("speech");
    expectPause(vad, 25);
  });

  it("keeps a recorded test open when another sentence follows", () => {
    const vad = new LiveVad(true, "adaptive");
    for (let i = 0; i < 50; i++) vad.push(voice, false);
    vad.partial("When do you open?", 1000);
    for (let i = 0; i < 38; i++) expect(vad.push(silence, false, true).event).toBe("speech");
    for (let i = 0; i < 35; i++) expect(vad.push(voice, false).event).toBe("speech");
    vad.partial("And when do you close?", 2460);
    expectPause(vad, 10);
  });

  it.each([
    {frames: 49, lag: 320, arrival: -3, text: "Ноутбук сильно нагревается"},
    {frames: 68, lag: 160, arrival: 4, text: "Նոթբուքս շատ է տաքանում։"},
    {frames: 141, lag: 320, arrival: 8, text: "Նոթբուքս օգտագործելիս էկրանը երբեմն թարթում է"},
    {frames: 156, lag: 240, arrival: 10, text: "У меня ноутбук, при открытии браузера экран мигает."},
  ])("requests a final at 280 ms for a single recent predicate ($text, lag=$lag)", ({frames, lag, arrival, text}) => {
    const vad = new LiveVad(true);
    let bytes = 0;
    for (let i = 0; i < frames + 14; i++) {
      if (i === frames + arrival) vad.partial(text, frames * 20 - lag);
      const result = vad.push(i < frames ? voice : silence, false);
      bytes += result.pcm?.byteLength ?? 0;
      if (i < frames + 13) expect(result.event).not.toBe("end");
      else expect(result).toMatchObject({ event: "end", trailingMs: 280 });
    }
    expect(bytes).toBe((frames + 14) * 640);
    expect(vad.segmentMs).toBe(frames * 20);
  });

  it.each([
    {end: 1400, pause: 11}, // confirms the entire signal
    {end: 1240, pause: 13}, // 160 ms pending
    {end: 1080, pause: 13}, // 320 ms pending
  ])("requires growing text and advancing audio for the fastest phone cut ($end)", ({end, pause}) => {
    const vad = new LiveVad(true);
    for (let i = 0; i < 70; i++) {
      if (i === 53) vad.partial("Прошу уточнить", 900);
      vad.push(voice, false);
    }
    for (let i = 0; i < 3; i++) vad.push(silence, false);
    vad.partial("Прошу уточнить адрес.", end);
    expectPause(vad, pause, 3);
  });

  it.each([
    ["Ноутбук очень", "Ноутбук очень сильно."],
    ["Նոթբուքս շատ", "Նոթբուքս շատ է։"],
    ["Իմ հեռախոսը", "Իմ հեռախոսը չի։"],
    ["У меня", "У меня не."],
  ])("does not rely on punctuation after an unfinished phrase (%s)", (prefix, text) => {
    const vad = new LiveVad(true);
    for (let i = 0; i < 70; i++) {
      if (i === 53) vad.partial(prefix, 900);
      vad.push(voice, false);
    }
    vad.partial(text, 1200);
    for (let i = 0; i < 13; i++) expect(vad.push(silence, false).event).toBe("speech");
  });

  it.each(["missing", "expired", "future", "stale repeat", "short", "playback", "pause", "negation",
    "conditional", "hesitation", "open clause", "fragment", "revision", "chat", "known continuation"])(
    "does not shorten the pause from lagging speech with %s", reason => {
      const vad = new LiveVad(reason !== "chat");
      const text = "Мой телефон не заряжается";
      const frames = reason === "short" ? 47 : 68;
      for (let i = 0; i < frames; i++) {
        if (reason === "stale repeat" && i === 56) vad.partial(text, 1080);
        if (reason === "pause" && i === 32) for (let j = 0; j < 6; j++) vad.push(silence, false);
        vad.push(voice, reason === "playback");
      }
      vad.push(silence, false);
      if (reason === "revision") vad.partial("Телефон не работает", 1080);
      vad.push(silence, false);
      const draft = reason === "negation" ? "Իմ հեռախոսը չի" : reason === "conditional" ?
        "Когда телефон нагревается" : reason === "hesitation" ? "Ну телефон не заряжается" :
        reason === "open clause" ? "Мой телефон не заряжается и" : reason === "fragment" ?
          "Նոթբուքս շատ է" : text;
      vad.partial(draft, reason === "missing" ? undefined : reason === "expired" ? frames * 20 - 321 :
        reason === "future" ? frames * 20 + 60 : frames * 20 - 160);
      for (let i = 2; i < 15; i++)
        expect(vad.push(silence, false, reason === "known continuation").event).toBe("speech");
    });

  it.each([11, 13, 14])("keeps listening on the exact %i-frame boundary", pause => {
    const vad = new LiveVad(true);
    for (let i = 0; i < 70; i++) {
      if (pause < 14 && i === 49) vad.partial("Իմ հեռախոսը", 880);
      vad.push(voice, false);
    }
    vad.partial("Իմ հեռախոսը չի աշխատում։", pause === 11 ? 1400 : 1200);
    for (let i = 1; i < pause; i++) expect(vad.push(silence, false).event).toBe("speech");
    for (let i = 0; i < 28; i++) expect(vad.push(voice, false).event).toBe("speech");
    expectPause(vad, pause === 11 ? 24 : 40);
  });

  it.each([
    {text: "У меня сломался телефон.", gap: 0, end: 12},
    {text: "Նոթբուքս շատ է տաքանում։", gap: 0, end: 12},
    {text: "У меня сломался телефон", gap: 0, end: 13},
    {text: "Իմ հեռախոսը չի միանում։", gap: 8, end: 14},
    {text: "Իմ հեռախոսը չի միանում", gap: 8, end: 15},
  ])("only accelerates stable, fully covered phone audio ($text, gap=$gap)", ({text, gap, end}) => {
    const vad = new LiveVad(true);
    for (let i = 0; i < 5; i++) vad.push(silence, false);
    for (let i = 0; i < 35; i++) vad.push(voice, false);
    for (let i = 0; i < gap; i++) vad.push(silence, false);
    for (let i = 0; i < 35; i++) vad.push(voice, false);
    for (let i = 0; i < 3; i++) vad.push(silence, false);
    vad.partial(text, (75 + gap) * 20);
    expectPause(vad, end, 3);
  });

  it.each([undefined, NaN, -20, 0, 1399, 1400.1, 1461])("does not accelerate from invalid or stale coverage %s", end => {
    const vad = new LiveVad(true);
    for (let i = 0; i < 70; i++) vad.push(voice, false);
    for (let i = 0; i < 3; i++) vad.push(silence, false);
    vad.partial("У меня сломался телефон.", end);
    expectPause(vad, 14, 3);
  });

  it.each(["Իմ հեռախոսը չի։", "Но телефон не.", "У меня телефон не", "Իմ նոթբուքը չի"])(
    "keeps the longer pause for a trailing negation even with coverage (%s)", text => {
      const vad = new LiveVad(true);
      for (let i = 0; i < 70; i++) vad.push(voice, false);
      for (let i = 0; i < 3; i++) vad.push(silence, false);
      vad.partial(text, 1400);
      expectPause(vad, 24, 3);
    });

  it.each(["missing", "regressed"])("does not inherit coverage after a %s update", reason => {
    const vad = new LiveVad(true);
    for (let i = 0; i < 70; i++) vad.push(voice, false);
    for (let i = 0; i < 3; i++) vad.push(silence, false);
    vad.partial("Я хочу телефон.", 1460);
    vad.partial("Я хочу планшет.", reason === "missing" ? undefined : 1400);
    expectPause(vad, 14, 3);
  });

  it("keeps listening when speech resumes on the fully covered endpoint", () => {
    const vad = new LiveVad(true);
    for (let i = 0; i < 70; i++) vad.push(voice, false);
    vad.partial("У меня сломался телефон.", 1400);
    for (let i = 0; i < 11; i++) expect(vad.push(silence, false).event).toBe("speech");
    for (let i = 0; i < 30; i++) expect(vad.push(voice, false).event).toBe("speech");
    expectPause(vad, 40);
  });

  it("releases each phone frame immediately after the onset gate with unchanged PCM and timing", () => {
    const phone = new LiveVad(true), normal = new LiveVad();
    const phoneBytes: number[] = [], normalBytes: number[] = [];
    for (let i = 0; i < 12 + 32 + 24; i++) {
      const frame = i < 12 || i >= 44 ? silence : activity(.01 + i / 100);
      const a = phone.push(frame, false), b = normal.push(frame, false);
      expect(a.event).toBe(b.event);
      expect(a.trailingMs).toBe(b.trailingMs);
      if (i < 15) expect(a.pcm).toBeUndefined();
      else expect(a.pcm).toHaveLength(i === 15 ? 15 * 640 : 640);
      if (a.pcm) phoneBytes.push(...a.pcm);
      if (b.pcm) normalBytes.push(...b.pcm);
    }
    expect(phoneBytes).toEqual(normalBytes);
    expect(phone.segmentMs).toBe(640);
  });

  it.each([
    { text: "Խնդրում եմ ստուգել սարքը։", pause: 0, delay: 14, end: 16, replay: false },
    { text: "Не работает зарядка.", pause: 0, delay: 15, end: 17, replay: true },
    { text: "Հեռախոսս չի միանում։", pause: 7, delay: 14, end: 17, replay: false },
    { text: "Не включается экран.", pause: 14, delay: 15, end: 17, replay: false },
    { text: "Не включается экран.", pause: 14, delay: 15, end: 17, replay: true },
  ])("waits for a late phone sentence and retains all PCM ($text, pause=$pause, replay=$replay)",
    ({ text, pause, delay, end, replay }) => {
      const vad = new LiveVad(true);
      let bytes = 0;
      const push = (frame: Float32Array, more = false) => {
        const result = vad.push(frame, false, more);
        bytes += result.pcm?.byteLength ?? 0;
        return result;
      };
      for (let i = 0; i < 35; i++) push(voice, replay);
      for (let i = 0; i < pause; i++) push(silence, replay);
      for (let i = 0; i < 30; i++) push(voice, replay);
      for (let i = 0; i < end - 1; i++) {
        if (i === delay) vad.partial(text);
        expect(push(silence).event).toBe("speech");
      }
      expect(push(silence)).toMatchObject({event: "end", trailingMs: end * 20});
      expect(vad.segmentMs).toBe((replay && pause >= 12 ? 30 : 65 + pause) * 20);
      expect(bytes).toBe((65 + pause + end) * 640);
    });

  it.each([
    { prefix: "Հեռախոսս չի", draft: "Հեռախոսս չի միանում", delay: 14, end: 17 },
    { prefix: "У меня", draft: "У меня сломался телефон", delay: 15, end: 17 },
    { prefix: "", draft: "Հեռախոսս չի միանում", delay: 10, end: 17 },
    { prefix: "", draft: "Не включается телефон", delay: 15, end: 22 },
    { prefix: "Мне нужен", draft: "Мне нужны запчасти", delay: 15, end: 22 },
    { prefix: "Мне нужен", draft: "Мне нужен кабель для", delay: 15, end: 40 },
    { prefix: "Ինձ ասեք", draft: "Ինձ ասեք եթե", delay: 15, end: 40 },
  ])("requires a recent prefix or stable words for a bare phone draft ($draft, delay=$delay)",
    ({ prefix, draft, delay, end }) => {
      const vad = new LiveVad(true);
      for (let i = 0; i < 30; i++) vad.push(voice, false);
      for (let i = 0; i < 13; i++) vad.push(silence, false);
      for (let i = 0; i < 35; i++) {
        if (prefix && i === 33) vad.partial(prefix);
        vad.push(voice, false);
      }
      for (let i = 0; i < delay; i++) vad.push(silence, false);
      vad.partial(draft);
      expectPause(vad, end, delay);
    });

  it.each([
    { text: "Հեռախոսը չի միանում։", gap: 0, delay: 4, end: 14 },
    { text: "Հեռախոսը չի միանում։", gap: 7, delay: 5, end: 15 },
    { text: "Хочу записаться завтра.", gap: 0, delay: 16, end: 18 },
    { text: "Хочу записаться завтра.", gap: 0, delay: 19, end: 21 },
    { text: "Хочу записаться завтра.", gap: 0, delay: 22, end: 24 },
    { text: "Хочу записаться завтра.", gap: 11, delay: 31, end: 33 },
    { text: "Хочу записаться завтра.", gap: 11, delay: 34, end: 36 },
    { text: "Хочу записаться завтра", gap: 11, delay: 31, end: 38 },
    { text: "Хочу записаться завтра.", gap: 11, delay: 36, end: 40 },
    { text: "Хочу записаться и", gap: 11, delay: 31, end: 40 },
  ])("uses the captured pause for a delayed draft ($text, gap=$gap, delay=$delay)",
    ({ text, gap, delay, end }) => {
      const vad = new LiveVad(true);
      for (let i = 0; i < 32; i++) vad.push(voice, false);
      for (let i = 0; i < gap; i++) vad.push(silence, false);
      for (let i = 0; i < 42; i++) vad.push(voice, false);
      for (let i = 0; i < delay; i++) expect(vad.push(silence, false).event).toBe("speech");
      vad.partial(text);
      expectPause(vad, end, delay);
    });

  it.each(["chat", "overlap", "late on short turn", "short", "recent pause", "long pause", "two pauses",
    "stale repeat", "correction", "missing", "unfinished", "hesitation", "conjunction"])(
    "preserves the existing budget for a phone sentence with %s", reason => {
      const vad = new LiveVad(reason !== "chat");
      const text = "Мне нужна помощь.";
      for (let i = 0; i < 30; i++) vad.push(voice, reason === "overlap");
      if (reason === "stale repeat") vad.partial(text);
      const gap = reason === "long pause" ? 17 : 12;
      for (let i = 0; i < gap; i++) vad.push(silence, false);
      const tail = reason === "short" ? 19 : reason === "recent pause" ? 24 : reason === "late on short turn" ? 29 : 35;
      for (let i = 0; i < tail; i++) {
        if (reason === "two pauses" && i === 5) for (let j = 0; j < 12; j++) vad.push(silence, false);
        vad.push(voice, false);
      }
      for (let i = 0; i < 17; i++) {
        if (i === 12 && reason === "correction") vad.partial("Мне нужно другое.");
        if (i === (reason === "late on short turn" ? 16 : 15) && reason !== "missing")
          vad.partial(reason === "unfinished" ? "Мне нужна помощь," : reason === "hesitation" ?
            "Ինձ պետք է ըըը։" : reason === "conjunction" ? "Мне нужно и." : text);
        expect(vad.push(silence, false).event).toBe("speech");
      }
      expectPause(vad, reason === "correction" ? 23 : 40, 17);
    });

  it("keeps the phone turn open if speech resumes exactly at the accelerated endpoint", () => {
    const vad = new LiveVad(true);
    for (let i = 0; i < 65; i++) vad.push(voice, false);
    for (let i = 0; i < 15; i++) {
      if (i === 14) vad.partial("Սարքը չի աշխատում։");
      expect(vad.push(silence, false).event).toBe("speech");
    }
    for (let i = 0; i < 35; i++) expect(vad.push(voice, false).event).toBe("speech");
    expectPause(vad, 40);
  });

  it.each(["Բարեւ ձեզ։", "Բարև ձեզ:", "բարեվ ձեզ", "Ինձ լսո՞ւմ եք։", "Շնորհակալ եմ",
    "Здравствуйте!", "Вы меня слышите?", "Спасибо", "Hello!", "Thank you", "Can you hear me?"])(
    "keeps every PCM frame and waits 260 ms for a repeated phone phrase (%s)", text => {
      const vad = new LiveVad(true);
      let bytes = 0;
      for (let i = 0; i < 33; i++) {
        if (i === 20 || i === 25) vad.partial(text);
        const result = vad.push(i < 20 ? voice : silence, false);
        bytes += result.pcm?.byteLength ?? 0;
        if (i < 32) expect(result.event).not.toBe("end");
        else expect(result).toMatchObject({ event: "end", trailingMs: 260 });
      }
      expect(bytes).toBe(33 * 640);
    });

  it.each([true, false])("waits 320 ms on a single fresh phone draft, leaving chat unchanged (phone=%s)", phone => {
    const vad = new LiveVad(phone);
    for (let i = 0; i < 35; i++) vad.push(voice, false);
    for (let i = 0; i < 9; i++) vad.push(silence, false);
    vad.partial("բարեւ ձեզ");
    expectPause(vad, phone ? 16 : 24, 9);
  });

  it.each([
    [20, 0, 16], [23, 9, 16], // Fresh, single observation
    [20, 10, 20], [23, 13, 20], [21, 14, 21], [22, 20, 27], // Wait for silence and stability
    [20, 21, 34], [19, 10, 34], [24, 10, 24], // Outside the delayed draft window
  ])("handles a %i-frame phone greeting with the first draft after %i silent frames", (length, delay, pause) => {
    const vad = new LiveVad(true);
    for (let i = 0; i < length; i++) vad.push(voice, false);
    for (let i = 0; i < delay; i++) vad.push(silence, false);
    vad.partial("Բարեւ ձեզ։");
    expectPause(vad, pause, delay);
  });

  it.each(["chat", "playback", "internal gap", "stale", "missing", "mixed", "revised", "unknown"])(
    "keeps 680 ms for a brief turn with %s", reason => {
      const vad = new LiveVad(reason !== "chat");
      const greeting = "Բարեւ ձեզ։";
      for (let i = 0; i < 22; i++) {
        if (reason === "stale" && i === 14) vad.partial(greeting);
        vad.push(reason === "internal gap" && i >= 8 && i < 14 ? silence : voice, reason === "playback");
      }
      for (let i = 0; i < 19; i++) {
        if (i === 10 && reason !== "missing")
          vad.partial(reason === "mixed" ? "Բարեւ ձեզ, ավ" : reason === "unknown" ? "Հարց ունեմ" : greeting);
        if (i === 18 && reason === "revised") vad.partial("Բարեւ ձեզ։ Ես ուզում եմ");
        expect(vad.push(silence, false).event).toBe("speech");
      }
      expectPause(vad, 34, 19);
    });

  it("keeps a delayed greeting and its continuation together when speech resumes at 400 ms", () => {
    const vad = new LiveVad(true);
    for (let i = 0; i < 22; i++) vad.push(voice, false);
    for (let i = 0; i < 19; i++) {
      if (i === 10 || i === 15) vad.partial("Բարև ձեզ։");
      expect(vad.push(silence, false).event).toBe("speech");
    }
    for (let i = 0; i < 25; i++) expect(vad.push(voice, false).event).toBe("speech");
    vad.partial("Բարև ձեզ։ Ես ուզում եմ");
    expectPause(vad, 40);
  });

  it.each(["Բարև ձեզ։ Ես ուզում եմ", "Hello,", "Привет...", "Can you hear", "Thank you for", "Hello:", ""])(
    "retains the regular budget for incomplete, mixed or missing text (%s)", text => {
      const vad = new LiveVad(true);
      for (let i = 0; i < 36; i++) vad.push(voice, false);
      vad.partial(text);
      for (let i = 0; i < 6; i++) vad.push(silence, false);
      vad.partial(text);
      expectPause(vad, 24, 6);
    });

  it.each(["stale", "late", "changed", "playback", "internal pause", "too short"])(
    "keeps the original pause for a %s phone draft", reason => {
      const vad = new LiveVad(true);
      const text = "Բարև ձեզ։";
      for (let i = 0; i < (reason === "too short" ? 19 : 36); i++) {
        if (reason === "internal pause" && i === 18) for (let n = 0; n < 6; n++) vad.push(silence, false);
        if (reason === "stale" && i === 12) vad.partial(text);
        vad.push(voice, reason === "playback" && i < 7);
      }
      if (reason !== "late") vad.partial(text);
      for (let i = 0; i < 11; i++) {
        if (i === 6 && reason !== "late") vad.partial(text);
        if (i === 10 && reason === "late") vad.partial(text);
        if (i === 10 && reason === "changed") vad.partial("Բարև ձեզ։ Ես");
        expect(vad.push(silence, false).event).toBe("speech");
      }
      expectPause(vad, reason === "too short" ? 34 : 24, 11);
    });

  it.each([false, true])("keeps listening if speech resumes on the short boundary (repeat=%s)", repeat => {
    const vad = new LiveVad(true);
    for (let i = 0; i < 30; i++) vad.push(voice, false);
    vad.partial("Hello");
    for (let i = 0; i < (repeat ? 12 : 15); i++) {
      if (i === 5 && repeat) vad.partial("Hello");
      expect(vad.push(silence, false).event).toBe("speech");
    }
    for (let i = 0; i < 30; i++) expect(vad.push(voice, false).event).toBe("speech");
    vad.partial("Hello");
    expectPause(vad, 40);
  });

  it("never ends a short phrase when the recorded caller continues", () => {
    const vad = new LiveVad(true);
    for (let i = 0; i < 30; i++) vad.push(voice, false, true);
    vad.partial("Hello");
    for (let i = 0; i < 50; i++) {
      if (i === 6) vad.partial("Hello");
      expect(vad.push(silence, false, true).event).toBe("speech");
    }
    for (let i = 0; i < 30; i++) expect(vad.push(voice, false).event).toBe("speech");
    vad.partial("Hello, what are your hours?");
    expectPause(vad, 24);
  });
});

describe("live microphone lifecycle", () => {
  function mockMic() {
    const close = vi.fn().mockResolvedValue(undefined);
    const stop = vi.fn();
    const track = Object.assign(new EventTarget(), { stop });
    const getUserMedia = vi.fn().mockResolvedValue({getTracks: () => [track]});
    const port = {close: vi.fn(), onmessage: null as ((msg: {data: Float32Array}) => void) | null};
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("navigator", {mediaDevices: {getUserMedia}});
    vi.stubGlobal("AudioContext", class {
      sampleRate = 16000;
      resume = vi.fn().mockResolvedValue(undefined);
      audioWorklet = {addModule: vi.fn().mockResolvedValue(undefined)};
      createMediaStreamSource = () => ({connect: vi.fn()});
      close = close;
    });
    vi.stubGlobal("AudioWorkletNode", class {
      port = port;
      connect = vi.fn();
      disconnect = vi.fn();
    });
    return {port, track, close, stop, getUserMedia};
  }

  it("passes frames without a per-turn timeout, cancels and detaches the device exactly once", async () => {
    const {port, track, close, stop, getUserMedia} = mockMic();
    const onFrame = vi.fn(), ready = vi.fn(), controller = new AbortController();
    const capture = openVoiceMic(controller.signal, onFrame, ready);
    await vi.waitFor(() => expect(ready).toHaveBeenCalledOnce());
    expect(getUserMedia).toHaveBeenCalledWith({audio: {
      channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true,
    }});
    const deliver = port.onmessage!;
    const input = block(0);
    for (let i = 0; i < 2000; i++) deliver({data: input});
    expect(onFrame).toHaveBeenCalledTimes(2000);
    expect(stop).not.toHaveBeenCalled();
    controller.abort();
    await expect(capture).rejects.toMatchObject({name: "AbortError"});
    deliver({data: input});
    track.dispatchEvent(new Event("ended"));
    expect(onFrame).toHaveBeenCalledTimes(2000);
    expect(close).toHaveBeenCalledOnce();
    expect(stop).toHaveBeenCalledOnce();
    expect(port.close).toHaveBeenCalledOnce();
    expect(port.onmessage).toBeNull();
  });

  it("rejects and cleans up if the microphone disconnects", async () => {
    const {track, close, stop} = mockMic();
    const ready = vi.fn();
    const capture = openVoiceMic(new AbortController().signal, vi.fn(), ready);
    await vi.waitFor(() => expect(ready).toHaveBeenCalledOnce());
    track.dispatchEvent(new Event("ended"));
    await expect(capture).rejects.toThrow("Microphone disconnected");
    expect(stop).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it("retains bounded WAV capture in non-streaming mode", async () => {
    const {port, close, stop} = mockMic();
    const ready = vi.fn();
    const capture = captureSpeech(new AbortController().signal, ready);
    await vi.waitFor(() => expect(ready).toHaveBeenCalledOnce());
    for (let i = 0; i < 90; i++) port.onmessage!({data: i < 10 ? activity() : block(0)});
    expect((await capture).type).toBe("audio/wav");
    expect(stop).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { duplicateQuestion, newQuestion } from "./surveyDesign";
import {
  imageUploadSizes, packImage, duplicateAppearance, imageIds, maxSurveyImages, maxSurveyPixels, prepareSurveyImage,
  reconcileAppearance, remainingPixels, usedUploads, type SurveyAppearance, type SurveyImage,
} from "./surveyAppearance";

const image = (alt: string): SurveyImage => ({ id: crypto.randomUUID(), alt, fit: "contain" });
const pixel = { width: 1, height: 1, rgba: "FCg8/w==" };
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+Z4GLJwAAAABJRU5ErkJggg==";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Survey appearance", () => {
  it("copies question blocks and choice images to the same new option IDs as branching rules", () => {
    const source = newQuestion("multiple");
    const [first, second] = source.options;
    source.rules = [{ op: "contains", value: second.id, target: "end" }];
    const copy = duplicateQuestion(source);
    const left = image("Left");
    const right = image("Right");
    const photo = image("Example");
    const design: SurveyAppearance = {
      blocks: [
        { id: crypto.randomUUID(), anchor: "welcome", kind: "heading", text: "Welcome" },
        { id: crypto.randomUUID(), anchor: source.id, kind: "image", image: photo },
      ],
      questions: { [source.id]: { layout: "cards", choices: { [first.id]: left, [second.id]: right } } },
    };
    const result = duplicateAppearance(design, source, copy);
    expect(result.questions?.[copy.id]).toEqual({
      layout: "cards", choices: { [copy.options[0].id]: left, [copy.rules[0].value]: right },
    });
    expect(result.blocks).toHaveLength(3);
    expect(result.blocks?.[2]).toMatchObject({ anchor: copy.id, kind: "image", image: photo });
    expect(result.blocks?.[2].id).not.toBe(design.blocks?.[1].id);
    expect(imageIds(result)).toEqual(new Set([left.id, right.id, photo.id]));
    expect(design.blocks).toHaveLength(2);
    expect(design.questions?.[copy.id]).toBeUndefined();
  });

  it("preserves styles on reorder and removes only stale anchors, choices, scales and uploads", () => {
    const choice = newQuestion("single");
    const rating = newQuestion("csat");
    const [keep, remove] = choice.options;
    const logo = image("Logo");
    const retained = image("Example");
    const removed = image("Removed");
    const design: SurveyAppearance = {
      logo,
      blocks: [
        { id: crypto.randomUUID(), anchor: "welcome", kind: "divider" },
        { id: crypto.randomUUID(), anchor: rating.id, kind: "image", image: removed },
        { id: crypto.randomUUID(), anchor: "done", kind: "image", image: logo },
      ],
      questions: {
        [choice.id]: { layout: "list", choices: { [keep.id]: retained, [remove.id]: removed } },
        [rating.id]: { scale: "stars", image: retained },
      },
    };
    expect(reconcileAppearance(design, [rating, choice])).toEqual(design);
    const pruned = reconcileAppearance(design, [{ ...choice, options: [keep] }]);
    expect(pruned.questions).toEqual({ [choice.id]: { layout: "list", choices: { [keep.id]: retained } } });
    expect(pruned.blocks?.map(b => b.anchor)).toEqual(["welcome", "done"]);
    expect(usedUploads(pruned, { [retained.id]: pixel, [removed.id]: pixel })).toEqual({ [retained.id]: pixel });
    const text = reconcileAppearance(design, [
      { ...rating, type: "text" }, { ...choice, type: "text", options: [] },
    ]);
    expect(text.questions).toEqual({ [rating.id]: { image: retained }, [choice.id]: {} });
    expect(design.questions?.[rating.id].scale).toBe("stars");
  });

  it("counts each referenced PNG once and ignores unattached images", () => {
    const logo = image("Brand");
    const design: SurveyAppearance = {
      logo, blocks: [{ id: crypto.randomUUID(), anchor: "done", kind: "image", image: logo }],
    };
    expect(maxSurveyImages).toBe(16);
    expect(maxSurveyPixels).toBe(1_800_000);
    expect(remainingPixels(design, { [logo.id]: png, unused: png })).toBe(maxSurveyPixels - 1);
  });
});

describe("Image preparation", () => {
  const file = () => new File(["synthetic"], "logo.png", { type: "image/png" });

  it("rejects empty, oversized, and unsupported files before allocating a bitmap", async () => {
    const decode = vi.fn();
    vi.stubGlobal("createImageBitmap", decode);
    for (const input of [
      new File([], "empty.png", { type: "image/png" }),
      new File(["<svg/>"], "not-a-raster.svg", { type: "image/svg+xml" }),
      new File([new Uint8Array(8 * 1024 * 1024 + 1)], "large.webp", { type: "image/webp" }),
    ]) {
      await expect(prepareSurveyImage(input, 1200, maxSurveyPixels)).rejects.toThrow("image");
    }
    expect(decode).not.toHaveBeenCalled();
  });

  it.each([
    [0, 1, maxSurveyPixels, "image"],
    [8001, 5000, maxSurveyPixels, "image"],
    [200, 200, 4095, "limit"],
  ] as const)("releases a rejected %s x %s bitmap with %s pixels available", async (width, height, available, reason) => {
    const close = vi.fn();
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width, height, close }));
    await expect(prepareSurveyImage(file(), 1200, available)).rejects.toThrow(reason);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("losslessly compresses large canvas uploads, including transparent pixels", async () => {
    const pixels = Uint8ClampedArray.from({ length: 480 * 144 * 4 }, (_, n) => n % 251);
    const packed = await packImage(480, 144, pixels);
    expect(packed.encoding).toEqual("zlib");
    const bytes = Uint8Array.from(atob(packed.rgba), x => x.charCodeAt(0));
    const decoded = await new Response(new Response(bytes).body!.pipeThrough(new DecompressionStream("deflate"))).arrayBuffer();
    expect(btoa(String.fromCharCode(...new Uint8Array(decoded).subarray(0, 1024))))
      .toBe(btoa(String.fromCharCode(...pixels.subarray(0, 1024))));
    expect(new Uint8Array(decoded).every((x, n) => x === pixels[n])).toBe(true);
    expect(decoded.byteLength).toBe(pixels.length);
    const sizes = imageUploadSizes(packed);
    expect(sizes.after).toBe(JSON.stringify(packed).length);
    expect(sizes.after).toBeLessThan(sizes.before);
  });

  it("leaves small images in the legacy upload format", async () => {
    const result = await packImage(1, 1, new Uint8ClampedArray([20, 40, 60, 255]));
    expect(result).toEqual(pixel);
  });

  it("scales within the budget and preserves all RGBA bytes across encoding chunks", async () => {
    vi.stubGlobal("CompressionStream", undefined);
    const bitmap = { width: 256, height: 128, close: vi.fn() };
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue(bitmap));
    const bytes = Uint8ClampedArray.from({ length: 128 * 64 * 4 }, (_, i) => i % 251);
    const context = { drawImage: vi.fn(), getImageData: vi.fn(() => ({ data: bytes })) };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,preview");
    const result = await prepareSurveyImage(file(), 1200, 128 * 64);
    expect(context.drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 128, 64);
    expect(result.upload).toEqual({ width: 128, height: 64, rgba: btoa(String.fromCharCode(...bytes)) });
    expect(result.preview).toBe("data:image/png;base64,preview");
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });
});

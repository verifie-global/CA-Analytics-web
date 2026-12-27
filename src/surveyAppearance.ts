import { scale, type Question } from "./surveyDesign";

export type SurveyImage = { id: string; alt: string; fit?: "cover" | "contain" };
export type SurveyImages = Record<string, string>;
export type SurveyUpload = { width: number; height: number; rgba: string; encoding?: "zlib" };
export type SurveyUploads = Record<string, SurveyUpload>;
export type SurveyBlock = {
  id: string; anchor: string;
  kind: "heading" | "paragraph" | "image" | "divider" | "section" | "list";
  text?: string; align?: "left" | "center" | "right"; image?: SurveyImage;
};
export type QuestionStyle = {
  scale?: "numbers" | "stars" | "faces"; layout?: "list" | "cards";
  image?: SurveyImage; choices?: Record<string, SurveyImage>;
};
export type SurveyAppearance = {
  accent?: string; background?: string; ink?: string; font?: "system" | "serif" | "mono";
  corners?: "square" | "soft" | "round"; progress?: boolean; logo?: SurveyImage;
  blocks?: SurveyBlock[]; questions?: Record<string, QuestionStyle>;
};

export function imageIds(design: SurveyAppearance) {
  const images = [design.logo, ...(design.blocks ?? []).map(b => b.image)];
  for (const style of Object.values(design.questions ?? {})) {
    images.push(style.image, ...Object.values(style.choices ?? {}));
  }
  return new Set(images.flatMap(image => image?.id ? [image.id] : []));
}

// Keep attachments anchored to stable IDs, even across reorder, deletion and question type changes.
export function reconcileAppearance(design: SurveyAppearance, items: Question[]): SurveyAppearance {
  const result = { ...design };
  if (design.blocks) {
    const anchors = new Set(["welcome", "done", ...items.map(q => q.id)]);
    result.blocks = design.blocks.filter(b => anchors.has(b.anchor));
  }
  if (design.questions) {
    result.questions = {};
    for (const q of items) {
      if (!design.questions[q.id]) continue;
      const style = { ...design.questions[q.id] };
      if (!scale(q.type).length) delete style.scale;
      if (!q.options.length) { delete style.layout; delete style.choices; }
      else if (style.choices) {
        const ids = new Set(q.options.map(o => o.id));
        style.choices = Object.fromEntries(Object.entries(style.choices).filter(([id]) => ids.has(id)));
      }
      result.questions[q.id] = style;
    }
  }
  return result;
}

export function duplicateAppearance(design: SurveyAppearance, source: Question, copy: Question): SurveyAppearance {
  const next = { ...design };
  const style = design.questions?.[source.id];
  if (style) {
    const copied = { ...style };
    if (style.choices) {
      copied.choices = {};
      source.options.forEach((option, i) => {
        const image = style.choices?.[option.id];
        if (image) copied.choices![copy.options[i].id] = image;
      });
    }
    next.questions = { ...design.questions, [copy.id]: copied };
  }
  const blocks = design.blocks?.filter(b => b.anchor === source.id);
  if (blocks?.length) next.blocks = [...design.blocks!, ...blocks.map(block => ({
    ...block, anchor: copy.id, id: crypto.randomUUID(),
  }))];
  return next;
}

export function usedUploads(design: SurveyAppearance, uploads: SurveyUploads) {
  const ids = imageIds(design);
  return Object.fromEntries(Object.entries(uploads).filter(([id]) => ids.has(id)));
}

export const maxSurveyPixels = 1_800_000;
export const maxSurveyImages = 16;

function pixels(dataUrl: string) {
  // Data returned by the API is always PNG. Read dimensions from IHDR without decoding another image.
  if (!dataUrl.startsWith("data:image/png;base64,iVBORw0KGgo")) return 0;
  const bytes = Uint8Array.from(atob(dataUrl.split(",")[1].slice(0, 32)), c => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  return view.getUint32(16) * view.getUint32(20);
}

export function remainingPixels(design: SurveyAppearance, images: SurveyImages) {
  let remaining = maxSurveyPixels;
  for (const id of imageIds(design)) if (images[id]) remaining -= pixels(images[id]);
  return remaining;
}

function imageBase64(bytes: Uint8Array | Uint8ClampedArray) {
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 16384)
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 16384)));
  return btoa(chunks.join(""));
}

// Compare the serialized, base64-encoded upload objects including metadata.
// No original filename, file contents or source metadata are sent to the API.
export function imageUploadSizes(upload: SurveyUpload) {
  const { width, height, rgba, encoding } = upload;
  const header = JSON.stringify({ width, height, rgba: "" }).length;
  return {
    before: header + Math.ceil(width * height * 4 / 3) * 4,
    after: JSON.stringify({ width, height, rgba: "", encoding }).length + rgba.length,
  };
}

export async function packImage(width: number, height: number, bytes: Uint8ClampedArray): Promise<SurveyUpload> {
  if (bytes.byteLength >= 16384 && typeof CompressionStream === "function") {
    try {
      // Deflate preserves every canvas byte, including the alpha channel.
      const pixels = new Uint8Array(bytes);
      const stream = new Response(pixels).body!.pipeThrough(new CompressionStream("deflate"));
      const packed = new Uint8Array(await new Response(stream).arrayBuffer());
      if (packed.length > 0 && packed.length < bytes.byteLength) {
        const candidate: SurveyUpload = { width, height, rgba: imageBase64(packed), encoding: "zlib" };
        const { before, after } = imageUploadSizes(candidate);
        if (after < before) return candidate;
      }
    } catch {
      // Older browsers may expose streams without supporting deflate.
    }
  }
  return { width, height, rgba: imageBase64(bytes) };
}

export async function prepareSurveyImage(file: File, limit: number, available: number) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > 8 * 1024 * 1024)
    throw new Error("image");
  const bitmap = await createImageBitmap(file);
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 40_000_000) throw new Error("image");
    if (available < 4096) throw new Error("limit");
    const ratio = Math.min(1, limit / Math.max(bitmap.width, bitmap.height),
      Math.sqrt(Math.min(800_000, available) / (bitmap.width * bitmap.height)));
    const canvas = document.createElement("canvas");
    const width = canvas.width = Math.max(1, Math.floor(bitmap.width * ratio));
    const height = canvas.height = Math.max(1, Math.floor(bitmap.height * ratio));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("image");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, width, height);
    const bytes = ctx.getImageData(0, 0, width, height).data;
    return {
      id: crypto.randomUUID(), preview: canvas.toDataURL("image/png"),
      upload: await packImage(width, height, bytes),
    };
  } finally { bitmap.close(); }
}

import { describe, expect, it, vi } from "vitest";
import { collectKnowledgeDrop, collectKnowledgeFiles, KNOWLEDGE_IMPORT_ACCEPT } from "./knowledgeImportFiles";

function picked(path: string, size = 1) {
  const name = path.split(/[\\/]/).pop()!;
  const file = new File([new Uint8Array(size)], name);
  Object.defineProperty(file, "webkitRelativePath", { value: name === path ? "" : path });
  return file;
}

function leaf(name: string, readable = true) {
  return {
    name, isDirectory: false, isFile: true,
    file: vi.fn((ok: (file: File) => void, fail: () => void) => readable ? ok(picked(name)) : fail()),
  };
}

function folder(name: string, ...batches: (unknown[] | null)[]) {
  const readEntries = vi.fn((ok: (batch: unknown[]) => void, fail: () => void) => {
    const batch = batches.shift();
    if (batch === null) fail();
    else ok(batch ?? []);
  });
  return {
    name, isDirectory: true, isFile: false, readEntries,
    createReader: vi.fn(() => ({ readEntries })),
  };
}

const entryItem = (entry: unknown) => ({ kind: "file", webkitGetAsEntry: vi.fn(() => entry) });
const drop = (items: unknown[], files: File[] = []) => ({ items, files }) as unknown as DataTransfer;

describe("knowledge import files", () => {
  it("snapshots multiple picked files and normalizes relative folder paths and title hints", async () => {
    const pickedFiles = [
      picked("Policy.v2.DOCX"), picked("Docs\\Terms\\Returns.PDF"), picked("Docs//./FAQ/Returns.pdf"),
      picked("Խմբագրություն/Արձակուրդ.txt"), picked("Памятка.doc"), picked("Terms.xls"), picked("Terms.xlsx"),
    ];
    const pending = collectKnowledgeFiles(pickedFiles);
    pickedFiles.length = 0;
    const result = await pending;
    expect(result.files.map(item => [item.path, item.title])).toEqual([
      ["Policy.v2.DOCX", "Policy.v2"], ["Docs/Terms/Returns.PDF", "Docs / Terms / Returns"],
      ["Docs/FAQ/Returns.pdf", "Docs / FAQ / Returns"], ["Խմբագրություն/Արձակուրդ.txt", "Խմբագրություն / Արձակուրդ"],
      ["Памятка.doc", "Памятка"], ["Terms.xls", "Terms"], ["Terms.xlsx", "Terms"],
    ]);
    expect(result.skipped).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(KNOWLEDGE_IMPORT_ACCEPT).toBe(".txt,.docx,.doc,.xlsx,.xls,.pdf");
    expect((await collectKnowledgeFiles(null)).files).toEqual([]);
  });

  it("reports skipped paths, applies the exact 5 MiB boundary, and rejects unsafe paths", async () => {
    const max = 5 * 1024 * 1024;
    const result = await collectKnowledgeFiles([
      picked("max.pdf", max), picked("big.pdf", max + 1), picked("blank.txt", 0),
      picked(".drafts/faq.txt"), picked("policies/~$faq.doc"), picked("policies/.DS_Store"),
      picked("__MACOSX/notes.pdf"), picked("fake.pdf.exe"), picked("unknown"), picked("../secret.txt"),
    ]);
    expect(result.files.map(item => item.path)).toEqual(["max.pdf"]);
    expect(result.skipped).toEqual([
      { path: "big.pdf", reason: "tooLarge" }, { path: "blank.txt", reason: "empty" },
      { path: ".drafts/faq.txt", reason: "hidden" }, { path: "policies/~$faq.doc", reason: "hidden" },
      { path: "policies/.DS_Store", reason: "hidden" }, { path: "__MACOSX/notes.pdf", reason: "hidden" },
      { path: "fake.pdf.exe", reason: "unsupported" }, { path: "unknown", reason: "unsupported" },
    ]);
    expect(result.errors).toEqual(["secret.txt"]);
  });

  it("captures all drop roots synchronously and drains nested batches without opening hidden or unsupported entries", async () => {
    const hidden = folder(".private", [leaf("secret.txt")]);
    const invalid = leaf("image.png");
    const nested = folder("Sub", [leaf("A.txt")], [leaf("B.pdf")]);
    const first = folder("One", [hidden, nested], [invalid, leaf("C.doc")]);
    const last = entryItem(folder("Two", [leaf("A.txt")]));
    const mixed = [{ kind: "string" }, entryItem(first), entryItem(leaf("Single.xls")), last];
    const pending = collectKnowledgeDrop(drop(mixed));
    expect(last.webkitGetAsEntry).toHaveBeenCalledTimes(1);
    mixed.length = 0;
    const result = await pending;
    expect(result.files.map(item => item.path)).toEqual([
      "One/Sub/A.txt", "One/Sub/B.pdf", "One/C.doc", "Single.xls", "Two/A.txt",
    ]);
    expect(nested.readEntries).toHaveBeenCalledTimes(3);
    expect(first.createReader).toHaveBeenCalledTimes(1);
    expect(hidden.createReader).not.toHaveBeenCalled();
    expect(invalid.file).not.toHaveBeenCalled();
    expect(result.skipped).toEqual([
      { path: "One/.private", reason: "hidden" }, { path: "One/image.png", reason: "unsupported" },
    ]);
  });

  it("continues after an unreadable file or folder, including a failed later directory batch", async () => {
    const broken = folder("Root", [leaf("bad.docx", false), folder("locked", null), leaf("ok.txt")], null);
    const result = await collectKnowledgeDrop(drop([entryItem(broken), entryItem(leaf("next.xlsx"))]));
    expect(result.errors).toEqual(["Root/bad.docx", "Root/locked", "Root"]);
    expect(result.files.map(item => item.path)).toEqual(["Root/ok.txt", "next.xlsx"]);
  });

  it("supports getAsFile and plain file lists when folder entry APIs are absent", async () => {
    const file = picked("Folder/Policy.txt");
    const plainItem = { kind: "file", getAsFile: () => file };
    const expected = await collectKnowledgeFiles([file]);
    expect(await collectKnowledgeDrop(drop([plainItem], [file]))).toEqual(expected);
    expect(await collectKnowledgeDrop(drop([], [file]))).toEqual(expected);
    expect(await collectKnowledgeDrop(drop([entryItem(null)], [file]))).toEqual(expected);
  });

  it("bounds folder depth, total work and titles without dropping a nearby filename", async () => {
    const longName = "x".repeat(159);
    const tooDeep = "d/".repeat(33) + "faq.txt";
    const result = await collectKnowledgeFiles([
      picked(tooDeep), picked(longName + "/Terms/Refund.txt"), picked(longName + "🎓.txt"),
    ]);
    expect(result.files.map(item => item.title)).toEqual(["Terms / Refund", longName]);
    expect(result.skipped).toEqual([{ path: tooDeep, reason: "limit" }]);

    const tree = folder("Root", Array(1000).fill(leaf("unknown.bin")), [leaf("unreachable.txt")]);
    const bounded = await collectKnowledgeDrop(drop([entryItem(tree)]));
    expect(tree.readEntries).toHaveBeenCalledTimes(1);
    expect(bounded.skipped).toHaveLength(1000);
    expect(bounded.skipped.at(-1)).toEqual({ path: "Root/unknown.bin", reason: "limit" });
    expect(bounded.files).toHaveLength(0);
  });
});

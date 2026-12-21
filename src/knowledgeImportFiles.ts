import { knowledgeLimits } from "./knowledgeLimits";

export const KNOWLEDGE_IMPORT_ACCEPT = ".txt,.docx,.doc,.xlsx,.xls,.pdf";
const extensions = new Set(KNOWLEDGE_IMPORT_ACCEPT.split(","));
const maxBytes = 5 * 1024 * 1024;
const maxPaths = 1000;
const maxDepth = 32;

export type KnowledgeImportFile = { file: File; path: string; title: string };
export type KnowledgeSkipReason = "unsupported" | "hidden" | "empty" | "tooLarge" | "limit";
export type KnowledgeImportResult = {
  files: KnowledgeImportFile[];
  errors: string[];
  skipped: { path: string; reason: KnowledgeSkipReason }[];
};

function relativePath(raw: string) {
  return raw.replace(/\\/g, "/").split("/").map(part => part.trim())
    .filter(part => part && part !== ".").join("/").normalize("NFC");
}

// Keep the filename and as many nearby directory names as fit in a QA title.
function titleHint(path: string) {
  const parts = path.slice(0, path.lastIndexOf(".")).split("/");
  let title = parts.pop()!.slice(0, knowledgeLimits.title).replace(/[\uD800-\uDBFF]$/, "").trim();
  for (const parent of parts.reverse()) {
    if (parent.length + 3 + title.length > knowledgeLimits.title) break;
    title = parent + " / " + title;
  }
  return title;
}

function hidden(part: string) {
  return /^(?:\.|~\$|__MACOSX$|desktop\.ini$|thumbs\.db$)/i.test(part);
}

function supported(name: string) {
  return extensions.has(name.slice(name.lastIndexOf(".")).toLowerCase());
}

class Collection {
  result: KnowledgeImportResult = { files: [], errors: [], skipped: [] };
  stopped = false;
  private scanned = 0;

  prepare(raw: string, directory: boolean) {
    const path = relativePath(raw);
    const parts = path.split("/");
    if (++this.scanned > maxPaths) {
      this.stopped = true;
      this.result.skipped.push({ path, reason: "limit" });
    } else if (!path || parts.includes("..") || /^[a-z]:\//i.test(path)) {
      this.result.errors.push(parts.at(-1) || "…");
    } else if (parts.some(hidden)) {
      this.result.skipped.push({ path, reason: "hidden" });
    } else if (parts.length > maxDepth + (directory ? 0 : 1)) {
      this.result.skipped.push({ path, reason: "limit" });
    } else if (!directory && !supported(path)) {
      this.result.skipped.push({ path, reason: "unsupported" });
    } else {
      return path;
    }
  }

  add(file: File, path = this.prepare(file.webkitRelativePath || file.name, false)) {
    if (!path) return;
    const reason = hidden(file.name) ? "hidden" : !supported(file.name) ? "unsupported"
      : !file.size ? "empty" : file.size > maxBytes ? "tooLarge" : undefined;
    if (reason) this.result.skipped.push({ path, reason });
    else this.result.files.push({ file, path, title: titleHint(path) });
  }

  async visit(entry: FileSystemEntry, parent = ""): Promise<void> {
    const path = this.prepare(parent + entry.name, entry.isDirectory);
    if (!path) return;
    try {
      if (entry.isDirectory) {
        const reader = (entry as FileSystemDirectoryEntry).createReader();
        // Browsers may split a single directory into many batches. Only an empty batch ends it.
        while (!this.stopped) {
          const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
          if (!batch.length) break;
          for (const child of batch) {
            await this.visit(child, path + "/");
            if (this.stopped) return;
          }
        }
      } else {
        const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
        this.add(file, path);
      }
    } catch {
      this.result.errors.push(path);
    }
  }
}

export async function collectKnowledgeFiles(input: FileList | readonly File[] | null): Promise<KnowledgeImportResult> {
  const collection = new Collection();
  // Enumerate synchronously so the picker can be reset immediately after the change event.
  if (input) {
    for (let i = 0; i < input.length && !collection.stopped; i++) collection.add(input[i]);
  }
  return collection.result;
}

function capture(item: DataTransferItem): FileSystemEntry | File | null {
  try {
    const entry = item.webkitGetAsEntry?.();
    if (entry) return entry;
  } catch { /* Some browsers expose an entry API but only allow getAsFile. */ }
  try {
    return item.getAsFile();
  } catch {
    return null;
  }
}

export async function collectKnowledgeDrop(transfer: DataTransfer): Promise<KnowledgeImportResult> {
  // The browser revokes access to DataTransfer after the drop handler. Capture every root before awaiting.
  const roots: (FileSystemEntry | File | null)[] = [];
  const items = transfer.items;
  for (let i = 0; i < Math.min(items?.length ?? 0, maxPaths + 1); i++) {
    if (items[i].kind === "file") roots.push(capture(items[i]));
  }
  if (!roots.length || roots.every(item => !item) && transfer.files?.length) {
    return collectKnowledgeFiles(transfer.files);
  }

  const collection = new Collection();
  for (const [i, root] of roots.entries()) {
    if (!root) collection.result.errors.push("#" + (i + 1));
    else if ("isDirectory" in root) await collection.visit(root);
    else collection.add(root);
    if (collection.stopped) break;
  }
  if (!collection.stopped && items.length > maxPaths + 1) collection.result.skipped.push({ path: "…", reason: "limit" });
  return collection.result;
}

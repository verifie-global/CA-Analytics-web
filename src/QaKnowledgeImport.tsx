import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { RequestError } from "./api";
import { useI18n, type TranslationKey } from "./i18n";
import {
  collectKnowledgeDrop, collectKnowledgeFiles, KNOWLEDGE_IMPORT_ACCEPT,
  type KnowledgeImportResult, type KnowledgeSkipReason,
} from "./knowledgeImportFiles";
import { extractWizardScript } from "./qaWizardApi";
import type { AppSettings } from "./types";

type Entry = { title: string; text: string };
type Props = {
  settings: AppSettings;
  companyId: number;
  entries: Entry[];
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onAppend: (entries: Entry[]) => void;
};
type Issue = { path: string; message: TranslationKey };
type Report = { added: number; issues: Issue[]; stopped: boolean };
const skippedMessages: Record<KnowledgeSkipReason, TranslationKey> = {
  unsupported: "Unsupported file type.",
  hidden: "Hidden or temporary file.",
  empty: "File is empty.",
  tooLarge: "File exceeds 5 MB.",
  limit: "Folder scan limit reached. Select smaller folders.",
};

function uniqueTitle(hint: string, entries: Entry[]) {
  const titles = new Set(entries.map(e => e.title.trim().toLowerCase()));
  const stem = hint.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").trim();
  let title = stem;
  for (let n = 2; titles.has(title.toLowerCase()); n++) {
    const suffix = " (" + n + ")";
    title = stem.slice(0, 160 - suffix.length).replace(/[\uD800-\uDBFF]$/, "").trimEnd() + suffix;
  }
  return title;
}

export function QaKnowledgeImport({ settings, companyId, entries, disabled, onBusy, onAppend }: Props) {
  const { t } = useI18n();
  const filePicker = useRef<HTMLInputElement>(null);
  const folderPicker = useRef<HTMLInputElement | null>(null);
  const job = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<{ index: number; total: number; path: string }>();
  const [report, setReport] = useState<Report>();
  const [dragging, setDragging] = useState(false);

  // The parent remounts the editor when the session or selected company changes.
  useEffect(() => () => {
    job.current?.abort();
    job.current = null;
  }, []);

  async function start(collect: () => Promise<KnowledgeImportResult>) {
    if (disabled || job.current) return;
    const controller = new AbortController();
    job.current = controller;
    const { signal } = controller;
    const next = [...entries];
    const issues: Issue[] = [];
    const normalized = (text: string) => text.trim().replace(/\r\n?/g, "\n");
    const seen = new Set(entries.map(e => normalized(e.text)));
    let length = entries.reduce((n, e) => n + e.title.trim().length + e.text.trim().length, 0);
    setReport(undefined);
    setProgress({ index: 0, total: 0, path: "" });
    onBusy(true);
    try {
      const { files, skipped, errors } = await collect();
      for (const { path, reason } of skipped) issues.push({ path, message: skippedMessages[reason] });
      for (const path of errors) issues.push({ path, message: "Could not read this file or folder." });
      if (!files.length && !issues.length) issues.push({ path: "", message: "No files found." });

      // Extract sequentially. A failed or oversized document must not discard earlier imports.
      for (const [index, { file, path, title }] of files.entries()) {
        if (signal.aborted) break;
        if (next.length >= 50 || length >= 30000) {
          issues.push({ path, message: next.length >= 50 ? "Limit of 50 entries reached." : "Would exceed 30,000 characters." });
          continue;
        }
        setProgress({ index: index + 1, total: files.length, path });
        try {
          const { text } = await extractWizardScript(settings, companyId, file, signal);
          if (signal.aborted) break;
          const key = normalized(text);
          const name = uniqueTitle(title, next);
          const size = name.length + text.trim().length;
          if (!key || text.includes("\0") || !name) {
            issues.push({ path, message: "No readable text." });
          } else if (seen.has(key)) {
            issues.push({ path, message: "This text is already in the knowledge base." });
          } else if (length + size > 30000) {
            issues.push({ path, message: "Would exceed 30,000 characters." });
          } else {
            next.push({ title: name, text });
            length += size;
            seen.add(key);
          }
        } catch (failure) {
          if (signal.aborted) break;
          const status = (failure as RequestError)?.status;
          if (status === 401 || status === 403 || status === 429) {
            issues.push({ path, message: status === 429 ? "Server busy. Try again later."
              : "Access denied. Check your sign-in and permissions." });
            controller.abort();
            break;
          }
          issues.push({ path, message: status === 413 ? "Document is too large or complex. Split it into smaller files."
            : status === 422 ? "Could not extract text. Check the format and remove password protection."
            : "Import failed. Paste the approved text or try a different file." });
        }
      }
    } catch {
      issues.push({ path: "", message: "Could not read this file or folder." });
    } finally {
      if (job.current === controller) {
        job.current = null;
        const added = next.length - entries.length;
        if (added) onAppend(next);
        setProgress(undefined);
        setReport({ added, issues, stopped: signal.aborted });
        onBusy(false);
      }
    }
  }

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    if (input.files?.length) void start(() => collectKnowledgeFiles(input.files));
    input.value = "";
  }

  return (
    <div className="qa-knowledge-import">
      <div className={"qa-knowledge-drop" + (dragging ? " is-dragging" : "")}
        onDragOver={event => {
          event.preventDefault();
          event.dataTransfer.dropEffect = disabled ? "none" : "copy";
          if (!disabled) setDragging(true);
        }}
        onDragLeave={event => {
          if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDragging(false);
        }}
        onDrop={event => {
          event.preventDefault();
          setDragging(false);
          void start(() => collectKnowledgeDrop(event.dataTransfer));
        }}>
        <div className="qa-knowledge-actions">
          <button type="button" className="secondary-button" disabled={disabled} onClick={() => filePicker.current?.click()}>
            {t("Import files")}
          </button>
          <button type="button" className="secondary-button" disabled={disabled} onClick={() => folderPicker.current?.click()}>
            {t("Import folder")}
          </button>
          <input type="file" multiple hidden disabled={disabled} ref={filePicker} accept={KNOWLEDGE_IMPORT_ACCEPT} onChange={pick} />
          <input type="file" multiple hidden disabled={disabled}
            ref={node => { folderPicker.current = node; node?.setAttribute("webkitdirectory", ""); }} onChange={pick} />
          <span>{t("Drop files or folders here. Subfolders are included.")}</span>
        </div>
        <small>{t("TXT, DOC, DOCX, XLS, XLSX or text PDF up to 5 MB each. Import more folders to add to this draft.")}</small>
        <small>{t("Review imported text and remove private details before saving.")}</small>
      </div>
      {progress && (
        <div className="qa-knowledge-actions">
          <span role="status">{progress.total
            ? t("Importing {{index}} of {{total}}", { index: progress.index, total: progress.total }) + " · " + progress.path
            : t("Reading files and folders…")}</span>
          <button type="button" className="secondary-button" onClick={() => job.current?.abort()}>{t("Stop")}</button>
        </div>
      )}
      {report && (
        <div className="qa-knowledge-report">
          <span role="status">{report.stopped && t("Import stopped.") + " "}
            {t("Added to draft ({{count}})", { count: report.added })}</span>
          {!!report.issues.length && (
            <details open>
              <summary>{t("Skipped items ({{count}})", { count: report.issues.length })}</summary>
              <ul>{report.issues.map(({ path, message }, i) => (
                <li key={i}>{path && <strong>{path} · </strong>}{t(message)}</li>
              ))}</ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

import { useRef, useState } from "react";
import { request, type RequestError } from "./api";
import { useI18n } from "./i18n";
import type { AppSettings, VoiceConnectorAccount } from "./types";
import { useSourceText, type SourceText } from "./voiceSourceMessages";

export type RecordingSource = "genesys" | "oktell" | "asterisk";
export const isUuid = (value: string) => /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value)
  && value !== "00000000-0000-0000-0000-000000000000";

type Recording = { id: string; created_at: string; ended_at?: string | null; imported: boolean };
type Result = { conversationId: string };
type Props = {
  settings: AppSettings;
  source: RecordingSource;
  account?: VoiceConnectorAccount;
  direct?: boolean;
  previewAllowed?: boolean;
  busy: boolean;
  setBusy: (value: boolean) => void;
  setFilePending: (value: boolean) => void;
  onUnauthorized: () => void;
  onConflict: () => void;
};

function localMinute(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function VoiceRecordingImport({ settings, source, account, direct, previewAllowed, busy, setBusy, setFilePending, onUnauthorized, onConflict }: Props) {
  const t = useSourceText();
  const { formatDate } = useI18n();
  const [file, setFile] = useState<File>();
  const [conversation, setConversation] = useState("");
  const [to, setTo] = useState(() => localMinute(new Date()));
  const [from, setFrom] = useState(() => localMinute(new Date(Date.now() - 3600000)));
  const [list, setList] = useState<{ conversation: string; items: Recording[]; version: number;
    range?: { from: string; to: string } }>();
  const [selected, setSelected] = useState("");
  const [error, setError] = useState<SourceText>();
  const [accepted, setAccepted] = useState("");
  const [working, setWorking] = useState<"upload" | "search" | "import">();
  const picker = useRef<HTMLInputElement>(null);
  // The API withholds test history from uploaders without the test grant.
  const canImport = account?.enabled === true && account.runtime_active === true;
  const canSearch = direct ? !!account && !!previewAllowed : source === "genesys" && canImport;
  const current = list && list.version === account?.configuration_version &&
    list.conversation === conversation.trim() && !!list.range === !!direct ? list.items : undefined;
  const base = `/api/v1/admin/connectors/${source}/recordings`;

  function reset() { setError(undefined); setAccepted(""); }
  function choose(next?: File) {
    reset();
    const valid = next && next.size > 0 && next.size <= 60 * 1024 * 1024 && /\.(wav|mp3|mp4|m4a|ogg)$/i.test(next.name);
    if (next && !valid) setError("invalidFile");
    setFile(valid ? next : undefined);
    setFilePending(!!valid);
    if (!valid && picker.current) picker.current.value = "";
  }

  async function run(action: "upload" | "search" | "import") {
    if (busy || working) return;
    reset();
    const id = conversation.trim();
    if (action !== "upload" && (!canSearch || (!direct && !isUuid(id)))) { setError("invalidId"); return; }
    if (action === "import" && !canImport) return;
    setBusy(true);
    setWorking(action);
    try {
      let result: Result;
      if (action === "upload") {
        if (!file) return;
        const body = new FormData();
        body.set("audio", file);
        result = await request<Result>(settings, base + "/upload", { method: "POST", body });
        choose();
      } else {
        if (!account) return;
        if (action === "search") {
          setList(undefined);
          setSelected("");
          let range: { from: string; to: string } | undefined;
          if (direct) {
            const start = new Date(from), end = new Date(to);
            const duration = end.getTime() - start.getTime();
            if (!Number.isFinite(duration) || duration <= 0 || duration > 86400000 || localMinute(start) !== from ||
                localMinute(end) !== to) {
              setError("invalidRange");
              return;
            }
            range = { from: start.toISOString(), to: end.toISOString() };
          }
          const items = await request<Recording[]>(settings, base, {}, new URLSearchParams(range ?? { conversation_id: id }));
          setList({ conversation: id, items, version: account.configuration_version, range });
          return;
        }
        if (!list || !selected || !current?.some(item => item.id === selected && !item.imported)) return;
        result = await request<Result>(settings, base + "/import", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: selected, ...(list.range ?? { conversation_id: list.conversation }),
            expected_version: list.version }),
        });
        setList({ ...list, items: current.map(item => item.id === selected ? { ...item, imported: true } : item) });
        setSelected("");
      }
      setAccepted(result.conversationId);
    } catch (reason) {
      const status = (reason as RequestError)?.status ?? 0;
      if (status === 401) return onUnauthorized();
      const detail = (reason as RequestError)?.message ?? "";
      const pending = status === 409 && /processing|preparing|still being|not (?:yet )?ready/i.test(detail);
      const duplicate = status === 409 && (action === "upload" || /already|duplicate/i.test(detail));
      if (status === 412 || (status === 409 && !pending && !duplicate)) {
        setList(undefined);
        onConflict();
        return;
      }
      setError(status === 403 ? "denied" : pending ? "pending" : duplicate ? "duplicate"
        : status === 429 ? "tooMany" : status === 404 ? "unavailable"
        : action === "upload" && [400, 413, 415].includes(status) ? "invalidFile" : "failed");
    } finally {
      setWorking(undefined);
      setBusy(false);
    }
  }

  const uploader = (
    <>
      <h3 id="vs-upload-heading">{t("local")}</h3>
      <p>{t("localHint")}</p>
      <label className="vs-drop">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V3m-5 5 5-5 5 5M4 14v5q0 2 2 2h12q2 0 2-2v-5" /></svg>
        <strong>{file?.name || t("file")}</strong>
        <span>{t("fileTypes")}</span>
        <input ref={picker} type="file" accept=".wav,.mp3,.mp4,.m4a,.ogg" aria-label={t("fileLabel")}
          disabled={busy} onChange={event => choose(event.target.files?.[0])} />
      </label>
      <div className="vs-actions">
        <button type="button" disabled={!file || busy} onClick={() => void run("upload")}>
          {working === "upload" ? t("processing") : t("analyze")}
        </button>
        {file && <button type="button" disabled={busy} className="secondary-button" onClick={() => choose()}>{t("remove")}</button>}
      </div>
      <p>{t("usage")}</p>
    </>
  );
  return (
    <section className="vs-card vs-import" aria-labelledby="vs-upload-heading">
      {direct && !canSearch && (
        <>
          <h3>{t("preview")}</h3>
          <p>{t("previewFirst")}</p>
        </>
      )}
      {!direct && uploader}
      {canSearch && (
        <div className={direct ? "vs-journal" : "vs-lookup"}>
          <h3>{t(direct ? "preview" : "lookup")}</h3>
          {direct ? (
            <>
              <p>{t("previewHint")}</p>
              <div className="vs-fields">
                <label className="vs-full">{t("from")}
                  <input type="datetime-local" value={from} disabled={busy} onChange={event => {
                    reset(); setFrom(event.target.value); setList(undefined); setSelected("");
                  }} />
                </label>
                <label className="vs-full">{t("to")}
                  <input type="datetime-local" value={to} disabled={busy} onChange={event => {
                    reset(); setTo(event.target.value); setList(undefined); setSelected("");
                  }} />
                </label>
              </div>
            </>
          ) : <label>{t("conversation")}
            <input value={conversation} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" disabled={busy} onChange={event => {
              reset(); setConversation(event.target.value); setList(undefined); setSelected("");
            }} />
          </label>}
          <button type="button" className="secondary-button" disabled={busy || (direct ? !from || !to : !conversation.trim())}
            onClick={() => void run("search")}>{working === "search" ? t("processing") : t("search")}</button>
          {current && (current.length === 0 ? <p>{t(direct ? "noJournal" : "none")}</p> : (
            <>
              <div className="vs-results" role="radiogroup" aria-label={t("results")}>
                {current.map((item, index) => (
                  <label key={item.id}>
                    <input type="radio" name="vs-recording" checked={selected === item.id} disabled={busy || item.imported || !canImport}
                      onChange={() => { reset(); setSelected(item.id); }} />
                    <span>#{index + 1} · {formatDate(item.created_at, { dateStyle: "medium", timeStyle: "medium" })}
                      {item.ended_at && " – " + formatDate(item.ended_at, { timeStyle: "medium" })}</span>
                    {item.imported && <small>{t("imported")}</small>}
                  </label>
                ))}
              </div>
              {direct && <p>{t(canImport ? "usage" : "importFirst")}</p>}
              <button type="button" disabled={busy || !selected || !canImport} onClick={() => void run("import")}>
                {working === "import" ? t("processing") : t("import")}
              </button>
            </>
          ))}
        </div>
      )}
      {direct && <div className="vs-lookup">{uploader}</div>}
      {error && <p className="vs-error" role="alert">{t(error)}</p>}
      {accepted && <p className="vs-ok" role="status">{t("queued")} · {accepted}</p>}
    </section>
  );
}
